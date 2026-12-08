import type { CurrencyConfig } from './money.js';
/** Order, payment, kitchen and restaurant shapes returned by the API (and the web mocks). Dates are ISO strings. */
import type { MenuStatus } from './menu.js';
import type { CartTotals } from './pricing.js';
import type { FulfillmentType, MobileProvider, OrderStatus, PaymentMethod, PaymentStatus } from './types.js';

export interface DeliveryAddress {
  line1: string;
  /** Apartment, floor or notes for the rider. */
  line2?: string;
  city: string;
  notes?: string;
}

/** An immutable line copied from the menu when the order was placed. */
export interface OrderItemView {
  id: string;
  menuItemId: string | null;
  name: string;
  optionName: string | null;
  notes: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface PaymentView {
  id: string;
  /** null until the diner picks a method. */
  provider: PaymentMethod | null;
  status: PaymentStatus;
  amountCents: number;
  transactionRef: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  mobileProvider: MobileProvider | null;
  mobileNumberMasked: string | null;
  paidAt: string | null;
  failureReason: string | null;
  updatedAt: string;
}

export interface OrderTotalsView {
  itemCount: number;
  subtotalCents: number;
  taxCents: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  /** true when the prices already included tax (taxCents is shown as "included", not added). */
  taxIncluded?: boolean;
}

/** When each status was reached, from the OrderStatusEvent audit trail. */
export interface OrderTimelineEntry {
  status: OrderStatus;
  at: string;
}

export interface OrderView extends OrderTotalsView {
  id: string;
  publicId: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  tableNumber: string | null;
  deliveryAddress: DeliveryAddress | null;
  contactPhone: string;
  items: OrderItemView[];
  payment: PaymentView | null;
  createdAt: string;
  confirmedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  /** Unpaid orders are cancelled automatically at this time. */
  paymentDueBy: string | null;
  /** Longest prep time on the order, for estimates. */
  prepTimeMaxMin: number;
  /** confirmedAt + prepTimeMaxMin. */
  estimatedReadyAt: string | null;
  timeline: OrderTimelineEntry[];
  customerRating: number | null;
  ratingComment: string | null;
  /** The restaurant's IANA time zone, for formatting the dates above. */
  timeZone: string;
  /** Current tax rate, for the "VAT (18%)" label. The tax amount itself is stored on the order. */
  taxRateBps: number;
  /** Tax name for receipts, e.g. "VAT". */
  taxLabel?: string;
  /** Currency of the amounts (minor units). */
  currency?: CurrencyConfig;
}

export interface OrderListItem {
  id: string;
  publicId: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  tableNumber: string | null;
  itemCount: number;
  totalCents: number;
  createdAt: string;
  timeZone: string;
}

export interface CreateOrderInput {
  fulfillmentType: FulfillmentType;
  tableNumber?: string;
  deliveryAddress?: DeliveryAddress;
  /** Add the delivery address to the account's saved addresses. */
  saveAddress?: boolean;
  /** E.164 */
  contactPhone: string;
  /** One per checkout attempt; resending the same key returns the same order. */
  idempotencyKey: string;
}

export interface CreateOrderResult {
  orderId: string;
  publicId: string;
  totals: OrderTotalsView;
}

/** POST /payments/:orderId/pay. Cards arrive only as gateway tokens; raw card data is rejected. */
export type PayRequest =
  /** Token flow (mock gateway): the browser tokenizes the card. */
  | { provider: 'CARD'; card: { token: string } }
  /** Hosted flow (Flutterwave): the API returns a provider checkout URL; the card is typed there, never here. */
  | { provider: 'CARD'; checkout: 'hosted' }
  | { provider: 'MOBILE_MONEY'; mobile: { provider: MobileProvider; phone: string } }
  | { provider: 'PAY_AT_COUNTER' }
  /** Delivery only, when restaurant_settings.allow_cash_on_delivery is on. */
  | { provider: 'CASH_ON_DELIVERY' };

/** REDIRECT: send the diner to redirectUrl (the provider's hosted card checkout). */
export type PayResultStatus = 'PAID' | 'FAILED' | 'PENDING_CUSTOMER_APPROVAL' | 'UNPAID_AT_COUNTER' | 'REDIRECT';

export interface PayResponse {
  status: PayResultStatus;
  failureReason: string | null;
  order: OrderView;
  /** REDIRECT: the provider's checkout page. */
  redirectUrl?: string | null;
  /** PENDING_CUSTOMER_APPROVAL: a provider confirmation page the diner may need to open (Flutterwave Uganda). */
  authorizationUrl?: string | null;
}

/** GET /payments/:orderId/status */
export interface PaymentStatusResponse {
  orderStatus: OrderStatus;
  payment: PaymentView | null;
}

export interface KitchenOrderItem {
  id: string;
  name: string;
  optionName: string | null;
  notes: string;
  quantity: number;
  /** Kitchen-only routing label, e.g. GRILL. Never sent to diners. */
  stationLabel: string | null;
}

export interface KitchenOrder {
  id: string;
  publicId: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  tableNumber: string | null;
  deliveryCity: string | null;
  itemCount: number;
  items: KitchenOrderItem[];
  confirmedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  estimatedReadyAt: string | null;
  /** Pay at counter (or cash on delivery) and not paid yet. */
  payAtCounter: boolean;
}

export interface KitchenBoard {
  new: KitchenOrder[];
  preparing: KitchenOrder[];
  ready: KitchenOrder[];
  /** Completed in the last KITCHEN_COMPLETED_VISIBLE_MINUTES. */
  completed: KitchenOrder[];
  /** Open "Call for staff" requests from dine-in tables, oldest first. */
  staffRequests: StaffRequest[];
  stats: {
    completedToday: number;
    /** Average minutes from confirmed to completed, for orders completed today. */
    averageTicketMinutes: number | null;
  };
  serverTime: string;
}

export const KITCHEN_COMPLETED_VISIBLE_MINUTES = 10;

export interface RestaurantInfo {
  name: string;
  address: string;
  tableCount: number;
  allowCashOnDelivery: boolean;
  /** Whether delivery orders are accepted right now. */
  deliveryAvailable: boolean;
  deliveryUntil: string;
  deliveryFeeCents: number;
  serviceFeeCents: number;
  taxRateBps: number;
  /** Menu prices already include tax (it is shown as "VAT included", not added). */
  pricesIncludeTax?: boolean;
  /** Tax name on receipts, e.g. "VAT". */
  taxLabel?: string;
  /** Currency: code, symbol, decimals (0 for UGX) and the Intl locale ("en-UG"). */
  currency?: CurrencyConfig;
  /** Default phone country code, e.g. "+256". */
  defaultPhoneCountryCode?: string;
  /** Mobile money networks offered at checkout, e.g. ["MTN", "AIRTEL"]. */
  enabledMobileProviders?: MobileProvider[];
  /** How cards are paid: "token" (mock gateway, card form on our page) or "hosted" (provider checkout page). */
  cardCheckout?: 'token' | 'hosted';
  /** PAYMENT_ENV=sandbox: real provider in test mode (admin shows a TEST MODE ribbon). */
  paymentTestMode?: boolean;
  /** Pre-launch mode (PRELAUNCH=true): online payments and SMS are off; customers pay at the counter. */
  prelaunch?: boolean;
  /** false = card and mobile money are not offered (pre-launch). */
  onlinePaymentsEnabled?: boolean;
  /** Pilot (early access): show pilotBannerText as a small dismissible banner. */
  pilotMode?: boolean;
  pilotBannerText?: string;
  /** Pause ordering (emergencies): new orders are refused; orders already placed continue. */
  orderingPaused?: boolean;
  orderingPausedReason?: string | null;
  /** Expected return, ISO time (display only). */
  orderingPausedUntil?: string | null;
  status: MenuStatus;
  timeZone: string;
  /** Delivery switched on in settings (deliveryAvailable also needs the restaurant to be open). */
  deliveryEnabled?: boolean;
  /** Human-readable hours, e.g. "Mon–Sun 11:00–22:00" (null until set in settings). */
  openingHoursText?: string | null;
  /** Public contact details. Each is null when not configured. */
  contact?: RestaurantContact;
  /** Social profiles. Only links with a URL are shown. */
  social?: RestaurantSocial;
}

export interface RestaurantContact {
  phone: string | null;
  /** WhatsApp number in international format, e.g. "+256700000000". */
  whatsapp: string | null;
  email: string | null;
  mapsUrl: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface RestaurantSocial {
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
}

/** POST /api/contact body. */
export interface ContactMessageInput {
  name: string;
  phone: string;
  message: string;
}

export interface StaffRequest {
  id: string;
  orderId: string;
  publicId: string;
  tableNumber: string | null;
  at: string;
}

/** Socket.IO event names. Rooms: user:{id}, kitchen, order:{id}. */
export const SOCKET_EVENTS = {
  ORDER_CONFIRMED: 'order:confirmed',
  ORDER_STATUS: 'order:status',
  MENU_AVAILABILITY: 'menu:availability',
  /** Dishes, options or categories were added, edited, archived or deleted: refetch the menu. */
  MENU_CHANGED: 'menu:changed',
  PAYMENT_UPDATED: 'payment:updated',
  STAFF_REQUEST: 'staff:request',
  /** Pilot cap reached: a customer was turned away (kitchen alert). */
  KITCHEN_BUSY: 'kitchen:busy',
  SUBSCRIBE_ORDER: 'order:subscribe',
} as const;

export interface OrderStatusEvent {
  orderId: string;
  publicId: string;
  status: OrderStatus;
}

export interface MenuChangedEvent {
  /** The dish that changed, when there is one (null for category changes). */
  menuItemId: string | null;
}

export interface MenuAvailabilityEvent {
  menuItemId: string;
  isAvailable: boolean;
}

/** Splits calculateTotals' single fee into the service/delivery columns stored on an Order. */
export function splitFees(totals: CartTotals): { serviceFeeCents: number; deliveryFeeCents: number } {
  return totals.fulfillmentType === 'DELIVERY'
    ? { serviceFeeCents: 0, deliveryFeeCents: totals.feeCents }
    : { serviceFeeCents: totals.feeCents, deliveryFeeCents: 0 };
}

export const PICKUP_BUFFER_MIN = 5;
export const DELIVERY_TRAVEL_MIN = 25;

/** Minutes until ready (pickup) or delivered, from the longest prep time on the order. */
export function estimateMinutes(prepTimesMin: readonly number[], fulfillmentType: FulfillmentType): number {
  const prep = prepTimesMin.length ? Math.max(...prepTimesMin) : 0;
  return prep + PICKUP_BUFFER_MIN + (fulfillmentType === 'DELIVERY' ? DELIVERY_TRAVEL_MIN : 0);
}

/** confirmedAt plus the longest prep time among the items. */
export function estimateReadyAt(confirmedAt: Date | string | null, prepTimesMin: readonly number[]): Date | null {
  if (!confirmedAt || prepTimesMin.length === 0) return null;
  return new Date(new Date(confirmedAt).getTime() + Math.max(...prepTimesMin) * 60_000);
}

/** Masks a mobile money number for storage and display, keeping only the last 4 digits: "•••• 5521". */
export function maskNumber(phone: string): string {
  return `•••• ${phone.replace(/\D/g, '').slice(-4)}`;
}

/** Kitchen alert when the pilot order cap turns a customer away. */
export interface KitchenBusyEvent {
  activeOrders: number;
  maxActiveOrders: number;
}

/** POST /api/contact/feedback (pilot feedback; phone optional). */
export interface FeedbackRequest {
  message: string;
  phone?: string;
  orderPublicId?: string;
}
