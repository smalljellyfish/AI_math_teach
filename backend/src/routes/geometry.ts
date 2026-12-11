import { Hono } from 'hono';
import type { ApiErrorResponse } from '../../contracts/api.js';
import { analyzeCuboid } from '../math/cuboidEngine.js';
import { analyzeCylinder } from '../math/cylinderEngine.js';
import { GeometryAnalyzeRequestSchema } from '../schemas/apiSchemas.js';

export function createGeometryRouter(): Hono {
  const router = new Hono();

  router.post('/analyze', async (c) => {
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

    const parsed = GeometryAnalyzeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const errBody: ApiErrorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: '幾何參數格式驗證失敗，請檢查 shape 與尺寸數值。',
          details: parsed.error.flatten(),
        },
      };
      return c.json(errBody, 400);
    }

    const req = parsed.data;
    if (req.shape === 'cuboid') {
      const analysis = analyzeCuboid(req.dimensions, req.netCells);
      return c.json(analysis, 200);
    }

    const analysis = analyzeCylinder(req.dimensions);
    return c.json(analysis, 200);
  });

  return router;
}
