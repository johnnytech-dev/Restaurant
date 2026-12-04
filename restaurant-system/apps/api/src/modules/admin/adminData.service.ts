/**
 * Admin overview, read-only lists (orders, payments, customers, staff), restaurant settings and
 * sales reports. Every number is read from the database at request time; nothing is estimated.
 * Never selects password hashes, OTP hashes or full mobile numbers.
 */
import type {
  AdminCustomerRow,
  AdminOrderRow,
  AdminOverview,
  AdminPaymentRow,
  AdminSalesReport,
  AdminSettings,
  AdminSettingsInput,
  OrderStatus,
  Page,
  PaymentStatus,
} from '@studio-cafe/shared';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../utils/prisma.js';
import { dateKeyInZone, startOfDayInZone } from '../../utils/timeZone.js';
import { clearSettingsCache, getSettings } from '../settings/settings.service.js';
import { audit, changedFields } from './audit.service.js';

const IN_PROGRESS: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY'];

export async function getOverview(now: Date = new Date()): Promise<AdminOverview> {
  const { timeZone } = await getSettings();
  const since = startOfDayInZone(now, timeZone);
  const [totalItems, activeItems, soldOutItems, categories, orders, paid, inProgress, awaitingPayment, completed, cancelled] = await Promise.all([
    prisma.menuItem.count(),
    prisma.menuItem.count({ where: { isActive: true } }),
    prisma.menuItem.count({ where: { isActive: true, isAvailable: false } }),
    prisma.menuCategory.count(),
    // Placed today and actually confirmed (paid, or pay-at-counter / cash accepted).
    prisma.order.count({ where: { createdAt: { gte: since }, confirmedAt: { not: null } } }),
    prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: since } }, select: { amountCents: true } }),
    prisma.order.count({ where: { status: { in: IN_PROGRESS } } }),
    prisma.order.count({ where: { status: 'PENDING_PAYMENT' } }),
    prisma.order.count({ where: { status: 'COMPLETED', completedAt: { gte: since } } }),
    prisma.order.count({ where: { status: 'CANCELLED', cancelledAt: { gte: since }, confirmedAt: { not: null } } }),
  ]);
  return {
    menu: { totalItems, activeItems, soldOutItems, archivedItems: totalItems - activeItems, categories },
    today: { orders, revenueCents: paid.reduce((sum, p) => sum + p.amountCents, 0), inProgress, awaitingPayment, completed, cancelled },
    timeZone,
    generatedAt: now.toISOString(),
  };
}

const paging = (page: number, pageSize: number) => ({ skip: (page - 1) * pageSize, take: pageSize });

export async function listOrders(q: { status?: OrderStatus; search?: string; page: number; pageSize: number }): Promise<Page<AdminOrderRow>> {
  const where: Prisma.OrderWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.search ? { OR: [{ publicId: { contains: q.search, mode: 'insensitive' } }, { contactPhone: { contains: q.search } }] } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...paging(q.page, q.pageSize),
      include: {
        user: { select: { fullName: true } },
        items: { select: { quantity: true } },
        payments: { select: { status: true, provider: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
      },
    }),
  ]);
  return {
    total,
    page: q.page,
    pageSize: q.pageSize,
    rows: rows.map((o) => ({
      id: o.id,
      publicId: o.publicId,
      status: o.status,
      fulfillmentType: o.fulfillmentType,
      tableNumber: o.tableNumber,
      customerName: o.user?.fullName ?? null,
      contactPhone: o.contactPhone,
      itemCount: o.items.reduce((n, i) => n + i.quantity, 0),
      totalCents: o.totalCents,
      paymentStatus: o.payments[0]?.status ?? null,
      paymentProvider: o.payments[0]?.provider ?? null,
      createdAt: o.createdAt.toISOString(),
    })),
  };
}

export async function listPayments(q: { status?: PaymentStatus; page: number; pageSize: number }): Promise<Page<AdminPaymentRow>> {
  const where: Prisma.PaymentWhereInput = q.status ? { status: q.status } : {};
  const [total, rows] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, ...paging(q.page, q.pageSize), include: { order: { select: { publicId: true } } } }),
  ]);
  return {
    total,
    page: q.page,
    pageSize: q.pageSize,
    rows: rows.map((p) => ({
      id: p.id,
      orderPublicId: p.order.publicId,
      provider: p.provider,
      status: p.status,
      amountCents: p.amountCents,
      transactionRef: p.transactionRef,
      cardBrand: p.cardBrand,
      cardLast4: p.cardLast4,
      mobileProvider: p.mobileProvider,
      mobileNumberMasked: p.mobileNumberMasked,
      paidAt: p.paidAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
    })),
  };
}

const userSearch = (search?: string): Prisma.UserWhereInput =>
  search
    ? { OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }, { email: { contains: search, mode: 'insensitive' } }] }
    : {};

export async function listCustomers(q: { search?: string; page: number; pageSize: number }): Promise<Page<AdminCustomerRow>> {
  const where: Prisma.UserWhereInput = { role: 'CUSTOMER', ...userSearch(q.search) };
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...paging(q.page, q.pageSize),
      select: { id: true, fullName: true, phone: true, email: true, isActive: true, createdAt: true, _count: { select: { orders: true } } },
    }),
  ]);
  return {
    total,
    page: q.page,
    pageSize: q.pageSize,
    rows: rows.map((u) => ({ id: u.id, fullName: u.fullName, phone: u.phone, email: u.email, isActive: u.isActive, orderCount: u._count.orders, createdAt: u.createdAt.toISOString() })),
  };
}

export { listStaff } from './staff.service.js';

// ---------------------------------------------------------------------------
// Restaurant settings (restaurant_settings, id = 1)
// ---------------------------------------------------------------------------

const hhmm = (time: Date) => time.toISOString().slice(11, 16);
const toTime = (value: string) => new Date(`1970-01-01T${value}:00Z`);

export async function getAdminSettings(): Promise<AdminSettings> {
  const row = await prisma.restaurantSettings.findUniqueOrThrow({ where: { id: 1 } });
  return {
    name: row.name,
    address: row.address,
    timezone: row.timezone,
    openingTime: hhmm(row.openingTime),
    closingTime: hhmm(row.closingTime),
    taxRateBps: row.taxRateBps,
    serviceFeeCents: row.serviceFeeCents,
    deliveryFeeCents: row.deliveryFeeCents,
    tableCount: row.tableCount,
    deliveryEnabled: row.deliveryEnabled,
    allowCashOnDelivery: row.allowCashOnDelivery,
    paymentTimeoutMinutes: row.paymentTimeoutMinutes,
    contactPhone: row.contactPhone,
    whatsappNumber: row.whatsappNumber,
    contactEmail: row.contactEmail,
    instagramUrl: row.instagramUrl,
    facebookUrl: row.facebookUrl,
    tiktokUrl: row.tiktokUrl,
    googleMapsUrl: row.googleMapsUrl,
    openingHoursText: row.openingHoursText,
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    currencyCode: row.currencyCode,
    currencySymbol: row.currencySymbol,
    currencyDecimals: row.currencyDecimals,
    pricesIncludeTax: row.pricesIncludeTax,
    taxLabel: row.taxLabel,
    defaultPhoneCountryCode: row.defaultPhoneCountryCode,
    locale: row.locale,
    enabledMobileProviders: row.enabledMobileProviders as AdminSettings['enabledMobileProviders'],
    pilotMode: row.pilotMode,
    pilotMaxActiveOrders: row.pilotMaxActiveOrders,
    pilotAllowedTables: row.pilotAllowedTables,
    pilotBannerText: row.pilotBannerText,
    orderingPaused: row.orderingPaused,
    orderingPausedReason: row.orderingPausedReason,
    orderingPausedUntil: row.orderingPausedUntil?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Prices already on orders never change; new orders use the new tax rate and fees. */
export async function updateAdminSettings(input: Partial<AdminSettingsInput>): Promise<AdminSettings> {
  const before = await getAdminSettings();
  const { openingTime, closingTime, orderingPausedUntil, ...rest } = input;
  // Turning the pause off clears its reason and return time.
  const pauseOff = input.orderingPaused === false ? { orderingPausedReason: null, orderingPausedUntil: null } : {};
  await prisma.restaurantSettings.update({
    where: { id: 1 },
    data: {
      ...rest,
      ...(orderingPausedUntil !== undefined ? { orderingPausedUntil: orderingPausedUntil ? new Date(orderingPausedUntil) : null } : {}),
      ...pauseOff,
      ...(openingTime ? { openingTime: toTime(openingTime) } : {}),
      ...(closingTime ? { closingTime: toTime(closingTime) } : {}),
      updatedAt: new Date(),
    },
  });
  clearSettingsCache(); // takes effect on the next request, no redeploy
  const after = await getAdminSettings();
  const { updatedAt: _b, ...b } = before;
  const diff = changedFields(b as Record<string, unknown>, input as Record<string, unknown>);
  if (Object.keys(diff.after).length) await audit({ action: 'settings.update', entity: 'settings', entityId: 1, ...diff });
  return after;
}

// ---------------------------------------------------------------------------
// Sales report: collected money (PAID payments) per local day, and best-selling dishes.
// ---------------------------------------------------------------------------

export async function getSalesReport(days: number, now: Date = new Date()): Promise<AdminSalesReport> {
  const { timeZone } = await getSettings();
  const since = startOfDayInZone(now, timeZone, days - 1);
  const [payments, items] = await Promise.all([
    prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: since } }, select: { amountCents: true, paidAt: true, orderId: true } }),
    prisma.orderItem.findMany({
      where: { order: { confirmedAt: { gte: since }, status: { not: 'CANCELLED' } } },
      select: { itemName: true, quantity: true, lineTotalCents: true },
    }),
  ]);

  const byDay = new Map<string, { orders: Set<string>; revenueCents: number }>();
  for (let i = days - 1; i >= 0; i--) byDay.set(dateKeyInZone(startOfDayInZone(now, timeZone, i), timeZone), { orders: new Set(), revenueCents: 0 });
  for (const p of payments) {
    const day = byDay.get(dateKeyInZone(p.paidAt!, timeZone));
    if (!day) continue;
    day.orders.add(p.orderId);
    day.revenueCents += p.amountCents;
  }
  const rows = [...byDay].map(([date, d]) => ({ date, orders: d.orders.size, revenueCents: d.revenueCents }));
  const totalOrders = rows.reduce((n, d) => n + d.orders, 0);
  const totalRevenue = rows.reduce((n, d) => n + d.revenueCents, 0);

  const top = new Map<string, { quantity: number; revenueCents: number }>();
  for (const item of items) {
    const entry = top.get(item.itemName) ?? { quantity: 0, revenueCents: 0 };
    entry.quantity += item.quantity;
    entry.revenueCents += item.lineTotalCents ?? 0; // generated column, never null in practice
    top.set(item.itemName, entry);
  }

  return {
    days: rows,
    totals: {
      orders: totalOrders,
      revenueCents: totalRevenue,
      // Integer division, rounded down to a whole shilling.
      averageOrderCents: totalOrders ? Math.floor(totalRevenue / totalOrders / 100) * 100 : 0,
    },
    topItems: [...top]
      .map(([name, t]) => ({ name, ...t }))
      .sort((a, b) => b.quantity - a.quantity || b.revenueCents - a.revenueCents)
      .slice(0, 10),
    timeZone,
  };
}
