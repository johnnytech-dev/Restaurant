#!/usr/bin/env node
/**
 * One-time Vercel setup through the Vercel REST API (no CLI needed). Run from restaurant-system/:
 *   node scripts/vercel-setup.mjs            show what would change (dry run)
 *   node scripts/vercel-setup.mjs --apply    apply it and start a production deployment
 *
 * Reads VERCEL_TOKEN (create one at https://vercel.com/account/tokens) and DATABASE_URL / DIRECT_URL from the
 * environment or the local .env (never committed). Never prints secret values.
 * It sets on the Vercel project:
 *   - Root Directory = restaurant-system, Framework = Other, build/install/output overrides cleared
 *   - Production env: PRELAUNCH=true, NODEJS_HELPERS=0, DATABASE_URL, DIRECT_URL, and newly generated
 *     JWT_SECRET / RECEIPT_LINK_SECRET / CRON_SECRET (only if not already set, so existing secrets are kept)
 * then deploys the latest commit of main to production.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const apply = process.argv.includes('--apply');
const projectName = process.argv.find((a) => a.startsWith('--project='))?.split('=')[1] ?? 'restaurant';

function dotenv(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    // Any capitalisation of the name is accepted (e.g. "Vercel_token=").
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1].toUpperCase()] = m[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
  return out;
}
const local = { ...dotenv('.env'), ...dotenv('../.env') };
const get = (k) => process.env[k] || local[k];

const token = get('VERCEL_TOKEN');
if (!token) {
  console.error('VERCEL_TOKEN is missing: create a token at https://vercel.com/account/tokens and add VERCEL_TOKEN=... to restaurant-system/.env');
  process.exit(2);
}
// The account/team from the dashboard URL (vercel.com/<slug>/restaurant). Override with VERCEL_TEAM_ID or VERCEL_TEAM_SLUG.
const teamId = get('VERCEL_TEAM_ID');
const teamSlug = get('VERCEL_TEAM_SLUG') ?? 'onyangojohnsteven-9162';
const q = teamId ? `?teamId=${encodeURIComponent(teamId)}` : teamSlug ? `?slug=${encodeURIComponent(teamSlug)}` : '';
const qa = (extra) => (q ? `${q}&${extra}` : `?${extra}`);

async function api(method, path, body) {
  const res = await fetch(`https://api.vercel.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} -> HTTP ${res.status}: ${json?.error?.message ?? text.slice(0, 200)}`);
  return json;
}

const secret = () => randomBytes(36).toString('base64').replace(/[+/=]/g, (c) => ({ '+': 'A', '/': 'b', '=': '' })[c]);

async function main() {
  const project = await api('GET', `/v9/projects/${encodeURIComponent(projectName)}${q}`);
  console.log(`Project: ${project.name} (framework: ${project.framework ?? 'other'}, root directory: ${project.rootDirectory ?? '(repository root)'})`);

  const existing = await api('GET', `/v9/projects/${project.id}/env${qa('decrypt=false')}`);
  const has = (key) => existing.envs.some((e) => e.key === key && e.target.includes('production'));

  const db = get('DATABASE_URL');
  const direct = get('DIRECT_URL') || get('DATABASE_URL_UNPOOLED');
  if (!db || !direct) throw new Error('DATABASE_URL and DIRECT_URL must be in restaurant-system/.env');
  if (!/sslmode=require/.test(db) || !/sslmode=require/.test(direct)) throw new Error('The Neon connection strings must include ?sslmode=require');

  const plan = [
    ['PRELAUNCH', 'true', 'plain', true],
    ['NODEJS_HELPERS', '0', 'plain', true],
    ['DATABASE_URL', db, 'encrypted', true],
    ['DIRECT_URL', direct, 'encrypted', true],
    ['JWT_SECRET', secret(), 'encrypted', false],
    ['RECEIPT_LINK_SECRET', secret(), 'encrypted', false],
    ['CRON_SECRET', secret(), 'encrypted', false],
  ];

  console.log('\nSettings: Root Directory = restaurant-system, Framework = Other, overrides cleared');
  for (const [key, , , overwrite] of plan) {
    const action = has(key) ? (overwrite ? 'update' : 'keep existing') : 'add';
    console.log(`  ${key.padEnd(20)} ${action}`);
  }
  if (!apply) {
    console.log('\nDry run only. Run again with --apply to make these changes and deploy.');
    return;
  }

  await api('PATCH', `/v9/projects/${project.id}${q}`, {
    rootDirectory: 'restaurant-system',
    framework: null,
    buildCommand: null,
    installCommand: null,
    outputDirectory: null,
  });
  console.log('\nRoot Directory set to restaurant-system.');

  for (const [key, value, type, overwrite] of plan) {
    if (has(key) && !overwrite) continue;
    await api('POST', `/v10/projects/${project.id}/env${qa('upsert=true')}`, { key, value, type, target: ['production'] });
    console.log(`  ${key} saved`);
  }

  const link = project.link;
  if (link?.type !== 'github') throw new Error('The project is not linked to a GitHub repository; deploy from the Vercel dashboard instead.');
  const deployment = await api('POST', `/v13/deployments${q}`, {
    name: project.name,
    project: project.id,
    target: 'production',
    gitSource: { type: 'github', repoId: link.repoId, ref: link.productionBranch ?? 'main' },
  });
  console.log(`\nDeployment started: https://${deployment.url}`);
  console.log(`Watch it: https://vercel.com/${deployment.ownerId ? '' : ''}dashboard (Deployments tab)`);
  console.log(`Deployment id: ${deployment.id}`);
}

main().catch((error) => {
  console.error(`Vercel setup failed: ${error.message}`);
  process.exit(1);
});
