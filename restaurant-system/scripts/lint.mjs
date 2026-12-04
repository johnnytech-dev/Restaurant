#!/usr/bin/env node
/**
 * Project lint (npm run lint). Dependency-free rules that catch mistakes the type checker doesn't:
 *   - focused or skipped tests left in (it.only / describe.only / test.only, .skip without a reason comment)
 *   - `debugger` statements, @ts-ignore / @ts-nocheck
 *   - console.log in application code (the API uses the structured logger; console is allowed only in
 *     CLI scripts, the env check and the development SMS/email outbox)
 *   - server secrets referenced from the web app (process.env / VITE_ names of secrets)
 *   - hard-coded http:// URLs in application code (except localhost and XML namespaces)
 * Type errors are caught by `npm run typecheck`. ESLint can be added on top later (see docs/DEPLOY.md).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOTS = ['apps/api/src', 'apps/web/src', 'packages/shared/src', 'apps/api/prisma', 'scripts', 'apps/web/scripts', 'apps/api/scripts'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-e2e', 'migrations']);
const CODE = /\.(ts|tsx|mjs|js)$/;
const CONSOLE_ALLOWED = [
  /^scripts\//,
  /^apps\/web\/scripts\//,
  /^apps\/api\/scripts\//,
  /^apps\/api\/prisma\//,
  /^apps\/api\/src\/config\/env\.ts$/,
  /^apps\/api\/src\/modules\/notifications\/(sms|email)\.service\.ts$/,
  /^apps\/api\/src\/utils\/logger\.ts$/,
  /^apps\/api\/src\/test\//,
];

function* walk(dir) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (CODE.test(name)) yield path;
  }
}

const problems = [];
const report = (file, lineNo, rule, text) => problems.push(`${file}:${lineNo}  ${rule}  ${text.trim().slice(0, 120)}`);

for (const root of ROOTS) {
  for (const path of walk(root)) {
    const file = relative(process.cwd(), path).replace(/\\/g, '/');
    if (file === 'scripts/lint.mjs') continue; // describes the rules in its own comments
    const isTest = /\.test\.tsx?$|\/e2e\//.test(file);
    const isWeb = file.startsWith('apps/web/src/');
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const n = i + 1;
      const code = line.replace(/\/\/.*$/, '');
      if (/\b(it|describe|test)\.only\(/.test(code)) report(file, n, 'no-focused-tests', line);
      if (/\b(it|describe|test)\.skip\(/.test(code) && !/\/\/.+/.test(lines[i - 1] ?? '')) report(file, n, 'skip-needs-reason', line);
      if (/^\s*debugger\b/.test(code)) report(file, n, 'no-debugger', line);
      if (/@ts-(ignore|nocheck)/.test(line)) report(file, n, 'no-ts-ignore', line);
      if (!isTest && /\bconsole\.log\(/.test(code) && !CONSOLE_ALLOWED.some((re) => re.test(file))) report(file, n, 'no-console-log', line);
      if (isWeb && !isTest && /process\.env|VITE_[A-Z_]*(SECRET|PASSWORD|PRIVATE|API_KEY|DATABASE)/.test(code)) report(file, n, 'no-secrets-in-web', line);
      if (!isTest && /['"`]http:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org|\[::1\])/.test(code)) report(file, n, 'no-plain-http', line);
    });
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} lint problem(s).`);
  process.exit(1);
}
console.log('Lint passed.');
