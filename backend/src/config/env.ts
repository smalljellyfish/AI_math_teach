import { z } from 'zod';
import type { AiExecutionMode } from '../../contracts/api.js';

const RawEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  AI_MODE: z.enum(['auto', 'live', 'mock']).default('auto'),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(12000),
  ALLOWED_ORIGINS: z.string().optional().default('http://localhost:5173'),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(60),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
});

export interface AppConfig {
  port: number;
  configuredAiMode: 'auto' | 'live' | 'mock';
  effectiveAiMode: AiExecutionMode;
  geminiApiKey: string;
  geminiModel: string;
  geminiTimeoutMs: number;
  allowedOrigins: string[];
  rateLimitMax: number;
  rateLimitWindowMs: number;
}

/**
 * 解析並驗證環境變數；支援傳入自訂 env 物件以利測試與邊緣環境（Workers / Vercel）部署。
 */
export function loadConfig(
  envSource: Record<string, string | undefined> = process.env
): AppConfig {
  const parsed = RawEnvSchema.parse(envSource);

  const allowedOrigins = parsed.ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (allowedOrigins.length === 0) {
    allowedOrigins.push('http://localhost:5173');
  }

  const hasApiKey = parsed.GEMINI_API_KEY.length > 0;
  let effectiveAiMode: AiExecutionMode;

  if (parsed.AI_MODE === 'mock' || !hasApiKey) {
    effectiveAiMode = 'mock';
  } else {
    effectiveAiMode = 'live';
  }

  return {
    port: parsed.PORT,
    configuredAiMode: parsed.AI_MODE,
    effectiveAiMode,
    geminiApiKey: parsed.GEMINI_API_KEY,
    geminiModel: parsed.GEMINI_MODEL,
    geminiTimeoutMs: parsed.GEMINI_TIMEOUT_MS,
    allowedOrigins,
    rateLimitMax: parsed.RATE_LIMIT_MAX,
    rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
  };
}
