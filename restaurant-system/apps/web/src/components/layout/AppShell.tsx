/**
 * Page frame: TopBar, centered content, and (on the Menu, Bag and Orders screens) the BottomNav.
 * Content is centered and widens on tablet and desktop.
 */
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Seo } from '@/lib/seo';
import { SiteFooter } from './SiteFooter';
import { BottomNav } from './BottomNav';
import { TopBar, type TopBarProps } from './TopBar';
import { PilotBanner } from '@/features/pilot/PilotBanner';

interface AppShellProps {
  title?: ReactNode;
  /** Extra TopBar options: back arrow, right slot. */
  topBar?: Omit<TopBarProps, 'title'>;
  /** Show the Menu / Bag / Orders tab bar. Only those three screens set this. */
  showBottomNav?: boolean;
  contentClassName?: string;
  /** Page title, description, noindex and JSON-LD for the document head. */
  seo?: Parameters<typeof Seo>[0];
  /** Site footer on desktop (hidden under the bottom nav on phones). Off for screens with a fixed action bar. */
  footer?: boolean;
  children: ReactNode;
}

export function AppShell({ title, topBar, showBottomNav = false, contentClassName, seo, footer = true, children }: AppShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-page">
      {seo && <Seo {...seo} />}
      <TopBar title={title} {...topBar} />
      <PilotBanner />
      <motion.main
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        className={cn(
          'mx-auto w-full max-w-5xl flex-1 px-5 pt-4 sm:px-6',
          showBottomNav ? 'pb-28' : 'pb-8',
          contentClassName,
        )}
      >
        {children}
      </motion.main>
      {footer && <SiteFooter className="hidden lg:block" bottomSpace={showBottomNav} />}
      {showBottomNav && <BottomNav />}
    </div>
  );
}
