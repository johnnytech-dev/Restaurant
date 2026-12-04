/**
 * Runs the dashboard SQL against real PostgreSQL with seeded orders, without touching real data:
 * inside one transaction, TEMPORARY tables named orders / payments / order_items shadow the real ones
 * (pg_temp comes first in the search path), and the transaction is always rolled back.
 * No sequence is used (every column is given explicitly), so order numbers are not consumed.
 *
 * Opt-in: npm run test:sql -w @studio-cafe/api  (sets RUN_SQL_TESTS=1 and SQL_TEST_DATABASE_URL from DATABASE_URL)
 */
import { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { getStats } from './stats.service.js';

// The unit-test config points DATABASE_URL at a dummy on purpose, so this test takes its own variable.
const url = process.env.SQL_TEST_DATABASE_URL;
const enabled = process.env.RUN_SQL_TESTS === '1' && Boolean(url);
const TZ = 'Africa/Kampala'; // UTC+3, no DST
const ROLLBACK = new Error('rollback');

describe.runIf(enabled)('dashboard stats SQL (real Postgres, temp tables, rolled back)', () => {
  it('aggregates seeded orders correctly', async () => {
    const prisma = new PrismaClient({ datasources: { db: { url } } });
    let checked = false;
    try {
      await prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe(`CREATE TEMP TABLE orders (LIKE public.orders INCLUDING DEFAULTS) ON COMMIT DROP`);
          await tx.$executeRawUnsafe(`CREATE TEMP TABLE payments (LIKE public.payments INCLUDING DEFAULTS) ON COMMIT DROP`);
          await tx.$executeRawUnsafe(`CREATE TEMP TABLE order_items (LIKE public.order_items INCLUDING DEFAULTS) ON COMMIT DROP`);
          // The real tables must be shadowed, or we stop here (never touch real rows).
          const shadow = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM orders`);
          if (Number(shadow[0].n) !== 0) throw new Error('temp tables are not shadowing the real ones');

          // Day = 2026-11-24 in Kampala = 2026-11-23T21:00Z .. 2026-11-24T21:00Z
          const order = async (n: number, o: { status: string; type: string; total: number; confirmed: string | null; ready?: string; completed?: string; rating?: number; rated?: string }) => {
            const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
            await tx.$executeRawUnsafe(
              `INSERT INTO orders (id, public_id, fulfillment_type, contact_phone, subtotal_cents, tax_cents, service_fee_cents, delivery_fee_cents, total_cents, status, confirmed_at, ready_at, completed_at, customer_rating, rated_at, created_at, updated_at, table_number, tax_included)
               VALUES ($1::uuid, $2, $3::fulfillment_type, '+256700000000', $4, 0, 0, 0, $4, $5::order_status, $6::timestamptz, $7::timestamptz, $8::timestamptz, $9::smallint, $10::timestamptz, coalesce($6::timestamptz, now()), now(), $11, false)`,
              id, `SC-T${n}`, o.type, o.total, o.status, o.confirmed, o.ready ?? null, o.completed ?? null, o.rating ?? null, o.rated ?? null, o.type === 'DINE_IN' ? 4 : null,
            );
            return id;
          };
          const pay = (orderId: string, n: number, provider: string, status: string, amount: number) =>
            tx.$executeRawUnsafe(
              `INSERT INTO payments (id, order_id, provider, status, amount_cents, created_at, updated_at, paid_at)
               VALUES ($1::uuid, $2::uuid, $3::payment_provider, $4::payment_status, $5, now(), now(), CASE WHEN $4 = 'PAID' THEN now() END)`,
              `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`, orderId, provider, status, amount,
            );
          const item = (orderId: string, n: number, name: string, qty: number, unit: number) =>
            tx.$executeRawUnsafe(
              `INSERT INTO order_items (id, order_id, item_name, quantity, unit_price_cents, line_total_cents)
               VALUES ($1::uuid, $2::uuid, $3, $4, $5, $4 * $5)`,
              `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`, orderId, name, qty, unit,
            );

          // 1: completed, card paid, 10:00-10:12 local, rated 5
          const a = await order(1, { status: 'COMPLETED', type: 'DINE_IN', total: 5_000_000, confirmed: '2026-11-24T07:00:00Z', ready: '2026-11-24T07:12:00Z', completed: '2026-11-24T07:30:00Z', rating: 5, rated: '2026-11-24T08:00:00Z' });
          await pay(a, 1, 'CARD', 'PAID', 5_000_000);
          await item(a, 1, 'Smoked Wagyu Burger', 2, 2_200_000);
          await item(a, 2, 'Cold Brew Tonic', 1, 600_000);
          // 2: completed, mobile money paid, 13:00 local, rated 3
          const b = await order(2, { status: 'COMPLETED', type: 'PICKUP', total: 3_000_000, confirmed: '2026-11-24T10:00:00Z', ready: '2026-11-24T10:20:00Z', completed: '2026-11-24T10:40:00Z', rating: 3, rated: '2026-11-24T11:00:00Z' });
          await pay(b, 2, 'MOBILE_MONEY', 'PAID', 3_000_000);
          await item(b, 3, 'Cold Brew Tonic', 5, 600_000);
          // 3: pay at counter, not collected yet, still preparing
          const c = await order(3, { status: 'PREPARING', type: 'DINE_IN', total: 1_400_000, confirmed: '2026-11-24T12:00:00Z' });
          await pay(c, 3, 'PAY_AT_COUNTER', 'UNPAID_AT_COUNTER', 1_400_000);
          await item(c, 4, 'Truffle Ricotta Bruschetta', 1, 1_400_000);
          // 4: cancelled (not counted in dishes or counter money), 5: never paid, 6: other day
          const d = await order(4, { status: 'CANCELLED', type: 'DELIVERY', total: 9_900_000, confirmed: '2026-11-24T09:00:00Z' });
          await pay(d, 4, 'PAY_AT_COUNTER', 'UNPAID_AT_COUNTER', 9_900_000);
          await item(d, 5, 'Dry-Aged Ribeye 300g', 3, 3_300_000);
          await order(5, { status: 'PENDING_PAYMENT', type: 'DELIVERY', total: 700_000, confirmed: null });
          const f = await order(6, { status: 'COMPLETED', type: 'DINE_IN', total: 8_000_000, confirmed: '2026-11-25T07:00:00Z', completed: '2026-11-25T08:00:00Z' });
          await pay(f, 6, 'CARD', 'PAID', 8_000_000);

          const stats = await getStats({ from: '2026-11-24', to: '2026-11-24' }, new Date('2026-11-24T15:00:00Z'), tx, TZ);
          expect(stats.bucket).toBe('hour');
          expect(stats.kpis).toEqual({
            salesCents: 8_000_000, // orders 1 + 2 (completed and paid)
            orders: 4, // confirmed that day: 1, 2, 3, 4
            averageOrderCents: 4_000_000,
            byFulfillment: { DINE_IN: 2, PICKUP: 1, DELIVERY: 1 },
            unpaidAtCounterCents: 1_400_000, // order 3 only (4 was cancelled)
            averagePrepMinutes: 16, // (12 + 20) / 2
            averageRating: 4,
            ratingCount: 2,
          });
          expect(stats.sales.find((s) => s.label === '10:00')).toEqual({ label: '10:00', salesCents: 5_000_000, orders: 1 });
          expect(stats.sales.find((s) => s.label === '13:00')).toEqual({ label: '13:00', salesCents: 3_000_000, orders: 1 });
          expect(stats.sales).toHaveLength(24);
          expect(stats.liveByStatus).toEqual({ PREPARING: 1, PENDING_PAYMENT: 1 });
          expect(stats.topDishes).toEqual([
            { name: 'Cold Brew Tonic', quantity: 6, revenueCents: 3_600_000 },
            { name: 'Smoked Wagyu Burger', quantity: 2, revenueCents: 4_400_000 },
            { name: 'Truffle Ricotta Bruschetta', quantity: 1, revenueCents: 1_400_000 },
          ]);
          expect(stats.paymentMethods).toEqual(
            expect.arrayContaining([
              { method: 'CARD', count: 1, amountCents: 5_000_000 },
              { method: 'MOBILE_MONEY', count: 1, amountCents: 3_000_000 },
              { method: 'PAY_AT_COUNTER', count: 1, amountCents: 1_400_000 },
            ]),
          );

          const twoDays = await getStats({ from: '2026-11-24', to: '2026-11-25' }, new Date('2026-11-26T00:00:00Z'), tx, TZ);
          expect(twoDays.bucket).toBe('day');
          expect(twoDays.sales).toEqual([
            { label: '2026-11-24', salesCents: 8_000_000, orders: 2 },
            { label: '2026-11-25', salesCents: 8_000_000, orders: 1 },
          ]);
          checked = true;
          throw ROLLBACK; // never commit
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      if (error !== ROLLBACK) throw error;
    } finally {
      await prisma.$disconnect();
    }
    expect(checked).toBe(true);
  }, 60_000);
});

describe.skipIf(enabled)('dashboard stats SQL', () => {
  // Needs a real PostgreSQL: runs only through the opt-in test:sql script.
  it.skip('run npm run test:sql -w @studio-cafe/api to check it against PostgreSQL', () => undefined);
});
