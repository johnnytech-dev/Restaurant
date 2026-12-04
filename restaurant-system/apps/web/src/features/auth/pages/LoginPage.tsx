import { AnimatePresence, motion } from 'framer-motion';
import { Lock, Utensils } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button } from '@/components/ui';
import { paths, withTable } from '@/lib/paths';
import { parseTableParam } from '@/lib/table';
import { useTableStore } from '@/features/table/table';
import type { GuestRouteState, LoginRouteState } from '@/types';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { restaurantJsonLd, Seo } from '@/lib/seo';
import { AuthLayout } from '../components/AuthLayout';
import { EmailForm } from '../components/EmailForm';
import { LoginTabs, loginPanelId, loginTabId, type LoginMethod } from '../components/LoginTabs';
import { PhoneForm } from '../components/PhoneForm';

import { t } from '@/i18n';
/** /login: phone or email sign-in, or continue as a guest. */
export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const storedTable = useTableStore((s) => s.table);
  const table = parseTableParam(searchParams.get('table')) ?? storedTable;
  const routeState = useLocation().state as LoginRouteState | null;
  // Set by "Change number" / back on the verify screen.
  const returningPhone = routeState?.phone;
  // Where to go after sign-in: kept from the verify screen, or the page a guard sent us from.
  const returnTo =
    routeState?.returnTo ?? searchParams.get('returnTo') ?? (routeState?.from ? `${routeState.from.pathname}${routeState.from.search ?? ''}` : null);

  const [method, setMethod] = useState<LoginMethod>('phone');
  const info = useRestaurantInfo();
  const [apiError, setApiError] = useState<string | null>(null);

  function handleMethodChange(next: LoginMethod) {
    setMethod(next);
    setApiError(null);
  }

  function continueAsGuest() {
    const state: GuestRouteState = { guest: true };
    // Keep the table number so the menu knows this is a dine-in order.
    navigate(withTable(paths.menu, table), { state });
  }

  return (
    <AuthLayout
      title={t('loginPage.welcomeBack')}
      subtitle={t('loginPage.signInToOrderOr')}
      footer={
        <>
          <p className="text-small text-ink-soft">
            {t('loginPage.newHere')}{' '}
            <Link
              to={paths.register}
              className="inline-flex min-h-tap items-center font-semibold text-ink underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:decoration-orange-600"
            >
              {t('loginPage.createAccount')}</Link>
          </p>
          <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-ink-soft">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            {t('loginPage.secureSignIn')}</p>
        </>
      }
    >
      <Seo title={t('loginPage.signIn')} path="/login" jsonLd={info ? restaurantJsonLd(info) : null} />
      <section aria-label={t('loginPage.signIn')}>
        {apiError && <Alert className="mb-4">{apiError}</Alert>}

        <LoginTabs value={method} onChange={handleMethodChange} />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={method}
            id={loginPanelId}
            role="tabpanel"
            aria-labelledby={loginTabId(method)}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            className="mt-6"
          >
            {method === 'phone' ? (
              <PhoneForm onApiError={setApiError} initialPhone={returningPhone} table={table} returnTo={returnTo} />
            ) : (
              <EmailForm onApiError={setApiError} table={table} returnTo={returnTo} />
            )}
          </motion.div>
        </AnimatePresence>
      </section>

      <div className="my-6 flex items-center gap-3" role="separator" aria-label="or">
        <span className="h-px flex-1 bg-border" />
        <span className="text-small text-ink-muted" aria-hidden="true">
          or
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>

      <Button variant="secondary" size="lg" fullWidth leftIcon={<Utensils className="h-4 w-4" aria-hidden="true" />} onClick={continueAsGuest}>
        {table ? `Order as guest (Table ${table})` : t('loginPage.orderAsGuest')}
      </Button>
    </AuthLayout>
  );
}
