// Node module hook for the end-to-end server: every import that resolves to src/utils/prisma.ts is
// redirected to the in-memory fake database (prismaShim.ts), so the real API code runs without
// touching any real database. The shim itself still imports the real module (for its small helpers).
const SHIM = new URL('./prismaShim.ts', import.meta.url).href;

export async function resolve(specifier, context, next) {
  const result = await next(specifier, context);
  const parent = context.parentURL ?? '';
  if (/\/src\/utils\/prisma\.(js|ts)$/.test(result.url) && !parent.includes('/test/e2e/')) {
    return next(SHIM, context);
  }
  return result;
}
