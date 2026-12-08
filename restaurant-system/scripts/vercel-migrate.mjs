#!/usr/bin/env node
/**
 * Runs during the Vercel build. Applies pending database migrations (prisma migrate deploy, never
 * migrate dev / reset / db push) ONLY for production deployments, so preview builds can never change the
 * production database. Needs DATABASE_URL and DIRECT_URL (Neon) in the Vercel production environment; without them
 * it warns and skips. A migration that fails does fail the build, so the previous deployment keeps serving.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const target = process.env.VERCEL_ENV ?? 'local';
if (target !== 'production') {
  console.log(`[migrate] skipped (VERCEL_ENV=${target}; migrations run only for production deployments)`);
  process.exit(0);
}
if (!process.env.DIRECT_URL || !process.env.DATABASE_URL) {
  // Don't block the deployment: the database may already be up to date. Warn loudly instead.
  console.warn('[migrate] WARNING: DATABASE_URL and/or DIRECT_URL are not set for Production in Vercel (Settings > Environment Variables), so pending migrations were NOT applied.');
  process.exit(0);
}
const prisma = createRequire(import.meta.url).resolve('prisma/build/index.js');
const result = spawnSync(process.execPath, [prisma, 'migrate', 'deploy', '--schema', 'apps/api/prisma/schema.prisma'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
