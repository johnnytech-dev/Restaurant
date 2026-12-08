// Vercel serverless function: the whole API (apps/api, compiled to apps/api/dist by `npm run vercel-build`).
// All /api/*, /health and /metrics requests are rewritten here by vercel.json (see apps/api/src/vercel.ts).
// If the API can't start (e.g. a missing environment variable), it answers 500 with a generic message; the
// full reason is logged, and shown only to a request with the header "x-debug-token: <CRON_SECRET>".
import { timingSafeEqual } from 'node:crypto';

let loading;
const load = () => (loading ??= import('../apps/api/dist/vercel.js').then((m) => m.default));

function canSeeDetails(req) {
  const expected = process.env.CRON_SECRET;
  const sent = req.headers['x-debug-token'];
  if (!expected || typeof sent !== 'string') return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  let app;
  try {
    app = await load();
  } catch (error) {
    loading = undefined; // try again on the next request
    console.error('API startup failed:', error);
    const details = String(error?.stack ?? error).replace(/postgres(ql)?:\/\/[^\s"']+/g, 'postgresql://<hidden>');
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: { code: 'STARTUP_FAILED', message: canSeeDetails(req) ? details.slice(0, 4000) : 'The API could not start. See the function logs in Vercel.' } }));
    return;
  }
  return app(req, res);
}
