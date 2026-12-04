/**
 * Order, payment, kitchen and saved-address API calls: the real endpoints, or the in-browser
 * mock when VITE_USE_MOCK_API is on. Screens only talk to these objects (via hooks.ts).
 */
import type {
  CreateOrderInput,
  CreateOrderResult,
  DeliveryAddress,
  KitchenBoard,
  OrderListItem,
  OrderStatus,
  OrderView,
  PaymentStatusResponse,
  PayRequest,
  PayResponse,
  RatingsSummary,
  ReorderResult,
  RiderOrder,
} from '@studio-cafe/shared';
import { getSession } from '@/features/auth/hooks/useAuth';
import { apiClient } from '@/lib/apiClient';
import { USE_MOCK_API } from '@/lib/config';
import { mockOrdersApi as mock, mockSavedAddresses } from './orders.mock';

const enc = encodeURIComponent;

export const orderApi = USE_MOCK_API
  ? {
      create: mock.create,
      list: mock.list,
      get: (id: string, _token?: string | null) => mock.get(id),
      sendReceipt: mock.sendReceipt,
      cancel: mock.cancel,
      rate: mock.rate,
      callStaff: mock.callStaff,
      setStatus: mock.setStatus,
      reorder: mock.reorder,
    }
  : {
      create: (input: CreateOrderInput) => apiClient.post<CreateOrderResult>('/orders', input),
      list: () => apiClient.get<OrderListItem[]>('/orders'),
      /** With a receipt-link token: read-only access without signing in. */
      get: (id: string, token?: string | null) => apiClient.get<OrderView>(`/orders/${enc(id)}${token ? `?token=${enc(token)}` : ''}`),
      /** Resend the receipt by SMS (and email if the account has one). 3 per hour per order. */
      sendReceipt: (id: string) => apiClient.post<{ sms: string | null; email: string | null }>(`/orders/${enc(id)}/send-receipt`),
      cancel: (id: string) => apiClient.post<OrderView>(`/orders/${enc(id)}/cancel`),
      rate: (id: string, rating: number, comment?: string) => apiClient.post<OrderView>(`/orders/${enc(id)}/rating`, { rating, comment }),
      callStaff: (id: string) => apiClient.post<void>(`/orders/${enc(id)}/call-staff`),
      setStatus: (id: string, status: OrderStatus) => apiClient.patch<OrderView>(`/orders/${enc(id)}/status`, { status }),
      /** Adds a past order's dishes to the cart at today's prices; skipped dishes come back with a reason. */
      reorder: (id: string) => apiClient.post<ReorderResult>(`/orders/${enc(id)}/reorder`),
    };

/** Rider screen: READY delivery orders (RIDER and ADMIN). Marking delivered uses orderApi.setStatus(id, 'COMPLETED'). */
export const riderApi = {
  orders: (): Promise<RiderOrder[]> => (USE_MOCK_API ? mock.riderOrders() : apiClient.get<RiderOrder[]>('/rider/orders')),
};

/** Public ratings summary (average hidden below RATINGS_MIN_COUNT ratings). */
export const ratingsApi = {
  summary: (): Promise<RatingsSummary> => (USE_MOCK_API ? mock.ratingsSummary() : apiClient.get<RatingsSummary>('/ratings/summary')),
};

export const paymentApi = USE_MOCK_API
  ? { pay: mock.pay, status: mock.paymentStatus, cancel: mock.cancelPayment }
  : {
      pay: (orderId: string, request: PayRequest) => apiClient.post<PayResponse>(`/payments/${enc(orderId)}/pay`, request),
      status: (orderId: string) => apiClient.get<PaymentStatusResponse>(`/payments/${enc(orderId)}/status`),
      cancel: (orderId: string) => apiClient.post<PaymentStatusResponse>(`/payments/${enc(orderId)}/cancel`),
    };

export const kitchenApi = USE_MOCK_API
  ? { board: mock.kitchenBoard, setAvailability: mock.setAvailability, resolveStaffRequest: mock.resolveStaffRequest }
  : {
      board: () => apiClient.get<KitchenBoard>('/kitchen/orders'),
      setAvailability: (id: string, isAvailable: boolean) =>
        apiClient.patch<unknown>(`/menu/items/${enc(id)}/availability`, { isAvailable }).then(() => undefined),
      resolveStaffRequest: (id: string) => apiClient.post<unknown>(`/kitchen/staff-requests/${enc(id)}/resolve`).then(() => undefined),
    };

export const addressApi = {
  list: async (): Promise<DeliveryAddress[]> => {
    if (!getSession()) return [];
    return USE_MOCK_API ? mockSavedAddresses() : apiClient.get<DeliveryAddress[]>('/users/me/addresses');
  },
};
