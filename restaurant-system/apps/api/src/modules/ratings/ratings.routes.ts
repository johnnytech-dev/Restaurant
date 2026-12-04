/** GET /ratings/summary (public): average, count and a few recent kind words. */
import { Router } from 'express';
import { getRatingsSummary } from './ratings.service.js';

export const ratingsRoutes = Router();

ratingsRoutes.get('/summary', async (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json(await getRatingsSummary());
});
