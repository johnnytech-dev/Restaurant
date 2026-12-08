/**
 * Admin shell: sidebar on desktop and tablets, a top bar with a slide-out menu on phones.
 * The whole /admin tree is wrapped in RequireRole(ADMIN) in routes.tsx, and every /api/admin
 * endpoint checks the role again on the server.
 */
import {
  BarChart3,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu as MenuIcon,
  Settings,
  Shapes,
  ShoppingBag,
  UserCog,
  Users,
  UtensilsCrossed,
  X,
  QrCode,
  MessageSquare,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Alert } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { cn } from '@/lib/cn';
import { USE_MOCK_API } from '@/lib/config';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { InstallPrompt } from '@/components/pwa/InstallPrompt';

import { BRAND } from '@studio-cafe/shared';
type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };

const NAV: NavItem[] = [
  { to: paths.admin, label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: paths.adminOrders, label: 'Orders', icon: ShoppingBag },
  { to: paths.adminMenu, label: 'Menu', icon: UtensilsCrossed },
  { to: paths.adminQr, label: 'QR codes', icon: QrCode },
  { to: paths.adminStaff, label: 'Staff', icon: UserCog },
  { to: paths.adminSettings, label: 'Settings', icon: Settings },
];

/** Secondary pages, still one tap away. */
const MORE: NavItem[] = [
  { to: paths.adminMessages, label: 'Messages', icon: MessageSquare },
  { to: paths.adminCategories, label: 'Categories', icon: Shapes },
  { to: paths.adminPayments, label: 'Payments', icon: CreditCard },
  { to: paths.adminCustomers, label: 'Customers', icon: Users },
  { to: paths.adminReports, label: 'Reports', icon: BarChart3 },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex min-h-[44px] items-center gap-3 rounded px-3 text-[15px] font-medium transition-colors',
    isActive ? 'bg-orange-100 text-ink shadow-[inset_3px_0_0_theme(colors.orange.500)]' : 'text-ink-soft hover:bg-fill hover:text-ink',
  );

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-5 py-5">
        <Link to={paths.admin} onClick={onNavigate} className="font-serif text-xl font-semibold text-ink">
          {BRAND.name}
        </Link>
        <p className="mt-0.5 eyebrow">Administration</p>
      </div>
      <nav aria-label="Admin" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink to={to} end={end} onClick={onNavigate} className={navLinkClass}>
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
        <p className="mt-6 px-3 eyebrow">More</p>
        <ul className="mt-1 space-y-1">
          {MORE.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} onClick={onNavigate} className={navLinkClass}>
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" strokeWidth={1.75} />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-6 border-t border-border pt-4">
          <Link to={paths.kitchen} onClick={onNavigate} className="flex min-h-[44px] items-center gap-3 rounded px-3 text-[15px] font-medium text-ink-soft hover:bg-fill hover:text-ink">
            <ChefHat className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} /> Kitchen display
          </Link>
        </div>
      </nav>
      <div className="border-t border-border px-3 py-3">
        <p className="truncate px-3 text-sm font-medium text-ink">{user?.fullName || 'Administrator'}</p>
        <button
          type="button"
          onClick={() => {
            signOut();
            navigate(paths.login, { replace: true });
          }}
          className="mt-1 flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-[15px] font-medium text-ink-soft hover:bg-fill hover:text-ink"
        >
          <LogOut className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} /> Logout
        </button>
      </div>
    </div>
  );
}

/** Desktop: sticky header with the restaurant name and the signed-in user's menu. */
function DesktopHeader() {
  const info = useRestaurantInfo();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-20 hidden h-14 items-center justify-between border-b border-border bg-white/95 px-8 backdrop-blur lg:flex print:hidden">
      <p className="font-serif text-lg font-semibold text-ink">{info?.name ?? BRAND.name}</p>
      <div className="relative">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu" className="flex min-h-[40px] items-center gap-2 rounded px-3 text-sm font-medium text-ink hover:bg-fill">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-100 text-xs font-semibold text-ink" aria-hidden="true">
            {(user?.fullName || 'A').slice(0, 1).toUpperCase()}
          </span>
          {user?.fullName || 'Administrator'}
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
        {open && (
          <div role="menu" className="absolute right-0 mt-1 w-48 rounded border border-border bg-white py-1 shadow-lg" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
            <Link role="menuitem" to={paths.kitchen} className="flex min-h-[40px] items-center px-3 text-sm text-ink hover:bg-fill" onClick={() => setOpen(false)}>
              Kitchen display
            </Link>
            <Link role="menuitem" to={paths.menu} className="flex min-h-[40px] items-center px-3 text-sm text-ink hover:bg-fill" onClick={() => setOpen(false)}>
              View the website
            </Link>
            <InstallPrompt
              source="account"
              role="menuitem"
              variant="ghost"
              className="min-h-[40px] w-full justify-start rounded-none px-3 text-sm font-normal"
              onDone={() => setOpen(false)}
            />
            <button
              role="menuitem"
              type="button"
              className="flex min-h-[40px] w-full items-center px-3 text-left text-sm text-ink hover:bg-fill"
              onClick={() => {
                signOut();
                navigate(paths.login, { replace: true });
              }}
            >
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

export function AdminLayout() {
  const info = useRestaurantInfo();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const current = [...NAV, ...MORE].find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  return (
    <div className="min-h-dvh bg-surface lg:flex">
      <Seo title={current ? `${current.label} · Admin` : 'Admin'} noindex />
      <aside className="hidden w-64 shrink-0 border-r border-border bg-white lg:sticky lg:top-0 lg:block lg:h-dvh">
        <SidebarContent />
      </aside>

      {/* Phones and small tablets */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-white px-4 py-2 lg:hidden">
        <button type="button" onClick={() => setOpen(true)} aria-label="Open admin menu" aria-expanded={open} className="flex h-11 w-11 items-center justify-center rounded hover:bg-orange-100">
          <MenuIcon className="h-6 w-6" aria-hidden="true" />
        </button>
        <span className="font-semibold text-ink">{current?.label ?? 'Admin'}</span>
        <span className="w-11" />
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-lg">
            <button type="button" onClick={() => setOpen(false)} aria-label="Close admin menu" className="absolute right-2 top-3 flex h-10 w-10 items-center justify-center rounded hover:bg-orange-100">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1">
        {info?.prelaunch && (
          <div role="status" data-testid="prelaunch-ribbon" className="bg-ink px-4 py-1.5 text-center text-xs font-semibold tracking-wide text-white">
            PRE-LAUNCH MODE · online payments and SMS are off (set PRELAUNCH=false once the accounts are ready)
          </div>
        )}
        {info?.paymentTestMode && (
          <div role="status" data-testid="test-mode-ribbon" className="bg-ink px-4 py-1.5 text-center text-xs font-semibold tracking-wide text-white">
            TEST MODE · payments use sandbox keys, no real money moves
          </div>
        )}
        <DesktopHeader />
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {USE_MOCK_API && (
            <Alert title="The admin dashboard needs the real API" className="mb-6">
              Set VITE_USE_MOCK_API=false in .env and restart, so changes are saved to the database.
            </Alert>
          )}
          <Outlet />
        </div>
      </main>
    </div>
  );
}
