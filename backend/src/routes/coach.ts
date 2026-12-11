import { Hono } from 'hono';
import type { ApiErrorResponse, GeometryAnalyzeResponse } from '../../contracts/api.js';
import type { AiCoachService } from '../ai/geminiClient.js';
import { analyzeCuboid } from '../math/cuboidEngine.js';
import { analyzeCylinder } from '../math/cylinderEngine.js';
import { diagnoseMisconception } from '../math/misconceptionRules.js';
import { CoachRespondRequestSchema } from '../schemas/apiSchemas.js';

export function createCoachRouter(aiService: AiCoachService): Hono {
  const router = new Hono();

  router.post('/respond', async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      const errBody: ApiErrorResponse = {
        error: {
          code: 'BAD_JSON',
          message: '請求主體必須為有效的 JSON 格式。',
        },
      };
      return c.json(errBody, 400);
    }

    const parsed = CoachRespondRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const errBody: ApiErrorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: '教練對話請求格式驗證失敗，請檢查欄位型別與範圍。',
          details: parsed.error.flatten(),
        },
      };
      return c.json(errBody, 400);
    }

    const request = parsed.data;

    // 1. 先執行確定性幾何計算引擎（零幻覺真值來源）
    const geometry: GeometryAnalyzeResponse =
      request.shape === 'cuboid'
        ? analyzeCuboid(request.dimensions, request.studentAttempt?.selectedNetCells)
        : analyzeCylinder(request.dimensions);

    // 2. 執行確定性迷思分類器
    const misconception = diagnoseMisconception({
      stage: request.stage,
      studentMessage: request.studentMessage,
      studentAttempt: request.studentAttempt,
      geometry,
    });

    // 3. 呼叫蘇格拉底 AI 教練（失敗或無 Key 自動降級至 mockCoach）
    const response = await aiService.respondToStudent({
      request,
      geometry,
      misconception,
    });

    return c.json(response, 200);
  });

  return router;
}
