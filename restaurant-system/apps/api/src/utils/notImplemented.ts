/** Placeholder handler for routes that are scaffolded but not built yet. */
import type { RequestHandler } from 'express';
import { HttpError } from './httpError.js';

export const notImplemented =
  (feature: string): RequestHandler =>
  () => {
    throw new HttpError(501, `${feature} is not implemented yet`, 'NOT_IMPLEMENTED');
  };
