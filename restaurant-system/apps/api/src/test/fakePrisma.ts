/**
 * In-memory stand-in for the Prisma client, shaped like the Neon schema (migrations/0_init), so the
 * service unit tests run without a database. It also imitates the database behaviour the services
 * rely on: order_public_id_seq, the order status guard trigger (rejects illegal transitions, stamps
 * confirmed_at/…), the order_status_events trigger (actor from set_config('app.current_user_id')),
 * immutable order_items, the generated line_total_cents, and the unique indexes, including the
 * expression index uq_cart_items_line and the partial uq_payments_one_settled_per_order and
 * uq_option_one_default_per_group, plus ON DELETE RESTRICT / CASCADE / SET NULL on the menu tables.
 * scripts/verify-db.ts checks the same behaviour against the real database.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from 'node:crypto';
import { ALLERGENS, CATALOG, canTransition, formatPublicId, MENU_CATEGORIES } from '@studio-cafe/shared';

import { BRAND } from '@studio-cafe/shared';
type Row = Record<string, any>;
type TableName =
  | 'restaurantSettings' | 'user' | 'userAddress' | 'otpCode' | 'menuCategory' | 'menuItem' | 'menuItemOption'
  | 'cart' | 'cartItem' | 'order' | 'orderItem' | 'payment' | 'paymentWebhookEvent' | 'orderStatusEvent' | 'staffRequest' | 'contactMessage' | 'allergen' | 'menuItemAllergen' | 'adminAuditLog' | 'smsLog';
const TABLES: TableName[] = [
  'restaurantSettings', 'user', 'userAddress', 'otpCode', 'menuCategory', 'menuItem', 'menuItemOption',
  'cart', 'cartItem', 'order', 'orderItem', 'payment', 'paymentWebhookEvent', 'orderStatusEvent', 'staffRequest', 'contactMessage', 'allergen', 'menuItemAllergen', 'adminAuditLog', 'smsLog',
];

interface Relation {
  kind: 'one' | 'many';
  table: TableName;
  localKey: string;
  foreignKey: string;
}
const one = (table: TableName, localKey: string, foreignKey = 'id'): Relation => ({ kind: 'one', table, localKey, foreignKey });
const many = (table: TableName, foreignKey: string): Relation => ({ kind: 'many', table, localKey: 'id', foreignKey });

const RELATIONS: Partial<Record<TableName, Record<string, Relation>>> = {
  menuCategory: { items: many('menuItem', 'categoryId') },
  menuItem: { category: one('menuCategory', 'categoryId'), options: many('menuItemOption', 'menuItemId'), allergens: many('menuItemAllergen', 'menuItemId') },
  menuItemAllergen: { allergen: one('allergen', 'allergenId') },
  cartItem: { menuItem: one('menuItem', 'menuItemId'), option: one('menuItemOption', 'optionId'), cart: one('cart', 'cartId') },
  order: { items: many('orderItem', 'orderId'), payments: many('payment', 'orderId'), events: many('orderStatusEvent', 'orderId'), user: one('user', 'userId') },
  orderItem: { order: one('order', 'orderId') },
  user: { orders: many('order', 'userId') },
  payment: { order: one('order', 'orderId') },
  staffRequest: { order: one('order', 'orderId') },
  adminAuditLog: { user: one('user', 'userId') },
  orderStatusEvent: { actor: one('user', 'actorUserId') },
};

/** Unique constraints/indexes as functions returning a key (null = not covered, e.g. partial index). */
const UNIQUE: Partial<Record<TableName, { name: string; key: (r: Row) => string | null }[]>> = {
  menuCategory: [
    { name: 'menu_categories_name_key (name)', key: (r) => r.name },
    { name: 'menu_categories_slug_key (slug)', key: (r) => r.slug },
  ],
  menuItem: [{ name: 'uq_menu_items_category_name', key: (r) => `${r.categoryId}|${r.name}` }],
  menuItemOption: [
    { name: 'uq_option_name_per_group', key: (r) => `${r.menuItemId}|${r.groupName}|${r.name}` },
    { name: 'uq_option_one_default_per_group', key: (r) => (r.isDefault ? `${r.menuItemId}|${r.groupName}` : null) },
  ],
  user: [
    { name: 'users_phone_key', key: (r) => r.phone ?? null },
    { name: 'users_email_key', key: (r) => (r.email ? String(r.email).toLowerCase() : null) }, // citext
  ],
  cart: [
    { name: 'carts_user_id_key', key: (r) => r.userId ?? null },
    { name: 'carts_guest_token_key', key: (r) => r.guestToken ?? null },
  ],
  cartItem: [{ name: 'uq_cart_items_line', key: (r) => [r.cartId, r.menuItemId, r.optionId ?? '00000000', r.notes ?? ''].join('|') }],
  order: [
    { name: 'orders_public_id_key', key: (r) => r.publicId },
    { name: 'orders_idempotency_key_key', key: (r) => r.idempotencyKey ?? null },
  ],
  payment: [
    { name: 'payments_transaction_ref_key', key: (r) => r.transactionRef ?? null },
    { name: 'uq_payments_one_settled_per_order', key: (r) => (['PAID', 'UNPAID_AT_COUNTER'].includes(r.status) ? r.orderId : null) },
  ],
  paymentWebhookEvent: [{ name: 'uq_webhook_event', key: (r) => `${r.provider}|${r.eventId}` }],
};

const CASCADE: Partial<Record<TableName, { table: TableName; foreignKey: string }[]>> = {
  cart: [{ table: 'cartItem', foreignKey: 'cartId' }],
  menuItem: [
    { table: 'menuItemOption', foreignKey: 'menuItemId' },
    { table: 'menuItemAllergen', foreignKey: 'menuItemId' },
  ],
  menuItemOption: [{ table: 'cartItem', foreignKey: 'optionId' }], // fk_cart_item_option

  order: [
    { table: 'orderItem', foreignKey: 'orderId' },
    { table: 'orderStatusEvent', foreignKey: 'orderId' },
    { table: 'payment', foreignKey: 'orderId' },
    { table: 'staffRequest', foreignKey: 'orderId' },
  ],
};

/** ON DELETE RESTRICT: deleting the parent fails while children point at it. */
const RESTRICT: Partial<Record<TableName, { table: TableName; foreignKey: string }[]>> = {
  menuCategory: [{ table: 'menuItem', foreignKey: 'categoryId' }],
  menuItem: [{ table: 'cartItem', foreignKey: 'menuItemId' }],
};
/** ON DELETE SET NULL */
const SET_NULL: Partial<Record<TableName, { table: TableName; foreignKey: string }[]>> = {
  menuItem: [{ table: 'orderItem', foreignKey: 'menuItemId' }],
};

const DEFAULTS: Partial<Record<TableName, () => Row>> = {
  menuCategory: () => ({ sortOrder: 0, isActive: true }),
  menuItem: () => ({ description: '', imageUrl: null, isAvailable: true, isActive: true, isVegan: false, isGlutenFree: false, stationLabel: null, sortOrder: 0 }),
  menuItemOption: () => ({ groupName: 'Portion size', priceDeltaCents: 0, isDefault: false, sortOrder: 0 }),
  user: () => ({ fullName: null, phone: null, email: null, passwordHash: null, role: 'CUSTOMER', isActive: true, lastSignInAt: null, failedLoginCount: 0, failedLoginWindowStart: null, lockedUntil: null, mustChangePassword: false }),
  cart: () => ({ userId: null, guestToken: null, tableNumber: null }),
  menuItemAllergen: () => ({}),
  cartItem: () => ({ optionId: null, notes: null }),
  order: () => ({
    userId: null, guestToken: null, idempotencyKey: null, tableNumber: null, deliveryLine1: null, deliveryLine2: null,
    deliveryCity: null, deliveryNotes: null, serviceFeeCents: 0, deliveryFeeCents: 0, status: 'PENDING_PAYMENT',
    paymentExpiresAt: null, confirmedAt: null, preparingAt: null, readyAt: null, completedAt: null, cancelledAt: null,
    customerRating: null, ratingComment: null, ratedAt: null, cancelReason: null, refundFlaggedAt: null, refundNote: null, taxIncluded: false,
  }),
  orderItem: () => ({ menuItemId: null, optionName: null, notes: null, stationLabel: null, prepTimeMin: null }),
  payment: () => ({ status: 'PENDING', transactionRef: null, cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, failureReason: null, paidAt: null, gateway: null, providerTransactionId: null, refundRequired: false, refundReason: null, refundedAt: null }),
  smsLog: () => ({ providerMessageId: null, attempts: 1, error: null }),
  paymentWebhookEvent: () => ({ processedAt: null }),
  orderStatusEvent: () => ({ fromStatus: null, actorUserId: null }),
  staffRequest: () => ({ resolvedAt: null, resolvedBy: null }),
  otpCode: () => ({ attempts: 0, consumedAt: null }),
  contactMessage: () => ({ handledAt: null, type: 'contact', orderPublicId: null, phone: null }),
  adminAuditLog: () => ({ userId: null, entityId: null, before: null, after: null }),
};

const TIMESTAMPED = new Set<TableName>(['adminAuditLog', 'contactMessage', 'user', 'userAddress', 'otpCode', 'menuItem', 'cart', 'cartItem', 'order', 'payment', 'orderStatusEvent', 'staffRequest', 'smsLog']);
const UPDATED_AT = new Set<TableName>(['restaurantSettings', 'user', 'menuItem', 'cart', 'order', 'payment']);
const STAMP: Record<string, string> = { CONFIRMED: 'confirmedAt', PREPARING: 'preparingAt', READY: 'readyAt', COMPLETED: 'completedAt', CANCELLED: 'cancelledAt' };

const isPlainObject = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);
const comparable = (v: unknown) => (v instanceof Date ? v.getTime() : v);

class DbError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

export function createFakePrisma() {
  let db: Record<TableName, Row[]>;
  let seq = 8000;
  let eventId = 0;
  let clock = Date.UTC(2026, 10, 24, 10, 0, 0);
  let actor: string | null = null;
  const tick = () => new Date((clock += 1000));
  /** Stable UUIDs for the catalog slugs, so tests can say ids.item('smoked-wagyu-burger'). */
  const slugToId = new Map<string, string>();
  const idOf = (slug: string) => {
    if (!slugToId.has(slug)) slugToId.set(slug, randomUUID());
    return slugToId.get(slug)!;
  };

  function reset() {
    db = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Record<TableName, Row[]>;
    seq = 8000;
    actor = null;
    db.restaurantSettings.push({
      id: 1, name: BRAND.name, address: '12 Market Street', timezone: 'UTC',
      openingTime: new Date('1970-01-01T11:00:00Z'), closingTime: new Date('1970-01-01T22:00:00Z'),
      taxRateBps: 1800, serviceFeeCents: 3_000, deliveryFeeCents: 5_000, tableCount: 20, deliveryEnabled: true,
      allowCashOnDelivery: false, paymentTimeoutMinutes: 15, updatedAt: tick(),
      contactPhone: null, whatsappNumber: null, contactEmail: null, instagramUrl: null, facebookUrl: null, tiktokUrl: null,
      googleMapsUrl: null, latitude: null, longitude: null, openingHoursText: null,
      currencyCode: 'UGX', currencySymbol: 'UGX', currencyDecimals: 0, pricesIncludeTax: false, taxLabel: 'VAT',
      defaultPhoneCountryCode: '+256', locale: 'en-UG', enabledMobileProviders: ['MTN', 'AIRTEL'],
      pilotMode: false, pilotMaxActiveOrders: 15, pilotAllowedTables: [], pilotBannerText: "We're in early access. Thank you for helping us improve.",
      orderingPaused: false, orderingPausedReason: null, orderingPausedUntil: null,
    });
    MENU_CATEGORIES.forEach((c, i) => db.menuCategory.push({ id: idOf(`category:${c.id}`), name: c.name, slug: c.id, sortOrder: i + 1, isActive: true }));
    ALLERGENS.forEach((a, i) => db.allergen.push({ id: i + 1, code: a.code, name: a.name }));
    for (const { options, category, id, allergens = [], ...item } of CATALOG) {
      for (const code of allergens) db.menuItemAllergen.push({ menuItemId: idOf(id), allergenId: ALLERGENS.findIndex((a) => a.code === code) + 1 });
      db.menuItem.push({ ...item, id: idOf(id), categoryId: idOf(`category:${category}`), isActive: true, createdAt: tick(), updatedAt: tick() });
      for (const o of options) {
        db.menuItemOption.push({ id: idOf(o.id), menuItemId: idOf(id), groupName: o.group, name: o.name, priceDeltaCents: o.priceDeltaCents, isDefault: o.isDefault, sortOrder: o.sortOrder });
      }
    }
  }
  reset();

  function matches(table: TableName, row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, value]) => {
      if (value === undefined) return true;
      if (key === 'OR') return (value as Row[]).some((w) => matches(table, row, w));
      if (key === 'AND') return (value as Row[]).every((w) => matches(table, row, w));
      if (key === 'NOT') return !matches(table, row, value);
      const relation = RELATIONS[table]?.[key];
      if (relation?.kind === 'one' && isPlainObject(value)) {
        const target = db[relation.table].find((r) => r[relation.foreignKey] === row[relation.localKey]);
        return !!target && matches(relation.table, target, value);
      }
      if (isPlainObject(value)) {
        if ('in' in value) return value.in.includes(row[key]);
        if ('contains' in value) {
          const insensitive = value.mode === 'insensitive' || key === 'email'; // citext
          const hay = String(row[key] ?? '');
          return row[key] != null && (insensitive ? hay.toLowerCase().includes(String(value.contains).toLowerCase()) : hay.includes(value.contains));
        }
        if ('not' in value) return comparable(row[key]) !== comparable(value.not);
        if (['gte', 'gt', 'lte', 'lt'].some((k) => k in value)) {
          const v = comparable(row[key]) as number;
          if (v === null || v === undefined) return false;
          return (
            (value.gte === undefined || v >= (comparable(value.gte) as number)) &&
            (value.gt === undefined || v > (comparable(value.gt) as number)) &&
            (value.lte === undefined || v <= (comparable(value.lte) as number)) &&
            (value.lt === undefined || v < (comparable(value.lt) as number))
          );
        }
        if (key.includes('_') && !(key in row)) return matches(table, row, value); // compound unique key
        throw new Error(`fakePrisma: unsupported filter on ${table}.${key}`);
      }
      if (key === 'email' && typeof value === 'string') return String(row.email ?? '').toLowerCase() === value.toLowerCase();
      return comparable(row[key] ?? null) === comparable(value);
    });
  }

  function sortRows(rows: Row[], orderBy?: Row | Row[]): Row[] {
    if (!orderBy) return rows;
    const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).flatMap((o) => Object.entries(o));
    return [...rows].sort((a, b) => {
      for (const [key, dir] of keys) {
        const av = comparable(a[key]) as any;
        const bv = comparable(b[key]) as any;
        if (av === bv) continue;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        return (av < bv ? -1 : 1) * (dir === 'desc' ? -1 : 1);
      }
      return 0;
    });
  }

  function resolveRelation(table: TableName, row: Row, name: string, args: Row | true): any {
    const relation = RELATIONS[table]?.[name];
    if (!relation) throw new Error(`fakePrisma: unknown relation ${table}.${name}`);
    const opts = args === true ? {} : args;
    if (relation.kind === 'one') {
      const target = db[relation.table].find((r) => r[relation.foreignKey] === row[relation.localKey]);
      return target ? project(relation.table, target, opts) : null;
    }
    const children = db[relation.table].filter((r) => r[relation.foreignKey] === row[relation.localKey] && matches(relation.table, r, opts.where));
    return sortRows(children, opts.orderBy).map((r) => project(relation.table, r, opts));
  }

  function project(table: TableName, row: Row, { include, select }: Row = {}): Row {
    const withCount = (out: Row, count: Row) => {
      out._count = Object.fromEntries(Object.entries(count.select).map(([k, v]) => [k, resolveRelation(table, row, k, v as Row).length]));
    };
    if (select) {
      const out: Row = {};
      for (const [key, value] of Object.entries(select)) {
        if (!value) continue;
        if (key === '_count') withCount(out, value as Row);
        else out[key] = RELATIONS[table]?.[key] ? resolveRelation(table, row, key, value as Row | true) : row[key];
      }
      return out;
    }
    const out: Row = { ...row };
    for (const [key, value] of Object.entries(include ?? {})) {
      if (!value) continue;
      if (key === '_count') withCount(out, value as Row);
      else out[key] = resolveRelation(table, row, key, value as Row | true);
    }
    return out;
  }

  function checkUnique(table: TableName, row: Row, ignore?: Row) {
    for (const { name, key } of UNIQUE[table] ?? []) {
      const k = key(row);
      if (k === null) continue;
      if (db[table].some((other) => other !== ignore && key(other) === k)) throw new DbError(`Unique constraint failed: ${name}`, 'P2002');
    }
  }

  function logStatus(order: Row, from: string | null) {
    db.orderStatusEvent.push({ id: BigInt(++eventId), orderId: order.id, fromStatus: from, toStatus: order.status, actorUserId: actor, createdAt: tick() });
  }

  function applyData(table: TableName, row: Row, data: Row): Row {
    if (table === 'orderItem') throw new DbError('order_items rows are immutable');
    const from = row.status;
    const next = { ...row };
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      if (isPlainObject(value) && 'increment' in value) next[key] += value.increment;
      else if (isPlainObject(value) && 'decrement' in value) next[key] -= value.decrement;
      else next[key] = value;
    }
    const statusChanged = table === 'order' && next.status !== row.status;
    if (statusChanged) {
      // trg_orders_status_guard
      if (!canTransition(row.status, next.status)) throw new DbError(`Invalid order status transition: ${row.status} -> ${next.status}`);
      const field = STAMP[next.status];
      if (field) next[field] = next[field] ?? tick();
    }
    if (UPDATED_AT.has(table)) next.updatedAt = tick();
    checkUnique(table, next, row);
    Object.assign(row, next);
    if (statusChanged) logStatus(row, from); // trg_orders_log_update
    return row;
  }

  function insert(table: TableName, data: Row): Row {
    const now = tick();
    const row: Row = {
      id: randomUUID(),
      ...(DEFAULTS[table]?.() ?? {}),
      ...(TIMESTAMPED.has(table) ? { createdAt: now } : {}),
      ...(UPDATED_AT.has(table) ? { updatedAt: now } : {}),
      ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
    };
    for (const [key, value] of Object.entries(row)) {
      if (value && typeof value === 'object' && value.constructor?.name?.includes('Null')) row[key] = null; // Prisma.JsonNull
    }
    if (table === 'order') row.publicId ??= formatPublicId(++seq);
    if (table === 'orderItem') row.lineTotalCents = row.unitPriceCents * row.quantity; // generated column
    if (table === 'cart' && (row.userId === null) === (row.guestToken === null)) throw new DbError('violates ck_cart_single_owner');
    // ck_orders_total_math (migration 7): tax counts only when it was added on top.
    if (table === 'order' && row.totalCents !== row.subtotalCents + (row.taxIncluded ? 0 : row.taxCents) + row.serviceFeeCents + row.deliveryFeeCents) {
      throw new DbError('violates ck_orders_total_math');
    }
    checkUnique(table, row);
    db[table].push(row);
    if (table === 'order') logStatus(row, null); // trg_orders_log_insert
    return row;
  }

  function model(table: TableName) {
    const find = (where?: Row) => db[table].find((r) => matches(table, r, where));
    const update = (row: Row, data: Row) => applyData(table, row, data);
    return {
      findUnique: async ({ where, ...args }: Row) => {
        const row = find(where);
        return row ? project(table, row, args) : null;
      },
      findUniqueOrThrow: async ({ where, ...args }: Row) => {
        const row = find(where);
        if (!row) throw new DbError(`${table} not found`, 'P2025');
        return project(table, row, args);
      },
      findFirst: async ({ where, orderBy, ...args }: Row = {}) => {
        const row = sortRows(db[table].filter((r) => matches(table, r, where)), orderBy)[0];
        return row ? project(table, row, args) : null;
      },
      findFirstOrThrow: async ({ where, orderBy, ...args }: Row = {}) => {
        const row = sortRows(db[table].filter((r) => matches(table, r, where)), orderBy)[0];
        if (!row) throw new DbError(`${table} not found`, 'P2025');
        return project(table, row, args);
      },
      findMany: async ({ where, orderBy, take, skip = 0, ...args }: Row = {}) => {
        const rows = sortRows(db[table].filter((r) => matches(table, r, where)), orderBy);
        return rows.slice(skip, take === undefined ? rows.length : skip + take).map((r) => project(table, r, args));
      },
      count: async ({ where }: Row = {}) => db[table].filter((r) => matches(table, r, where)).length,
      create: async ({ data, ...args }: Row) => project(table, insert(table, data), args),
      createMany: async ({ data, skipDuplicates }: Row) => {
        let count = 0;
        for (const row of data) {
          try {
            insert(table, row);
            count++;
          } catch (error) {
            if (!(skipDuplicates && (error as DbError).code === 'P2002')) throw error;
          }
        }
        return { count };
      },
      update: async ({ where, data, ...args }: Row) => {
        const row = find(where);
        if (!row) throw new DbError(`${table} to update not found`, 'P2025');
        return project(table, update(row, data), args);
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = db[table].filter((r) => matches(table, r, where));
        for (const row of rows) update(row, data);
        return { count: rows.length };
      },
      upsert: async ({ where, create, update: changes, ...args }: Row) => {
        const row = find(where);
        return project(table, row ? update(row, changes) : insert(table, create), args);
      },
      delete: async ({ where }: Row) => {
        const index = db[table].findIndex((r) => matches(table, r, where));
        if (index === -1) throw new DbError(`${table} to delete not found`, 'P2025');
        const target = db[table][index];
        for (const { table: child, foreignKey } of RESTRICT[table] ?? []) {
          if (db[child].some((r) => r[foreignKey] === target.id)) throw new DbError(`Foreign key constraint violated on ${child}.${foreignKey}`, 'P2003');
        }
        const [row] = db[table].splice(index, 1);
        for (const { table: child, foreignKey } of SET_NULL[table] ?? []) for (const r of db[child]) if (r[foreignKey] === row.id) r[foreignKey] = null;
        for (const { table: child, foreignKey } of CASCADE[table] ?? []) db[child] = db[child].filter((r) => r[foreignKey] !== row.id);
        return row;
      },
      deleteMany: async ({ where }: Row = {}) => {
        const before = db[table].length;
        db[table] = db[table].filter((r) => !matches(table, r, where));
        return { count: before - db[table].length };
      },
    };
  }

  const prisma: any = Object.fromEntries(TABLES.map((t) => [t, model(t)]));
  // Interactive transactions run against the same store (no rollback; fine for unit tests).
  prisma.$transaction = async (arg: any) => (typeof arg === 'function' ? arg(prisma) : Promise.all(arg));
  // SELECT set_config('app.current_user_id', $1, true): the actor for the status-log trigger.
  prisma.$executeRaw = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    if (strings.join('?').includes('set_config')) actor = (values[0] as string) || null;
    return 1;
  };

  // SELECT 1 (health check). Tests can simulate an outage with fake.setDbDown(true).
  let dbDown = false;
  prisma.$queryRaw = async () => {
    if (dbDown) throw new Error("Can't reach database server");
    return [{ '?column?': 1 }];
  };

  return {
    prisma,
    reset,
    setDbDown: (down: boolean) => {
      dbDown = down;
    },
    get db() {
      return db;
    },
    /** UUIDs for catalog slugs: ids.item('smoked-wagyu-burger'), ids.option('smoked-wagyu-burger--double'). */
    ids: { item: idOf, option: idOf },
    /** Set the fake database clock (now() in triggers and defaults). */
    setClock: (date: Date) => {
      clock = date.getTime();
    },
  };
}

/** The shared fake used by vi.mock('../../utils/prisma.js') in the service tests. */
export const fake = createFakePrisma();
