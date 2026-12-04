/** Turns thrown errors into one JSON shape: { error: { code, message, details? } }. */
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { captureException } from '../utils/errorTracking.js';
import { HttpError } from '../utils/httpError.js';
import { logger, pathOnly } from '../utils/logger.js';
import { metric } from '../utils/metrics.js';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    const retryAfter = err.details?.retryAfterSec;
    if (typeof retryAfter === 'number') res.setHeader('Retry-After', String(retryAfter));
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }

  if (err instanceof ZodError) {
    const fields = err.flatten().fieldErrors;
    const first = Object.values(fields).flat()[0] ?? err.issues[0]?.message;
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: first ?? 'Invalid request', details: { fields } },
    });
    return;
  }

  // Malformed JSON body from express.json()
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request body must be valid JSON' } });
    return;
  }

  // Upload bigger than the route's limit (express.raw / express.json)
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'FILE_TOO_LARGE', message: 'That file is too large.' } });
    return;
  }

  if (/^Prisma|^PrismaClient/.test(String(err?.name ?? '')) || /P1\d{3}|ECONNREFUSED|Can't reach database/.test(String(err?.code ?? err?.message ?? ''))) metric('db_error', { name: String(err?.name ?? 'Error') });
  logger.error('unhandled error', { requestId: req.id, method: req.method, path: pathOnly(req.originalUrl), error: { name: err?.name, message: String(err?.message ?? err), stack: err?.stack } });
  captureException(err, req);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: env.NODE_ENV === 'production' ? 'Something went wrong' : String(err?.message ?? err),
    },
  });
};
