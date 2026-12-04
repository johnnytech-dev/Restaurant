/**
 * Route table. Public routes are open to guests; staff routes are wrapped in
 * <RequireRole>, which sends signed-out visitors to /login and shows a 403 page
 * to anyone signed in with the wrong role (e.g. a diner opening /kitchen).
 */
import { Role } from '@studio-cafe/shared';
import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, useLocation, type RouteObject } from 'react-router-dom';
import { ForbiddenPage } from '@/components/layout/ForbiddenPage';
import { Skeleton, Spinner } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
// Code-split like every other screen, so the menu's first load doesn't carry the sign-in forms.
const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
import { paths } from '@/lib/paths';

const VerifyOtpPage = lazy(() => import('@/features/auth/pages/VerifyOtpPage'));
const RegisterPage = lazy(() => import('@/features/auth/pages/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const ChangePasswordPage = lazy(() => import('@/features/auth/pages/ChangePasswordPage'));
const MenuPage = lazy(() => import('@/features/menu/pages/MenuPage'));
const ItemDetailPage = lazy(() => import('@/features/menu/pages/ItemDetailPage'));
const CartPage = lazy(() => import('@/features/cart/pages/CartPage'));
const CheckoutPage = lazy(() => import('@/features/checkout/pages/CheckoutPage'));
const PaymentPage = lazy(() => import('@/features/checkout/pages/PaymentPage'));
const OrdersPage = lazy(() => import('@/features/orders/pages/OrdersPage'));
const OrderTrackingPage = lazy(() => import('@/features/orders/pages/OrderTrackingPage'));
const ReceiptPage = lazy(() => import('@/features/orders/pages/ReceiptPage'));
const KitchenQueuePage = lazy(() => import('@/features/kitchen/pages/KitchenQueuePage'));
const RiderOrdersPage = lazy(() => import('@/features/rider/pages/RiderOrdersPage'));
const AdminLayout = lazy(() => import('@/features/admin/components/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminOverviewPage = lazy(() => import('@/features/admin/pages/DashboardPage'));
const AdminQrPage = lazy(() => import('@/features/admin/pages/QrCodesPage'));
const AdminMessagesPage = lazy(() => import('@/features/admin/pages/MessagesPage'));
const AdminOrdersManager = lazy(() => import('@/features/admin/pages/OrdersPage'));
const AdminStaffManager = lazy(() => import('@/features/admin/pages/StaffPage'));
const AdminMenuPage = lazy(() => import('@/features/admin/pages/MenuItemsPage'));
const AdminCategoriesPage = lazy(() => import('@/features/admin/pages/CategoriesPage'));
const AdminSettingsPage = lazy(() => import('@/features/admin/pages/SettingsPage'));
const AdminReportsPage = lazy(() => import('@/features/admin/pages/ReportsPage'));
const adminList = (name: 'PaymentsPage' | 'CustomersPage') =>
  lazy(() => import('@/features/admin/pages/ListPages').then((m) => ({ default: m[name] })));
const AdminPaymentsPage = adminList('PaymentsPage');
const AdminCustomersPage = adminList('CustomersPage');

const LandingPage = lazy(() => import('@/features/landing/LandingPage'));
const ContactPage = lazy(() => import('@/features/site/pages/ContactPage'));
const FaqPage = lazy(() => import('@/features/site/pages/FaqPage'));
const legal = (name: 'TermsPage' | 'PrivacyPage' | 'RefundsPage') => lazy(() => import('@/features/site/pages/LegalPage').then((m) => ({ default: m[name] })));
const TermsPage = legal('TermsPage');
const PrivacyPage = legal('PrivacyPage');
const RefundsPage = legal('RefundsPage');
const status = (name: 'NotFoundPage' | 'ClosedPage') => lazy(() => import('@/features/site/pages/StatusPages').then((m) => ({ default: m[name] })));
const NotFoundPage = status('NotFoundPage');
const ClosedPage = status('ClosedPage');

const DesignPage = import.meta.env.DEV ? lazy(() => import('@/features/design/DesignPage')) : null;

/** While a page's code loads: the shape of a page (top bar, heading, cards) instead of a spinner. */
function PageFallback() {
  return (
    <div className="min-h-dvh bg-page" aria-busy="true">
      <span className="sr-only">
        <Spinner label="Loading" />
      </span>
      <div className="h-14 border-b border-border bg-white" aria-hidden="true" />
      <div className="mx-auto max-w-5xl space-y-4 px-5 pt-6 sm:px-6" aria-hidden="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
        <div className="grid gap-3 pt-2 sm:grid-cols-2 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-card" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function RequireRole({ roles, children }: { roles: readonly Role[]; children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return <Navigate to={paths.login} replace state={{ from: location }} />;
  if (!roles.includes(user.role)) return <ForbiddenPage />;
  return <>{children}</>;
}

/** Wraps a lazy page in Suspense and, when roles are given, in a role guard. */
function page(element: ReactNode, roles?: readonly Role[]) {
  const content = <Suspense fallback={<PageFallback />}>{element}</Suspense>;
  return roles ? <RequireRole roles={roles}>{content}</RequireRole> : content;
}

/** "/": the public landing page; signed-in staff go straight to their screen. Diners can still open /menu directly. */
export function HomeRoute() {
  const { user } = useAuth();
  if (user?.role === Role.KITCHEN) return <Navigate to={paths.kitchen} replace />;
  if (user?.role === Role.ADMIN) return <Navigate to={paths.admin} replace />;
  if (user?.role === Role.RIDER) return <Navigate to={paths.rider} replace />;
  return page(<LandingPage />);
}

const STAFF_KITCHEN = [Role.KITCHEN, Role.ADMIN] as const;
const STAFF_RIDER = [Role.RIDER, Role.ADMIN] as const;
const ADMIN_ONLY = [Role.ADMIN] as const;

export const routes: RouteObject[] = [
  { path: '/', element: <HomeRoute /> },

  // Auth
  { path: paths.login, element: page(<LoginPage />) },
  { path: paths.verifyOtp, element: page(<VerifyOtpPage />) },
  { path: paths.register, element: page(<RegisterPage />) },
  { path: paths.forgotPassword, element: page(<ForgotPasswordPage />) },
  { path: paths.changePassword, element: page(<ChangePasswordPage />) },

  // Diner flow (guests allowed)
  { path: paths.menu, element: page(<MenuPage />) },
  { path: paths.menuItem(), element: page(<ItemDetailPage />) },
  { path: paths.cart, element: page(<CartPage />) },
  { path: paths.checkout, element: page(<CheckoutPage />) },
  { path: paths.payment(), element: page(<PaymentPage />) },
  { path: paths.orders, element: page(<OrdersPage />) },
  { path: paths.orderTracking(), element: page(<OrderTrackingPage />) },
  { path: paths.receipt(), element: page(<ReceiptPage />) },

  // Staff
  { path: paths.kitchen, element: page(<KitchenQueuePage />, STAFF_KITCHEN) },
  { path: paths.rider, element: page(<RiderOrdersPage />, STAFF_RIDER) },
  // Admin dashboard: one ADMIN-only layout (sidebar) around every /admin page.
  // The API checks the ADMIN role again on every /api/admin request.
  {
    path: paths.admin,
    element: page(<AdminLayout />, ADMIN_ONLY),
    children: [
      { index: true, element: <Suspense fallback={<PageFallback />}><AdminOverviewPage /></Suspense> },
      ...(
        [
          [paths.adminMenu, <AdminMenuPage key="menu" />],
          [paths.adminCategories, <AdminCategoriesPage key="categories" />],
          [paths.adminOrders, <AdminOrdersManager key="orders" />],
          [paths.adminQr, <AdminQrPage key="qr" />],
          [paths.adminMessages, <AdminMessagesPage key="messages" />],
          [paths.adminPayments, <AdminPaymentsPage key="payments" />],
          [paths.adminCustomers, <AdminCustomersPage key="customers" />],
          [paths.adminStaff, <AdminStaffManager key="staff" />],
          [paths.adminSettings, <AdminSettingsPage key="settings" />],
          [paths.adminReports, <AdminReportsPage key="reports" />],
        ] as const
      ).map(([path, element]) => ({ path, element: <Suspense fallback={<PageFallback />}>{element}</Suspense> })),
    ],
  },

  // Design system showcase: development builds only (the import is dropped from production bundles).
  ...(DesignPage ? [{ path: '/design', element: page(<DesignPage />) }] : []),

  // Public information pages
  { path: paths.terms, element: page(<TermsPage />) },
  { path: paths.privacy, element: page(<PrivacyPage />) },
  { path: paths.refunds, element: page(<RefundsPage />) },
  { path: paths.contact, element: page(<ContactPage />) },
  { path: paths.faq, element: page(<FaqPage />) },
  { path: paths.closed, element: page(<ClosedPage />) },

  // Anything else: the branded 404 page (was a redirect to sign-in).
  { path: '*', element: page(<NotFoundPage />) },
];
