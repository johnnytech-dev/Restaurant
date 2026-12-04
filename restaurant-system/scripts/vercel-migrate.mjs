#!/usr/bin/env node
/**
 * Runs during the Vercel build. Applies pending database migrations (prisma migrate deploy, never
 * migrate dev / reset / db push) ONLY for production deployments, so preview builds can never change the
 * production database. Needs DIRECT_URL (Neon direct connection) in the Vercel production environment.
 * A failed migration fails the build, so the previous deployment keeps serving.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const target = process.env.VERCEL_ENV ?? 'local';
if (target !== 'production') {
  console.log(`[migrate] skipped (VERCEL_ENV=${target}; migrations run only for production deployments)`);
  process.exit(0);
}
if (!process.env.DIRECT_URL) {
  console.error('[migrate] DIRECT_URL is not set for Production in Vercel (Settings > Environment Variables).');
  process.exit(1);
}
const prisma = createRequire(import.meta.url).resolve('prisma/build/index.js');
const result = spawnSync(process.execPath, [prisma, 'migrate', 'deploy', '--schema', 'apps/api/prisma/schema.prisma'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
