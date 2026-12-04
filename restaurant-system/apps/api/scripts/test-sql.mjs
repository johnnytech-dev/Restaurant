// Runs the opt-in SQL tests against the database in the repo-root .env, inside rolled-back
// transactions on temporary tables (see src/modules/admin/stats.sql.test.ts). Nothing is written.
import { spawnSync } from 'node:child_process';
import { config } from 'dotenv';

config({ path: new URL('../../../.env', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set in .env');
  process.exit(1);
}
const result = spawnSync('npx', ['vitest', 'run', 'src/modules/admin/stats.sql.test.ts'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, RUN_SQL_TESTS: '1', SQL_TEST_DATABASE_URL: process.env.DATABASE_URL },
});
process.exit(result.status ?? 1);
