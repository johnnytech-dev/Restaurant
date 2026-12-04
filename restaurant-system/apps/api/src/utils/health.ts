/** GET /health (and /api/health) for uptime checkers: { status, db, time }. 503 when the database is down. */
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { prisma } from './prisma.js';

// Serverless (Vercel): a fresh instance connects first, and Neon may be waking from auto-suspend.
const DB_TIMEOUT_MS = env.VERCEL ? 8000 : 3000;

export async function checkDatabase(timeoutMs = DB_TIMEOUT_MS): Promise<'up' | 'down'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('database check timed out')), timeoutMs);
      }),
    ]);
    return 'up';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

export const healthCheck: RequestHandler = async (_req, res) => {
  const db = await checkDatabase();
  res.setHeader('Cache-Control', 'no-store');
  // "ok" is kept for anything that read the old { ok: true } response.
  res.status(db === 'up' ? 200 : 503).json({ status: db === 'up' ? 'ok' : 'degraded', db, time: new Date().toISOString(), ok: db === 'up' });
};
