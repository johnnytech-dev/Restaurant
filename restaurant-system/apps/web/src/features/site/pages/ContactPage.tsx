/** /contact: phone, WhatsApp, email, address, hours, "Open in Maps", and a contact form (POST /api/contact). */
import { formatOrderNumber, BRAND } from '@studio-cafe/shared';
import { Clock, Mail, MapPin, MessageCircle, Navigation, Phone, type LucideIcon } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Button, Input, SuccessCheck } from '@/components/ui';
import { TextAreaField } from '@/features/admin/components/AdminUi';
import { formatPhoneDisplay, hoursText, mapsHref, publicAddress, telHref, whatsappGreeting, whatsappHref } from '@/lib/contact';
import { useRestaurantInfo } from '@/features/restaurant/restaurantService';
import { ApiError } from '@/lib/apiClient';
import { paths } from '@/lib/paths';
import { Seo } from '@/lib/seo';
import { contactApi, validateContact, type ContactField } from '../contactService';
import { StaticPage } from '../StaticPage';

import { t } from '@/i18n';
function InfoRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-50 text-orange-800">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-small text-ink-soft">{label}</p>
        <div className="text-[15px] font-medium text-ink">{children}</div>
      </div>
    </div>
  );
}

const actionLink =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-button px-5 text-[15px] font-semibold shadow-sm transition-colors duration-fast ease-brand';

export default function ContactPage() {
  const info = useRestaurantInfo();
  const [params] = useSearchParams();
  const order = params.get('order');
  const formId = useId();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState(order ? `About order ${formatOrderNumber(order.replace(/^#/, ''))}: ` : '');
  const [errors, setErrors] = useState<Partial<Record<ContactField, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const contact = info?.contact;
  const tel = telHref(contact?.phone);
  // Same greeting as the footer; from "Need help with your order?" it names the order.
  const whatsapp = whatsappHref(contact?.whatsapp, `${whatsappGreeting(BRAND.name)}${order ? `I need help with order ${formatOrderNumber(order.replace(/^#/, ''))}.` : ''}`);
  const maps = mapsHref(info);
  const clear = (field: ContactField) => setErrors((e) => ({ ...e, [field]: undefined }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { name, phone, message };
    const found = validateContact(input);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) return;
    setSending(true);
    try {
      await contactApi.send({ name: name.trim(), phone, message: message.trim() });
      setSent(true);
    } catch (e) {
      const fields = e instanceof ApiError ? ((e.details?.fields ?? {}) as Partial<Record<ContactField, string[]>>) : {};
      const fieldErrors = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v?.[0]]));
      if (Object.keys(fieldErrors).length) setErrors(fieldErrors);
      else setFailure(e instanceof ApiError ? e.message : 'We could not send your message. Please try again, or call us.');
    } finally {
      setSending(false);
    }
  }

  return (
    <StaticPage wide eyebrow="Help" title={t('contactPage.contactUs')} lead="Questions about an order, a booking or an allergy? We're happy to help.">
      <Seo title={t('contactPage.contact')} description={t('contactPage.callWhatsappOrMessageBrand')} path={paths.contact} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <section aria-labelledby="reach-us" className="space-y-5 rounded-card border border-border bg-white p-5 shadow-sm sm:p-6">
          <h2 id="reach-us" className="text-h3 font-semibold text-ink">
            {t('contactPage.reachUs')}</h2>
          {tel && (
            <InfoRow icon={Phone} label={t('contactPage.phone')}>
              <a href={tel} className="tabular-nums underline decoration-border-strong underline-offset-4 hover:decoration-orange-600">
                {formatPhoneDisplay(contact?.phone)}
              </a>
            </InfoRow>
          )}
          {contact?.email && (
            <InfoRow icon={Mail} label={t('contactPage.email')}>
              <a href={`mailto:${contact.email}`} className="break-all underline decoration-border-strong underline-offset-4 hover:decoration-orange-600">
                {contact.email}
              </a>
            </InfoRow>
          )}
          {publicAddress(info) && (
            <InfoRow icon={MapPin} label={t('contactPage.address')}>
              {publicAddress(info)}
            </InfoRow>
          )}
          {hoursText(info) && (
            <InfoRow icon={Clock} label={t('contactPage.openingHours')}>
              <span className="tabular-nums">{hoursText(info)}</span>
            </InfoRow>
          )}
          {!tel && !contact?.email && (
            <p className="rounded-input bg-surface px-3 py-2 text-small text-ink-soft">{t('contactPage.useTheFormAndWe')}</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {whatsapp && (
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`${actionLink} bg-orange-500 text-ink hover:bg-orange-400`}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('contactPage.chatOnWhatsapp')}</a>
            )}
            {maps && (
              <a href={maps} target="_blank" rel="noopener noreferrer" className={`${actionLink} border border-border-strong bg-white text-ink hover:bg-surface`}>
                <Navigation className="h-4 w-4" aria-hidden="true" />{t('contactPage.openInMaps')}</a>
            )}
          </div>
        </section>

        <section aria-labelledby={`${formId}-title`} className="rounded-card border border-border bg-white p-5 shadow-sm sm:p-6">
          {sent ? (
            <div className="flex flex-col items-center py-8 text-center" role="status">
              <SuccessCheck size={72} durationMs={600} />
              <h2 className="mt-4 text-h2 font-semibold text-ink">{t('contactPage.messageSent')}</h2>
              <p className="mt-2 max-w-sm text-body text-ink-soft">{t('contactPage.thankYou')}{name.trim().split(' ')[0]}{t('contactPage.weLlCallOrMessage')}{phone}{t('contactPage.asSoonAsWeCan')}</p>
              <Button
                variant="secondary"
                className="mt-6"
                onClick={() => {
                  setSent(false);
                  setMessage('');
                }}
              >
                {t('contactPage.sendAnotherMessage')}</Button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate aria-labelledby={`${formId}-title`} className="space-y-4">
              <h2 id={`${formId}-title`} className="text-h3 font-semibold text-ink">
                {t('contactPage.sendUsAMessage')}</h2>
              {failure && <Alert>{failure}</Alert>}
              <Input
                label={t('contactPage.yourName')}
                name="name"
                autoComplete="name"
                value={name}
                error={errors.name}
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                  clear('name');
                }}
              />
              <Input
                label={t('contactPage.phoneNumber')}
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                hint={t('contactPage.soWeCanCallOr')}
                placeholder="+256 700 000000"
                value={phone}
                error={errors.phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clear('phone');
                }}
              />
              <TextAreaField
                label={t('contactPage.message')}
                name="message"
                rows={5}
                maxLength={2000}
                value={message}
                error={errors.message}
                hint={order ? t('contactPage.yourOrderNumberIsFilled') : undefined}
                onChange={(e) => {
                  setMessage(e.target.value);
                  clear('message');
                }}
              />
              <Button type="submit" size="lg" fullWidth loading={sending}>
                {t('contactPage.sendMessage')}</Button>
              <p className="text-xs text-ink-soft">{t('contactPage.weOnlyUseYourDetails')}</p>
            </form>
          )}
        </section>
      </div>
    </StaticPage>
  );
}
