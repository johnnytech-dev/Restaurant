/**
 * /rider: READY delivery orders with the address, a tap-to-call phone number, notes and what to collect.
 * "Mark delivered" moves the order READY -> COMPLETED (the API allows riders this one change, for
 * delivery orders only). Live: riders receive delivery orders' status events over the socket.
 */
import { formatOrderNumber, type RiderOrder } from '@studio-cafe/shared';
import { LogOut, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { Alert, ConfirmSheet, EmptyState, Skeleton, Toast } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { toAuthError as toApiError } from '@/features/auth/services/authService';
import { useRiderOrders } from '@/features/orders/hooks';
import { orderApi } from '@/features/orders/services/orders.service';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { paths } from '@/lib/paths';
import { DeliveryCard } from '../components/DeliveryCard';

export default function RiderOrdersPage() {
  const { orders, error, offline, refresh, setOrders } = useRiderOrders();
  const info = useRestaurantInfo();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<RiderOrder | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function deliver(order: RiderOrder) {
    setBusyId(order.id);
    setActionError(null);
    try {
      await orderApi.setStatus(order.id, 'COMPLETED');
      setOrders((orders ?? []).filter((o) => o.id !== order.id));
      setToast(`${formatOrderNumber(order.publicId)} delivered`);
      setConfirm(null);
    } catch (e) {
      setActionError(toApiError(e).message);
      setConfirm(null);
      void refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell
      seo={{ title: 'Deliveries', noindex: true }}
      title="Deliveries"
      footer={false}
      topBar={{
        right: (
          <span className="flex items-center gap-1">
            <button type="button" onClick={() => void refresh()} aria-label="Refresh" className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-fill">
              <RefreshCw className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                signOut();
                navigate(paths.login, { replace: true });
              }}
              aria-label="Sign out"
              className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-fill"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </button>
          </span>
        ),
      }}
    >
      <div className="mx-auto max-w-xl">
        <h1 className="text-h1 font-semibold text-ink">Ready to deliver</h1>
        <p className="mt-1 text-body text-ink-soft">
          {orders ? `${orders.length} ${orders.length === 1 ? 'order' : 'orders'} waiting at the pass` : 'Loading'}
          {info ? ` · ${info.name}` : ''}
        </p>
        {offline && <Alert className="mt-4">You&apos;re offline. Retrying…</Alert>}
        {error && <Alert className="mt-4">{error.message}</Alert>}
        {actionError && <Alert className="mt-4">{actionError}</Alert>}

        {!orders && !error ? (
          <div className="mt-5 space-y-3" aria-busy="true">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-48 w-full rounded-card" />
            ))}
          </div>
        ) : orders && orders.length === 0 ? (
          <EmptyState variant="orders" title="Nothing to deliver" className="py-16">
            New delivery orders appear here as soon as the kitchen marks them ready.
          </EmptyState>
        ) : (
          <ul className="mt-5 space-y-3" data-testid="rider-orders">
            {orders?.map((o) => (
              <li key={o.id}>
                <DeliveryCard order={o} timeZone={info?.timeZone} busy={busyId === o.id} onDelivered={() => setConfirm(o)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmSheet
        open={confirm !== null}
        title={confirm ? `Mark ${formatOrderNumber(confirm.publicId)} delivered?` : ''}
        confirmLabel="Delivered"
        cancelLabel="Not yet"
        busy={busyId !== null}
        onConfirm={() => confirm && void deliver(confirm)}
        onCancel={() => setConfirm(null)}
      >
        {confirm?.collectCents ? 'Make sure you collected the cash first.' : 'The customer is told their order has arrived.'}
      </ConfirmSheet>
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
