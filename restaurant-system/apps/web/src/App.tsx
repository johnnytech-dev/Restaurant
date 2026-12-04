import { MotionConfig } from 'framer-motion';
import { Fragment, useEffect, type ReactNode } from 'react';
import { useLanguage } from '@/i18n';
import { CurrencyProvider } from '@/lib/currency';
import { BrowserRouter, useRoutes } from 'react-router-dom';
import { useCartStore } from '@/features/cart/cart.store';
import { ScrollManager } from '@/lib/ScrollManager';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TableSync } from '@/features/table/TableSync';
import { ConnectionBanner, UpdateToast } from '@/pwa/AppChrome';
import { ConsentBanner, PageViewTracker } from '@/pwa/ConsentBanner';
import { connectSocket } from '@/lib/socket';
import { routes } from './routes';

function AppRoutes() {
  return useRoutes(routes);
}

/** Changing language re-mounts the app inside the router so every t() call re-renders. Cart, sign-in
 * and table live in stores, so nothing is lost, and the URL stays the same. */
function LanguageScope({ children }: { children: ReactNode }) {
  return <Fragment key={useLanguage()}>{children}</Fragment>;
}

export default function App() {
  // The cart is restored from localStorage instantly; this re-syncs it with the server (or mock).
  useEffect(() => {
    void useCartStore.getState().load();
    connectSocket();
  }, []);

  return (
    // reducedMotion="user" turns off Framer Motion transforms when the OS asks for reduced motion.
    <MotionConfig reducedMotion="user">
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <CurrencyProvider>
        <LanguageScope>
          <ScrollManager />
          <TableSync />
          <ConnectionBanner />
          <UpdateToast />
          <ConsentBanner />
          <PageViewTracker />
          <ErrorBoundary>
            <AppRoutes />
          </ErrorBoundary>
        </LanguageScope>
        </CurrencyProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}
