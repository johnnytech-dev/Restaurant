/** Types for the ADMIN dashboard endpoints (/api/admin/*). All money is integer cents (100 = UGX 1). */
import { BRAND } from './brand.js';
import type { FulfillmentType, MobileProvider, OrderStatus, PaymentMethod, PaymentStatus, Role } from './types.js';

// ---------------------------------------------------------------------------
// Menu management
// ---------------------------------------------------------------------------

export interface AdminMenuOption {
  id: string;
  groupName: string;
  name: string;
  priceDeltaCents: number;
  isDefault: boolean;
  sortOrder: number;
}

export interface AdminMenuItem {
  id: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  name: string;
  description: string;
  priceCents: number;
  imageUrl: string | null;
  prepTimeMin: number;
  isAvailable: boolean;
  /** false = archived (hidden from diners, kept for order history). */
  isActive: boolean;
  isVegan: boolean;
  isGlutenFree: boolean;
  stationLabel: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  optionCount: number;
  /** Allergen codes (see ALLERGENS). */
  allergenCodes: string[];
}

export interface AdminMenuItemDetail extends AdminMenuItem {
  options: AdminMenuOption[];
  /** How many order lines and bag lines point at this dish (permanent delete is blocked when > 0). */
  usage: { orderItems: number; cartItems: number };
}

export const ADMIN_MENU_SORTS = ['name', 'price', 'category', 'createdAt'] as const;
export type AdminMenuSort = (typeof ADMIN_MENU_SORTS)[number];
export const ADMIN_MENU_STATUS_FILTERS = ['all', 'available', 'sold_out', 'archived'] as const;
export type AdminMenuStatusFilter = (typeof ADMIN_MENU_STATUS_FILTERS)[number];

export interface AdminMenuQuery {
  search?: string;
  categoryId?: string;
  status?: AdminMenuStatusFilter;
  sort?: AdminMenuSort;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminMenuItemInput {
  name: string;
  description: string;
  categoryId: string;
  priceCents: number;
  imageUrl: string | null;
  prepTimeMin: number;
  isVegan: boolean;
  isGlutenFree: boolean;
  isAvailable: boolean;
  stationLabel: string | null;
  sortOrder: number;
  /** Allergen codes; omitted = unchanged. */
  allergenCodes?: string[];
}

export interface AdminOptionInput {
  groupName: string;
  name: string;
  priceDeltaCents: number;
  isDefault: boolean;
  sortOrder: number;
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  /** All dishes in the category, including archived ones. */
  itemCount: number;
  /** Dishes diners can see (not archived). */
  activeItemCount: number;
}

export interface AdminCategoryInput {
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
}

export interface UploadedImage {
  url: string;
}

/** Image upload rules, checked in the browser and again on the server (by file signature). */
export const MENU_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type MenuImageType = (typeof MENU_IMAGE_TYPES)[number];
export const MENU_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Lowercase words joined by hyphens, as menu_categories.slug requires. "Hot Drinks!" -> "hot-drinks" */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// ---------------------------------------------------------------------------
// Overview and read-only lists
// ---------------------------------------------------------------------------

export interface AdminOverview {
  menu: { totalItems: number; activeItems: number; soldOutItems: number; archivedItems: number; categories: number };
  today: {
    /** Orders placed today (restaurant time zone), excluding ones that never got paid and expired. */
    orders: number;
    /** Money collected today: payments with status PAID and paid_at today (refunded ones are excluded). */
    revenueCents: number;
    /** Confirmed, preparing or ready right now. */
    inProgress: number;
    /** Waiting for payment right now. */
    awaitingPayment: number;
    completed: number;
    cancelled: number;
  };
  timeZone: string;
  generatedAt: string;
}

export interface AdminOrderRow {
  id: string;
  publicId: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  tableNumber: number | null;
  customerName: string | null;
  contactPhone: string;
  itemCount: number;
  totalCents: number;
  paymentStatus: PaymentStatus | null;
  paymentProvider: PaymentMethod | null;
  createdAt: string;
}

export interface AdminPaymentRow {
  id: string;
  orderPublicId: string;
  provider: PaymentMethod;
  status: PaymentStatus;
  amountCents: number;
  transactionRef: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  mobileProvider: string | null;
  mobileNumberMasked: string | null;
  paidAt: string | null;
  failureReason?: string | null;
  /** Money was taken but must go back (paid twice, paid after cancel, verification mismatch). */
  refundRequired?: boolean;
  refundReason?: string | null;
  refundedAt?: string | null;
  createdAt: string;
}

export interface AdminCustomerRow {
  id: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  orderCount: number;
  createdAt: string;
}

export interface AdminStaffRow {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AdminSettings {
  name: string;
  address: string;
  timezone: string;
  openingTime: string;
  closingTime: string;
  taxRateBps: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  tableCount: number;
  deliveryEnabled: boolean;
  allowCashOnDelivery: boolean;
  paymentTimeoutMinutes: number;
  /** Public contact details and links (null = not shown on the site). */
  contactPhone: string | null;
  whatsappNumber: string | null;
  contactEmail: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  googleMapsUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  openingHoursText: string | null;
  /** Currency and tax presentation (migration 7_uganda_currency). */
  currencyCode: string;
  currencySymbol: string;
  currencyDecimals: number;
  pricesIncludeTax: boolean;
  taxLabel: string;
  defaultPhoneCountryCode: string;
  locale: string;
  enabledMobileProviders: MobileProvider[];
  pilotMode: boolean;
  pilotMaxActiveOrders: number;
  /** Dine-in tables allowed during the pilot; empty = all tables. */
  pilotAllowedTables: number[];
  pilotBannerText: string;
  orderingPaused: boolean;
  orderingPausedReason: string | null;
  orderingPausedUntil: string | null;
  updatedAt: string;
}

export type AdminSettingsInput = Omit<AdminSettings, 'updatedAt'>;

export interface AdminSalesDay {
  /** YYYY-MM-DD in the restaurant's time zone. */
  date: string;
  orders: number;
  revenueCents: number;
}

export interface AdminSalesReport {
  days: AdminSalesDay[];
  totals: { orders: number; revenueCents: number; averageOrderCents: number };
  topItems: { name: string; quantity: number; revenueCents: number }[];
  timeZone: string;
}

// ---------------------------------------------------------------------------
// Part 4: dashboard stats, orders admin, staff, audit, inbox, rider
// ---------------------------------------------------------------------------

export const STAFF_ROLES = ['KITCHEN', 'RIDER', 'ADMIN'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** GET /admin/stats?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive local days in the restaurant's time zone). */
export interface AdminStats {
  from: string;
  to: string;
  timeZone: string;
  /** "hour" when from === to, else "day". */
  bucket: 'hour' | 'day';
  kpis: {
    /** Money from completed orders that are paid. */
    salesCents: number;
    /** Orders confirmed in the range (paid, or accepted to pay at the counter). */
    orders: number;
    averageOrderCents: number;
    byFulfillment: { DINE_IN: number; PICKUP: number; DELIVERY: number };
    /** Still to collect: UNPAID_AT_COUNTER payments on orders that weren't cancelled. */
    unpaidAtCounterCents: number;
    /** Average minutes from confirmed to ready, or null with no ready orders. */
    averagePrepMinutes: number | null;
    averageRating: number | null;
    ratingCount: number;
  };
  /** One point per hour or day, with zeroes filled in. label = "13:00" or "2026-11-24". */
  sales: { label: string; salesCents: number; orders: number }[];
  /** Live: every order not finished, by status (ignores the date range). */
  liveByStatus: Partial<Record<OrderStatus, number>>;
  topDishes: { name: string; quantity: number; revenueCents: number }[];
  paymentMethods: { method: PaymentMethod; count: number; amountCents: number }[];
  generatedAt: string;
}

export interface AdminAttention {
  /** Waiting for payment for more than 10 minutes. */
  pendingPayment: { id: string; publicId: string; minutes: number; totalCents: number }[];
  /** In the kitchen for more than 20 minutes. */
  slowPreparing: { id: string; publicId: string; minutes: number; tableNumber: number | null }[];
  openStaffRequests: { id: string; publicId: string; tableNumber: number | null; minutes: number }[];
  newMessages: number;
}

export interface AdminAuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  userName: string | null;
  createdAt: string;
}

export const ADMIN_ORDER_SORTS = ['createdAt', 'total', 'status'] as const;
export type AdminOrderSort = (typeof ADMIN_ORDER_SORTS)[number];

export interface AdminOrderQuery {
  status?: OrderStatus;
  fulfillment?: FulfillmentType;
  paymentStatus?: PaymentStatus;
  /** YYYY-MM-DD, restaurant time zone, inclusive. */
  from?: string;
  to?: string;
  /** Order number (SC-8001) or phone digits. */
  search?: string;
  sort?: AdminOrderSort;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface AdminOrderDetail {
  id: string;
  publicId: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  tableNumber: number | null;
  deliveryAddress: { line1: string; line2: string | null; city: string; notes: string | null } | null;
  customer: { name: string | null; phone: string; email: string | null; isGuest: boolean };
  items: { id: string; name: string; optionName: string | null; notes: string | null; quantity: number; unitPriceCents: number; lineTotalCents: number }[];
  totals: { subtotalCents: number; taxCents: number; serviceFeeCents: number; deliveryFeeCents: number; totalCents: number };
  payments: AdminPaymentRow[];
  timeline: { from: OrderStatus | null; to: OrderStatus; at: string; actor: string | null }[];
  cancelReason: string | null;
  refundFlaggedAt: string | null;
  refundNote: string | null;
  rating: number | null;
  ratingComment: string | null;
  createdAt: string;
  timeZone: string;
  /** Which admin actions are possible right now. */
  can: { cancel: boolean; markPaid: boolean; flagRefund: boolean };
}

export interface StaffCreateInput {
  fullName: string;
  email: string;
  role: StaffRole;
}

/** The temporary password is returned once and never stored in plain text. */
export interface StaffPasswordResult {
  staff: AdminStaffRow;
  temporaryPassword: string;
}

export interface ContactMessageRow {
  id: string;
  name: string;
  /** Empty for pilot feedback sent without a phone number. */
  phone: string;
  /** contact (Contact page) or pilot_feedback ("Give feedback" link). */
  type?: 'contact' | 'pilot_feedback';
  /** Feedback sent from a receipt. */
  orderPublicId?: string | null;
  message: string;
  createdAt: string;
  handledAt: string | null;
}

/** GET /rider/orders: READY delivery orders. */
export interface RiderOrder {
  id: string;
  publicId: string;
  readyAt: string | null;
  contactPhone: string;
  customerName: string | null;
  address: { line1: string; line2: string | null; city: string; notes: string | null };
  items: { name: string; quantity: number; optionName: string | null; notes: string | null }[];
  totalCents: number;
  /** Cash to collect at the door (cash on delivery not yet paid), else 0. */
  collectCents: number;
}

/** Minimum strength for staff passwords: 10+ characters with a letter and a digit, not an obvious one. */
export function passwordProblem(password: string): string | null {
  if (password.length < 10) return 'Use at least 10 characters.';
  if (password.length > 128) return 'Use at most 128 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Use letters and at least one number.';
  if (/^(.)\1+$/.test(password) || new RegExp(`password|123456|qwerty|${BRAND.compactName}|${BRAND.shortName}`, 'i').test(password)) return 'That password is too easy to guess.';
  return null;
}

/** GET /admin/pilot-health: the dashboard's "Pilot health" card (today, restaurant time zone). */
export interface AdminPilotHealth {
  ordersToday: number;
  /** PAID / all finished online payment attempts today, 0–100; null when there were none. */
  paymentSuccessRate: number | null;
  paymentAttempts: number;
  /** Mean minutes from confirmed to ready, today. */
  averageConfirmToReadyMinutes: number | null;
  /** Confirmed or preparing for more than 15 minutes, now. */
  waitingOver15Minutes: number;
  failedSmsToday: number;
  openFeedback: number;
  pilotMode: boolean;
  orderingPaused: boolean;
  activeOrders: number;
  maxActiveOrders: number;
  generatedAt: string;
}
