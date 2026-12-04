/** Error thrown by auth calls (mock or mapped), carrying the API's error code and details. */
export class AuthServiceError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AuthServiceError';
  }
}
