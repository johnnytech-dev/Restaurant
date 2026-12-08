/**
 * /kitchen: staff-only kitchen display for a landscape tablet (>= 1024px).
 * Columns: New orders (CONFIRMED), Preparing, Ready. Live over the socket, polling every 5s
 * when the connection drops. Actions are optimistic and roll back with a toast on failure.
 * Offline: a persistent banner, the last known orders stay on screen (also after a reload), status changes
 * are queued on the tablet and sent when the connection returns; the server state wins on conflict and the
 * cook is told what changed (offlineQueue.ts). "Print all active orders" lets the team continue on paper.
 */
import {
  formatOrderNumber,
  SOCKET_EVENTS,
  type KitchenBoard,
  type KitchenOrder,
  type MenuAvailabilityEvent,
  type MenuChangedEvent,
  type MenuItemSummary,
  type KitchenBusyEvent,
  type OrderStatus,
  type StaffRequest,
} from '@studio-cafe/shared';
import { AnimatePresence } from 'framer-motion';
import { BellRing, LayoutDashboard, LogOut, Moon, Printer, Sun, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, ConfirmSheet, Spinner, Toast } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { menuService } from '@/features/menu/services/menuService';
import { useKitchenOrders } from '@/features/orders/hooks';
import { kitchenApi, orderApi } from '@/features/orders/services/orders.service';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { cn } from '@/lib/cn';
import { formatClock24 } from '@/lib/format';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';
import { isConnected, useSocketEvent } from '@/lib/socket';
import { OrderCard } from '../components/OrderCard';
import { SoldOutManager } from '../components/SoldOutManager';
import { useTicketPrinter } from '../components/PrintTickets';
import { enqueue, loadBoard, loadQueue, saveBoard, saveQueue, statusesOf, syncQueue, type QueuedAction, type SyncConflict } from '../offlineQueue';

import { BRAND } from '@studio-cafe/shared';
const COLUMNS = [
  { key: 'new', title: '1. New orders' },
  { key: 'preparing', title: '2. Preparing' },
  { key: 'ready', title: '3. Ready' },
] as const;

type ColumnKey = (typeof COLUMNS)[number]['key'];
const COLUMN_OF: Partial<Record<OrderStatus, ColumnKey>> = { CONFIRMED: 'new', PREPARING: 'preparing', READY: 'ready' };

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Short two-tone chime via Web Audio (no file to load). Browsers allow it after one tap on the page. */
function useChime() {
  const ctx = useRef<AudioContext | null>(null);
  return useCallback(() => {
    try {
      ctx.current ??= new AudioContext();
      const audio = ctx.current;
      void audio.resume();
      [880, 1320].forEach((freq, i) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + i * 0.18 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.18 + 0.25);
        osc.connect(gain).connect(audio.destination);
        osc.start(audio.currentTime + i * 0.18);
        osc.stop(audio.currentTime + i * 0.18 + 0.3);
      });
    } catch {
      // audio unavailable; the visual flash still shows
    }
  }, []);
}

/** Moves an order to another column locally (optimistic update). */
function moveLocally(board: KitchenBoard, order: KitchenOrder, to: OrderStatus): KitchenBoard {
  const next: KitchenBoard = { ...board, new: [...board.new], preparing: [...board.preparing], ready: [...board.ready], completed: [...board.completed] };
  for (const key of ['new', 'preparing', 'ready', 'completed'] as const) next[key] = next[key].filter((o) => o.id !== order.id);
  const moved = { ...order, status: to };
  const column = COLUMN_OF[to];
  if (column) next[column] = [...next[column], moved];
  else if (to === 'COMPLETED') next.completed = [{ ...moved, completedAt: new Date().toISOString() }, ...next.completed];
  return next;
}

type KitchenTheme = 'dark' | 'light';
const THEME_KEY = 'studio-cafe.kitchenTheme';

/** Dark by default for a bright kitchen; the choice is saved on this device. */
function useKitchenTheme(): [KitchenTheme, (next: KitchenTheme) => void] {
  const [theme, setTheme] = useState<KitchenTheme>(() => (window.localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'));
  const save = useCallback((next: KitchenTheme) => {
    setTheme(next);
    window.localStorage.setItem(THEME_KEY, next);
  }, []);
  return [theme, save];
}

/** Header buttons on the kitchen theme. */
const headerButton = 'min-h-[56px] !border-k-border !bg-k-card !text-k-text !shadow-none [@media(hover:hover)]:hover:!bg-k-bg';

export default function KitchenQueuePage() {
  const [theme, setTheme] = useKitchenTheme();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const info = useRestaurantInfo();
  const now = useNow(1000);
  const [audioOn, setAudioOn] = useState(true);
  const chime = useChime();
  const audioRef = useRef(audioOn);
  audioRef.current = audioOn;

  // Kitchen tablet: no pull-to-refresh or rubber-band bounce while staff swipe through the board.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overscrollBehavior;
    root.style.overscrollBehavior = 'none';
    return () => {
      root.style.overscrollBehavior = previous;
    };
  }, []);

  const { board, setBoard, error, offline, connection, refresh } = useKitchenOrders(() => {
    if (audioRef.current) chime();
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [recall, setRecall] = useState<KitchenOrder | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menu, setMenu] = useState<MenuItemSummary[] | null>(null);
  const [menuBusyId, setMenuBusyId] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueuedAction[]>(() => loadQueue());
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [savedAt, setSavedAt] = useState<string | null>(() => loadBoard()?.at ?? null);
  const syncing = useRef(false);

  // Keep the last known board on the tablet; show it at once after a reload, even offline.
  useEffect(() => {
    const cached = loadBoard();
    if (cached && !board) setBoard(cached.board); // the first server fetch replaces it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMenu = useCallback(() => menuService.getItems().then(setMenu, () => undefined), []);
  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);
  useSocketEvent<MenuAvailabilityEvent>(SOCKET_EVENTS.MENU_AVAILABILITY, (e) =>
    setMenu((list) => list?.map((i) => (i.id === e.menuItemId ? { ...i, isAvailable: e.isAvailable } : i)) ?? null),
  );
  useSocketEvent<MenuChangedEvent>(SOCKET_EVENTS.MENU_CHANGED, () => void loadMenu());
  useSocketEvent<KitchenBusyEvent>(SOCKET_EVENTS.KITCHEN_BUSY, (e) => {
    setToast(`Order limit reached (${e.activeOrders}/${e.maxActiveOrders} active): a customer was asked to try again in a few minutes.`);
    if (audioRef.current) chime();
  });
  useSocketEvent<StaffRequest>(SOCKET_EVENTS.STAFF_REQUEST, (r) => {
    setToast(`Staff requested at ${r.tableNumber ? `table ${r.tableNumber}` : formatOrderNumber(r.publicId)}`);
    if (audioRef.current) chime();
    void refresh();
  });

  async function resolveRequest(request: StaffRequest) {
    if (!board) return;
    const before = board;
    setBoard({ ...board, staffRequests: board.staffRequests.filter((r) => r.id !== request.id) });
    try {
      await kitchenApi.resolveStaffRequest(request.id);
    } catch (e) {
      setBoard(before);
      setToast(toApiError(e).message);
    }
  }

  /** Offline: keep the change on screen and queue it for when the connection returns. */
  function queueOffline(order: KitchenOrder, to: OrderStatus) {
    setQueue(enqueue({ orderId: order.id, publicId: order.publicId, from: order.status, to }));
    setToast(`Saved on this tablet: ${formatOrderNumber(order.publicId)} will update when the connection returns.`);
  }

  async function changeStatus(order: KitchenOrder, to: OrderStatus) {
    if (!board) return;
    const before = board;
    setBoard(moveLocally(board, order, to));
    if (!live || queue.length) return queueOffline(order, to); // keep the order of queued changes
    setBusyId(order.id);
    try {
      await orderApi.setStatus(order.id, to);
      void refresh();
    } catch (e) {
      const error = toApiError(e);
      if (error.code === 'NETWORK_ERROR') queueOffline(order, to);
      else {
        setBoard(before); // roll back
        setToast(`Couldn't update ${formatOrderNumber(order.publicId)}: ${error.message}`);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function toggleAvailability(item: MenuItemSummary, isAvailable: boolean) {
    setMenuBusyId(item.id);
    setMenu((list) => list?.map((i) => (i.id === item.id ? { ...i, isAvailable } : i)) ?? null);
    try {
      await kitchenApi.setAvailability(item.id, isAvailable);
    } catch (e) {
      setMenu((list) => list?.map((i) => (i.id === item.id ? { ...i, isAvailable: !isAvailable } : i)) ?? null);
      setToast(toApiError(e).message);
    } finally {
      setMenuBusyId(null);
    }
  }

  const live = isConnected(connection) && !offline;

  // Save the board whenever a live (server) version arrives.
  useEffect(() => {
    if (board && live && !queue.length) {
      saveBoard(board);
      setSavedAt(new Date().toISOString());
    }
  }, [board, live, queue.length]);

  // Back online: send the queued changes. The server state wins on conflict.
  useEffect(() => {
    if (!live || !queue.length || syncing.current) return;
    syncing.current = true;
    void syncQueue(queue, {
      loadStatuses: async () => statusesOf(await kitchenApi.board()),
      apply: (orderId, to) => orderApi.setStatus(orderId, to).then(() => undefined),
    })
      .then((result) => {
        saveQueue(result.remaining);
        setQueue(result.remaining);
        if (result.conflicts.length) setConflicts((c) => [...c, ...result.conflicts]);
        if (result.applied.length) setToast(`Back online: ${result.applied.length} change${result.applied.length === 1 ? '' : 's'} sent.`);
      })
      .finally(() => {
        syncing.current = false;
        void refresh();
      });
  }, [live, queue, refresh]);
  const tickets = useTicketPrinter(info?.timeZone);
  const activeCount = board ? board.new.length + board.preparing.length + board.ready.length : 0;
  const soldOut = menu?.filter((i) => !i.isAvailable) ?? [];
  const average = board?.stats.averageTicketMinutes;

  return (
    <div className={cn('flex h-dvh flex-col bg-k-bg text-k-text', theme === 'dark' ? 'kitchen-dark' : 'kitchen-light')}>
      <Seo title="Kitchen" noindex />
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-k-border bg-k-surface px-5 py-3">
        <div>
          <h1 className="text-h2 font-semibold">Kitchen · {info?.name ?? BRAND.name}</h1>
          <p className="text-base text-k-soft" aria-live="polite">
            {activeCount} active {activeCount === 1 ? 'order' : 'orders'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2 font-mono text-[28px] font-semibold tabular-nums" aria-label="Current time">
            {formatClock24(new Date(now), info?.timeZone)}
          </span>
          <span className={cn('flex h-9 items-center gap-2 rounded-full px-4 text-base font-semibold', live ? 'bg-success-bg text-success' : 'bg-danger text-white')}>
            <span className={cn('h-2.5 w-2.5 rounded-full', live ? 'bg-success' : 'bg-white')} aria-hidden="true" />
            {live ? 'Live' : 'Offline'}
          </span>
          <Button
            variant="secondary"
            className={headerButton}
            aria-pressed={theme === 'dark'}
            leftIcon={theme === 'dark' ? <Moon className="h-5 w-5" aria-hidden="true" /> : <Sun className="h-5 w-5" aria-hidden="true" />}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? 'Dark' : 'Light'}
            <span className="sr-only"> theme</span>
          </Button>
          <Button
            variant="secondary"
            className={headerButton}
            aria-pressed={audioOn}
            leftIcon={audioOn ? <Volume2 className="h-5 w-5" aria-hidden="true" /> : <VolumeX className="h-5 w-5" aria-hidden="true" />}
            onClick={() => {
              setAudioOn((v) => !v);
              if (!audioOn) chime(); // the tap also unlocks audio in the browser
            }}
          >
            Audio alerts {audioOn ? 'on' : 'off'}
          </Button>
          <Button variant="secondary" className={headerButton} onClick={() => setMenuOpen(true)}>
            Sold-out items
          </Button>
          <Button
            variant="secondary"
            className={headerButton}
            leftIcon={<Printer className="h-5 w-5" aria-hidden="true" />}
            disabled={!board?.new.length}
            onClick={() => board && tickets.print(board.new)}
          >
            Print all new{board?.new.length ? ` (${board.new.length})` : ''}
          </Button>
          <Button
            variant="secondary"
            className={headerButton}
            leftIcon={<Printer className="h-5 w-5" aria-hidden="true" />}
            disabled={!activeCount}
            data-testid="print-all-active"
            onClick={() => board && tickets.print([...board.new, ...board.preparing, ...board.ready])}
          >
            Print all active{activeCount ? ` (${activeCount})` : ''}
          </Button>
          {user?.role === 'ADMIN' && (
            <Button
              variant="secondary"
              className={headerButton}
              leftIcon={<LayoutDashboard className="h-5 w-5" aria-hidden="true" />}
              onClick={() => navigate(paths.admin)}
            >
              Admin dashboard
            </Button>
          )}
          <Button
            variant="ghost"
            className="min-h-[56px] !text-k-text [@media(hover:hover)]:hover:!bg-k-card"
            leftIcon={<LogOut className="h-5 w-5" aria-hidden="true" />}
            onClick={() => {
              signOut();
              navigate(paths.login, { replace: true });
            }}
          >
            Sign out{user?.fullName ? ` ${user.fullName.split(' ')[0]}` : ''}
          </Button>
        </div>
      </header>

      {!live && (
        <div role="alert" data-testid="kitchen-offline" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-danger px-5 py-2.5 text-base font-semibold text-white">
          <WifiOff className="h-5 w-5" aria-hidden="true" /> Connection lost. Retrying…
          <span className="font-normal">
            Showing the last known orders{savedAt ? ` (from ${formatClock24(savedAt, info?.timeZone).slice(0, 5)})` : ''}. Keep working: your taps are saved on this tablet
            {queue.length ? ` (${queue.length} waiting)` : ''} and sent when the connection returns. New orders can't arrive until then: use "Print all active" and paper slips if this lasts.
          </span>
        </div>
      )}
      {live && queue.length > 0 && (
        <div role="status" className="bg-orange-500 px-5 py-2.5 text-base font-semibold text-ink">
          Sending {queue.length} change{queue.length === 1 ? '' : 's'} made offline…
        </div>
      )}
      {conflicts.length > 0 && (
        <section role="alert" aria-label="Changes not applied" data-testid="kitchen-conflicts" className="border-b border-k-border bg-k-card px-5 py-3">
          <p className="text-base font-semibold">While offline, some orders changed elsewhere. The screen now shows the latest:</p>
          <ul className="mt-1 list-disc pl-6 text-base">
            {conflicts.map((c) => (
              <li key={c.action.id}>{c.message}</li>
            ))}
          </ul>
          <Button variant="secondary" className="mt-2 min-h-[48px]" onClick={() => setConflicts([])}>
            OK, got it
          </Button>
        </section>
      )}
      {error && !offline && (
        <div role="alert" className="bg-danger px-5 py-2.5 text-base font-semibold text-white">
          {error.message}
        </div>
      )}

      {board && board.staffRequests.length > 0 && (
        <section aria-label="Staff requests" className="flex flex-wrap items-center gap-3 border-b border-k-border bg-orange-500 px-5 py-2.5 text-ink">
          <BellRing className="h-6 w-6" aria-hidden="true" />
          <span className="text-lg font-semibold">Staff requested</span>
          {board.staffRequests.map((r) => (
            <Button key={r.id} variant="secondary" className="min-h-[56px] !border-ink" onClick={() => void resolveRequest(r)}>
              {r.tableNumber ? `Table ${r.tableNumber}` : formatOrderNumber(r.publicId)} · Done
            </Button>
          ))}
        </section>
      )}

      {!board ? (
        <div className="flex flex-1 items-center justify-center text-k-soft">
          <Spinner size={40} label="Loading orders" />
        </div>
      ) : (
        <main className="grid min-h-0 flex-1 grid-cols-3 gap-5 p-5">
          {COLUMNS.map(({ key, title }) => {
            const orders = board[key];
            const shown = key === 'ready' ? [...orders, ...board.completed] : orders;
            return (
              <section key={key} aria-labelledby={`col-${key}`} className="flex min-h-0 flex-col">
                <h2 id={`col-${key}`} className="mb-4 flex items-center gap-3 text-h2 font-semibold">
                  {title}
                  <span className={cn('flex h-10 min-w-10 items-center justify-center rounded-full px-3 text-xl font-bold tabular-nums', orders.length ? 'bg-orange-500 text-ink' : 'bg-k-card text-k-soft')}>{orders.length}</span>
                </h2>
                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-4 pr-1">
                  <AnimatePresence initial={false}>
                    {shown.map((order) => (
                      <OrderCard
                        key={order.id}
                        order={order}
                        now={now}
                        busy={busyId === order.id}
                        faded={order.status === 'COMPLETED'}
                        onAdvance={(o, to) => void changeStatus(o, to)}
                        onRecall={setRecall}
                        onPrint={(o) => tickets.print([o])}
                      />
                    ))}
                  </AnimatePresence>
                  {orders.length === 0 && <p className="rounded-card border border-dashed border-k-border p-8 text-center text-lg text-k-soft">No orders</p>}
                </div>
              </section>
            );
          })}
        </main>
      )}

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-k-border bg-k-surface px-5 py-3 text-base text-k-soft">
        <span className="font-semibold text-k-text">{live ? 'Live' : 'Offline'}</span>
        <span>Average time per ticket today: {average != null ? `${average} min` : '–'}</span>
        <span className="min-w-0 truncate">
          Sold out: {soldOut.length}
          {soldOut.length > 0 && ` (${soldOut.map((i) => i.name).join(', ')})`}
        </span>
      </footer>

      {tickets.element}
      <SoldOutManager open={menuOpen} items={menu} busyId={menuBusyId} onToggle={(i, a) => void toggleAvailability(i, a)} onClose={() => setMenuOpen(false)} />
      <ConfirmSheet
        open={Boolean(recall)}
        title={recall ? `Recall ${formatOrderNumber(recall.publicId)}?` : ''}
        confirmLabel="Move back to Preparing"
        cancelLabel="Keep ready"
        onConfirm={() => {
          if (recall) void changeStatus(recall, 'PREPARING');
          setRecall(null);
        }}
        onCancel={() => setRecall(null)}
      >
        The order goes back to the Preparing column.
      </ConfirmSheet>
      <Toast message={toast} onDismiss={() => setToast(null)} durationMs={4000} />
    </div>
  );
}
