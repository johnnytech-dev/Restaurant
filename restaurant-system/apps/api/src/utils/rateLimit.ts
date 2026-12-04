/**
 * Small in-memory sliding-window rate limiter, keyed by e.g. IP address.
 * Fine for a single API instance; use Redis or the database if you run several.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, number[]>();
  return {
    /** Records a hit; returns how many seconds to wait, or 0 when allowed. */
    hit(key: string, now: number = Date.now()): number {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return Math.ceil((recent[0] + windowMs - now) / 1000);
      }
      recent.push(now);
      hits.set(key, recent);
      return 0;
    },
    reset: () => hits.clear(),
  };
}
