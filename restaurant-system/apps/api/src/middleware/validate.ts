/** Validates req.body against a zod schema and replaces it with the parsed value (unknown keys stripped). */
import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

export const validate =
  (schema: ZodTypeAny): RequestHandler =>
  (req, _res, next) => {
    req.body = schema.parse(req.body ?? {}); // ZodError is handled by errorHandler
    next();
  };
