#!/usr/bin/env node
/**
 * Load test for STAGING ONLY (see scripts/load/README.md).
 *   LOAD_API_URL=https://api-staging.studiocafe.com LOAD_CONFIRM=staging \
 *   LOAD_KITCHEN_EMAIL=kitchen@... LOAD_KITCHEN_PASSWORD=... node scripts/load/load-test.mjs
 *
 * Simulates CUSTOMERS (default 40) concurrent guests who browse the menu, fill a bag, place a dine-in order and
 * pay (mock card token when the API runs the mock gateway, otherwise "pay at counter": no real provider is
 * charged), while KITCHENS (default 3) kitchen screens listen on Socket.IO.
 * Reports p95/max response times per step, errors, and socket delivery delay (pay request sent -> order on
 * the kitchen screen, so it includes the payment itself). Fails (exit 1) if menu p95 > 500 ms, any request errors, or any order is lost (not on every kitchen
 * screen within 15 s, or missing from the kitchen board).
 *
 * Refuses to run unless: LOAD_CONFIRM=staging, the URL doesn't match LOAD_PRODUCTION_HOSTS / PRODUCTION_API_URL,
 * and the API reports payment test mode (PAYMENT_ENV=sandbox).
 */
import { io } from 'socket.io-client';

const API = (process.env.LOAD_API_URL ?? '').replace(/\/+$/, '');
const CUSTOMERS = Number(process.env.CUSTOMERS ?? 40);
const KITCHENS = Number(process.env.KITCHENS ?? 3);
const MENU_P95_LIMIT_MS = Number(process.env.MENU_P95_LIMIT_MS ?? 500);
const DELIVERY_TIMEOUT_MS = 15_000;
const productionHosts = [
  ...(process.env.LOAD_PRODUCTION_HOSTS ?? 'api.studiocafe.com,studiocafe.com,www.studiocafe.com').split(','),
  ...(process.env.PRODUCTION_API_URL ? [new URL(process.env.PRODUCTION_API_URL).host] : []),
].map((h) => h.trim().toLowerCase()).filter(Boolean);

function refuse(reason) {
  console.error(`Refusing to run the load test: ${reason}`);
  process.exit(2);
}

if (!API) refuse('set LOAD_API_URL to the STAGING API, e.g. https://api-staging.studiocafe.com');
if (process.env.LOAD_CONFIRM !== 'staging') refuse('set LOAD_CONFIRM=staging to confirm this is the staging environment');
const host = new URL(API).host.toLowerCase();
if (productionHosts.includes(host)) refuse(`${host} is a production host`);
if (!process.env.LOAD_KITCHEN_EMAIL || !process.env.LOAD_KITCHEN_PASSWORD) refuse('set LOAD_KITCHEN_EMAIL and LOAD_KITCHEN_PASSWORD (a KITCHEN staff account on staging)');

const timings = {};
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(step, path, { method = 'GET', body, cookie, token } = {}) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    errors.push(`${step}: ${error.name}`);
    throw error;
  }
  (timings[step] ??= []).push(performance.now() - started);
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    errors.push(`${step}: HTTP ${res.status} ${json?.error?.code ?? ''}`);
    throw Object.assign(new Error(`${step} ${res.status}`), { status: res.status, code: json?.error?.code });
  }
  return { json, setCookie: res.headers.get('set-cookie') };
}

const pct = (list, p) => {
  if (!list?.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

async function main() {
  // Safety: the API must say it runs payments in test mode.
  const { json: info } = await call('restaurant', '/api/restaurant');
  if (!info.paymentTestMode) refuse('the API is not in payment test mode (PAYMENT_ENV must be sandbox on staging)');
  if (!info.status?.isOpen) refuse('the restaurant is closed on staging; set opening hours that include now');
  if (info.orderingPaused) refuse('ordering is paused on staging');
  if (info.pilotMode) console.warn('Note: pilot mode is on; the active-order cap may turn customers away (reported as PILOT_BUSY).');
  const payWithCard = info.cardCheckout === 'token';

  // Kitchen screens
  const { json: session } = await call('kitchen login', '/api/auth/login', { method: 'POST', body: { email: process.env.LOAD_KITCHEN_EMAIL, password: process.env.LOAD_KITCHEN_PASSWORD } });
  const received = Array.from({ length: KITCHENS }, () => new Map()); // publicId -> time received
  const sockets = await Promise.all(
    received.map(
      (seen) =>
        new Promise((resolve, reject) => {
          const socket = io(API, { path: '/socket.io', auth: { token: session.token }, transports: ['websocket'], reconnection: true });
          socket.on('order:confirmed', (e) => seen.set(e.publicId, performance.now()));
          socket.once('connect', () => resolve(socket));
          socket.once('connect_error', reject);
        }),
    ),
  );
  console.log(`${KITCHENS} kitchen screens connected. Starting ${CUSTOMERS} customers…`);

  const { json: tableInfo } = await call('restaurant', '/api/restaurant');
  const tables = tableInfo.tableCount ?? 20;
  const placed = []; // { publicId, confirmedAt }
  let busy = 0;

  async function customer(n) {
    await sleep(Math.random() * 3000); // arrive over a few seconds
    const { json: menu } = await call('menu', '/api/menu/items');
    const items = (Array.isArray(menu) ? menu : menu.items).filter((i) => i.isAvailable && !i.hasOptions);
    await call('menu', '/api/menu/categories');
    const pick = items[n % items.length];
    await call('dish', `/api/menu/items/${pick.id}`);
    const { setCookie } = await call('cart add', '/api/cart/items', { method: 'POST', body: { menuItemId: pick.id, quantity: 1 } });
    const cookie = setCookie?.split(';')[0];
    const second = items[(n + 3) % items.length];
    await call('cart add', '/api/cart/items', { method: 'POST', cookie, body: { menuItemId: second.id, quantity: 1 } });
    await call('cart', '/api/cart?fulfillment=DINE_IN', { cookie });
    let order;
    try {
      ({ json: order } = await call('order', '/api/orders', {
        method: 'POST',
        cookie,
        body: { fulfillmentType: 'DINE_IN', tableNumber: String((n % tables) + 1), contactPhone: '+256772000000', idempotencyKey: `load-${Date.now()}-${n}-${Math.random().toString(36).slice(2)}` },
      }));
    } catch (error) {
      if (error.code === 'PILOT_BUSY') {
        busy++;
        errors.pop();
        return;
      }
      throw error;
    }
    const pay = payWithCard ? { provider: 'CARD', card: { token: `tok_visa_4242_load${n}` } } : { provider: 'PAY_AT_COUNTER' };
    const payStart = performance.now();
    const { json: paid } = await call('pay', `/api/payments/${order.orderId}/pay`, { method: 'POST', cookie, body: pay });
    if (paid.order.status === 'CONFIRMED') placed.push({ publicId: order.publicId, confirmedAt: payStart });
    else errors.push(`pay: order ${order.publicId} not confirmed (${paid.status})`);
    await call('track', `/api/orders/${order.orderId}`, { cookie });
  }

  const started = performance.now();
  await Promise.allSettled(Array.from({ length: CUSTOMERS }, (_, n) => customer(n)));
  const elapsed = (performance.now() - started) / 1000;

  // Wait for every confirmed order to reach every kitchen screen.
  const deadline = performance.now() + DELIVERY_TIMEOUT_MS;
  while (performance.now() < deadline && !received.every((seen) => placed.every((o) => seen.has(o.publicId)))) await sleep(250);
  const delays = [];
  const lost = [];
  for (const o of placed) {
    for (const [i, seen] of received.entries()) {
      if (seen.has(o.publicId)) delays.push(seen.get(o.publicId) - o.confirmedAt);
      else lost.push(`${o.publicId} not received by kitchen screen ${i + 1}`);
    }
  }
  const { json: board } = await call('kitchen board', '/api/kitchen/orders', { token: session.token });
  const onBoard = new Set([...board.new, ...board.preparing, ...board.ready, ...board.completed].map((o) => o.publicId));
  for (const o of placed) if (!onBoard.has(o.publicId)) lost.push(`${o.publicId} missing from the kitchen board`);
  sockets.forEach((s) => s.close());

  // Report
  console.log(`\n${placed.length} orders confirmed in ${elapsed.toFixed(1)} s (${busy} turned away by the pilot cap).`);
  console.log('step            count   p50 ms   p95 ms   max ms');
  for (const [step, list] of Object.entries(timings)) {
    console.log(`${step.padEnd(15)} ${String(list.length).padStart(5)} ${String(Math.round(pct(list, 50))).padStart(8)} ${String(Math.round(pct(list, 95))).padStart(8)} ${String(Math.round(Math.max(...list))).padStart(8)}`);
  }
  console.log(`socket delivery  ${String(delays.length).padStart(5)} ${String(Math.round(pct(delays, 50) ?? 0)).padStart(8)} ${String(Math.round(pct(delays, 95) ?? 0)).padStart(8)} ${String(Math.round(delays.length ? Math.max(...delays) : 0)).padStart(8)}`);
  console.log(`errors: ${errors.length}${errors.length ? `\n  ${[...new Set(errors)].slice(0, 20).join('\n  ')}` : ''}`);
  console.log(`lost orders: ${lost.length}${lost.length ? `\n  ${lost.slice(0, 20).join('\n  ')}` : ''}`);

  const menuP95 = pct(timings.menu, 95);
  const failures = [];
  if (menuP95 > MENU_P95_LIMIT_MS) failures.push(`menu p95 ${Math.round(menuP95)} ms > ${MENU_P95_LIMIT_MS} ms`);
  if (lost.length) failures.push(`${lost.length} lost order deliveries`);
  if (errors.length) failures.push(`${errors.length} request errors`);
  console.log(failures.length ? `\nFAIL: ${failures.join('; ')}` : '\nPASS');
  process.exit(failures.length ? 1 : 0);
}

main().catch((error) => {
  console.error('Load test crashed:', error.message);
  process.exit(1);
});
