/**
 * Live updates.
 *
 * Real API: a Socket.IO client that reconnects on its own and reports "live" or "reconnecting".
 * Screens fall back to polling every 5s whenever it isn't live (see usePolling in the hooks).
 * Polling mode (VITE_REALTIME=polling, e.g. on Vercel): no socket at all; the state is "polling", which screens
 * treat as up to date while they refresh every 5s.
 *
 * Mock mode (VITE_USE_MOCK_API): the in-browser mocks publish the same events through a local bus
 * plus a BroadcastChannel, so a kitchen tab and a diner tab in the same browser update each other.
 */
import { SOCKET_EVENTS } from '@studio-cafe/shared';
import type { Socket } from 'socket.io-client';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getSession, onSessionChange } from '@/features/auth/hooks/useAuth';
import { REALTIME, USE_MOCK_API } from './config';

export type ConnectionState = 'live' | 'reconnecting' | 'polling';

/** Up to date: live over the socket, or refreshing on a timer in polling mode. */
export const isConnected = (state: ConnectionState) => state !== 'reconnecting';
type Handler = (payload: unknown) => void;

const handlers = new Map<string, Set<Handler>>();
const stateListeners = new Set<() => void>();
const subscribedOrders = new Set<string>();
let state: ConnectionState = USE_MOCK_API ? 'live' : REALTIME ? 'reconnecting' : 'polling';
let socket: Socket | null = null;

function setState(next: ConnectionState) {
  if (state === next) return;
  state = next;
  stateListeners.forEach((l) => l());
}

function dispatch(event: string, payload: unknown) {
  handlers.get(event)?.forEach((h) => h(payload));
}

// ---- Mock bus ----
const channel = USE_MOCK_API && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('studio-cafe-mock-events') : null;
channel?.addEventListener('message', (e: MessageEvent<{ event: string; payload: unknown }>) => dispatch(e.data.event, e.data.payload));

/** Mock mode only: publish an event to this tab and to other tabs of the same browser. */
export function publishMockEvent(event: string, payload: unknown): void {
  dispatch(event, payload);
  channel?.postMessage({ event, payload });
}

// ---- Real socket ----
function socketUrl(): string | undefined {
  const api = import.meta.env.VITE_API_URL;
  return api ? new URL(api, window.location.href).origin : undefined; // undefined = same origin (Vite proxy)
}

let connecting = false;

/** Connects once. socket.io-client is loaded on demand, so it never weighs down the first page load. */
export function connectSocket(): void {
  if (USE_MOCK_API || !REALTIME || socket || connecting || typeof window === 'undefined') return;
  connecting = true;
  void import('socket.io-client').then(({ io }) => openSocket(io));
}

function openSocket(io: typeof import('socket.io-client').io): void {
  socket = io(socketUrl() ?? '/', {
    path: '/socket.io',
    withCredentials: true,
    auth: (cb) => cb({ token: getSession()?.token }),
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
  socket.on('connect', () => {
    setState('live');
    subscribedOrders.forEach((id) => socket?.emit(SOCKET_EVENTS.SUBSCRIBE_ORDER, id));
  });
  socket.on('disconnect', () => setState('reconnecting'));
  socket.on('connect_error', () => setState('reconnecting'));
  socket.onAny((event: string, payload: unknown) => dispatch(event, payload));
  // A new sign-in changes which rooms we belong to.
  onSessionChange(() => {
    socket?.disconnect().connect();
  });
}

/** Ask the server to send this order's updates (access is checked server-side). */
export function subscribeToOrder(orderId: string): void {
  subscribedOrders.add(orderId);
  if (socket?.connected) socket.emit(SOCKET_EVENTS.SUBSCRIBE_ORDER, orderId);
}

export function onSocketEvent(event: string, handler: Handler): () => void {
  const set = handlers.get(event) ?? new Set<Handler>();
  set.add(handler);
  handlers.set(event, set);
  return () => {
    set.delete(handler);
  };
}

export function useSocketEvent<T>(event: string, handler: (payload: T) => void): void {
  const saved = useRef(handler);
  saved.current = handler;
  useEffect(() => onSocketEvent(event, (p) => saved.current(p as T)), [event]);
}

export function useConnectionState(): ConnectionState {
  return useSyncExternalStore(
    (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    () => state,
    () => state,
  );
}
