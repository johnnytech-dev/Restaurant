#!/usr/bin/env node
/**
 * Brand guard: fails (exit 1) if the previous brand name, its monogram or its order prefix appears in
 * source, docs, config, public assets or the built website (apps/web/dist, apps/web/dist-e2e).
 * Also checks that manifest.webmanifest matches packages/shared/src/brand.ts.
 *
 * Runs in `npm test` and after `npm run build -w @studio-cafe/web`.
 * The patterns are assembled from fragments so this file doesn't match itself.
 *
 * Allowed on purpose (history, never rewritten):
 *  - apps/api/prisma/migrations/0_ .. 5_  applied migrations; their checksums are recorded in the database
 *  - apps/api/prisma/migrations/6_brand_rename  the rename itself (the old values appear only as values replaced)
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const join = (...parts) => parts.join('');
const OLD = [
  { label: 'old brand name', re: new RegExp(join('ate', 'lier'), 'i') },
  { label: 'old brand name', re: new RegExp(join('bis', 'tro'), 'i') },
  { label: 'old order prefix', re: new RegExp(join('\\b', 'A', 'B', '-')) },
  { label: 'old monogram', re: new RegExp(join('>\\s*', 'A', 'B', '\\s*<')) },
  { label: 'old monogram', re: new RegExp(join("['\"]", 'A', 'B', "['\"]")) },
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'test-results', 'playwright-report', 'uploads', '.cache', 'coverage']);
const TEXT = /\.(ts|tsx|js|mjs|cjs|jsx|json|md|html|css|svg|webmanifest|txt|xml|yml|yaml|prisma|sql|example)$|^\.env/;
const ALLOW = [/^apps\/api\/prisma\/migrations\/[0-5]_/, /^apps\/api\/prisma\/migrations\/6_brand_rename\//, /^package-lock\.json$/, /^scripts\/check-brand\.mjs$/];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (TEXT.test(name) && st.size < 5_000_000) out.push(full);
  }
  return out;
}

const problems = [];
let scanned = 0;
for (const file of walk(root)) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (ALLOW.some((re) => re.test(rel))) continue;
  scanned++;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const { label, re } of OLD) if (re.test(line)) problems.push(`${rel}:${i + 1}  ${label}: ${line.trim().slice(0, 120)}`);
  });
}

// The installable app's name must come from brand.ts.
const sharedBrand = path.join(root, 'packages/shared/dist/brand.js');
if (existsSync(sharedBrand)) {
  const { BRAND } = await import(`file://${sharedBrand.replace(/\\/g, '/')}`);
  const manifest = JSON.parse(readFileSync(path.join(root, 'apps/web/public/manifest.webmanifest'), 'utf8'));
  if (manifest.name !== BRAND.name) problems.push(`apps/web/public/manifest.webmanifest  name "${manifest.name}" is not BRAND.name "${BRAND.name}"`);
  if (manifest.short_name !== BRAND.shortName) problems.push(`apps/web/public/manifest.webmanifest  short_name "${manifest.short_name}" is not BRAND.shortName "${BRAND.shortName}"`);
  for (const svg of ['logo.svg', 'logo-mark.svg']) {
    const text = readFileSync(path.join(root, 'apps/web/public', svg), 'utf8');
    // The mark is the coffee-cup artwork (scripts/make-brand.mjs); its title must name the brand.
    if (!text.includes(`<title>${BRAND.name}</title>`)) problems.push(`apps/web/public/${svg}  title is not "${BRAND.name}"`);
    if (!text.includes('M32 64 H84 V76')) problems.push(`apps/web/public/${svg}  does not show the coffee-cup mark (run node scripts/make-brand.mjs)`);
  }
}

if (problems.length) {
  console.error(`Brand check failed: ${problems.length} problem(s) in ${scanned} files.\n${problems.join('\n')}`);
  process.exit(1);
}
const built = ['apps/web/dist', 'apps/web/dist-e2e'].filter((d) => existsSync(path.join(root, d)));
console.log(`Brand check passed: ${scanned} files${built.length ? ` (including built output in ${built.join(', ')})` : ''}.`);
