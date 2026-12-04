/**
 * npm run db:verify — checks the Neon database against the Studio Cafe schema and exercises the
 * real API service code against it.
 *
 * Part 1 (read-only): connection, the 15 tables, 6 enums (exact values), functions, triggers,
 *   indexes, check constraints, extensions, the order number sequence.
 * Part 2 (rolled back): runs settings, menu, cart, order, payment, status, webhook, staff request,
 *   rating and expiry flows, and admin menu management (categories, dishes, options, sold out, archive,
 *   deletes, overview, reports), through the actual services inside ONE transaction, then rolls it back.
 *   No rows are left behind. (Sequences are not transactional: each run uses up a few order numbers.)
 */
import { randomUUID } from 'node:crypto';
import { calculateTotals, formatMoney, ugxToCents, type OrderStatus } from '@studio-cafe/shared';
import { Prisma } from '@prisma/client';
import { baseClient, withTransactionScope } from '../src/utils/prisma.js';

const results: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: string) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? `  (${detail})` : ''}`);
};

const TABLES = [
  'restaurant_settings', 'users', 'user_addresses', 'otp_codes', 'menu_categories', 'menu_items', 'menu_item_options',
  'carts', 'cart_items', 'orders', 'order_items', 'payments', 'payment_webhook_events', 'order_status_events', 'staff_requests',
];
const ENUMS: Record<string, string[]> = {
  user_role: ['CUSTOMER', 'KITCHEN', 'RIDER', 'ADMIN'],
  fulfillment_type: ['DINE_IN', 'PICKUP', 'DELIVERY'],
  order_status: ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'],
  payment_provider: ['CARD', 'MOBILE_MONEY', 'PAY_AT_COUNTER', 'CASH_ON_DELIVERY'],
  payment_status: ['PENDING', 'PAID', 'FAILED', 'UNPAID_AT_COUNTER', 'REFUNDED'],
  mobile_provider: ['MPESA', 'MTN', 'AIRTEL'],
};
const FUNCTIONS = ['set_updated_at', 'orders_status_guard', 'orders_log_status', 'order_items_immutable'];
const TRIGGERS = [
  'trg_settings_updated', 'trg_users_updated', 'trg_items_updated', 'trg_carts_updated', 'trg_orders_updated',
  'trg_payments_updated', 'trg_orders_status_guard', 'trg_orders_log_insert', 'trg_orders_log_update', 'trg_order_items_no_update',
];
const INDEXES = [
  'uq_user_addresses_one_default', 'uq_option_one_default_per_group', 'uq_cart_items_line', 'uq_payments_one_settled_per_order',
  'ix_otp_phone_created', 'ix_user_addresses_user', 'ix_menu_items_category', 'ix_menu_options_item', 'ix_cart_items_cart',
  'ix_cart_items_menu_item', 'ix_orders_user_created', 'ix_orders_guest', 'ix_orders_kitchen_active', 'ix_orders_unpaid_expiry',
  'ix_order_items_order', 'ix_order_items_menu_item', 'ix_payments_order', 'ix_status_events_order', 'ix_staff_requests_open',
];
const CHECKS = [
  'ck_settings_single_row', 'ck_users_phone_e164', 'ck_users_has_contact', 'ck_users_staff_login', 'ck_otp_expiry_after_create',
  'ck_cart_single_owner', 'ck_orders_owner', 'ck_orders_dine_in_table', 'ck_orders_delivery_addr', 'ck_orders_fee_by_type',
  'ck_orders_total_math', 'ck_orders_rating_done', 'ck_payments_card_fields', 'ck_payments_mobile_fields', 'ck_payments_paid_has_time',
];

class Rollback extends Error {}

async function expectDbError(tx: Prisma.TransactionClient, name: string, pattern: RegExp, run: () => Promise<unknown>) {
  // A failed statement aborts a Postgres transaction, so negative tests run inside a savepoint.
  await tx.$executeRawUnsafe('SAVEPOINT verify_check');
  try {
    await run();
    check(name, false, 'the database accepted it');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    check(name, pattern.test(message), pattern.test(message) ? undefined : message.split('\n').slice(-1)[0]);
  } finally {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT verify_check');
  }
}

async function readOnlyChecks() {
  console.log('\n— Part 1: schema (read-only) —');
  const [info] = await baseClient.$queryRaw<{ db: string; pg: string }[]>`select current_database() as db, split_part(version(), ' ', 2) as pg`;
  check('Connected to Neon', true, `database ${info.db}, PostgreSQL ${info.pg}`);

  const tables = (await baseClient.$queryRaw<{ t: string }[]>`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`).map((r) => r.t);
  const missingTables = TABLES.filter((t) => !tables.includes(t));
  check(`All ${TABLES.length} tables exist`, missingTables.length === 0, missingTables.length ? `missing: ${missingTables.join(', ')}` : undefined);

  const enums = await baseClient.$queryRaw<{ name: string; labels: string[] }[]>`
    select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder) as labels
    from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' group by t.typname`;
  for (const [name, labels] of Object.entries(ENUMS)) {
    const found = enums.find((e) => e.name === name)?.labels ?? [];
    check(`Enum ${name}`, JSON.stringify(found) === JSON.stringify(labels), found.join(', '));
  }

  const fns = (await baseClient.$queryRaw<{ n: string }[]>`select p.proname as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'`).map((r) => r.n);
  check('Functions', FUNCTIONS.every((f) => fns.includes(f)), FUNCTIONS.filter((f) => !fns.includes(f)).join(', ') || FUNCTIONS.join(', '));

  const trgs = (await baseClient.$queryRaw<{ n: string }[]>`select tgname as n from pg_trigger where not tgisinternal`).map((r) => r.n);
  const missingTrg = TRIGGERS.filter((t) => !trgs.includes(t));
  check(`Triggers (${TRIGGERS.length})`, missingTrg.length === 0, missingTrg.length ? `missing: ${missingTrg.join(', ')}` : undefined);

  const idx = (await baseClient.$queryRaw<{ n: string }[]>`select indexname as n from pg_indexes where schemaname = 'public'`).map((r) => r.n);
  const missingIdx = INDEXES.filter((i) => !idx.includes(i));
  check(`Indexes incl. partial/expression (${INDEXES.length})`, missingIdx.length === 0, missingIdx.length ? `missing: ${missingIdx.join(', ')}` : undefined);

  const cks = (await baseClient.$queryRaw<{ n: string }[]>`select conname as n from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace`).map((r) => r.n);
  const missingCk = CHECKS.filter((c) => !cks.includes(c));
  check(`Named check constraints (${CHECKS.length}, ${cks.length} checks in total)`, missingCk.length === 0, missingCk.length ? `missing: ${missingCk.join(', ')}` : undefined);

  const ext = (await baseClient.$queryRaw<{ n: string }[]>`select extname as n from pg_extension`).map((r) => r.n);
  check('Extensions pgcrypto + citext', ['pgcrypto', 'citext'].every((e) => ext.includes(e)));

  const [seq] = await baseClient.$queryRaw<{ ok: boolean }[]>`select to_regclass('public.order_public_id_seq') is not null as ok`;
  check('Sequence order_public_id_seq', seq.ok);

  const counts: Record<string, number> = {};
  for (const t of ['orders', 'carts', 'cart_items', 'payments', 'staff_requests', 'otp_codes', 'payment_webhook_events', 'menu_categories', 'menu_items', 'menu_item_options']) {
    const [{ n }] = await baseClient.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from public."${t}"`);
    counts[t] = n;
  }
  // Fingerprint of every dish's name/price/flags, so the rollback check proves admin edits were undone.
  const [print] = await baseClient.$queryRawUnsafe<{ h: string }[]>(
    "select md5(coalesce(string_agg(id::text || name || price_cents || is_active || is_available, ',' order by id), '')) as h from menu_items",
  );
  return { ...counts, menu_items_fingerprint: print.h.slice(0, 8) };
}

async function serviceChecks() {
  console.log('\n— Part 2: real service code against Neon (one transaction, rolled back) —');
  // Imported here so env validation and the services load after dotenv.
  const settingsSvc = await import('../src/modules/settings/settings.service.js');
  const menu = await import('../src/modules/menu/menu.service.js');
  const cart = await import('../src/modules/cart/cart.service.js');
  const orders = await import('../src/modules/orders/orders.service.js');
  const payments = await import('../src/modules/payments/payments.service.js');
  const kitchen = await import('../src/modules/kitchen/kitchen.service.js');
  const otp = await import('../src/modules/auth/otp.service.js');
  const { signWebhook } = await import('../src/modules/payments/mockGateway.js');
  const adminMenu = await import('../src/modules/admin/menuAdmin.service.js');
  const adminData = await import('../src/modules/admin/adminData.service.js');

  await baseClient
    .$transaction(
      async (tx) => {
        await withTransactionScope(tx, async () => {
          settingsSvc.clearSettingsCache();
          const settings = await settingsSvc.getSettings({ fresh: true });
          check('Read restaurant_settings', settings.taxRateBps >= 0, `${settings.name}, ${settings.timeZone}, ${settings.opensAt}-${settings.closesAt}, tax ${settings.taxRateBps / 100}%, service ${settings.serviceFeeCents}c, delivery ${settings.deliveryFeeCents}c, ${settings.tableCount} tables`);

          // Pick a time when the restaurant is open, in its own time zone, so ordering is allowed.
          const openAt = new Date();
          for (let i = 0; i < 48 && !(await menu.getStatus(openAt)).isOpen; i++) openAt.setTime(openAt.getTime() + 30 * 60_000);

          const categories = await menu.listCategories();
          check('Menu categories', categories.length > 0, categories.map((c) => `${c.name} (${c.itemCount})`).join(', '));
          const items = await menu.listItems();
          const soldOut = items.filter((i) => !i.isAvailable).map((i) => i.name);
          check('Menu items (active, sold-out included)', items.length > 0, `${items.length} items; sold out: ${soldOut.join(', ') || 'none'}`);
          const withOptions = items.find((i) => i.hasOptions)!;
          const detail = await menu.getItem(withOptions.id);
          check('Menu item options', detail.optionGroups.length > 0, `${detail.name}: ${detail.optionGroups.map((g) => `${g.name} [${g.options.map((o) => `${o.name} +${o.priceDeltaCents}c`).join(', ')}]`).join('; ')}`);
          check('station_label never sent to customers', !JSON.stringify(detail).includes('station'));

          // Guest cart
          const guest = { guestToken: `verify_${Date.now()}_guest_token_xyz` };
          const simple = items.find((i) => i.isAvailable && !i.hasOptions)!;
          const extra = detail.optionGroups[0].options.find((o) => o.priceDeltaCents > 0) ?? detail.optionGroups[0].options[0];
          await cart.addItem(guest, { menuItemId: simple.id, quantity: 2, notes: 'no salt' }, 'DINE_IN');
          await cart.addItem(guest, { menuItemId: simple.id, quantity: 1, notes: '  no   salt ' }, 'DINE_IN'); // same line
          const view = (await cart.addItem(guest, { menuItemId: detail.id, portionOptionId: extra.id, quantity: 1 }, 'DINE_IN')).cart;
          const expected = calculateTotals(view.items.map((l) => ({ unitPriceCents: l.unitPriceCents, quantity: l.quantity })), 'DINE_IN', settingsSvc.pricingOf(settings));
          check('Cart create + retrieve (guest)', view.items.length === 2 && view.items[0].quantity === 3, `${view.items.map((l) => `${l.quantity}x ${l.name}${l.portionOptionName ? ` (${l.portionOptionName})` : ''} @${l.unitPriceCents}c`).join(', ')}`);
          check('Cart prices from DB (dish + option delta)', view.items[1].unitPriceCents === detail.priceCents + extra.priceDeltaCents);
          check('Cart totals = calculateTotals with settings', JSON.stringify(view.totals) === JSON.stringify(expected), `total ${view.totals.totalCents}c`);
          const soldOutItem = items.find((i) => !i.isAvailable);
          if (soldOutItem) {
            const rejected = await cart.addItem(guest, { menuItemId: soldOutItem.id, quantity: 1 }, 'DINE_IN').then(() => null, (e) => e.code);
            check('Sold-out dish rejected (ITEM_UNAVAILABLE)', rejected === 'ITEM_UNAVAILABLE');
          }

          // Order
          const input = { fulfillmentType: 'DINE_IN' as const, tableNumber: '4', contactPhone: '+256700000001', idempotencyKey: `verify-${Date.now()}` };
          const created = await orders.createOrder(guest, input, openAt);
          const order = await tx.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { items: true, events: true } });
          check('Order created with public_id from sequence', /^[A-Z]{2}-\d+$/.test(order.publicId), order.publicId);
          check('Order totals satisfy ck_orders_total_math', order.totalCents === order.subtotalCents + order.taxCents + order.serviceFeeCents + order.deliveryFeeCents && order.totalCents === view.totals.totalCents, `${order.subtotalCents}+${order.taxCents}+${order.serviceFeeCents}+${order.deliveryFeeCents}=${order.totalCents}`);
          check('order_items snapshot with generated line_total_cents', order.items.length === 2 && order.items.every((i) => i.lineTotalCents === i.unitPriceCents * i.quantity), order.items.map((i) => `${i.quantity}x ${i.itemName} = ${i.lineTotalCents}c`).join(', '));
          check('Status event written by trigger on insert', order.events.length === 1 && order.events[0].toStatus === 'PENDING_PAYMENT');
          check('payment_expires_at set', !!order.paymentExpiresAt, `${settings.paymentTimeoutMinutes} min`);
          check('Bag kept until payment', (await cart.getCart(guest, 'DINE_IN')).items.length === 2);
          const again = await orders.createOrder(guest, input, openAt);
          check('Idempotent retry returns the same order', again.orderId === created.orderId && !again.created);

          // Payment
          const viewer = { guestToken: guest.guestToken };
          const paid = await payments.payOrder(viewer, created.orderId, { provider: 'CARD', card: { token: 'tok_visa_4242_verify' } });
          const confirmed = await tx.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { payments: true } });
          check('Card payment row created (PAID, brand/last4 only)', paid.status === 'PAID' && confirmed.payments[0].status === 'PAID' && confirmed.payments[0].cardLast4 === '4242');
          check('Order CONFIRMED, confirmed_at stamped by trigger', confirmed.status === 'CONFIRMED' && !!confirmed.confirmedAt);
          check('Bag cleared after payment', (await cart.getCart(guest, 'DINE_IN')).items.length === 0);
          const declined = await payments.payOrder(viewer, created.orderId, { provider: 'CARD', card: { token: 'tok_visa_4242_x' } }).then(() => null, (e) => e.code);
          check('Second payment refused (ALREADY_PAID)', declined === 'ALREADY_PAID');

          // Status transitions (staff)
          const staff = await tx.user.findFirst({ where: { role: { in: ['KITCHEN', 'ADMIN'] } } });
          const actor = { id: staff!.id, role: staff!.role };
          const walk: OrderStatus[] = ['PREPARING', 'READY', 'PREPARING', 'READY', 'COMPLETED'];
          for (const to of walk) await orders.updateOrderStatusByStaff(actor, created.orderId, to);
          const done = await tx.order.findUniqueOrThrow({ where: { id: created.orderId }, include: { events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } });
          check('Transitions incl. recall, stamped by trigger', done.status === 'COMPLETED' && !!done.preparingAt && !!done.readyAt && !!done.completedAt);
          check('order_status_events: full history with actor', done.events.map((e) => e.toStatus).join('>') === ['PENDING_PAYMENT', 'CONFIRMED', ...walk].join('>') && done.events.slice(2).every((e) => e.actorUserId === staff!.id), done.events.map((e) => e.toStatus).join(' > '));
          const invalid = await orders.updateOrderStatusByStaff(actor, created.orderId, 'PREPARING').then(() => null, (e) => e.code);
          check('Invalid transition refused by the app', invalid === 'INVALID_STATUS_TRANSITION');
          await expectDbError(tx, 'Invalid transition refused by the DB trigger', /Invalid order status transition/, () => tx.$executeRaw`update orders set status = 'PREPARING' where id = ${created.orderId}::uuid`);
          await expectDbError(tx, 'order_items are immutable (trigger)', /immutable/, () => tx.$executeRaw`update order_items set quantity = 9 where order_id = ${created.orderId}::uuid`);
          await expectDbError(tx, 'ck_orders_total_math rejects a wrong total', /ck_orders_total_math/, () =>
            tx.$executeRaw`insert into orders (guest_token, fulfillment_type, table_number, contact_phone, subtotal_cents, tax_cents, service_fee_cents, total_cents) values ('x', 'DINE_IN', 1, '+256700000001', 100, 8, 300, 1)`,
          );
          // Postgres reports this partial unique index as 23505 "Key (order_id)=(…) already exists".
          await expectDbError(tx, 'uq_payments_one_settled_per_order rejects a 2nd settled payment', /uq_payments_one_settled_per_order|23505|already exists/, () =>
            tx.$executeRaw`insert into payments (order_id, provider, status, amount_cents, paid_at) values (${created.orderId}::uuid, 'CARD', 'PAID', 1, now())`,
          );

          // Rating
          const rated = await orders.rateOrder(viewer, created.orderId, { rating: 5, comment: 'verify' });
          check('Rating saved on completed order', rated.customerRating === 5);

          // Mobile money + webhook idempotency + staff request
          await cart.addItem(guest, { menuItemId: simple.id, quantity: 1 }, 'DINE_IN');
          const second = await orders.createOrder(guest, { ...input, idempotencyKey: `${input.idempotencyKey}-2` }, openAt);
          const pending = await payments.payOrder(viewer, second.orderId, { provider: 'MOBILE_MONEY', mobile: { provider: 'MTN', phone: '+256772345521' } });
          const mm = await tx.payment.findFirstOrThrow({ where: { orderId: second.orderId } });
          check('Mobile money payment PENDING, number masked', pending.status === 'PENDING_CUSTOMER_APPROVAL' && mm.mobileNumberMasked === '•••• 5521');
          const body = Buffer.from(JSON.stringify({ eventId: `evt_${second.orderId}`, transactionRef: mm.transactionRef, status: 'PAID' }));
          const bad = await payments.handleWebhook(body, 'f'.repeat(64)).then(() => null, (e) => e.code);
          check('Webhook with a bad signature rejected', bad === 'INVALID_SIGNATURE');
          const first = await payments.handleWebhook(body, signWebhook(body));
          const repeat = await payments.handleWebhook(body, signWebhook(body));
          const logged = await tx.paymentWebhookEvent.findMany({ where: { eventId: `evt_${second.orderId}` } });
          const secondOrder = await tx.order.findUniqueOrThrow({ where: { id: second.orderId }, include: { events: true } });
          check('Webhook processed once, redelivery ignored', !first.duplicate && repeat.duplicate && logged.length === 1 && !!logged[0].processedAt);
          check('Webhook confirmed the order exactly once', secondOrder.status === 'CONFIRMED' && secondOrder.events.filter((e) => e.toStatus === 'CONFIRMED').length === 1);
          await orders.callStaff(viewer, second.orderId);
          await orders.callStaff(viewer, second.orderId); // same open request, no duplicate
          const board = await kitchen.getKitchenBoard();
          check('Call for staff stored in staff_requests', board.staffRequests.filter((r) => r.orderId === second.orderId).length === 1);
          check('Kitchen board shows the confirmed order', board.new.some((o) => o.id === second.orderId));

          // Expiry of an unpaid order
          await cart.addItem(guest, { menuItemId: simple.id, quantity: 1 }, 'DINE_IN');
          const third = await orders.createOrder(guest, { ...input, idempotencyKey: `${input.idempotencyKey}-3` }, openAt);
          const expired = await orders.expireUnpaidOrders(new Date(Date.now() + (settings.paymentTimeoutMinutes + 1) * 60_000 + (openAt.getTime() - Date.now())));
          check('Unpaid order auto-cancelled after the timeout', expired.includes(third.publicId));

          // OTP: hash only
          await otp.sendOtp('+256700000009');
          const code = await tx.otpCode.findFirstOrThrow({ where: { phone: '+256700000009' } });
          check('OTP stored as a hash only', /^[0-9a-f]{64}$/.test(code.codeHash));
          const wrong = await otp.verifyOtp('+256700000009', '000000').then(() => 'ok', (e) => e.code);
          check('Wrong OTP rejected', wrong === 'OTP_INVALID' || wrong === 'OTP_LOCKED');

          // ---------------- Admin menu management (ADMIN service code, same rolled-back transaction) ----------------
          const stamp = Date.now().toString(36);
          const appError = async (name: string, code: string, run: () => Promise<unknown>) => {
            // A unique violation would abort the transaction, so app-level negative checks also use a savepoint.
            await tx.$executeRawUnsafe('SAVEPOINT verify_app');
            const got = await run().then(() => 'accepted', (e) => (e as { code?: string }).code ?? String(e));
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT verify_app');
            check(name, got === code, got === code ? undefined : `got ${got}`);
          };
          const cat = await adminMenu.createCategory({ name: `Verify Category ${stamp}`, slug: `verify-${stamp}`, sortOrder: 99, isActive: true });
          check('Admin: create category in menu_categories', cat.slug === `verify-${stamp}` && cat.itemCount === 0);
          await appError('Admin: duplicate category name refused (unique)', 'DUPLICATE_NAME', () => adminMenu.createCategory({ name: cat.name, slug: `verify-${stamp}-2`, sortOrder: 1, isActive: true }));
          await appError('Admin: duplicate category slug refused (unique)', 'DUPLICATE_SLUG', () => adminMenu.createCategory({ name: `${cat.name} 2`, slug: cat.slug, sortOrder: 1, isActive: true }));

          const photo = `/api/uploads/menu/${randomUUID()}.jpg`;
          const dishInput = {
            name: 'Verify Rolex', description: 'verify', categoryId: cat.id, priceCents: ugxToCents(15_000), imageUrl: photo,
            prepTimeMin: 10, isVegan: true, isGlutenFree: false, isAvailable: true, stationLabel: 'Grill', sortOrder: 1,
          };
          const dish = await adminMenu.createItem(dishInput);
          check('Admin: add dish (integer cents, image_url, category_id)', dish.priceCents === 1_500_000 && dish.imageUrl === photo && dish.categoryId === cat.id, `${dish.name} = ${formatMoney(dish.priceCents)}`);
          const seen = (await menu.listItems(cat.slug)).find((i) => i.id === dish.id);
          check('Customer menu shows the new dish', !!seen && seen.categoryName === cat.name && !JSON.stringify(seen).includes('Grill'));
          await appError('Admin: duplicate dish name in a category refused (uq_menu_items_category_name)', 'DUPLICATE_NAME', () => adminMenu.createItem({ ...dishInput, imageUrl: null }));

          const otherCategory = await tx.menuCategory.findFirstOrThrow({ where: { slug: { not: cat.slug } } });
          const moved = await adminMenu.updateItem(dish.id, { name: 'Verify Rolex Deluxe', priceCents: ugxToCents(18_000), categoryId: otherCategory.id });
          check('Admin: edit dish in place (same id, new price/category)', moved.id === dish.id && moved.priceCents === 1_800_000 && moved.categoryId === otherCategory.id);
          await adminMenu.updateItem(dish.id, { categoryId: cat.id });

          // Price change: new orders use it, existing receipts keep theirs.
          const receiptBefore = await tx.orderItem.findFirstOrThrow({ where: { orderId: created.orderId, menuItemId: simple.id } });
          await adminMenu.updateItem(simple.id, { priceCents: simple.priceCents + ugxToCents(1_000) });
          const receiptAfter = await tx.orderItem.findFirstOrThrow({ where: { id: receiptBefore.id } });
          const repriced = (await cart.addItem({ guestToken: `${guest.guestToken}_b` }, { menuItemId: simple.id, quantity: 1 }, 'DINE_IN')).cart.items[0];
          check(
            'Price change: receipt keeps old price, new bag uses new one',
            receiptAfter.unitPriceCents === receiptBefore.unitPriceCents && repriced.unitPriceCents === simple.priceCents + 100_000,
            `${formatMoney(receiptBefore.unitPriceCents)} kept, new ${formatMoney(repriced.unitPriceCents)}`,
          );

          // Options and the one-default-per-group rule
          await adminMenu.createOption(dish.id, { groupName: 'Portion size', name: 'Regular', priceDeltaCents: 0, isDefault: false, sortOrder: 0 });
          let withOpts = await adminMenu.createOption(dish.id, { groupName: 'Portion size', name: 'Double', priceDeltaCents: ugxToCents(6_000), isDefault: true, sortOrder: 1 });
          check('Admin: add options; exactly one default per group', withOpts.options.length === 2 && withOpts.options.filter((o) => o.isDefault).map((o) => o.name).join() === 'Double');
          const regular = withOpts.options.find((o) => o.name === 'Regular')!;
          withOpts = await adminMenu.updateOption(dish.id, regular.id, { name: 'Regular (200g)', priceDeltaCents: 0, isDefault: true });
          check('Admin: edit option and move the default', withOpts.options.find((o) => o.isDefault)?.name === 'Regular (200g)');
          await expectDbError(tx, 'DB: second default option refused (uq_option_one_default_per_group)', /uq_option_one_default_per_group|23505|already exists/, () =>
            tx.$executeRaw`update menu_item_options set is_default = true where menu_item_id = ${dish.id}::uuid`,
          );
          const foreign = await tx.menuItemOption.findFirstOrThrow({ where: { menuItemId: { not: dish.id } } });
          await appError('Admin: option of another dish refused', 'NOT_FOUND', () => adminMenu.updateOption(dish.id, foreign.id, { name: 'hijack' }));

          // Sold out, from the admin and from the kitchen
          await adminMenu.updateItem(dish.id, { isAvailable: false });
          check('Sold out: customer menu shows it as unavailable', (await menu.getItem(dish.id)).isAvailable === false);
          await appError('Sold out: backend refuses it in a bag', 'ITEM_UNAVAILABLE', () => cart.addItem({ guestToken: `${guest.guestToken}_c` }, { menuItemId: dish.id, quantity: 1 }, 'DINE_IN'));
          await menu.setAvailability(dish.id, true); // the kitchen's endpoint
          check('Kitchen toggle is what the admin sees', (await adminMenu.getItem(dish.id)).isAvailable === true);

          // Archive / restore
          await adminMenu.updateItem(dish.id, { isActive: false });
          const hidden = await menu.getItem(dish.id).then(() => 'visible', (e) => e.code);
          check('Archive: hidden from the customer menu', hidden === 'NOT_FOUND' && !(await menu.listItems()).some((i) => i.id === dish.id));
          await appError('Archive: backend refuses it in a bag', 'NOT_FOUND', () => cart.addItem({ guestToken: `${guest.guestToken}_d` }, { menuItemId: dish.id, quantity: 1 }, 'DINE_IN'));
          await adminMenu.updateItem(dish.id, { isActive: true });
          check('Restore: back on the customer menu', (await menu.getItem(dish.id)).id === dish.id);

          // Deletes
          await appError('Delete: dish with order history refused (archive instead)', 'IN_ORDER_HISTORY', () => adminMenu.deleteItem(simple.id));
          await appError('Delete: category with dishes refused (deactivate instead)', 'CATEGORY_IN_USE', () => adminMenu.deleteCategory(cat.id));
          await expectDbError(tx, 'DB: menu_items.category_id is ON DELETE RESTRICT', /foreign key|23503|violates/i, () => tx.$executeRaw`delete from menu_categories where id = ${cat.id}::uuid`);
          await adminMenu.deleteItem(dish.id);
          check('Delete: unused dish removed, its options cascade', !(await tx.menuItem.findUnique({ where: { id: dish.id } })) && (await tx.menuItemOption.count({ where: { menuItemId: dish.id } })) === 0);
          await adminMenu.deleteCategory(cat.id);
          check('Delete: empty category removed', !(await tx.menuCategory.findUnique({ where: { id: cat.id } })));

          // Overview and reports come straight from the tables
          const overview = await adminData.getOverview();
          const [direct] = await tx.$queryRaw<{ total: number; active: number; sold: number; cats: number }[]>`
            select (select count(*)::int from menu_items) total, (select count(*)::int from menu_items where is_active) active,
                   (select count(*)::int from menu_items where is_active and not is_available) sold, (select count(*)::int from menu_categories) cats`;
          check(
            'Overview menu numbers match the tables',
            overview.menu.totalItems === direct.total && overview.menu.activeItems === direct.active && overview.menu.soldOutItems === direct.sold && overview.menu.categories === direct.cats,
            JSON.stringify(overview.menu),
          );
          check("Overview counts today's paid orders and revenue", overview.today.orders >= 2 && overview.today.revenueCents >= order.totalCents, `${overview.today.orders} orders, ${formatMoney(overview.today.revenueCents)}`);
          const report = await adminData.getSalesReport(7);
          check('Sales report reads paid payments and order_items', report.days.length === 7 && report.totals.revenueCents >= order.totalCents && report.topItems.length > 0, `${formatMoney(report.totals.revenueCents)}, top: ${report.topItems[0]?.name}`);
          check('Admin settings read fees in UGX cents', (await adminData.getAdminSettings()).serviceFeeCents === settings.serviceFeeCents, formatMoney(settings.serviceFeeCents));
        });
        throw new Rollback(); // undo everything above
      },
      { timeout: 600_000, maxWait: 30_000 },
    )
    .catch((error) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

async function main() {
  const before = await readOnlyChecks();
  try {
    await serviceChecks();
  } catch (error) {
    check('Service checks completed', false, error instanceof Error ? error.message.split('\n').slice(-1)[0] : String(error));
  }
  const after = await readOnlyChecks().catch(() => null);
  if (after) check('Rolled back: no rows left behind', JSON.stringify(after) === JSON.stringify(before), JSON.stringify(after));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => baseClient.$disconnect());
