/**
 * Everything that tells people about a change: socket events and SMS.
 * Services call these after their database transaction commits. All are fire-and-forget:
 * a failed notification never fails the request that caused it.
 */
import {
  getSmsStatusText,
  SOCKET_EVENTS,
  type FulfillmentType,
  type MenuAvailabilityEvent,
  type MenuChangedEvent,
  type OrderStatus,
  type OrderStatusEvent,
  type StaffRequest,
} from '@studio-cafe/shared';
import { getSettings } from '../settings/settings.service.js';
import { sendSms } from './sms.service.js';
import { smsText } from './smsTemplates.js';
import { getIo } from './socket.js';
import { logger } from '../../utils/logger.js';

interface OrderRef {
  id: string;
  publicId: string;
  userId: string | null;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  contactPhone: string;
}

function toCustomer(order: OrderRef) {
  const io = getIo();
  if (!io) return null;
  const rooms = [`order:${order.id}`];
  if (order.userId) rooms.push(`user:${order.userId}`);
  return io.to(rooms);
}

/** Status changed (any status). Goes to the customer and the kitchen; texts on CONFIRMED and READY. */
export function notifyOrderStatus(order: OrderRef): void {
  const payload: OrderStatusEvent = { orderId: order.id, publicId: order.publicId, status: order.status };
  toCustomer(order)?.emit(SOCKET_EVENTS.ORDER_STATUS, payload);
  const io = getIo();
  if (order.status === 'CONFIRMED') io?.to('kitchen').emit(SOCKET_EVENTS.ORDER_CONFIRMED, payload);
  io?.to('kitchen').emit(SOCKET_EVENTS.ORDER_STATUS, payload);
  if (order.fulfillmentType === 'DELIVERY') io?.to('riders').emit(SOCKET_EVENTS.ORDER_STATUS, payload);

  if (order.status === 'CONFIRMED' || order.status === 'READY') {
    const status = getSmsStatusText(order.status, order.fulfillmentType);
    void getSettings()
      .then((s) => sendSms(order.contactPhone, smsText.orderStatus(s.name, order.publicId, status), order.status === 'READY' ? 'ORDER_READY' : 'ORDER_CONFIRMED'))
      .catch((error) => logger.error('sms failed', { order: order.publicId, error: String(error) }));
  }
}

/** Payment attempt changed (paid, failed, waiting for approval). */
export function notifyPaymentUpdated(order: OrderRef): void {
  toCustomer(order)?.emit(SOCKET_EVENTS.PAYMENT_UPDATED, { orderId: order.id, publicId: order.publicId });
}

export function notifyMenuAvailability(event: MenuAvailabilityEvent): void {
  getIo()?.emit(SOCKET_EVENTS.MENU_AVAILABILITY, event);
}

/** Admin edited the menu (dish, option, price, photo, category, archive): every open menu refetches. */
export function notifyMenuChanged(event: MenuChangedEvent): void {
  getIo()?.emit(SOCKET_EVENTS.MENU_CHANGED, event);
}

export function notifyStaffRequest(request: StaffRequest): void {
  getIo()?.to('kitchen').emit(SOCKET_EVENTS.STAFF_REQUEST, request);
}
