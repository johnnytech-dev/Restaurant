/** /terms, /privacy, /refunds: legal templates with {{TOKENS}} filled from restaurant settings. */
import type { RestaurantInfo } from '@studio-cafe/shared';
import { Fragment, type ReactNode } from 'react';
import { formatPhoneDisplay, hoursText, publicAddress } from '@/lib/contact';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { paths } from '@/lib/paths';
import { Seo, siteUrl } from '@/lib/seo';
import { PRIVACY, REFUNDS, TERMS, type LegalDocument } from '../legalContent';
import { proseClass, StaticPage } from '../StaticPage';

import { t } from '@/i18n';
import { BRAND } from '@studio-cafe/shared';
/** Values the templates can take from settings. Anything else stays as a visible {{TOKEN}}. */
export function legalTokens(info: RestaurantInfo | null): Record<string, string | null> {
  return {
    COMPANY_NAME: info?.name ?? BRAND.name,
    ADDRESS: publicAddress(info),
    CONTACT_EMAIL: info?.contact?.email ?? null,
    CONTACT_PHONE: info?.contact?.phone ? formatPhoneDisplay(info.contact.phone) : null,
    OPENING_HOURS: hoursText(info),
    WEBSITE: siteUrl() || null,
  };
}

/** Replaces {{TOKENS}}; unknown or unset ones are highlighted so they are easy to spot and replace. */
export function fillTokens(text: string, tokens: Record<string, string | null>): ReactNode {
  return text.split(/(\{\{[A-Z_]+\}\})/g).map((part, i) => {
    const match = /^\{\{([A-Z_]+)\}\}$/.exec(part);
    if (!match) return <Fragment key={i}>{part}</Fragment>;
    const value = tokens[match[1]];
    return value ? (
      <Fragment key={i}>{value}</Fragment>
    ) : (
      <mark key={i} className="rounded-[4px] bg-warning-bg px-1 font-medium text-warning" title={t('legalPage.placeholderReplaceBeforeLaunch')}>
        {part}
      </mark>
    );
  });
}

function LegalPage({ doc, path }: { doc: LegalDocument; path: string }) {
  const info = useRestaurantInfo();
  const tokens = legalTokens(info);
  return (
    <StaticPage eyebrow="Legal" title={doc.title} lead={fillTokens(doc.lead, tokens)} devTodo="Template. Have a lawyer review before launch.">
      <Seo title={doc.title} description={doc.description} path={path} />
      <div className={proseClass}>
        {doc.blocks.map((block, i) =>
          'h2' in block ? (
            <h2 key={i}>{block.h2}</h2>
          ) : 'p' in block ? (
            <p key={i}>{fillTokens(block.p, tokens)}</p>
          ) : (
            <ul key={i}>
              {block.ul.map((item, j) => (
                <li key={j}>{fillTokens(item, tokens)}</li>
              ))}
            </ul>
          ),
        )}
      </div>
    </StaticPage>
  );
}

export function TermsPage() {
  return <LegalPage doc={TERMS} path={paths.terms} />;
}
export function PrivacyPage() {
  return <LegalPage doc={PRIVACY} path={paths.privacy} />;
}
export function RefundsPage() {
  return <LegalPage doc={REFUNDS} path={paths.refunds} />;
}
