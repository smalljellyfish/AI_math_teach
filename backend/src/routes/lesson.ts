import { Hono } from 'hono';
import type { ApiErrorResponse } from '../../contracts/api.js';
import type { AiCoachService } from '../ai/geminiClient.js';
import {
  ChallengeGenerateRequestSchema,
  ReportSummaryRequestSchema,
} from '../schemas/apiSchemas.js';

export function createLessonRouter(aiService: AiCoachService): Hono {
  const router = new Hono();

  router.post('/challenge/generate', async (c) => {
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

    const parsed = ChallengeGenerateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const errBody: ApiErrorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: '素養題生成參數驗證失敗，請檢查 shape 與 difficulty。',
          details: parsed.error.flatten(),
        },
      };
      return c.json(errBody, 400);
    }

    const challenge = await aiService.generateChallenge(parsed.data);
    return c.json(challenge, 200);
  });

  router.post('/report/summary', async (c) => {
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

    const parsed = ReportSummaryRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const errBody: ApiErrorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: '學習診斷報告請求驗證失敗，請檢查 events 陣列內容。',
          details: parsed.error.flatten(),
        },
      };
      return c.json(errBody, 400);
    }

    const summary = await aiService.summarizeReport(parsed.data);
    return c.json(summary, 200);
  });

  return router;
}
