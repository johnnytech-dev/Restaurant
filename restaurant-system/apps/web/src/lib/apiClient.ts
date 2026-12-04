/**
 * Thin fetch wrapper for the Studio Cafe API. Sends JSON, attaches the session token,
 * and turns error responses ({ error: { message, code } }) into ApiError.
 */
import { getSession } from '@/features/auth/hooks/useAuth';
import { setOnline } from '@/lib/online';

const BASE_URL = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorBody {
  error?: { message?: string; code?: string; details?: Record<string, unknown> };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** A file sent as the raw request body (e.g. an image upload), with its own Content-Type. */
class RawBody {
  constructor(public readonly blob: Blob, public readonly contentType: string) {}
}

/** GETs are retried on network errors and 502/503/504 with exponential backoff (300 ms, 900 ms). */
export const GET_RETRY_DELAYS_MS = import.meta.env.MODE === 'test' ? [0, 0] : [300, 900];
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await attemptRequest<T>(method, path, body);
    } catch (error) {
      const retryable = error instanceof ApiError && (error.code === 'NETWORK_ERROR' || RETRYABLE_STATUS.has(error.status));
      if (method !== 'GET' || !retryable || attempt >= GET_RETRY_DELAYS_MS.length) throw error;
      await wait(GET_RETRY_DELAYS_MS[attempt]);
    }
  }
}

async function attemptRequest<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const raw = body instanceof RawBody ? body : null;
  if (raw) headers['Content-Type'] = raw.contentType;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getSession()?.token;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: raw ? raw.blob : body === undefined ? undefined : JSON.stringify(body),
      credentials: 'include',
    });
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) setOnline(false);
    throw new ApiError(0, 'We could not connect. Check your internet connection and try again.', 'NETWORK_ERROR');
  }

  setOnline(true);
  const data: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);

  if (!response.ok) {
    const error = (data as ErrorBody | undefined)?.error;
    // The account still has a temporary password: send the person to choose a new one.
    if (error?.code === 'PASSWORD_CHANGE_REQUIRED' && typeof window !== 'undefined' && window.location.pathname !== '/change-password') {
      window.location.assign('/change-password');
    }
    throw new ApiError(
      response.status,
      error?.message ?? 'Something went wrong. Please try again.',
      error?.code,
      error?.details,
    );
  }

  return data as T;
}

export const apiClient = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
  /** POSTs a file's bytes as the body. */
  upload: <T>(path: string, file: Blob, contentType: string) => request<T>('POST', path, new RawBody(file, contentType)),
};
