/**
 * Data-integrity check, on demand (the API also runs it every day at closing time + 15 minutes and includes it
 * in the owner's summary). Read-only.
 *   npm run integrity                      uses the repo-root .env (DATABASE_URL)
 *   npm run integrity -- --days=30         look further back
 *   npm run integrity -- --send            also send the result to OWNER_EMAIL / OWNER_PHONE
 * Exits with code 1 when problems are found (so a scheduler can alert on it).
 */
import { config } from 'dotenv';

config({ path: new URL('../.env', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') });

const days = Number(process.argv.find((a) => a.startsWith('--days='))?.split('=')[1] ?? 7);
const send = process.argv.includes('--send');

const { findIntegrityProblems } = await import('../apps/api/src/modules/pilot/integrity.js');
const { prisma } = await import('../apps/api/src/utils/prisma.js');

try {
  const report = await findIntegrityProblems(new Date(), days);
  console.log(`Checked ${report.ordersChecked} orders since ${report.checkedSince}.`);
  if (!report.problems.length) console.log('No problems found.');
  for (const p of report.problems) console.log(`- [${p.kind}] ${p.order}: ${p.detail}`);
  if (send) {
    const { sendDailySummary } = await import('../apps/api/src/modules/pilot/pilot.service.js');
    const result = await sendDailySummary();
    console.log(`Summary sent: email ${result.email ? 'yes' : 'no'}, SMS ${result.sms ? 'yes' : 'no'}.`);
  }
  process.exitCode = report.problems.length ? 1 : 0;
} finally {
  await prisma.$disconnect();
}
