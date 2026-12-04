/**
 * Frame for the sign-in screens: a centered card with the brand mark on a warm surface, plus a
 * full-height food photo brand panel on desktop. The photo is decorative (hidden from screen readers).
 */
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { cn } from '@/lib/cn';

import { t } from '@/i18n';
const BRAND_PHOTO = '/images/menu/truffle-ricotta-bruschetta';

/** The brand mark (coffee cup on the orange tile), decorative: the page title names the restaurant. */
export function Monogram({ className }: { className?: string }) {
  return <img src="/logo-mark.svg" alt="" aria-hidden="true" width={56} height={56} className={cn('h-14 w-14', className)} />;
}

interface AuthLayoutProps {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Shown above the card, e.g. a back link. */
  top?: ReactNode;
  /** Shown under the card (quiet footer). */
  footer?: ReactNode;
}

export function AuthLayout({ title, subtitle, children, top, footer }: AuthLayoutProps) {
  return (
    <>
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Desktop brand panel */}
      <aside aria-hidden="true" className="relative hidden overflow-hidden lg:block">
        <img
          src={`${BRAND_PHOTO}-960.webp`}
          srcSet={`${BRAND_PHOTO}-480.webp 480w, ${BRAND_PHOTO}-960.webp 960w`}
          sizes="50vw"
          alt=""
          width={960}
          height={720}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/35 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <p className="font-serif text-display font-semibold">{t('authLayout.brandName')}</p>
          <p className="mt-3 max-w-md text-body text-white/85">{t('authLayout.seasonalPlatesSmallBatchBrews')}</p>
        </div>
      </aside>

      <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-[440px]">
          {top && <div className="mb-4">{top}</div>}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-sheet border border-border bg-white px-5 py-8 shadow-md sm:px-8 sm:py-10"
          >
            <header className="flex flex-col items-center text-center">
              <Link to="/menu" aria-label={t('authLayout.brandNameMenu')} className="rounded-full">
                <Monogram />
              </Link>
              <h1 className="mt-5 text-h1 font-semibold text-ink">{title}</h1>
              {subtitle && <div className="mt-2 text-body text-ink-soft">{subtitle}</div>}
            </header>
            <div className="mt-7">{children}</div>
          </motion.div>
          {footer && <div className="mt-6 text-center">{footer}</div>}
        </div>
      </main>
    </div>
    <SiteFooter />
    </>
  );
}
