/**
 * Data hooks for orders and the kitchen. Each one refreshes on live socket events, falls back to
 * polling every 5s whenever the socket isn't live (or the network is down), and also refreshes on a
 * slow safety timer, so screens never silently stop updating.
 */
import {
  isFinalStatus,
  SOCKET_EVENTS,
  type KitchenBoard,
  type OrderListItem,
  type OrderStatusEvent,
  type OrderView,
} from '@studio-cafe/shared';
import { useCallback, useEffect, useState, useRef } from 'react';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { POLL_INTERVAL_MS, SAFETY_POLL_MS } from '@/lib/config';
import { subscribeToOrder, useConnectionState, useSocketEvent, type ConnectionState } from '@/lib/socket';
import { usePolling } from '@/lib/usePolling';
import { kitchenApi, orderApi, riderApi } from './services/orders.service';
import { track } from '@/lib/analytics';
import { setOrderTag } from '@/lib/errorTracking';
import { markOrderCompleted } from '@/pwa/pwa';

export interface LoadError {
  code?: string;
  message: string;
}

const isNetwork = (e: LoadError) => e.code === 'NETWORK_ERROR';

interface Live<T> {
  data: T | null;
  error: LoadError | null;
  /** The last refresh failed because the network is down; retrying automatically. */
  offline: boolean;
  connection: ConnectionState;
  refresh: () => Promise<void>;
  setData: (data: T) => void;
}

function useLive<T>(load: () => Promise<T>, active: (data: T | null) => boolean): Live<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [offline, setOffline] = useState(false);
  const connection = useConnectionState();

  const refresh = useCallback(async () => {
    try {
      setData(await load());
      setError(null);
      setOffline(false);
    } catch (e) {
      const err = toApiError(e);
      if (isNetwork(err)) setOffline(true);
      else setError(err);
    }
  }, [load]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const running = active(data);
  usePolling(refresh, POLL_INTERVAL_MS, running && (connection !== 'live' || offline));
  usePolling(refresh, SAFETY_POLL_MS, running);
  return { data, error, offline, connection, refresh, setData };
}

/** One order, live. */
export function useOrder(orderId: string, token?: string | null) {
  const load = useCallback(() => orderApi.get(orderId, token), [orderId, token]);
  const live = useLive<OrderView>(load, (o) => !o || !isFinalStatus(o.status));
  useEffect(() => subscribeToOrder(orderId), [orderId]);
  const loaded = live.data;
  useEffect(() => {
    if (!loaded) return;
    setOrderTag(loaded.publicId); // error reports carry the order number (not personal data)
    if (loaded.status === 'COMPLETED') {
      markOrderCompleted(); // makes the "Add to home screen" card eligible
      const key = 'studio-cafe.completedTracked';
      const seen = (window.localStorage.getItem(key) ?? '').split(',');
      if (!seen.includes(loaded.id)) {
        window.localStorage.setItem(key, [...seen.slice(-20), loaded.id].filter(Boolean).join(','));
        track('order_completed', { fulfillment: loaded.fulfillmentType, value_cents: loaded.totalCents });
      }
    }
  }, [loaded]);
  useEffect(() => () => setOrderTag(null), []);
  const matches = (p: OrderStatusEvent) => p.orderId === orderId || p.publicId === orderId || p.orderId === live.data?.id;
  useSocketEvent<OrderStatusEvent>(SOCKET_EVENTS.ORDER_STATUS, (p) => matches(p) && void live.refresh());
  useSocketEvent<OrderStatusEvent>(SOCKET_EVENTS.PAYMENT_UPDATED, (p) => matches(p) && void live.refresh());
  return { order: live.data, setOrder: live.setData, error: live.error, offline: live.offline, connection: live.connection, refresh: live.refresh };
}

/** The diner's orders, live while any is active. */
export function useOrders() {
  const load = useCallback(() => orderApi.list(), []);
  const live = useLive<OrderListItem[]>(load, (list) => !list || list.some((o) => !isFinalStatus(o.status)));
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void live.refresh());
  return { orders: live.data, error: live.error, offline: live.offline, refresh: live.refresh };
}

/** Ready-to-deliver orders for riders; refreshes on order status events (riders get delivery orders' events). */
export function useRiderOrders() {
  const load = useCallback(() => riderApi.orders(), []);
  const live = useLive(load, () => true);
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void live.refresh());
  return { orders: live.data, error: live.error, offline: live.offline, connection: live.connection, refresh: live.refresh, setOrders: live.setData };
}

/** The kitchen board. `onNewOrder` fires when a confirmed order arrives (for the audio alert). */
export function useKitchenOrders(onNewOrder?: (event: OrderStatusEvent) => void) {
  const load = useCallback(() => kitchenApi.board(), []);
  const live = useLive<KitchenBoard>(load, () => true);
  useSocketEvent<OrderStatusEvent>(SOCKET_EVENTS.ORDER_CONFIRMED, (p) => {
    onNewOrder?.(p);
    void live.refresh();
  });
  useSocketEvent(SOCKET_EVENTS.ORDER_STATUS, () => void live.refresh());

  // Without a socket (polling mode), announce orders and staff calls that a refresh brings in.
  const seen = useRef<Set<string> | null>(null);
  const announce = useRef(onNewOrder);
  announce.current = onNewOrder;
  useEffect(() => {
    const board = live.data;
    if (!board) return;
    const ids = [...board.new.map((o) => o.id), ...board.staffRequests.map((r) => `request:${r.id}`)];
    if (seen.current && live.connection === 'polling') {
      const fresh = board.new.find((o) => !seen.current!.has(o.id));
      const call = board.staffRequests.some((r) => !seen.current!.has(`request:${r.id}`));
      if (fresh) announce.current?.({ orderId: fresh.id, publicId: fresh.publicId, status: fresh.status });
      else if (call) announce.current?.({ orderId: '', publicId: '', status: 'CONFIRMED' });
    }
    seen.current = new Set([...(seen.current ?? []), ...ids]);
  }, [live.data, live.connection]);
  return { board: live.data, setBoard: live.setData, error: live.error, offline: live.offline, connection: live.connection, refresh: live.refresh };
}
