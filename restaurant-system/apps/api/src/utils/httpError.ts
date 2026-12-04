/** An error with an HTTP status code. Thrown by services, rendered by errorHandler. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    /** Extra machine-readable data sent to the client, e.g. { attemptsRemaining: 2 }. */
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
