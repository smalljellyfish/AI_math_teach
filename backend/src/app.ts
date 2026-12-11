import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import type { ApiErrorResponse, HealthResponse } from '../contracts/api.js';
import { createAiCoachService, type AiCoachService } from './ai/geminiClient.js';
import { loadConfig, type AppConfig } from './config/env.js';
import { createCoachRouter } from './routes/coach.js';
import { createGeometryRouter } from './routes/geometry.js';
import { createLessonRouter } from './routes/lesson.js';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function createInMemoryRateLimiter(
  maxRequests: number,
  windowMs: number
): MiddlewareHandler {
  const buckets = new Map<string, RateLimitBucket>();

  return async (c, next) => {
    const now = Date.now();

    // 定期清理已過期的 bucket 避免記憶體累積
    if (buckets.size > 1000) {
      for (const [key, bucket] of buckets.entries()) {
        if (bucket.resetAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const forwarded = c.req.header('x-forwarded-for');
    const clientIp =
      forwarded?.split(',')[0]?.trim() ||
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-real-ip') ||
      'local';

    let bucket = buckets.get(clientIp);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(clientIp, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, maxRequests - bucket.count);
    c.header('X-RateLimit-Limit', String(maxRequests));
    c.header('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      c.header('Retry-After', String(retryAfterSeconds));
      const errBody: ApiErrorResponse = {
        error: {
          code: 'RATE_LIMITED',
          message: `請求過於頻繁，請於 ${retryAfterSeconds} 秒後再試。`,
        },
      };
      return c.json(errBody, 429);
    }

    await next();
  };
}

export interface CreateAppOptions {
  config?: AppConfig;
  aiService?: AiCoachService;
  disableRateLimit?: boolean;
}

/**
 * 建立純 Web Standard Hono App 實例（支援 Node.js、Vercel Functions 與 Cloudflare Workers）。
 */
export function createApp(options: CreateAppOptions = {}): Hono {
  const config = options.config ?? loadConfig();
  const aiService = options.aiService ?? createAiCoachService(config);

  const app = new Hono();

  // CORS 中介層
  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return config.allowedOrigins[0] ?? 'http://localhost:5173';
        if (config.allowedOrigins.includes('*')) return origin;
        return config.allowedOrigins.includes(origin) ? origin : '';
      },
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'X-Session-Id'],
      exposeHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'Retry-After'],
      maxAge: 600,
    })
  );

  // API 簡易記憶體 Rate Limiter（/health 不受限）
  if (!options.disableRateLimit) {
    app.use('/api/*', createInMemoryRateLimiter(config.rateLimitMax, config.rateLimitWindowMs));
  }

  // 健康檢查端點
  app.get('/health', (c) => {
    const body: HealthResponse = {
      status: 'ok',
      service: 'unfold-math-backend',
      aiMode: config.effectiveAiMode,
      model:
        config.effectiveAiMode === 'live' ? config.geminiModel : 'mock-socratic-v1',
      timestamp: new Date().toISOString(),
    };
    return c.json(body, 200);
  });

  // 掛載核心業務路由
  app.route('/api/geometry', createGeometryRouter());
  app.route('/api/coach', createCoachRouter(aiService));
  app.route('/api', createLessonRouter(aiService));

  // 統一 404 與未預期錯誤處理
  app.notFound((c) => {
    const errBody: ApiErrorResponse = {
      error: {
        code: 'NOT_FOUND',
        message: `找不到指定的 API 路徑：${c.req.method} ${c.req.path}`,
      },
    };
    return c.json(errBody, 404);
  });

  app.onError((err, c) => {
    console.error('[app] Unhandled error:', err);
    const errBody: ApiErrorResponse = {
      error: {
        code: 'INTERNAL_ERROR',
        message: '伺服器發生未預期錯誤，請稍後再試。',
      },
    };
    return c.json(errBody, 500);
  });

  return app;
}

// 預設匯出實例，方便直接部署至 Vercel / Cloudflare Workers
const app = createApp();
export default app;
