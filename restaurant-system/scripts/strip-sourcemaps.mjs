#!/usr/bin/env node
/**
 * Deletes *.map files from a build folder so source maps are never published (Vercel Git deployments).
 * The CI deploy workflow uploads them to Sentry first and then deletes them itself.
 *   node scripts/strip-sourcemaps.mjs apps/web/dist
 */
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'apps/web/dist';
if (process.env.KEEP_SOURCEMAPS === '1') {
  console.log('KEEP_SOURCEMAPS=1: source maps kept (the CI deploy uploads them to Sentry, then deletes them).');
  process.exit(0);
}
let removed = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith('.map')) {
      rmSync(path);
      removed++;
    }
  }
};
walk(root);
console.log(`Removed ${removed} source map file(s) from ${root}.`);
