/**
 * Sticky header: optional back button on the left, centered title, and an optional
 * slot on the right (cart shortcut or profile on later screens).
 */
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, type To } from 'react-router-dom';
import { LanguageSwitcher } from './LanguageSwitcher';
import { cn } from '@/lib/cn';
import { paths } from '@/lib/paths';
import { isStandalone } from '@/pwa/pwa';

/** Bottom-nav tabs: top-level screens that need no back arrow. */
const TAB_PATHS = new Set<string>(['/', paths.menu, paths.cart, paths.orders]);

/**
 * The installed app (standalone) has no browser back button on iOS. On screens without their own
 * back arrow, show one that goes back in the app's history, if there is any.
 */
function useStandaloneBack(): (() => void) | null {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (!isStandalone() || idx < 1 || TAB_PATHS.has(pathname)) return null;
  return () => navigate(-1);
}

export interface TopBarProps {
  title?: ReactNode;
  /** Where the back arrow goes. No arrow when omitted. */
  backTo?: To;
  /** Router state passed with the back navigation. */
  backState?: unknown;
  /** Accessible name for the back arrow. */
  backLabel?: string;
  /** Right-hand slot, e.g. a cart or profile button. Leave empty on focused flows like sign-in. */
  right?: ReactNode;
  /** Extra classes for the header, e.g. hiding it on phones when a page has its own floating back button. */
  className?: string;
}

/** True once the page has scrolled, so the sticky header can lift with a shadow. */
function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 4);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return scrolled;
}

export function TopBar({ title, backTo, backState, backLabel = 'Go back', right, className }: TopBarProps) {
  const scrolled = useScrolled();
  const standaloneBack = useStandaloneBack();
  return (
    <header
      className={cn(
        'sticky top-0 z-20 border-b bg-white/95 transition-[box-shadow,border-color] duration-base ease-brand print:hidden',
        scrolled ? 'border-border shadow-md' : 'border-transparent',
        className,
      )}
    >
      {/* 1fr | auto | 1fr keeps the title centered whatever sits on either side. */}
      <div className="mx-auto grid h-14 max-w-5xl grid-cols-[minmax(44px,1fr)_auto_minmax(44px,1fr)] items-center gap-2 px-3 sm:px-4">
        {backTo !== undefined ? (
          <Link
            to={backTo}
            state={backState}
            aria-label={backLabel}
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
        ) : (
          <span className="flex items-center">
            {standaloneBack && (
              <button
                type="button"
                onClick={standaloneBack}
                aria-label={backLabel}
                data-testid="standalone-back"
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors duration-fast ease-brand [@media(hover:hover)]:hover:bg-fill"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <LanguageSwitcher compact />
          </span>
        )}
        <p className="max-w-[60vw] truncate text-center text-base font-semibold text-ink">{title}</p>
        <div className="flex justify-end">{right}</div>
      </div>
    </header>
  );
}
