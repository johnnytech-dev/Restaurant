/** /faq: common questions as an accessible accordion (native <details>, keyboard friendly). */
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { hoursText } from '@/lib/contact';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';
import { StaticPage } from '../StaticPage';

import { t } from '@/i18n';
export default function FaqPage() {
  const info = useRestaurantInfo();
  const hours = hoursText(info) ?? 'during our opening hours';

  const faqs: { q: string; a: React.ReactNode }[] = [
    {
      q: 'How does ordering work?',
      a: 'Open the menu, add dishes to your cart, then choose dine-in, pickup or delivery at checkout. Pay online or at the counter, and follow your order live until it is ready.',
    },
    {
      q: 'How can I pay?',
      a: 'By card or mobile money (MTN, Airtel, M-Pesa) online. For dine-in and pickup you can also pay at the counter, and cash on delivery is available when we offer it. Card details go straight to our payment provider; we never store your card number.',
    },
    {
      q: 'Can I cancel my order?',
      a: (
        <>
          {t('faqPage.yesUntilTheKitchenStarts')}<Link to={paths.refunds}>{t('faqPage.refundPolicy')}</Link>.
        </>
      ),
    },
    {
      q: 'I have an allergy. What should I do?',
      a: 'Our labels show vegan and gluten-free dishes, but our kitchen handles common allergens. Add a note to the dish and tell a member of staff, or contact us before you order.',
    },
    {
      q: 'Do you deliver?',
      a: 'Yes, when delivery is switched on and we are open. Choose Delivery at checkout and enter your address; the delivery fee is shown before you pay.',
    },
    { q: 'When are you open?', a: `${hours}. You can browse the menu at any time.` },
    {
      q: 'How do I track my order?',
      a: (
        <>
          {t('faqPage.afterPayingYouGoStraight')}<Link to={paths.orders}>{t('faqPage.orders')}</Link>{t('faqPage.weAlsoTextYouWhen')}</>
      ),
    },
    {
      q: 'Can I get a receipt?',
      a: 'Yes. Open your order and tap View receipt. You can download it as a PDF or share the link.',
    },
    {
      q: 'Do I need an account?',
      a: 'Not for dine-in: scan the code at your table and order as a guest. For pickup and delivery, sign in with your phone number so we can keep you updated.',
    },
    {
      q: 'Something is wrong with my order. Who do I contact?',
      a: (
        <>
          {t('faqPage.tellAMemberOfStaff')}<Link to={paths.contact}>{t('faqPage.contactUs')}</Link>{t('faqPage.withYourOrderNumberAnd')}</>
      ),
    },
  ];

  return (
    <StaticPage eyebrow="Help" title={t('faqPage.frequentlyAskedQuestions')} lead="Quick answers about ordering, paying and your food.">
      <Seo title="FAQ" description={t('faqPage.howOrderingPayingCancellingDelivery')} path={paths.faq} />
      <div className="divide-y divide-border rounded-card border border-border bg-white shadow-sm">
        {faqs.map(({ q, a }) => (
          <details key={q} className="group">
            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 text-[16px] font-semibold text-ink transition-colors duration-fast ease-brand hover:bg-surface [&::-webkit-details-marker]:hidden">
              {q}
              <ChevronDown className="h-5 w-5 shrink-0 text-ink-soft transition-transform duration-base ease-brand group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="px-5 pb-5 text-body leading-relaxed text-ink-soft [&_a]:font-medium [&_a]:text-ink [&_a]:underline [&_a]:decoration-border-strong [&_a]:underline-offset-4">
              {a}
            </div>
          </details>
        ))}
      </div>
      <p className="mt-6 text-body text-ink-soft">
        {t('faqPage.stillNeedHelp')}{' '}
        <Link to={paths.contact} className="font-semibold text-ink underline decoration-border-strong underline-offset-4 hover:decoration-orange-600">
          {t('faqPage.contactUs2')}</Link>
        .
      </p>
    </StaticPage>
  );
}
