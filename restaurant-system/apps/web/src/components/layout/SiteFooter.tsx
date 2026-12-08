/**
 * Site footer: brand (with social icons), Help, Legal and Visit us, then a bottom bar with the copyright and the
 * accepted payment methods. Every contact detail comes from restaurant_settings (GET /restaurant) through
 * lib/contact.ts and is shown only when it is set; setup placeholders are never shown.
 * Shown on desktop pages, on Login and on the static pages. On phones it is hidden under the bottom nav except
 * on the static pages (the caller decides with className).
 * Layout: four columns on desktop (aligned to one top line), two on tablet, stacked on phones.
 */
import { BRAND, MOBILE_PROVIDER_LABELS, type RestaurantInfo } from '@studio-cafe/shared';
import { Clock, ExternalLink, Facebook, Instagram, Mail, MapPin, Phone, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { buttonClassName } from '@/components/ui/Button';
import { FeedbackSheet } from '@/features/pilot/FeedbackSheet';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { t } from '@/i18n';
import { cn } from '@/lib/cn';
import { configuredMapsHref, formatPhoneDisplay, hoursText, mailtoHref, openStatus, publicAddress, telHref, whatsappGreeting, whatsappHref } from '@/lib/contact';
import { paths } from '@/lib/paths';
import { LanguageSwitcher } from './LanguageSwitcher';
import { InstallPrompt } from '@/components/pwa/InstallPrompt';

/** TikTok has no Lucide icon; a simple line glyph in the same style. */
function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
      <path d="M14 3c.4 2.6 2.2 4.4 5 4.6" />
    </svg>
  );
}

/** WhatsApp glyph (speech bubble with a handset), monochrome line style to match Lucide. */
export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.4z" />
      <path d="M9 8.8c0 3.3 2.9 6.2 6.2 6.2l1-1.4-1.9-.9-.8.8a4.6 4.6 0 0 1-2.2-2.2l.8-.8-.9-1.9z" />
    </svg>
  );
}

/** Real links only: quiet ink-soft text, underlined on hover and keyboard focus, visible focus ring, 44px on touch. */
const linkClass =
  'inline-flex min-h-[32px] items-center gap-2 rounded-input text-small text-ink-soft underline-offset-4 transition-colors duration-fast ease-brand ' +
  'hover:text-ink hover:underline focus-visible:text-ink focus-visible:underline ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink [@media(pointer:coarse)]:min-h-[44px]';
/** Plain text rows (not links): never underlined. */
const textRow = 'flex items-start gap-2 text-small text-ink-soft';

function Column({ title, children, label }: { title: string; children: ReactNode; label?: string }) {
  return (
    <div className="min-w-0">
      <h2 className="eyebrow">{title}</h2>
      <ul className="mt-3 space-y-1.5 [@media(pointer:coarse)]:space-y-0" aria-label={label}>
        {children}
      </ul>
    </div>
  );
}

/** Re-render every minute so the open/closed pill stays current. */
function useMinuteTick(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** "MTN Mobile Money, Airtel Money, Visa and Mastercard": only the mobile networks enabled in settings. */
export function acceptedMethods(info: RestaurantInfo | null | undefined): string[] {
  const mobile = (info?.enabledMobileProviders ?? []).map((p) => (p === 'MTN' ? 'MTN Mobile Money' : MOBILE_PROVIDER_LABELS[p]));
  return [...mobile, 'Visa', 'Mastercard'];
}
const listText = (items: string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

interface SiteFooterProps {
  className?: string;
  /** For tests and previews (Admin > Settings); normally read from GET /restaurant. */
  info?: RestaurantInfo | null;
  /** Extra space at the bottom (e.g. above a fixed bottom nav). */
  bottomSpace?: boolean;
  /** Admin preview: no feedback sheet, no language switcher. */
  preview?: boolean;
}

export function SiteFooter({ className, info: given, bottomSpace = false, preview = false }: SiteFooterProps) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const fetched = useRestaurantInfo();
  const info = given === undefined ? fetched : given;
  const now = useMinuteTick();
  const name = info?.name ?? BRAND.name;
  const contact = info?.contact;
  const address = publicAddress(info);
  const maps = configuredMapsHref(info);
  const phone = contact?.phone ?? null;
  const tel = telHref(phone);
  const whatsapp = whatsappHref(contact?.whatsapp, whatsappGreeting(BRAND.name));
  const mailto = mailtoHref(contact?.email);
  const hours = hoursText(info);
  const status = openStatus(info, now);
  const methods = info ? acceptedMethods(info) : [];
  const social: { href: string; label: string; icon: LucideIcon | typeof TikTokIcon }[] = [
    { href: info?.social?.instagram ?? '', label: 'Instagram', icon: Instagram },
    { href: info?.social?.facebook ?? '', label: 'Facebook', icon: Facebook },
    { href: info?.social?.tiktok ?? '', label: 'TikTok', icon: TikTokIcon },
  ].filter((s) => /^https:\/\//.test(s.href));

  return (
    <footer className={cn('border-t border-border bg-surface print:hidden', bottomSpace && 'pb-40', className)} aria-labelledby="site-footer-title" data-testid="site-footer">
      <h2 id="site-footer-title" className="sr-only">
        {t('siteFooter.about')}
        {name}
      </h2>
      <div className="mx-auto grid max-w-6xl items-start gap-x-8 gap-y-10 px-5 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.3fr_1fr_1fr_1.4fr]">
        <div className="min-w-0">
          <Link to={paths.menu} className="inline-flex items-center gap-3 rounded-input focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
            <img src="/logo-mark.svg" alt="" width={40} height={40} className="h-10 w-10" />
            <span className="font-serif text-h3 font-semibold text-ink">{name}</span>
          </Link>
          <p className="mt-3 max-w-xs text-small text-ink-soft">{t('siteFooter.seasonalPlatesSmallBatchBrews')}</p>
          {social.length > 0 && (
            <ul className="mt-4 flex gap-2" aria-label={t('siteFooter.socialMedia')} data-testid="footer-social">
              {social.map(({ href, label, icon: Icon }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${name} on ${label}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-border-strong bg-white text-ink transition-colors duration-fast ease-brand hover:border-ink-muted hover:bg-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                  >
                    <Icon className="h-5 w-5" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Column title={t('siteFooter.help')}>
          {tel && (
            <li>
              <a href={tel} className={linkClass}>
                Call us
              </a>
            </li>
          )}
          <li>
            <Link to={paths.contact} className={linkClass}>
              {t('siteFooter.contact')}
            </Link>
          </li>
          <li>
            <Link to={paths.faq} className={linkClass}>
              FAQ
            </Link>
          </li>
          <li>
            <Link to={paths.orders} className={linkClass}>
              {t('siteFooter.trackOrder')}
            </Link>
          </li>
          {!preview && (
            <li>
              <button type="button" className={linkClass} onClick={() => setFeedbackOpen(true)}>
                Give feedback
              </button>
            </li>
          )}
        </Column>

        <Column title={t('siteFooter.legal')}>
          <li>
            <Link to={paths.terms} className={linkClass}>
              {t('siteFooter.terms')}
            </Link>
          </li>
          <li>
            <Link to={paths.privacy} className={linkClass}>
              {t('siteFooter.privacy')}
            </Link>
          </li>
          <li>
            <Link to={paths.refunds} className={linkClass}>
              {t('siteFooter.refunds')}
            </Link>
          </li>
        </Column>

        <Column title={t('siteFooter.visitUs')}>
          {address && (
            <li className={cn(textRow, 'flex-wrap')} data-testid="footer-address">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{address}</span>
              {maps && (
                <a href={maps} target="_blank" rel="noopener noreferrer" className={cn(linkClass, 'basis-full pl-6')}>
                  Open in Maps <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="sr-only">{t('siteFooter.opensMap')}</span>
                </a>
              )}
            </li>
          )}
          {tel && (
            <li>
              <a href={tel} className={cn(linkClass, 'tabular-nums')} data-testid="footer-phone">
                <Phone className="h-4 w-4 shrink-0" aria-hidden="true" /> {formatPhoneDisplay(phone)}
              </a>
            </li>
          )}
          {mailto && (
            <li>
              <a href={mailto} className={cn(linkClass, 'break-all')} data-testid="footer-email">
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" /> {contact?.email}
              </a>
            </li>
          )}
          {hours && (
            <li className={cn(textRow, 'flex-wrap py-1')} data-testid="footer-hours">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{hours}</span>
              {status && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold',
                    status.isOpen ? 'bg-success-bg text-success' : 'bg-fill text-ink-soft',
                  )}
                  data-testid="footer-open-status"
                >
                  <span className={cn('h-2 w-2 rounded-full', status.isOpen ? 'bg-success' : 'bg-ink-muted')} aria-hidden="true" />
                  {status.text}
                </span>
              )}
            </li>
          )}
          {whatsapp && (
            <li className="pt-1">
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClassName('secondary', 'compact', 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink [@media(pointer:coarse)]:min-h-[44px]')}
                data-testid="footer-whatsapp"
              >
                <WhatsAppIcon className="h-4 w-4" /> Chat on WhatsApp
              </a>
            </li>
          )}
        </Column>
      </div>

      <div className="mx-auto max-w-6xl px-5 sm:px-6">
        <div className="flex flex-col gap-2 border-t border-border py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="text-xs text-ink-soft" data-testid="footer-copyright">
            © {now.getFullYear()} {name}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {methods.length > 0 && (
              <p className="text-xs text-ink-soft" data-testid="footer-payments">
                {info?.onlinePaymentsEnabled === false ? 'Pay at the counter · online payment opens soon' : `We accept ${listText(methods)}`}
              </p>
            )}
            {!preview && <InstallPrompt source="footer" variant="ghost" className="-ml-3 sm:ml-0" />}
            {!preview && <LanguageSwitcher className="-mr-3" />}
          </div>
        </div>
      </div>
      {!preview && <FeedbackSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />}
    </footer>
  );
}
