import 'dotenv/config';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';

const config = loadConfig(process.env);
const app = createApp({ config });

serve(
  {
    fetch: app.fetch,
    port: config.port,
  },
  (info) => {
    console.log(
      `[unfold-math-backend] Server listening on http://localhost:${info.port}`
    );
    console.log(
      `[unfold-math-backend] AI mode: ${config.effectiveAiMode} (configured=${config.configuredAiMode}, model=${
        config.effectiveAiMode === 'live' ? config.geminiModel : 'mock-socratic-v1'
      })`
    );
    console.log(
      `[unfold-math-backend] Allowed CORS origins: ${config.allowedOrigins.join(', ')}`
    );
  }
);
