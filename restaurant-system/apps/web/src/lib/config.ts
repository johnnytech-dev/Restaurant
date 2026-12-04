/**
 * Runtime switches from Vite env (repo-root .env).
 *
 * USE_MOCK_API: when true, auth, menu, cart, orders, payments and the kitchen run against
 *   in-browser mocks built from the same catalog the database is seeded with. ON unless
 *   VITE_USE_MOCK_API=false, so the app works without Postgres. (VITE_MOCK_AUTH=false also works.)
 * MOCK_ALWAYS_OPEN: mock only. Ignore opening hours so orders can be placed at any time.
 * MOCK_AUTO_ADVANCE: mock only. Paid orders move on by themselves (Preparing after 8s, Ready after
 *   20s, Completed after 30s) so the flow can be demoed without anyone on the kitchen screen.
 *   Any kitchen action on an order stops its auto-advance. Set VITE_MOCK_AUTO_ADVANCE=false to turn off.
 */
const env = import.meta.env;
const mockFlag = env.VITE_USE_MOCK_API ?? env.VITE_MOCK_AUTH;

export const USE_MOCK_API = mockFlag !== 'false';
export const MOCK_ALWAYS_OPEN = env.VITE_MOCK_ALWAYS_OPEN === 'true';
export const MOCK_AUTO_ADVANCE = env.VITE_MOCK_AUTO_ADVANCE !== 'false';
/**
 * REALTIME: Socket.IO live updates. VITE_REALTIME=polling turns them off (hosts without WebSockets, e.g. the
 * API as a Vercel function): screens then refresh every POLL_INTERVAL_MS and count as up to date.
 */
export const REALTIME = env.VITE_REALTIME !== 'polling';

/** Fallback refresh while live updates are unavailable. */
export const POLL_INTERVAL_MS = 5000;
/** Safety refresh even while live, so screens can never silently stop updating. */
export const SAFETY_POLL_MS = 30_000;
