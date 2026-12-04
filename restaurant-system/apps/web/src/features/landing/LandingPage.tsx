/**
 * / : the public landing page. Hero, how it works, featured dishes, hours and location,
 * customer ratings, footer. A ?table= from a table's QR code shows a "You're at Table 04" banner.
 * Signed-in staff never see it (HomeRoute sends them to their screen).
 */
import type { MenuItemSummary } from '@studio-cafe/shared';
import { ArrowRight, Clock, CreditCard, MapPin, QrCode, Star, UtensilsCrossed } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { TopBar } from '@/components/layout/TopBar';
import { buttonClassName, Skeleton } from '@/components/ui';
import { DietaryBadges } from '@/components/ui';
import { DishThumb } from '@/features/menu/components/DishThumb';
import { MenuStatusPill } from '@/features/menu/components/MenuStatusPill';
import { menuService } from '@/features/menu/services/menuService';
import { RatingsBlock, useRatingsSummary } from '@/features/ratings/Ratings';
import { hoursText, mapsHref, publicAddress } from '@/lib/contact';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { useCurrentTable } from '@/features/table/table';
import { formatCents } from '@/lib/format';
import { paths, withTable } from '@/lib/paths';
import { Seo, restaurantJsonLd } from '@/lib/seo';

import { t } from '@/i18n';
/** The hero photo (bundled, 480w and 960w). Explicit size + aspect box = no layout shift. */
export const HERO_IMAGE = { base: '/images/menu/dry-aged-ribeye', width: 960, height: 720 };
export const FEATURED_COUNT = 6;

/** Step titles and texts are translation keys (resolved with t() when rendered). */
const STEPS = [
  { icon: QrCode, title: 'landingPage.step1Title', text: 'landingPage.step1Text' },
  { icon: CreditCard, title: 'landingPage.step2Title', text: 'landingPage.step2Text' },
  { icon: UtensilsCrossed, title: 'landingPage.step3Title', text: 'landingPage.step3Text' },
];

/** The first available dishes in sort order (the API returns items by sort_order, then name). */
export function pickFeatured(items: readonly MenuItemSummary[], count = FEATURED_COUNT): MenuItemSummary[] {
  return items.filter((i) => i.isAvailable).slice(0, count);
}

export default function LandingPage() {
  const table = useCurrentTable();
  const info = useRestaurantInfo();
  const ratings = useRatingsSummary();
  const [featured, setFeatured] = useState<MenuItemSummary[] | null>(null);
  const menuLink = withTable(paths.menu, table);
  const maps = mapsHref(info);

  useEffect(() => {
    let live = true;
    menuService.getItems().then(
      (items) => live && setFeatured(pickFeatured(items)),
      () => live && setFeatured([]),
    );
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <Seo
        description={t('landingPage.orderFromYourTableIn')}
        path="/"
        jsonLd={info ? restaurantJsonLd(info) : null}
      />
      <TopBar
        title={<span className="font-serif text-lg font-semibold">{t('landingPage.brandName')}</span>}
        right={
          <Link to={withTable(paths.login, table)} className="inline-flex min-h-[44px] items-center rounded-full px-3 text-small font-semibold text-ink [@media(hover:hover)]:hover:bg-fill">
            {t('landingPage.signIn')}</Link>
        }
      />

      <main className="flex-1">
        {table && (
          <section aria-label={t('landingPage.yourTable')} className="border-b border-orange-200 bg-orange-50" data-testid="table-banner">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-6">
              <p className="text-body font-semibold text-ink">
                {t('landingPage.youReAt')}<span className="tabular-nums">{t('landingPage.table')}{table}</span>
              </p>
              <Link to={menuLink} className={buttonClassName('primary', 'md')}>
                {t('landingPage.startOrdering')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}

        {/* 1. Hero */}
        <section aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-ink">
          <img
            src={`${HERO_IMAGE.base}-960.webp`}
            srcSet={`${HERO_IMAGE.base}-480.webp 480w, ${HERO_IMAGE.base}-960.webp 960w`}
            sizes="100vw"
            width={HERO_IMAGE.width}
            height={HERO_IMAGE.height}
            alt=""
            loading="eager"
            decoding="async"
            {...({ fetchpriority: 'high' } as Record<string, string>)}
            className="absolute inset-0 -z-10 h-full w-full object-cover"
          />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/90 via-ink/60 to-ink/25 md:bg-gradient-to-r md:from-ink/90 md:via-ink/60 md:to-ink/10" />
          <div className="mx-auto flex min-h-[460px] max-w-5xl flex-col justify-end px-5 pb-10 pt-24 sm:px-6 md:min-h-[520px] md:justify-center md:pb-16">
            <p className="text-small font-semibold uppercase tracking-[0.14em] text-orange-300">{t('landingPage.seasonalKitchenSmallBatchBrews')}</p>
            <h1 id="hero-title" className="mt-3 max-w-xl font-serif text-[40px] font-semibold leading-[1.08] text-white sm:text-[52px]">
              {t('landingPage.orderFromYourTableIn2')}</h1>
            <p className="mt-4 max-w-md text-body text-white/85">{t('landingPage.browseTheMenuPayOn')}</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link to={menuLink} className={buttonClassName('primary', 'lg')} data-testid="hero-menu">
                {t('landingPage.viewTheMenu')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link to={withTable(paths.login, table)} className={buttonClassName('secondary', 'lg')}>
                {t('landingPage.signIn')}</Link>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-5xl px-5 sm:px-6">
          {/* 2. How it works */}
          <section aria-labelledby="how-title" className="py-14">
            <p className="eyebrow">{t('landingPage.howItWorks')}</p>
            <h2 id="how-title" className="mt-2 font-serif text-h1 font-semibold text-ink">
              {t('landingPage.threeStepsToDinner')}</h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="rounded-card border border-border bg-white p-5 shadow-sm">
                  <span className="flex items-center gap-3">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-orange-100 text-ink">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="text-small font-semibold tabular-nums text-ink-soft">{t('landingPage.step')}{i + 1}</span>
                  </span>
                  <h3 className="mt-4 text-h3 font-semibold text-ink">{t(title)}</h3>
                  <p className="mt-1.5 text-body text-ink-soft">{t(text)}</p>
                </li>
              ))}
            </ol>
          </section>

          {/* 3. Featured dishes */}
          <section aria-labelledby="featured-title" className="border-t border-border py-14">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow">{t('landingPage.fromTheKitchen')}</p>
                <h2 id="featured-title" className="mt-2 font-serif text-h1 font-semibold text-ink">
                  {t('landingPage.featuredDishes')}</h2>
              </div>
              <Link to={menuLink} className="inline-flex min-h-[44px] items-center gap-1.5 text-small font-semibold text-ink underline decoration-border-strong underline-offset-4 [@media(hover:hover)]:hover:decoration-orange-600">
                {t('landingPage.fullMenu')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <ul className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3" aria-busy={!featured} data-testid="featured-dishes">
              {!featured
                ? Array.from({ length: FEATURED_COUNT }, (_, i) => (
                    <li key={i} aria-hidden="true">
                      <Skeleton className="aspect-[4/3] w-full rounded-card" />
                      <Skeleton className="mt-3 h-4 w-2/3" />
                      <Skeleton className="mt-2 h-3 w-1/3" />
                    </li>
                  ))
                : featured.map((item) => (
                    <li key={item.id}>
                      <Link to={withTable(paths.menuItem(item.id), table)} className="group block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink">
                        <DishThumb
                          name={item.name}
                          imageUrl={item.imageUrl}
                          category={item.category}
                          sizes="(min-width: 1024px) 320px, 50vw"
                          className="aspect-[4/3] w-full"
                          imgClassName="[@media(hover:hover)]:group-hover:scale-[1.03] motion-reduce:!scale-100"
                        />
                        <span className="mt-3 block text-[15px] font-semibold leading-snug text-ink sm:text-base">{item.name}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="text-small font-semibold tabular-nums text-ink-soft">{formatCents(item.priceCents)}</span>
                          <DietaryBadges isVegan={item.isVegan} isGlutenFree={item.isGlutenFree} className="hidden sm:flex" />
                        </span>
                      </Link>
                    </li>
                  ))}
            </ul>
          </section>

          {/* 4. Hours and location, 5. Ratings */}
          <div className="grid gap-6 border-t border-border py-14 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <section aria-labelledby="visit-title" className="rounded-card bg-surface p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="visit-title" className="font-serif text-h2 font-semibold text-ink">
                  {t('landingPage.visitUs')}</h2>
                <MenuStatusPill status={info?.status ?? null} />
              </div>
              <dl className="mt-5 space-y-4 text-body">
                <div className="flex gap-3">
                  <dt>
                    <Clock className="mt-0.5 h-5 w-5 text-ink-soft" aria-hidden="true" />
                    <span className="sr-only">{t('landingPage.openingHours')}</span>
                  </dt>
                  <dd className="text-ink">{hoursText(info) ?? <Skeleton className="h-4 w-40" />}</dd>
                </div>
                <div className="flex gap-3">
                  <dt>
                    <MapPin className="mt-0.5 h-5 w-5 text-ink-soft" aria-hidden="true" />
                    <span className="sr-only">{t('landingPage.address')}</span>
                  </dt>
                  <dd className="text-ink">{info ? [info.name, publicAddress(info)].filter(Boolean).join(", ") : <Skeleton className="h-4 w-48" />}</dd>
                </div>
              </dl>
              {maps && (
                <a href={maps} target="_blank" rel="noopener noreferrer" className={buttonClassName('secondary', 'md', 'mt-6')}>
                  <MapPin className="h-4 w-4" aria-hidden="true" />{t('landingPage.openInMaps')}<span className="sr-only">{t('landingPage.opensInANewTab')}</span>
                </a>
              )}
            </section>

            <section aria-labelledby="ratings-title">
              <p className="eyebrow flex items-center gap-1.5">
                <Star className="h-3.5 w-3.5" aria-hidden="true" />{t('landingPage.guestRatings')}</p>
              <h2 id="ratings-title" className="mt-2 font-serif text-h2 font-semibold text-ink">
                {t('landingPage.whatGuestsSay')}</h2>
              <div className="mt-5">
                <RatingsBlock summary={ratings} />
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* 6. Footer */}
      <SiteFooter info={info} />
    </div>
  );
}
