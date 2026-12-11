import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type {
  ChallengeGenerateRequest,
  ChallengeGenerateResponse,
  CoachRespondRequest,
  CoachRespondResponse,
  GeometryAnalyzeResponse,
  HintLevel,
  MisconceptionDiagnosis,
  ReportSummaryRequest,
  ReportSummaryResponse,
} from '../../contracts/api.js';
import type { AppConfig } from '../config/env.js';
import {
  LlmChallengeOutputSchema,
  LlmCoachOutputSchema,
  LlmReportOutputSchema,
  type LlmChallengeOutput,
  type LlmCoachOutput,
  type LlmReportOutput,
} from '../schemas/apiSchemas.js';
import {
  buildChallengeInitialSceneActions,
  buildNextRecommendationObject,
  computeReportMetrics,
  containsSpoilerLeak,
  createChallengeId,
  generateMockChallengeOutput,
  generateMockCoachOutput,
  generateMockReportOutput,
  pickDeterministicChallengePreset,
  shouldGuardSpoiler,
} from './mockCoach.js';
import {
  buildChallengeUserPrompt,
  buildCoachUserPrompt,
  buildReportUserPrompt,
  CHALLENGE_SYSTEM_PROMPT,
  COACH_SYSTEM_PROMPT,
  REPORT_SYSTEM_PROMPT,
} from './systemPrompts.js';
import { analyzeCuboid } from '../math/cuboidEngine.js';
import { analyzeCylinder } from '../math/cylinderEngine.js';

export interface StructuredJsonCallParams {
  systemPrompt: string;
  userPrompt: string;
  responseSchema: Schema;
  temperature: number;
}

/**
 * 抽象化底層 LLM 呼叫介面，方便整合測試注入模擬成功/失敗案例而不打真實網路。
 */
export type StructuredJsonGenerator = (
  params: StructuredJsonCallParams
) => Promise<string>;

export interface AiCoachService {
  respondToStudent(params: {
    request: CoachRespondRequest;
    geometry: GeometryAnalyzeResponse;
    misconception: MisconceptionDiagnosis;
  }): Promise<CoachRespondResponse>;
  generateChallenge(
    request: ChallengeGenerateRequest
  ): Promise<ChallengeGenerateResponse>;
  summarizeReport(
    request: ReportSummaryRequest
  ): Promise<ReportSummaryResponse>;
}

// ============================================================================
// Gemini Structured Output Schema 定義（@google/genai Type Schema）
// ============================================================================

const GEMINI_COACH_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    reply: { type: Type.STRING },
    guidingQuestion: { type: Type.STRING },
    formulaHintLatex: { type: Type.STRING },
    quickReplies: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['reply', 'guidingQuestion', 'quickReplies'],
};

const GEMINI_CHALLENGE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    storyContext: { type: Type.STRING },
    inquiryTasks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          step: { type: Type.INTEGER },
          prompt: { type: Type.STRING },
          expectedConcept: { type: Type.STRING },
        },
        required: ['step', 'prompt', 'expectedConcept'],
      },
    },
  },
  required: ['title', 'storyContext', 'inquiryTasks'],
};

const GEMINI_REPORT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    headline: { type: Type.STRING },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    growthAreas: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    conceptualTakeaway: { type: Type.STRING },
    recommendationReason: { type: Type.STRING },
    teacherNote: { type: Type.STRING },
  },
  required: [
    'headline',
    'strengths',
    'growthAreas',
    'conceptualTakeaway',
    'recommendationReason',
    'teacherNote',
  ],
};

function createGoogleGenAiGenerator(config: AppConfig): StructuredJsonGenerator {
  const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });

  return async (params: StructuredJsonCallParams): Promise<string> => {
    const apiPromise = ai.models.generateContent({
      model: config.geminiModel,
      contents: params.userPrompt,
      config: {
        systemInstruction: params.systemPrompt,
        temperature: params.temperature,
        responseMimeType: 'application/json',
        responseSchema: params.responseSchema,
      },
    });

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`Gemini request timed out after ${config.geminiTimeoutMs}ms`));
      }, config.geminiTimeoutMs);
    });

    try {
      const response = await Promise.race([apiPromise, timeoutPromise]);
      const text = response.text;
      if (!text || text.trim().length === 0) {
        throw new Error('Gemini returned empty JSON text.');
      }
      return text;
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
    }
  };
}

function safeParseJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const jsonPayload = fencedMatch ? fencedMatch[1]! : trimmed;
  return JSON.parse(jsonPayload);
}

/**
 * 建立 AI 教學引擎服務：
 * - 若 effectiveAiMode === 'live'，透過 Gemini Structured Outputs 產出教學語言
 * - 任何連線異常、逾時、Zod 驗證失敗或防爆雷違規，一律自動無縫降級至 mockCoach
 */
export function createAiCoachService(
  config: AppConfig,
  customGenerator?: StructuredJsonGenerator
): AiCoachService {
  const generator: StructuredJsonGenerator | null =
    config.effectiveAiMode === 'live'
      ? customGenerator ?? createGoogleGenAiGenerator(config)
      : null;

  return {
    async respondToStudent({ request, geometry, misconception }) {
      const startedAt = Date.now();
      const hintLevelUsed: HintLevel = request.hintLevel ?? 1;
      const spoilerGuarded = shouldGuardSpoiler(hintLevelUsed, misconception);

      let output: LlmCoachOutput | null = null;
      let mode: 'live' | 'mock' = 'mock';
      let fallbackUsed = false;

      if (generator) {
        try {
          const userPrompt = buildCoachUserPrompt({
            request,
            geometry,
            misconception,
            hintLevelUsed,
            spoilerGuarded,
          });
          const rawJson = await generator({
            systemPrompt: COACH_SYSTEM_PROMPT,
            userPrompt,
            responseSchema: GEMINI_COACH_SCHEMA,
            temperature: 0.3,
          });

          const parsed = LlmCoachOutputSchema.safeParse(safeParseJson(rawJson));
          if (!parsed.success) {
            throw new Error(`Coach schema mismatch: ${parsed.error.message}`);
          }

          // 二次防爆雷審查：若 LLM 意外說出最終答案數字，強制退回確定性 mockCoach
          if (spoilerGuarded && containsSpoilerLeak(parsed.data, geometry)) {
            throw new Error('Detected accidental spoiler leak in LLM output.');
          }

          output = parsed.data;
          mode = 'live';
        } catch (err) {
          fallbackUsed = true;
          console.warn('[geminiClient] Coach fallback to mockCoach:', (err as Error).message);
        }
      }

      if (!output) {
        output = generateMockCoachOutput({
          request,
          geometry,
          misconception,
          hintLevelUsed,
          spoilerGuarded,
        });
        mode = 'mock';
      }

      const formulaHint =
        output.formulaHintLatex && output.formulaHintLatex.trim().length > 0
          ? output.formulaHintLatex.trim()
          : undefined;

      return {
        reply: output.reply,
        guidingQuestion: output.guidingQuestion,
        misconception,
        hintLevelUsed,
        spoilerGuarded,
        ...(formulaHint ? { formulaHintLatex: formulaHint } : {}),
        // sceneActions 永遠由確定性引擎提供，杜絕 LLM 產生無效 Three.js 指令
        sceneActions: misconception.recommendedSceneActions,
        quickReplies: output.quickReplies,
        meta: {
          mode,
          fallbackUsed,
          model: mode === 'live' ? config.geminiModel : 'mock-socratic-v1',
          latencyMs: Date.now() - startedAt,
        },
      };
    },

    async generateChallenge(request) {
      const startedAt = Date.now();
      // 1. 先由確定性引擎鎖定尺寸並計算精確幾何真值，再請 AI 包裝生活素養情境
      const preset = pickDeterministicChallengePreset(request);
      const geometry: GeometryAnalyzeResponse =
        request.shape === 'cuboid'
          ? analyzeCuboid(preset.dimensions as { length: number; width: number; height: number })
          : analyzeCylinder(
              preset.dimensions as { radius: number; height: number; arcFraction: number }
            );

      let output: LlmChallengeOutput | null = null;
      let mode: 'live' | 'mock' = 'mock';
      let fallbackUsed = false;

      if (generator) {
        try {
          const userPrompt = buildChallengeUserPrompt({ request, geometry });
          const rawJson = await generator({
            systemPrompt: CHALLENGE_SYSTEM_PROMPT,
            userPrompt,
            responseSchema: GEMINI_CHALLENGE_SCHEMA,
            temperature: 0.6,
          });

          const parsed = LlmChallengeOutputSchema.safeParse(safeParseJson(rawJson));
          if (!parsed.success) {
            throw new Error(`Challenge schema mismatch: ${parsed.error.message}`);
          }

          output = parsed.data;
          mode = 'live';
        } catch (err) {
          fallbackUsed = true;
          console.warn(
            '[geminiClient] Challenge fallback to mockCoach:',
            (err as Error).message
          );
        }
      }

      if (!output) {
        output = generateMockChallengeOutput(
          request,
          preset.fallbackTitle,
          preset.fallbackStory
        );
        mode = 'mock';
      }

      const base = {
        challengeId: createChallengeId(request.shape, request.difficulty),
        title: output.title,
        storyContext: output.storyContext,
        difficulty: request.difficulty,
        inquiryTasks: output.inquiryTasks,
        initialSceneActions: buildChallengeInitialSceneActions(request.shape),
        meta: {
          mode,
          fallbackUsed,
          model: mode === 'live' ? config.geminiModel : 'mock-socratic-v1',
          latencyMs: Date.now() - startedAt,
        },
      };

      if (geometry.shape === 'cuboid') {
        return {
          ...base,
          shape: 'cuboid',
          dimensions: geometry.dimensions,
          geometryAnalysis: geometry,
        };
      }

      return {
        ...base,
        shape: 'cylinder',
        dimensions: geometry.dimensions,
        geometryAnalysis: geometry,
      };
    },

    async summarizeReport(request) {
      const startedAt = Date.now();
      // 1. 先由確定性演算法統計所有正確率、迷思與四大素養分數
      const {
        metrics,
        recommendedShape,
        recommendedDifficulty,
        focusMisconception,
      } = computeReportMetrics(request);

      let output: LlmReportOutput | null = null;
      let mode: 'live' | 'mock' = 'mock';
      let fallbackUsed = false;

      if (generator) {
        try {
          const userPrompt = buildReportUserPrompt({
            request,
            metrics,
            recommendedShape,
            recommendedDifficulty,
            focusMisconception,
          });
          const rawJson = await generator({
            systemPrompt: REPORT_SYSTEM_PROMPT,
            userPrompt,
            responseSchema: GEMINI_REPORT_SCHEMA,
            temperature: 0.4,
          });

          const parsed = LlmReportOutputSchema.safeParse(safeParseJson(rawJson));
          if (!parsed.success) {
            throw new Error(`Report schema mismatch: ${parsed.error.message}`);
          }

          output = parsed.data;
          mode = 'live';
        } catch (err) {
          fallbackUsed = true;
          console.warn('[geminiClient] Report fallback to mockCoach:', (err as Error).message);
        }
      }

      if (!output) {
        output = generateMockReportOutput(
          request,
          metrics,
          recommendedShape,
          recommendedDifficulty,
          focusMisconception
        );
        mode = 'mock';
      }

      return {
        metrics,
        headline: output.headline,
        strengths: output.strengths,
        growthAreas: output.growthAreas,
        conceptualTakeaway: output.conceptualTakeaway,
        nextChallengeRecommendation: buildNextRecommendationObject(
          recommendedShape,
          recommendedDifficulty,
          output.recommendationReason,
          focusMisconception
        ),
        teacherNote: output.teacherNote,
        meta: {
          mode,
          fallbackUsed,
          model: mode === 'live' ? config.geminiModel : 'mock-socratic-v1',
          latencyMs: Date.now() - startedAt,
        },
      };
    },
  };
}
