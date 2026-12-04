/** Every route path in one place, so links and redirects never drift from routes.tsx. */
export const paths = {
  login: '/login',
  verifyOtp: '/verify-otp',
  register: '/register',
  forgotPassword: '/forgot-password',
  changePassword: '/change-password',
  menu: '/menu',
  menuItem: (itemId = ':itemId') => `/menu/${itemId}`,
  cart: '/cart',
  checkout: '/checkout',
  payment: (orderId = ':orderId') => `/payment/${orderId}`,
  orders: '/orders',
  orderTracking: (orderId = ':orderId') => `/orders/${orderId}`,
  receipt: (orderId = ':orderId') => `/orders/${orderId}/receipt`,
  kitchen: '/kitchen',
  // Public information pages
  terms: '/terms',
  privacy: '/privacy',
  refunds: '/refunds',
  contact: '/contact',
  faq: '/faq',
  closed: '/closed',
  rider: '/rider',
  admin: '/admin',
  adminMenu: '/admin/menu',
  adminCategories: '/admin/categories',
  adminOrders: '/admin/orders',
  adminPayments: '/admin/payments',
  adminCustomers: '/admin/customers',
  adminSettings: '/admin/settings',
  adminStaff: '/admin/staff',
  adminReports: '/admin/reports',
  adminQr: '/admin/qr',
  adminMessages: '/admin/messages',
} as const;

/** Appends ?table= to a path when a dine-in table is known, e.g. withTable('/menu', '04'). */
export function withTable(path: string, table: string | null | undefined): string {
  return table ? `${path}?table=${encodeURIComponent(table)}` : path;
}
