/**
 * Post-deploy smoke test, run against staging (and production) after every deploy:
 *   API_URL=https://api-staging.studiocafe.com WEB_URL=https://staging.studiocafe.com npx tsx scripts/smoke.ts
 * Read-only apart from one guest cart line, which is removed again. Places no orders, takes no payments.
 * Checks: /health (db up), security headers, the menu, the restaurant info, a guest cart round trip
 * (cookie flags), and the website's SPA fallback and cache headers.
 */
const API = (process.env.API_URL ?? '').replace(/\/+$/, '');
const WEB = (process.env.WEB_URL ?? '').replace(/\/+$/, '');
if (!API || !WEB) {
  console.error('Set API_URL and WEB_URL.');
  process.exit(2);
}

let failures = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}

async function get(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { Accept: 'application/json', Origin: WEB, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { res, text, json: json as Record<string, unknown> | null };
}

async function main() {
  // 1. Health
  const health = await get(`${API}/health`);
  check('API /health is 200 with db up', health.res.status === 200 && health.json?.db === 'up', `${health.res.status} ${health.text.slice(0, 80)}`);

  // 2. API security headers
  const h = health.res.headers;
  check('HSTS', /max-age=\d{7,}/.test(h.get('strict-transport-security') ?? ''));
  check('X-Content-Type-Options: nosniff', h.get('x-content-type-options') === 'nosniff');
  check('Content-Security-Policy', (h.get('content-security-policy') ?? '').includes("default-src 'none'"));
  check('No X-Powered-By', !h.has('x-powered-by'));
  check('Request id', Boolean(h.get('x-request-id')));

  // 3. Restaurant and menu
  const info = await get(`${API}/api/restaurant`);
  check('GET /api/restaurant', info.res.status === 200 && typeof info.json?.name === 'string');
  if (info.json?.prelaunch) check('Pre-launch: online payments are off (pay at counter)', info.json?.onlinePaymentsEnabled === false);
  else check('Payments not in mock mode', info.json?.cardCheckout === 'hosted', String(info.json?.cardCheckout));
  const menu = await get(`${API}/api/menu/items`);
  const items = Array.isArray(menu.json) ? (menu.json as { id: string; isAvailable: boolean; hasOptions: boolean }[]) : ((menu.json?.items as { id: string; isAvailable: boolean; hasOptions: boolean }[]) ?? []);
  check('GET /api/menu/items has dishes', menu.res.status === 200 && items.length > 0, `${items.length} items`);
  check('CORS allows the website', menu.res.headers.get('access-control-allow-origin') === WEB);

  // 4. Guest cart round trip (then removed)
  const dish = items.find((i) => i.isAvailable && !i.hasOptions) ?? items.find((i) => i.isAvailable);
  if (dish) {
    const add = await get(`${API}/api/cart/items`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ menuItemId: dish.id, quantity: 1 }) });
    const cookie = add.res.headers.get('set-cookie') ?? '';
    check('Guest cart: add item', add.res.status === 200 || add.res.status === 201, String(add.res.status));
    check('Guest cookie is HttpOnly, Secure, SameSite', /HttpOnly/i.test(cookie) && /Secure/i.test(cookie) && /SameSite=(Lax|Strict)/i.test(cookie));
    const line = (add.json?.items as { id: string }[] | undefined)?.[0];
    if (line) {
      const del = await get(`${API}/api/cart/items/${line.id}`, { method: 'DELETE', headers: { Cookie: cookie.split(';')[0] } });
      check('Guest cart: remove item', del.res.status === 200 || del.res.status === 204, String(del.res.status));
    }
  } else check('An available dish to put in the cart', false);

  // 5. Cross-site write is refused (CSRF origin check)
  const csrf = await get(`${API}/api/cart/items`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' });
  check('Cross-site POST is refused', csrf.res.status === 403, String(csrf.res.status));

  // 6. Website
  const page = await fetch(`${WEB}/menu`, { signal: AbortSignal.timeout(15_000) });
  const html = await page.text();
  check('Website /menu (SPA fallback) is 200 HTML', page.status === 200 && html.includes('<div id="root">'));
  check('index.html is not cached', /no-cache|no-store|max-age=0/.test(page.headers.get('cache-control') ?? ''));
  check('Website CSP', (page.headers.get('content-security-policy') ?? '').includes("frame-ancestors 'none'"));
  const asset = /\/assets\/[^"']+\.js/.exec(html)?.[0];
  if (asset) {
    const js = await fetch(`${WEB}${asset}`, { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
    check('Hashed assets cached for a year, immutable', /max-age=31536000/.test(js.headers.get('cache-control') ?? '') && /immutable/.test(js.headers.get('cache-control') ?? ''));
  }
  const sw = await fetch(`${WEB}/sw.js`, { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
  check('Service worker is not cached', sw.status === 404 || /no-cache|max-age=0/.test(sw.headers.get('cache-control') ?? ''));

  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll smoke checks passed.');
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error('Smoke test crashed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
