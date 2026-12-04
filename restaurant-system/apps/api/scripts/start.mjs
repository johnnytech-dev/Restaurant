/**
 * Production entry point (Docker CMD, Render start command).
 * 1. Applies pending migrations with `prisma migrate deploy` (never migrate dev / reset / db push), using
 *    DIRECT_URL (Neon's direct, non-pooled connection). Prisma takes an advisory lock, so two instances
 *    starting together don't run the same migration twice. If a migration fails, the API does NOT start,
 *    and the previous version keeps serving traffic.
 * 2. Starts the server (dist/server.js), which shuts down gracefully on SIGTERM.
 *
 * SKIP_MIGRATIONS=1 skips step 1 (e.g. when CI already ran migrations before the deploy).
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

if (process.env.SKIP_MIGRATIONS !== '1') {
  if (!process.env.DIRECT_URL && !process.env.DATABASE_URL_UNPOOLED) {
    console.error('[start] DIRECT_URL is not set: migrations need Neon\'s direct (non-pooled) connection string.');
    process.exit(1);
  }
  const prismaCli = require.resolve('prisma/build/index.js');
  console.log('[start] applying pending migrations (prisma migrate deploy)');
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
    stdio: 'inherit',
    env: { ...process.env, DIRECT_URL: process.env.DIRECT_URL ?? process.env.DATABASE_URL_UNPOOLED },
  });
  if (result.status !== 0) {
    console.error(`[start] migrations failed (exit ${result.status ?? 'signal'}); not starting the API`);
    process.exit(result.status ?? 1);
  }
}

await import('../dist/server.js');
