/**
 * Kitchen screen when the connection drops: the last known board is kept on the tablet (so a reload still shows
 * it), and status changes made offline are queued here and sent when the connection returns.
 * Conflicts: the SERVER STATE WINS. Before each queued change is sent, the order's current status on the server
 * is checked; if someone else already moved it (or it was cancelled), the change is dropped and the staff is told
 * what changed.
 */
import { formatOrderNumber, type KitchenBoard, type OrderStatus } from '@studio-cafe/shared';

/** The kitchen screen's own words for each status. */
const KITCHEN_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  CONFIRMED: 'New',
  PREPARING: 'Preparing',
  READY: 'Ready',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
const label = (s: OrderStatus) => KITCHEN_LABEL[s] ?? s;

export interface QueuedAction {
  id: string;
  orderId: string;
  publicId: string;
  from: OrderStatus;
  to: OrderStatus;
  /** When the cook tapped it (ISO). */
  at: string;
}

export interface SyncConflict {
  action: QueuedAction;
  serverStatus: OrderStatus | null;
  message: string;
}

export interface SyncResult {
  applied: QueuedAction[];
  conflicts: SyncConflict[];
  /** Not sent because the connection dropped again; kept for the next try. */
  remaining: QueuedAction[];
}

const QUEUE_KEY = 'studio-cafe.kitchenQueue';
const BOARD_KEY = 'studio-cafe.kitchenBoard';

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: the queue still works for this page view
  }
};

export const loadQueue = (): QueuedAction[] => read<QueuedAction[]>(QUEUE_KEY, []);
export const saveQueue = (queue: QueuedAction[]) => write(QUEUE_KEY, queue);
export function enqueue(action: Omit<QueuedAction, 'id' | 'at'>, at: Date = new Date()): QueuedAction[] {
  const queue = [...loadQueue(), { ...action, id: `${action.orderId}:${at.getTime()}:${Math.random().toString(36).slice(2, 7)}`, at: at.toISOString() }];
  saveQueue(queue);
  return queue;
}

/** Last board seen while online, with when it was saved. */
export function saveBoard(board: KitchenBoard, at: Date = new Date()): void {
  write(BOARD_KEY, { at: at.toISOString(), board });
}
export function loadBoard(): { at: string; board: KitchenBoard } | null {
  return read<{ at: string; board: KitchenBoard } | null>(BOARD_KEY, null);
}

/** orderId -> status from a board fetched from the server. */
export function statusesOf(board: KitchenBoard): Map<string, OrderStatus> {
  const map = new Map<string, OrderStatus>();
  for (const key of ['new', 'preparing', 'ready', 'completed'] as const) for (const o of board[key]) map.set(o.id, o.status);
  return map;
}

const isNetworkError = (e: unknown) => (e as { code?: string })?.code === 'NETWORK_ERROR';

/**
 * Sends queued changes in the order they were made. `loadStatuses` reads the server's current statuses;
 * `apply` sends one change. Returns what was applied, what conflicted (server state kept) and what remains.
 */
export async function syncQueue(
  queue: QueuedAction[],
  deps: { loadStatuses: () => Promise<Map<string, OrderStatus>>; apply: (orderId: string, to: OrderStatus) => Promise<void> },
): Promise<SyncResult> {
  const result: SyncResult = { applied: [], conflicts: [], remaining: [] };
  if (!queue.length) return result;
  let statuses: Map<string, OrderStatus>;
  try {
    statuses = await deps.loadStatuses();
  } catch {
    return { ...result, remaining: queue };
  }
  for (let i = 0; i < queue.length; i++) {
    const action = queue[i];
    const server = statuses.get(action.orderId) ?? null;
    const number = formatOrderNumber(action.publicId);
    if (server === action.to) {
      result.applied.push(action); // someone already did the same thing
      continue;
    }
    if (server !== action.from) {
      result.conflicts.push({
        action,
        serverStatus: server,
        message: server
          ? `${number} is "${label(server)}" on the server, so your change to "${label(action.to)}" was not applied.`
          : `${number} is no longer active (completed or cancelled elsewhere), so your change was not applied.`,
      });
      continue;
    }
    try {
      await deps.apply(action.orderId, action.to);
      statuses.set(action.orderId, action.to);
      result.applied.push(action);
    } catch (e) {
      if (isNetworkError(e)) {
        result.remaining = queue.slice(i);
        break;
      }
      result.conflicts.push({ action, serverStatus: server, message: `${number}: the server refused your change to "${label(action.to)}" (${(e as Error).message}).` });
    }
  }
  return result;
}
