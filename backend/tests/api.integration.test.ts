import { describe, expect, it } from 'vitest';
import { createAiCoachService } from '../src/ai/geminiClient.js';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import {
  ApiErrorResponseSchema,
  ChallengeGenerateResponseSchema,
  CoachRespondResponseSchema,
  GeometryAnalyzeResponseSchema,
  HealthResponseSchema,
  ReportSummaryResponseSchema,
} from '../src/schemas/apiSchemas.js';

function createTestApp(overrides?: Record<string, string>) {
  const config = loadConfig({
    AI_MODE: 'mock',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    RATE_LIMIT_MAX: '100',
    RATE_LIMIT_WINDOW_MS: '60000',
    ...overrides,
  });
  return createApp({ config });
}

describe('GET /health & routing', () => {
  it('returns valid health metadata in mock mode when GEMINI_API_KEY is absent', async () => {
    const app = createTestApp({ AI_MODE: 'auto', GEMINI_API_KEY: '' });
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    const json = await res.json();
    const parsed = HealthResponseSchema.safeParse(json);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.aiMode).toBe('mock');
    }
  });

  it('returns 404 standard error envelope for unknown paths', async () => {
    const app = createTestApp();
    const res = await app.request('/api/nonexistent');
    expect(res.status).toBe(404);
    const json = await res.json();
    const parsed = ApiErrorResponseSchema.safeParse(json);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.error.code).toBe('NOT_FOUND');
    }
  });
});

describe('POST /api/geometry/analyze', () => {
  it('analyzes cuboid dimensions + overlapping net cells and validates response schema', async () => {
    const app = createTestApp();
    const res = await app.request('/api/geometry/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: 6, width: 4, height: 3 },
        netCells: [
          { row: 0, col: 0 },
          { row: 0, col: 1 },
          { row: 0, col: 2 },
          { row: 1, col: 0 },
          { row: 1, col: 1 },
          { row: 1, col: 2 },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    const parsed = GeometryAnalyzeResponseSchema.safeParse(json);
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.shape === 'cuboid') {
      expect(parsed.data.optimalPathId).toBe('front_top');
      expect(parsed.data.netValidation?.isValid).toBe(false);
      expect(parsed.data.netValidation?.reason).toBe('OVERLAPPING_NET');
    }
  });

  it('analyzes cylinder dimensions and validates response schema', async () => {
    const app = createTestApp();
    const res = await app.request('/api/geometry/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cylinder',
        dimensions: { radius: 3, height: 8 },
      }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    const parsed = GeometryAnalyzeResponseSchema.safeParse(json);
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.shape === 'cylinder') {
      expect(parsed.data.dimensions.arcFraction).toBe(0.5);
      expect(parsed.data.exactDistance).toBeCloseTo(Math.hypot(3 * Math.PI, 8), 4);
    }
  });

  it('returns 400 VALIDATION_ERROR for negative dimensions and BAD_JSON for malformed JSON', async () => {
    const app = createTestApp();

    const invalidRes = await app.request('/api/geometry/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: -5, width: 4, height: 3 },
      }),
    });
    expect(invalidRes.status).toBe(400);
    const invalidJson = await invalidRes.json();
    expect(ApiErrorResponseSchema.parse(invalidJson).error.code).toBe('VALIDATION_ERROR');

    const badJsonRes = await app.request('/api/geometry/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });
    expect(badJsonRes.status).toBe(400);
    const badJson = await badJsonRes.json();
    expect(ApiErrorResponseSchema.parse(badJson).error.code).toBe('BAD_JSON');
  });
});

describe('POST /api/coach/respond', () => {
  it('diagnoses suboptimal cuboid unfolding and guards spoilers at hintLevel 2', async () => {
    const app = createTestApp();
    const res = await app.request('/api/coach/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: 6, width: 4, height: 3 },
        stage: 'unfold_compare',
        studentMessage: '我選前面加右面展開，這條應該最短吧？',
        studentAttempt: { selectedPathId: 'front_right' },
        hintLevel: 2,
      }),
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    const parsed = CoachRespondResponseSchema.parse(json);
    expect(parsed.misconception.code).toBe('CUBOID_SUBOPTIMAL_UNFOLD');
    expect(parsed.spoilerGuarded).toBe(true);
    expect(parsed.reply).not.toContain('9.22');
    expect(parsed.sceneActions.some((a) => a.type === 'compare_paths')).toBe(true);
    expect(parsed.meta.mode).toBe('mock');
    expect(parsed.meta.fallbackUsed).toBe(false);
  });

  it('reveals full summary at hintLevel 4 and handles cylinder misconceptions', async () => {
    const app = createTestApp();
    const res = await app.request('/api/coach/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cylinder',
        dimensions: { radius: 3, height: 8 },
        stage: 'calculate_path',
        studentMessage: '我算出來 20.48，可以幫我完整統整嗎？',
        studentAttempt: { numericAnswer: 20.48 },
        hintLevel: 4,
      }),
    });

    expect(res.status).toBe(200);
    const parsed = CoachRespondResponseSchema.parse(await res.json());
    expect(parsed.misconception.code).toBe('CYLINDER_USED_FULL_CIRCUMFERENCE');
    expect(parsed.spoilerGuarded).toBe(false);
    expect(parsed.formulaHintLatex).toBeTruthy();
  });

  it('uses live LLM output when valid and automatically falls back on error or spoiler leak', async () => {
    const liveConfig = loadConfig({
      AI_MODE: 'live',
      GEMINI_API_KEY: 'test-key-not-sent-over-network',
    });

    // Case 1: Live LLM returns clean valid JSON
    const okAiService = createAiCoachService(liveConfig, async () =>
      JSON.stringify({
        reply: '你已經成功把兩個面展開了！試著看看三條邊中，哪兩條邊合併起來能讓總和更小。',
        guidingQuestion: '如果改把較短的兩條邊展開相加，直角三角形的斜邊會有什麼變化？',
        quickReplies: ['試試看切換展開面', '比較兩股平方和'],
      })
    );
    const okApp = createApp({ config: liveConfig, aiService: okAiService });

    const okRes = await okApp.request('/api/coach/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: 6, width: 4, height: 3 },
        stage: 'unfold_compare',
        studentMessage: '我先選了前面和右面展開',
        studentAttempt: { selectedPathId: 'front_right' },
        hintLevel: 1,
      }),
    });
    expect(okRes.status).toBe(200);
    const okParsed = CoachRespondResponseSchema.parse(await okRes.json());
    expect(okParsed.meta.mode).toBe('live');
    expect(okParsed.meta.fallbackUsed).toBe(false);

    // Case 2: Live LLM throws network error -> automatic fallback to mockCoach
    const failingAiService = createAiCoachService(liveConfig, async () => {
      throw new Error('Simulated 503 Gemini upstream outage');
    });
    const fallbackApp = createApp({ config: liveConfig, aiService: failingAiService });

    const fbRes = await fallbackApp.request('/api/coach/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: 6, width: 4, height: 3 },
        stage: 'unfold_compare',
        studentMessage: '為什麼這條不是最短？',
        studentAttempt: { selectedPathId: 'front_right' },
        hintLevel: 2,
      }),
    });
    expect(fbRes.status).toBe(200);
    const fbParsed = CoachRespondResponseSchema.parse(await fbRes.json());
    expect(fbParsed.meta.mode).toBe('mock');
    expect(fbParsed.meta.fallbackUsed).toBe(true);

    // Case 3: Live LLM accidentally leaks final answer (9.22) at hintLevel 1 -> rejected & fallback
    const leakyAiService = createAiCoachService(liveConfig, async () =>
      JSON.stringify({
        reply: '這題的最短距離其實是 9.22 公分喔！',
        guidingQuestion: '這樣懂了嗎？',
        quickReplies: ['懂了', '再看一次'],
      })
    );
    const guardedApp = createApp({ config: liveConfig, aiService: leakyAiService });

    const guardedRes = await guardedApp.request('/api/coach/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: 6, width: 4, height: 3 },
        stage: 'calculate_path',
        studentMessage: '我卡住了，提示一下',
        hintLevel: 1,
      }),
    });
    expect(guardedRes.status).toBe(200);
    const guardedParsed = CoachRespondResponseSchema.parse(await guardedRes.json());
    expect(guardedParsed.meta.mode).toBe('mock');
    expect(guardedParsed.meta.fallbackUsed).toBe(true);
    expect(guardedParsed.reply).not.toContain('9.22');
  });
});

describe('POST /api/challenge/generate & POST /api/report/summary', () => {
  it('generates locked-dimension cuboid and cylinder literacy challenges', async () => {
    const app = createTestApp();

    const cuboidRes = await app.request('/api/challenge/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cuboid',
        difficulty: 'beginner',
        themePreference: '校園園遊會',
      }),
    });
    expect(cuboidRes.status).toBe(200);
    const cuboidParsed = ChallengeGenerateResponseSchema.parse(await cuboidRes.json());
    expect(cuboidParsed.shape).toBe('cuboid');
    if (cuboidParsed.shape === 'cuboid') {
      expect(cuboidParsed.geometryAnalysis.dimensions).toEqual(cuboidParsed.dimensions);
      expect(cuboidParsed.geometryAnalysis.optimalDistance).toBe(10);
    }

    const cylRes = await app.request('/api/challenge/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shape: 'cylinder',
        difficulty: 'intermediate',
        targetMisconception: 'CYLINDER_USED_FULL_CIRCUMFERENCE',
      }),
    });
    expect(cylRes.status).toBe(200);
    const cylParsed = ChallengeGenerateResponseSchema.parse(await cylRes.json());
    expect(cylParsed.shape).toBe('cylinder');
  });

  it('computes deterministic learning analytics and generates literacy report', async () => {
    const app = createTestApp();

    const res = await app.request('/api/report/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentName: '小宇',
        shape: 'cuboid',
        durationSeconds: 420,
        events: [
          {
            stage: 'unfold_compare',
            shape: 'cuboid',
            selectedPathId: 'front_right',
            misconceptionCode: 'CUBOID_SUBOPTIMAL_UNFOLD',
            hintLevelUsed: 1,
            isCorrect: false,
          },
          {
            stage: 'calculate_path',
            shape: 'cuboid',
            selectedPathId: 'front_top',
            numericAnswer: 85,
            misconceptionCode: 'FORGOT_SQUARE_ROOT',
            hintLevelUsed: 2,
            isCorrect: false,
          },
          {
            stage: 'calculate_path',
            shape: 'cuboid',
            selectedPathId: 'front_top',
            numericAnswer: 9.22,
            misconceptionCode: 'NONE_CORRECT',
            hintLevelUsed: 2,
            isCorrect: true,
          },
        ],
      }),
    });

    expect(res.status).toBe(200);
    const parsed = ReportSummaryResponseSchema.parse(await res.json());
    expect(parsed.metrics.totalAttempts).toBe(3);
    expect(parsed.metrics.correctAttempts).toBe(1);
    expect(parsed.metrics.overcomeMisconceptions).toContain('CUBOID_SUBOPTIMAL_UNFOLD');
    expect(parsed.metrics.overcomeMisconceptions).toContain('FORGOT_SQUARE_ROOT');
    expect(parsed.teacherNote.length).toBeGreaterThan(10);

    // Empty events should fail validation
    const emptyRes = await app.request('/api/report/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shape: 'cuboid', events: [] }),
    });
    expect(emptyRes.status).toBe(400);
  });
});

describe('CORS & In-Memory Rate Limiter', () => {
  it('allows configured frontend origin and blocks disallowed origins', async () => {
    const app = createTestApp({ ALLOWED_ORIGINS: 'http://localhost:5173' });

    const allowed = await app.request('/health', {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');

    const disallowed = await app.request('/health', {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(disallowed.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('enforces per-IP rate limiting on /api/* while keeping /health accessible', async () => {
    const app = createTestApp({ RATE_LIMIT_MAX: '2', RATE_LIMIT_WINDOW_MS: '60000' });
    const reqInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.10',
      },
      body: JSON.stringify({
        shape: 'cuboid',
        dimensions: { length: 3, width: 4, height: 5 },
      }),
    };

    const r1 = await app.request('/api/geometry/analyze', reqInit);
    const r2 = await app.request('/api/geometry/analyze', reqInit);
    const r3 = await app.request('/api/geometry/analyze', reqInit);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.headers.get('retry-after')).toBeTruthy();
    expect(ApiErrorResponseSchema.parse(await r3.json()).error.code).toBe('RATE_LIMITED');

    // /health remains exempt from rate limiting
    const health = await app.request('/health', {
      headers: { 'x-forwarded-for': '203.0.113.10' },
    });
    expect(health.status).toBe(200);
  });
});
