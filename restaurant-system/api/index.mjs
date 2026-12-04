// Vercel serverless function: the whole API (apps/api, compiled to apps/api/dist by `npm run vercel-build`).
// All /api/*, /health and /metrics requests are rewritten here by vercel.json (see apps/api/src/vercel.ts).
export { default } from '../apps/api/dist/vercel.js';
