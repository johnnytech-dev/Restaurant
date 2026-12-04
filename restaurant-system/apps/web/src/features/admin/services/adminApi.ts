/**
 * Admin dashboard API calls. These always hit the real API and the Neon database (there is no
 * mock mode for admin): every write is checked again on the server, ADMIN only.
 */
import type {
  AdminAttention, AdminPilotHealth,
  AdminAuditEntry,
  AdminOrderDetail,
  AdminOrderQuery,
  AdminStats,
  ContactMessageRow,
  StaffCreateInput,
  StaffPasswordResult,
  StaffRole,
  AdminCategory,
  AdminCategoryInput,
  AdminCustomerRow,
  AdminMenuItem,
  AdminMenuItemDetail,
  AdminMenuItemInput,
  AdminMenuQuery,
  AdminOptionInput,
  AdminOrderRow,
  AdminOverview,
  AdminPaymentRow,
  AdminSalesReport,
  AdminSettings,
  AdminSettingsInput,
  AdminStaffRow,
  OrderStatus,
  Page,
  PaymentStatus,
  UploadedImage,
} from '@studio-cafe/shared';
import { getSession } from '@/features/auth/hooks/useAuth';
import { apiClient, ApiError } from '@/lib/apiClient';

const enc = encodeURIComponent;

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export type DishPatch = Partial<AdminMenuItemInput> & { isActive?: boolean };

export const adminApi = {
  overview: () => apiClient.get<AdminOverview>('/admin/overview'),

  // Dishes
  listItems: (q: AdminMenuQuery) => apiClient.get<Page<AdminMenuItem>>(`/admin/menu/items${query(q)}`),
  getItem: (id: string) => apiClient.get<AdminMenuItemDetail>(`/admin/menu/items/${enc(id)}`),
  createItem: (input: AdminMenuItemInput) => apiClient.post<AdminMenuItemDetail>('/admin/menu/items', input),
  updateItem: (id: string, patch: DishPatch) => apiClient.patch<AdminMenuItemDetail>(`/admin/menu/items/${enc(id)}`, patch),
  deleteItem: (id: string) => apiClient.delete<void>(`/admin/menu/items/${enc(id)}`),
  /** Same endpoint the kitchen uses, so both screens stay in sync. */
  setAvailability: (id: string, isAvailable: boolean) => apiClient.patch<unknown>(`/menu/items/${enc(id)}/availability`, { isAvailable }),

  // Options
  createOption: (itemId: string, input: AdminOptionInput) => apiClient.post<AdminMenuItemDetail>(`/admin/menu/items/${enc(itemId)}/options`, input),
  updateOption: (itemId: string, optionId: string, patch: Partial<AdminOptionInput>) =>
    apiClient.patch<AdminMenuItemDetail>(`/admin/menu/items/${enc(itemId)}/options/${enc(optionId)}`, patch),
  deleteOption: (itemId: string, optionId: string) => apiClient.delete<AdminMenuItemDetail>(`/admin/menu/items/${enc(itemId)}/options/${enc(optionId)}`),

  // Categories
  listCategories: (search?: string) => apiClient.get<AdminCategory[]>(`/admin/categories${query({ search })}`),
  createCategory: (input: AdminCategoryInput) => apiClient.post<AdminCategory>('/admin/categories', input),
  updateCategory: (id: string, patch: Partial<AdminCategoryInput>) => apiClient.patch<AdminCategory>(`/admin/categories/${enc(id)}`, patch),
  deleteCategory: (id: string) => apiClient.delete<void>(`/admin/categories/${enc(id)}`),

  uploadMenuImage: (file: File) => apiClient.upload<UploadedImage>('/admin/uploads/menu-image', file, file.type),

  // Read-only lists, settings, reports
  orders: (q: { status?: OrderStatus; search?: string; page: number; pageSize?: number }) => apiClient.get<Page<AdminOrderRow>>(`/admin/orders${query(q)}`),
  payments: (q: { status?: PaymentStatus; page: number; pageSize?: number }) => apiClient.get<Page<AdminPaymentRow>>(`/admin/payments${query(q)}`),
  customers: (q: { search?: string; page: number; pageSize?: number }) => apiClient.get<Page<AdminCustomerRow>>(`/admin/customers${query(q)}`),
  staff: () => apiClient.get<AdminStaffRow[]>('/admin/staff'),
  settings: () => apiClient.get<AdminSettings>('/admin/settings'),
  updateSettings: (patch: Partial<AdminSettingsInput>) => apiClient.patch<AdminSettings>('/admin/settings', patch),
  sales: (days: number) => apiClient.get<AdminSalesReport>(`/admin/reports/sales${query({ days })}`),

  // Dashboard
  stats: (from: string, to: string) => apiClient.get<AdminStats>(`/admin/stats${query({ from, to })}`),
  attention: () => apiClient.get<AdminAttention>('/admin/attention'),
  pilotHealth: () => apiClient.get<AdminPilotHealth>('/admin/pilot-health'),
  audit: (limit = 10) => apiClient.get<AdminAuditEntry[]>(`/admin/audit${query({ limit })}`),

  // Orders
  ordersPage: (q: AdminOrderQuery) => apiClient.get<Page<AdminOrderRow>>(`/admin/orders${query(q)}`),
  order: (id: string) => apiClient.get<AdminOrderDetail>(`/admin/orders/${enc(id)}`),
  cancelOrder: (id: string, reason: string) => apiClient.post<AdminOrderDetail>(`/admin/orders/${enc(id)}/cancel`, { reason }),
  markPaid: (id: string) => apiClient.post<AdminOrderDetail>(`/admin/orders/${enc(id)}/mark-paid`),
  flagRefund: (id: string, note: string) => apiClient.post<AdminOrderDetail>(`/admin/orders/${enc(id)}/refund-flag`, { note }),
  /** Record-only: staff refunded by hand (provider dashboard or cash). */
  markRefunded: (id: string, paymentId: string, reason: string) =>
    apiClient.post<AdminOrderDetail>(`/admin/orders/${enc(id)}/payments/${enc(paymentId)}/mark-refunded`, { reason }),
  /** Downloads the CSV with the sign-in token (a plain link wouldn't send it). */
  downloadOrdersCsv: async (q: AdminOrderQuery): Promise<void> => {
    const { page: _p, pageSize: _s, ...filters } = q;
    const base = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '');
    const token = getSession()?.token;
    const res = await fetch(`${base}/admin/orders.csv${query(filters)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: 'include' });
    if (!res.ok) throw new ApiError(res.status, 'Could not export the orders. Try again.', 'EXPORT_FAILED');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'orders.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  // Menu
  reorderCategories: (ids: string[]) => apiClient.put<AdminCategory[]>('/admin/categories/order', { ids }),
  /** Cropped 4:3 photo as 960x720 and 480x360 WebP (base64, no data: prefix). */
  uploadMenuPhoto: (large: string, small: string) => apiClient.post<UploadedImage>('/admin/uploads/menu-photo', { large, small }),

  // Staff
  createStaff: (input: StaffCreateInput) => apiClient.post<StaffPasswordResult>('/admin/staff', input),
  updateStaff: (id: string, patch: { role?: StaffRole; isActive?: boolean; fullName?: string }) => apiClient.patch<AdminStaffRow>(`/admin/staff/${enc(id)}`, patch),
  resetStaffPassword: (id: string) => apiClient.post<StaffPasswordResult>(`/admin/staff/${enc(id)}/reset-password`),

  // Contact messages
  messages: (q: { status: 'new' | 'handled' | 'all'; page: number; pageSize?: number }) => apiClient.get<Page<ContactMessageRow>>(`/admin/messages${query(q)}`),
  setMessageHandled: (id: string, handled: boolean) => apiClient.patch<ContactMessageRow>(`/admin/messages/${enc(id)}`, { handled }),
};
