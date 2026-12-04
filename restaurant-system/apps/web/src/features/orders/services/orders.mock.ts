/**
 * In-browser mock of the orders, payments and kitchen API. Same rules and error codes as apps/api:
 * server-side totals and snapshots, one PENDING payment per order, the bag cleared only after payment,
 * the state machine, 15-minute expiry. Stored in localStorage and announced over the mock event bus,
 * so a kitchen tab and a diner tab in the same browser stay in sync.
 *
 * Mock payments (same as the API's MockGateway):
 * - Card: any token is approved except "tok_fail" (the card 4000 0000 0000 0002 produces it). 1.2s delay.
 * - Mobile money: approved 5 seconds after the request; the number 0000000000 is declined.
 *
 * Demo lifecycle (MOCK_AUTO_ADVANCE): paid orders become Preparing 8s, Ready 20s and Completed 30s after
 * confirmation. Any kitchen action on an order stops this for that order.
 */
import {
  assertTransition,
  calculateTotals,
  DEFAULT_PRICING,
  estimateReadyAt,
  formatPublicId,
  InvalidTransitionError,
  KITCHEN_COMPLETED_VISIBLE_MINUTES,
  maskNumber,
  ORDER_NUMBER_START,
  SOCKET_EVENTS,
  splitFees,
  STATUS_TIMESTAMP_FIELD,
  type CreateOrderInput,
  type CreateOrderResult,
  type DeliveryAddress,
  type KitchenBoard,
  type KitchenOrder,
  type OrderListItem,
  type OrderStatus,
  type OrderTimelineEntry,
  type OrderView,
  type PaymentStatusResponse,
  type PaymentView,
  type PayRequest,
  type PayResponse,
  type RatingsSummary,
  type RiderOrder,
  type ReorderResult,
  RATINGS_MIN_COUNT,
  type StaffRequest,
} from '@studio-cafe/shared';
import { getSession } from '@/features/auth/hooks/useAuth';
import { mockCartApi } from '@/features/cart/services/cartService.mock';
import { findCatalogItem, setMockAvailability } from '@/features/menu/services/menuService';
import { restaurantApi } from '@/features/restaurant/restaurantService';
import { ApiError } from '@/lib/apiClient';
import { MOCK_AUTO_ADVANCE } from '@/lib/config';
import { publishMockEvent } from '@/lib/socket';

/** Open "call for staff" requests (staff_requests rows with resolved_at null), in memory only. */
const staffRequests: StaffRequest[] = [];

export const MOCK_ORDERS_STORAGE_KEY = 'studio-cafe.mockOrders';
export const MOCK_ADDRESSES_STORAGE_KEY = 'studio-cafe.mockAddresses';
export const MOCK_MOBILE_APPROVAL_MS = 5000;
export const MOCK_CHARGE_DELAY_MS = import.meta.env.MODE === 'test' ? 0 : 1200;
const PAYMENT_TIMEOUT_MS = 15 * 60_000;
const AUTO_STEPS: [OrderStatus, number][] = [
  ['PREPARING', 8_000],
  ['READY', 20_000],
  ['COMPLETED', 30_000],
];
const LATENCY_MS = import.meta.env.MODE === 'test' ? 20 : 250;

interface MockOrderItem {
  id: string;
  menuItemId: string;
  name: string;
  optionName: string | null;
  notes: string;
  quantity: number;
  unitPriceCents: number;
  prepTimeMin: number;
  stationLabel: string | null;
}

interface MockOrder {
  id: string;
  publicId: string;
  idempotencyKey: string;
  status: OrderStatus;
  fulfillmentType: OrderView['fulfillmentType'];
  tableNumber: string | null;
  deliveryAddress: DeliveryAddress | null;
  contactPhone: string;
  subtotalCents: number;
  taxCents: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  items: MockOrderItem[];
  payment: PaymentView;
  /** Raw mobile money number is never stored; only whether this mock request should decline. */
  mobile?: { requestedAt: string; declines: boolean };
  createdAt: string;
  confirmedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  timeline: OrderTimelineEntry[];
  customerRating: number | null;
  ratingComment: string | null;
  autoAdvance: boolean;
}

interface MockDb {
  lastNumber: number;
  orders: MockOrder[];
}

const delay = (ms = LATENCY_MS) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const randomRef = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
const nowIso = () => new Date().toISOString();

function read(): MockDb {
  try {
    const raw = window.localStorage.getItem(MOCK_ORDERS_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as MockDb;
  } catch {
    // start fresh
  }
  return { lastNumber: ORDER_NUMBER_START - 1, orders: [] };
}

function write(db: MockDb) {
  window.localStorage.setItem(MOCK_ORDERS_STORAGE_KEY, JSON.stringify(db));
}

function announce(order: MockOrder, events: string[]) {
  const payload = { orderId: order.id, publicId: order.publicId, status: order.status };
  for (const event of events) publishMockEvent(event, payload);
}

function transition(order: MockOrder, to: OrderStatus, at: Date = new Date()) {
  try {
    assertTransition(order.status, to);
  } catch (error) {
    if (error instanceof InvalidTransitionError) throw new ApiError(409, error.message, 'INVALID_STATUS_TRANSITION');
    throw error;
  }
  const recall = order.status === 'READY' && to === 'PREPARING';
  order.status = to;
  const field = STATUS_TIMESTAMP_FIELD[to as keyof typeof STATUS_TIMESTAMP_FIELD];
  if (field) order[field] = at.toISOString();
  if (recall) order.readyAt = null;
  order.timeline.push({ status: to, at: at.toISOString() });
}

/** Mobile approvals, expiry and the demo lifecycle. Returns the orders that changed. */
function tick(db: MockDb, now = Date.now()): MockOrder[] {
  const changed = new Set<MockOrder>();
  for (const order of db.orders) {
    const p = order.payment;
    if (order.mobile && p.status === 'PENDING' && p.provider === 'MOBILE_MONEY') {
      if (order.mobile.declines) {
        Object.assign(p, { status: 'FAILED', failureReason: 'The payment was declined on your phone.', updatedAt: nowIso() });
        changed.add(order);
      } else if (now - new Date(order.mobile.requestedAt).getTime() >= MOCK_MOBILE_APPROVAL_MS) {
        Object.assign(p, { status: 'PAID', paidAt: new Date(now).toISOString(), updatedAt: nowIso() });
        if (order.status === 'PENDING_PAYMENT') {
          transition(order, 'CONFIRMED', new Date(now));
          mockCartApi.reset();
        } else if (order.status === 'CANCELLED') {
          p.status = 'REFUNDED';
        }
        changed.add(order);
      }
    }
    if (order.status === 'PENDING_PAYMENT' && now - new Date(order.createdAt).getTime() > PAYMENT_TIMEOUT_MS && p.status !== 'PENDING') {
      transition(order, 'CANCELLED', new Date(now));
      Object.assign(p, { status: 'FAILED', failureReason: "This order wasn't paid in time.", updatedAt: nowIso() });
      changed.add(order);
    }
    if (MOCK_AUTO_ADVANCE && order.autoAdvance && order.confirmedAt) {
      const confirmed = new Date(order.confirmedAt).getTime();
      for (const [status, afterMs] of AUTO_STEPS) {
        const due = confirmed + afterMs;
        const next = order.status === 'CONFIRMED' ? 'PREPARING' : order.status === 'PREPARING' ? 'READY' : order.status === 'READY' ? 'COMPLETED' : null;
        if (next === status && now >= due) {
          transition(order, status, new Date(due));
          changed.add(order);
        }
      }
    }
  }
  return [...changed];
}

function load(): MockDb {
  const db = read();
  const changed = tick(db);
  if (changed.length) {
    write(db);
    changed.forEach((o) => announce(o, [SOCKET_EVENTS.ORDER_STATUS, SOCKET_EVENTS.PAYMENT_UPDATED]));
  }
  return db;
}

// Keep timers moving while a tab is open (only when something is in progress).
if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') {
  window.setInterval(() => {
    const db = read();
    if (db.orders.some((o) => !['COMPLETED', 'CANCELLED'].includes(o.status))) load();
  }, 1000);
}

function toView(order: MockOrder): OrderView {
  const prepTimes = order.items.map((i) => i.prepTimeMin);
  const { idempotencyKey: _k, mobile: _m, autoAdvance: _a, items, ...rest } = order;
  return {
    ...rest,
    taxRateBps: DEFAULT_PRICING.taxRateBps,
    items: items.map((i) => ({
      id: i.id,
      menuItemId: i.menuItemId,
      name: i.name,
      optionName: i.optionName,
      notes: i.notes,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      lineTotalCents: i.unitPriceCents * i.quantity,
    })),
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    paymentDueBy: order.status === 'PENDING_PAYMENT' ? new Date(new Date(order.createdAt).getTime() + PAYMENT_TIMEOUT_MS).toISOString() : null,
    prepTimeMaxMin: prepTimes.length ? Math.max(...prepTimes) : 0,
    estimatedReadyAt: estimateReadyAt(order.confirmedAt, prepTimes)?.toISOString() ?? null,
    timeZone: timeZone(),
  };
}

function toKitchen(order: MockOrder): KitchenOrder {
  return {
    id: order.id,
    publicId: order.publicId,
    status: order.status,
    fulfillmentType: order.fulfillmentType,
    tableNumber: order.tableNumber,
    deliveryCity: order.deliveryAddress?.city ?? null,
    itemCount: order.items.reduce((n, i) => n + i.quantity, 0),
    items: order.items.map((i) => ({ id: i.id, name: i.name, optionName: i.optionName, notes: i.notes, quantity: i.quantity, stationLabel: i.stationLabel })),
    confirmedAt: order.confirmedAt,
    preparingAt: order.preparingAt,
    readyAt: order.readyAt,
    completedAt: order.completedAt,
    estimatedReadyAt: estimateReadyAt(order.confirmedAt, order.items.map((i) => i.prepTimeMin))?.toISOString() ?? null,
    payAtCounter: order.payment.status === 'UNPAID_AT_COUNTER',
  };
}

function find(db: MockDb, ref: string): MockOrder {
  const order = db.orders.find((o) => o.id === ref || o.publicId === ref);
  if (!order) throw new ApiError(404, "We couldn't find that order.", 'NOT_FOUND');
  return order;
}

function confirm(order: MockOrder, at = new Date()) {
  transition(order, 'CONFIRMED', at);
  mockCartApi.reset(); // the bag is cleared once payment succeeds
}

export const mockOrdersApi = {
  async create(input: CreateOrderInput): Promise<CreateOrderResult> {
    await delay();
    const db = load();
    const existing = db.orders.find((o) => o.idempotencyKey === input.idempotencyKey);
    if (existing) return { orderId: existing.id, publicId: existing.publicId, totals: toView(existing) };

    if (!getSession() && input.fulfillmentType !== 'DINE_IN') throw new ApiError(401, 'Sign in to order for pickup or delivery.', 'SIGN_IN_REQUIRED');
    const info = await restaurantApi.get();
    if (input.fulfillmentType === 'DINE_IN') {
      const table = Number(input.tableNumber);
      if (!Number.isInteger(table) || table < 1 || table > info.tableCount) {
        throw new ApiError(400, `Enter a table number from 1 to ${info.tableCount}.`, 'INVALID_TABLE');
      }
    }
    if (input.fulfillmentType === 'DELIVERY' && !input.deliveryAddress) throw new ApiError(400, 'Enter a delivery address', 'VALIDATION_ERROR');
    if (!info.status.isOpen) throw new ApiError(409, `We're closed right now (${info.status.label.replace('Closed · ', '')}).`, 'RESTAURANT_CLOSED');
    if (input.fulfillmentType === 'DELIVERY' && !info.deliveryAvailable) {
      throw new ApiError(409, `We deliver until ${info.deliveryUntil}. Choose pickup or dine-in instead.`, 'DELIVERY_UNAVAILABLE');
    }

    const cart = await mockCartApi.get(input.fulfillmentType);
    if (cart.items.length === 0) throw new ApiError(400, 'Your cart is empty.', 'EMPTY_CART');
    const soldOut = cart.items.find((l) => !l.isAvailable);
    if (soldOut) {
      throw new ApiError(409, `${soldOut.name} is sold out right now. Remove it from your cart to continue.`, 'ITEM_UNAVAILABLE', {
        itemId: soldOut.menuItemId,
        name: soldOut.name,
      });
    }

    const totals = calculateTotals(cart.items, input.fulfillmentType, DEFAULT_PRICING);
    const fees = splitFees(totals);
    const createdAt = nowIso();
    db.lastNumber += 1;
    const order: MockOrder = {
      id: crypto.randomUUID(),
      publicId: formatPublicId(db.lastNumber),
      idempotencyKey: input.idempotencyKey,
      status: 'PENDING_PAYMENT',
      fulfillmentType: input.fulfillmentType,
      tableNumber: input.fulfillmentType === 'DINE_IN' ? String(Number(input.tableNumber)).padStart(2, '0') : null,
      deliveryAddress: input.fulfillmentType === 'DELIVERY' ? (input.deliveryAddress ?? null) : null,
      contactPhone: input.contactPhone,
      subtotalCents: totals.subtotalCents,
      taxCents: totals.taxCents,
      serviceFeeCents: fees.serviceFeeCents,
      deliveryFeeCents: fees.deliveryFeeCents,
      totalCents: totals.totalCents,
      items: cart.items.map((line) => ({
        id: crypto.randomUUID(),
        menuItemId: line.menuItemId,
        name: line.name,
        optionName: line.portionOptionName,
        notes: line.notes,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
        prepTimeMin: line.prepTimeMin,
        stationLabel: findCatalogItem(line.menuItemId)?.stationLabel ?? null,
      })),
      payment: {
        id: crypto.randomUUID(),
        provider: null,
        status: 'PENDING',
        amountCents: totals.totalCents,
        transactionRef: null,
        cardBrand: null,
        cardLast4: null,
        mobileProvider: null,
        mobileNumberMasked: null,
        paidAt: null,
        failureReason: null,
        updatedAt: createdAt,
      },
      createdAt,
      confirmedAt: null,
      preparingAt: null,
      readyAt: null,
      completedAt: null,
      cancelledAt: null,
      timeline: [{ status: 'PENDING_PAYMENT', at: createdAt }],
      customerRating: null,
      ratingComment: null,
      autoAdvance: true,
    };
    db.orders.push(order);
    write(db);
    if (input.saveAddress && input.deliveryAddress && getSession()) {
      const saved = mockSavedAddresses().filter((a) => `${a.line1}|${a.city}` !== `${input.deliveryAddress!.line1}|${input.deliveryAddress!.city}`);
      window.localStorage.setItem(MOCK_ADDRESSES_STORAGE_KEY, JSON.stringify([input.deliveryAddress, ...saved].slice(0, 5)));
    }
    return { orderId: order.id, publicId: order.publicId, totals: toView(order) };
  },

  async list(): Promise<OrderListItem[]> {
    await delay();
    return [...load().orders]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.publicId.localeCompare(a.publicId))
      .map((o) => ({
        id: o.id,
        publicId: o.publicId,
        status: o.status,
        fulfillmentType: o.fulfillmentType,
        tableNumber: o.tableNumber,
        itemCount: o.items.reduce((n, i) => n + i.quantity, 0),
        totalCents: o.totalCents,
        createdAt: o.createdAt,
        timeZone: timeZone(),
      }));
  },

  async get(ref: string): Promise<OrderView> {
    await delay();
    return toView(find(load(), ref));
  },

  async cancel(ref: string): Promise<OrderView> {
    await delay();
    const db = load();
    const order = find(db, ref);
    if (order.status !== 'PENDING_PAYMENT' && order.status !== 'CONFIRMED') {
      throw new ApiError(409, 'The kitchen has started this order. Please ask a member of staff.', 'CANCEL_NOT_ALLOWED');
    }
    if (order.payment.status === 'PENDING' && order.payment.provider === 'MOBILE_MONEY') {
      throw new ApiError(409, 'A payment is still waiting for approval on your phone.', 'PAYMENT_IN_PROGRESS');
    }
    transition(order, 'CANCELLED');
    if (order.payment.status === 'PAID') order.payment.status = 'REFUNDED';
    else if (order.payment.status === 'PENDING') Object.assign(order.payment, { status: 'FAILED', failureReason: 'Order cancelled.' });
    write(db);
    announce(order, [SOCKET_EVENTS.ORDER_STATUS]);
    return toView(order);
  },

  async rate(ref: string, rating: number, comment?: string): Promise<OrderView> {
    await delay();
    const db = load();
    const order = find(db, ref);
    if (order.status !== 'COMPLETED') throw new ApiError(409, 'You can rate an order once it has been completed.', 'NOT_COMPLETED');
    if (order.customerRating !== null) throw new ApiError(409, 'You already rated this order.', 'ALREADY_RATED');
    order.customerRating = rating;
    order.ratingComment = comment?.trim() || null;
    write(db);
    return toView(order);
  },

  /** Same rules as POST /orders/:id/reorder: today's prices and options, sold-out or removed dishes skipped. */
  async reorder(ref: string): Promise<ReorderResult> {
    await delay();
    const order = find(load(), ref);
    const result: ReorderResult = { added: 0, skipped: [] };
    for (const line of [...order.items].sort((a, b) => a.name.localeCompare(b.name))) {
      const item = findCatalogItem(line.menuItemId);
      if (!item) {
        result.skipped.push({ name: line.name, reason: 'no longer on the menu' });
        continue;
      }
      if (!item.isAvailable) {
        result.skipped.push({ name: item.name, reason: 'sold out' });
        continue;
      }
      const option = line.optionName ? item.options.find((o) => o.name === line.optionName) : undefined;
      if (line.optionName && !option) {
        result.skipped.push({ name: `${item.name} (${line.optionName})`, reason: 'that option is no longer available' });
        continue;
      }
      try {
        await mockCartApi.add({ menuItemId: item.id, portionOptionId: option?.id, quantity: line.quantity, notes: line.notes }, 'DINE_IN');
        result.added += line.quantity;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'QUANTITY_LIMIT') result.skipped.push({ name: item.name, reason: 'your cart already has the most you can add' });
        else if (error instanceof ApiError && error.code === 'ITEM_UNAVAILABLE') result.skipped.push({ name: item.name, reason: 'sold out' });
        else throw error;
      }
    }
    return result;
  },

  /** Same shape and privacy rules as GET /ratings/summary (mock orders carry no names: everyone is "Guest"). */
  async ratingsSummary(): Promise<RatingsSummary> {
    await delay();
    const rated = load().orders.filter((o) => o.customerRating !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (rated.length < RATINGS_MIN_COUNT) return { average: null, count: rated.length, recent: [] };
    const average = Math.round((rated.reduce((n, o) => n + (o.customerRating ?? 0), 0) / rated.length) * 10) / 10;
    const recent = rated
      .filter((o) => (o.customerRating ?? 0) >= 4)
      .slice(0, 5)
      .map((o) => ({ rating: o.customerRating as number, comment: o.ratingComment ? o.ratingComment.slice(0, 160) : null, firstName: 'Guest', date: o.completedAt ?? o.createdAt }));
    return { average, count: rated.length, recent };
  },

  /** Mock of GET /rider/orders: READY delivery orders. */
  async riderOrders(): Promise<RiderOrder[]> {
    await delay();
    return load()
      .orders.filter((o) => o.status === 'READY' && o.fulfillmentType === 'DELIVERY')
      .sort((a, b) => (a.readyAt ?? '').localeCompare(b.readyAt ?? ''))
      .map((o) => ({
        id: o.id,
        publicId: o.publicId,
        readyAt: o.readyAt,
        contactPhone: o.contactPhone,
        customerName: null,
        address: { line1: o.deliveryAddress?.line1 ?? '', line2: o.deliveryAddress?.line2 || null, city: o.deliveryAddress?.city ?? '', notes: o.deliveryAddress?.notes || null },
        items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, optionName: i.optionName, notes: i.notes || null })),
        totalCents: o.totalCents,
        collectCents: o.payment.status === 'UNPAID_AT_COUNTER' && o.payment.provider === 'CASH_ON_DELIVERY' ? o.totalCents : 0,
      }));
  },

  /** Mock of POST /orders/:id/send-receipt (3 per hour per order). Nothing is really sent. */
  async sendReceipt(ref: string): Promise<{ sms: string | null; email: string | null }> {
    await delay();
    const order = find(load(), ref);
    const key = `studio-cafe.mockReceiptSends.${order.id}`;
    const hourAgo = Date.now() - 60 * 60 * 1000;
    const sends = (JSON.parse(window.localStorage.getItem(key) ?? '[]') as number[]).filter((t) => t > hourAgo);
    if (sends.length >= 3) throw new ApiError(429, 'You can send the receipt 3 times an hour. Try again later.', 'RATE_LIMITED');
    window.localStorage.setItem(key, JSON.stringify([...sends, Date.now()]));
    return { sms: maskNumber(order.contactPhone), email: null };
  },

  async callStaff(ref: string): Promise<void> {
    await delay();
    const order = find(load(), ref);
    if (order.fulfillmentType !== 'DINE_IN' || ['COMPLETED', 'CANCELLED', 'PENDING_PAYMENT'].includes(order.status)) {
      throw new ApiError(409, 'Staff calls are for dine-in orders in progress.', 'NOT_ALLOWED');
    }
    if (staffRequests.some((r) => r.orderId === order.id)) return; // one open request per order
    const request: StaffRequest = { id: randomRef('sr'), orderId: order.id, publicId: order.publicId, tableNumber: order.tableNumber, at: nowIso() };
    staffRequests.push(request);
    publishMockEvent(SOCKET_EVENTS.STAFF_REQUEST, request);
  },

  async setStatus(ref: string, to: OrderStatus): Promise<OrderView> {
    await delay();
    const db = load();
    const order = find(db, ref);
    if (order.status === 'PENDING_PAYMENT') throw new ApiError(404, "We couldn't find that order.", 'NOT_FOUND');
    transition(order, to);
    order.autoAdvance = false; // staff are handling it now
    if (to === 'CANCELLED' && order.payment.status === 'PAID') order.payment.status = 'REFUNDED';
    write(db);
    announce(order, [SOCKET_EVENTS.ORDER_STATUS]);
    return toView(order);
  },

  // ---- Payments ----

  async pay(ref: string, request: PayRequest): Promise<PayResponse> {
    await delay();
    let db = load();
    let order = find(db, ref);
    if (order.status === 'CANCELLED') {
      throw new ApiError(410, "This order was cancelled because it wasn't paid in time. Your cart is still saved.", 'ORDER_EXPIRED');
    }
    if (order.status !== 'PENDING_PAYMENT') throw new ApiError(409, 'This order is already paid.', 'ALREADY_PAID');
    if (order.payment.status === 'PENDING' && order.payment.provider === 'MOBILE_MONEY') {
      throw new ApiError(409, 'A payment is already waiting for approval on your phone.', 'PAYMENT_IN_PROGRESS');
    }
    const at = nowIso();
    const reset = { cardBrand: null, cardLast4: null, mobileProvider: null, mobileNumberMasked: null, failureReason: null, updatedAt: at };

    if (request.provider === 'CARD' && 'card' in request) {
      await delay(MOCK_CHARGE_DELAY_MS);
      db = read();
      order = find(db, ref);
      const declined = request.card.token === 'tok_fail';
      const match = /^tok_([a-z]+)_(\d{4})_/.exec(request.card.token);
      const brands: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover' };
      Object.assign(order.payment, reset, {
        provider: 'CARD',
        status: declined ? 'FAILED' : 'PAID',
        transactionRef: randomRef('ch'),
        cardBrand: !declined && match ? (brands[match[1]] ?? 'Card') : null,
        cardLast4: !declined && match ? match[2] : null,
        paidAt: declined ? null : at,
        failureReason: declined ? 'Your card was declined. Try another card or method.' : null,
      });
      if (!declined) confirm(order);
      write(db);
      announce(order, declined ? [SOCKET_EVENTS.PAYMENT_UPDATED] : [SOCKET_EVENTS.PAYMENT_UPDATED, SOCKET_EVENTS.ORDER_STATUS, SOCKET_EVENTS.ORDER_CONFIRMED]);
      return { status: declined ? 'FAILED' : 'PAID', failureReason: order.payment.failureReason, order: toView(order) };
    }

    if (request.provider === 'MOBILE_MONEY') {
      Object.assign(order.payment, reset, {
        provider: 'MOBILE_MONEY',
        status: 'PENDING',
        transactionRef: randomRef('mm'),
        mobileProvider: request.mobile.provider,
        mobileNumberMasked: maskNumber(request.mobile.phone),
      });
      order.mobile = { requestedAt: at, declines: request.mobile.phone.replace(/\D/g, '').endsWith('0000000000') };
      write(db);
      announce(order, [SOCKET_EVENTS.PAYMENT_UPDATED]);
      return { status: 'PENDING_CUSTOMER_APPROVAL', failureReason: null, order: toView(order) };
    }

    const info = await restaurantApi.get();
    const delivery = order.fulfillmentType === 'DELIVERY';
    if (request.provider === 'PAY_AT_COUNTER' && delivery) {
      throw new ApiError(400, 'Pay at counter is not available for delivery orders.', 'METHOD_NOT_ALLOWED');
    }
    if (request.provider === 'CASH_ON_DELIVERY' && (!delivery || !info.allowCashOnDelivery)) {
      throw new ApiError(400, 'Cash on delivery is not available for this order.', 'METHOD_NOT_ALLOWED');
    }
    Object.assign(order.payment, reset, { provider: request.provider, status: 'UNPAID_AT_COUNTER', transactionRef: null });
    confirm(order);
    write(db);
    announce(order, [SOCKET_EVENTS.PAYMENT_UPDATED, SOCKET_EVENTS.ORDER_STATUS, SOCKET_EVENTS.ORDER_CONFIRMED]);
    return { status: 'UNPAID_AT_COUNTER', failureReason: null, order: toView(order) };
  },

  async paymentStatus(ref: string): Promise<PaymentStatusResponse> {
    await delay();
    const order = find(load(), ref);
    return { orderStatus: order.status, payment: order.payment };
  },

  async cancelPayment(ref: string): Promise<PaymentStatusResponse> {
    await delay();
    const db = load();
    const order = find(db, ref);
    if (order.payment.status === 'PENDING' && order.payment.provider === 'MOBILE_MONEY') {
      Object.assign(order.payment, { status: 'FAILED', failureReason: 'You cancelled the payment request.', updatedAt: nowIso() });
      delete order.mobile;
      write(db);
    }
    return { orderStatus: order.status, payment: order.payment };
  },

  // ---- Kitchen ----

  async kitchenBoard(): Promise<KitchenBoard> {
    await delay();
    const db = load();
    const now = Date.now();
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const byConfirmed = (a: MockOrder, b: MockOrder) => (a.confirmedAt ?? '').localeCompare(b.confirmedAt ?? '');
    const of = (status: OrderStatus) => db.orders.filter((o) => o.status === status).sort(byConfirmed).map(toKitchen);
    const completedToday = db.orders.filter((o) => o.status === 'COMPLETED' && o.completedAt && new Date(o.completedAt) >= midnight && o.confirmedAt);
    const minutes = completedToday.map((o) => (new Date(o.completedAt!).getTime() - new Date(o.confirmedAt!).getTime()) / 60_000);
    return {
      new: of('CONFIRMED'),
      preparing: of('PREPARING'),
      ready: of('READY'),
      completed: db.orders
        .filter((o) => o.status === 'COMPLETED' && o.completedAt && now - new Date(o.completedAt).getTime() < KITCHEN_COMPLETED_VISIBLE_MINUTES * 60_000)
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
        .map(toKitchen),
      stats: {
        completedToday: minutes.length,
        averageTicketMinutes: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null,
      },
      staffRequests: staffRequests.filter((r) => db.orders.some((o) => o.id === r.orderId)),
      serverTime: new Date(now).toISOString(),
    };
  },

  async resolveStaffRequest(id: string): Promise<void> {
    await delay();
    const index = staffRequests.findIndex((r) => r.id === id);
    if (index < 0) throw new ApiError(404, 'That request was already handled.', 'NOT_FOUND');
    staffRequests.splice(index, 1);
  },

  async setAvailability(menuItemId: string, isAvailable: boolean): Promise<void> {
    await delay();
    if (!findCatalogItem(menuItemId)) throw new ApiError(404, "We couldn't find that dish.", 'NOT_FOUND');
    setMockAvailability(menuItemId, isAvailable);
    publishMockEvent(SOCKET_EVENTS.MENU_AVAILABILITY, { menuItemId, isAvailable });
  },
};

export function mockSavedAddresses(): DeliveryAddress[] {
  try {
    return JSON.parse(window.localStorage.getItem(MOCK_ADDRESSES_STORAGE_KEY) ?? '[]') as DeliveryAddress[];
  } catch {
    return [];
  }
}

/** Tests: run timers (mobile approval, expiry, auto-advance) as of `now`. */
export function runMockTimers(now = Date.now()): void {
  const db = read();
  const changed = tick(db, now);
  if (changed.length) {
    write(db);
    changed.forEach((o) => announce(o, [SOCKET_EVENTS.ORDER_STATUS, SOCKET_EVENTS.PAYMENT_UPDATED]));
  }
}
