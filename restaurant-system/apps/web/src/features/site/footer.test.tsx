/**
 * Site footer with the restaurant's real contact settings: phone and WhatsApp set, hours text set; address,
 * email, social links and the Google Maps link still empty. Plus the lib/contact.ts helpers.
 */
import { BRAND, type RestaurantInfo } from '@studio-cafe/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { formatPhoneDisplay, openStatus, telHref, toE164, whatsappHref } from '@/lib/contact';

const info: RestaurantInfo = {
  name: BRAND.name,
  address: '',
  tableCount: 20,
  allowCashOnDelivery: false,
  deliveryAvailable: true,
  deliveryUntil: '22:00',
  deliveryFeeCents: 5_000,
  serviceFeeCents: 3_000,
  taxRateBps: 1800,
  enabledMobileProviders: ['MTN', 'AIRTEL'],
  status: { isOpen: true, opensAt: '11:00', closesAt: '22:00', timeZone: 'Africa/Kampala', label: 'Open now' },
  timeZone: 'Africa/Kampala',
  deliveryEnabled: true,
  openingHoursText: 'Daily 11:00-22:00',
  contact: { phone: '+256709477864', whatsapp: '+256709477864', email: null, mapsUrl: null, latitude: null, longitude: null },
  social: { instagram: null, facebook: null, tiktok: null },
} as RestaurantInfo;

const renderFooter = (over: Partial<RestaurantInfo> = {}) =>
  render(
    <MemoryRouter>
      <SiteFooter info={{ ...info, ...over }} />
    </MemoryRouter>,
  );

afterEach(() => vi.useRealTimers());

describe('footer with the current settings', () => {
  it('shows the phone, WhatsApp and hours; tel and wa.me links are exact', () => {
    renderFooter();
    const phone = screen.getByTestId('footer-phone');
    expect(phone.textContent?.trim()).toBe('+256 709 477 864');
    expect(phone.getAttribute('href')).toBe('tel:+256709477864');
    const wa = screen.getByTestId('footer-whatsapp');
    expect(wa.textContent?.trim()).toBe('Chat on WhatsApp');
    const url = new URL(wa.getAttribute('href')!);
    expect(`${url.origin}${url.pathname}`).toBe('https://wa.me/256709477864');
    expect(url.searchParams.get('text')).toBe(`Hello ${BRAND.name}, `);
    expect(wa.getAttribute('target')).toBe('_blank');
    expect(wa.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByTestId('footer-hours').textContent).toContain('Daily 11:00-22:00');
  });

  it('has no address, email or social rows while those are empty, and never shows the setup placeholder', () => {
    renderFooter();
    expect(screen.queryByTestId('footer-address')).toBeNull();
    expect(screen.queryByTestId('footer-email')).toBeNull();
    expect(screen.queryByTestId('footer-social')).toBeNull();
    expect(screen.queryByRole('link', { name: /Open in Maps/ })).toBeNull();
    const { container } = renderFooter({ address: 'Update with your restaurant address, Kampala' });
    expect(container.textContent).not.toMatch(/Update with your restaurant address/);
  });

  it('shows the address, the "Open in Maps" link, email and socials once they are filled in', () => {
    renderFooter({
      address: 'Plot 12, Kampala Road',
      contact: { ...info.contact!, email: 'hello@example.com', mapsUrl: 'https://maps.app.goo.gl/abc' },
      social: { instagram: 'https://instagram.com/x', facebook: null, tiktok: 'https://tiktok.com/@x' },
    });
    expect(screen.getByTestId('footer-address').textContent).toContain('Plot 12, Kampala Road');
    const maps = screen.getByRole('link', { name: /Open in Maps/ });
    expect(maps.getAttribute('href')).toBe('https://maps.app.goo.gl/abc');
    expect(maps.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByTestId('footer-email').getAttribute('href')).toBe('mailto:hello@example.com');
    const socials = within(screen.getByTestId('footer-social')).getAllByRole('link');
    expect(socials.map((a) => a.getAttribute('aria-label'))).toEqual([`${BRAND.name} on Instagram`, `${BRAND.name} on TikTok`]);
  });

  it('Help starts with "Call us"; the bottom bar has the copyright year and the enabled payment methods', () => {
    renderFooter();
    const help = screen.getByRole('heading', { name: 'Help' }).nextElementSibling!;
    const items = within(help as HTMLElement).getAllByRole('listitem').map((li) => li.textContent?.trim());
    expect(items).toEqual(['Call us', 'Contact', 'FAQ', 'Track order', 'Give feedback']);
    expect(within(help as HTMLElement).getByRole('link', { name: 'Call us' }).getAttribute('href')).toBe('tel:+256709477864');
    expect(screen.getByTestId('footer-copyright').textContent).toBe(`© ${new Date().getFullYear()} ${BRAND.name}. All rights reserved.`);
    expect(screen.getByTestId('footer-payments').textContent).toBe('We accept MTN Mobile Money, Airtel Money, Visa and Mastercard');
  });

  it('only lists mobile networks that are enabled', () => {
    renderFooter({ enabledMobileProviders: ['MTN'] });
    expect(screen.getByTestId('footer-payments').textContent).toBe('We accept MTN Mobile Money, Visa and Mastercard');
  });

  it('live status pill in the restaurant time zone: "Open now" or "Closed, opens 11:00"', () => {
    expect(openStatus(info, new Date('2026-11-24T10:00:00Z'))).toEqual({ isOpen: true, text: 'Open now' }); // 13:00 Kampala
    expect(openStatus(info, new Date('2026-11-24T20:30:00Z'))).toEqual({ isOpen: false, text: 'Closed, opens 11:00' }); // 23:30
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T05:00:00Z') }); // 08:00 Kampala
    renderFooter();
    expect(screen.getByTestId('footer-open-status').textContent).toBe('Closed, opens 11:00');
  });
});

describe('lib/contact helpers', () => {
  it('formats Ugandan numbers for reading, however they were typed', () => {
    expect(formatPhoneDisplay('+256709477864')).toBe('+256 709 477 864');
    expect(formatPhoneDisplay('0709477864')).toBe('+256 709 477 864');
    expect(formatPhoneDisplay('0709 477 864')).toBe('+256 709 477 864');
    expect(formatPhoneDisplay(' +256 709-477-864 ')).toBe('+256 709 477 864');
    expect(formatPhoneDisplay('256709477864')).toBe('+256 709 477 864');
    expect(formatPhoneDisplay('+15550192834')).toBe('+1 555 019 2834');
    expect(formatPhoneDisplay('+254712345678')).toBe('+254 712 345 678');
    expect(formatPhoneDisplay(null)).toBe('');
  });

  it('builds tel: and wa.me links from any of those forms', () => {
    expect(toE164('0709 477 864')).toBe('+256709477864');
    expect(telHref('0709 477 864')).toBe('tel:+256709477864');
    expect(whatsappHref('+256 709 477 864', '')).toBe('https://wa.me/256709477864');
    expect(whatsappHref('+256709477864')).toBe(`https://wa.me/256709477864?text=${encodeURIComponent(`Hello ${BRAND.name}, `)}`);
    expect(telHref('')).toBeNull();
    expect(whatsappHref(null)).toBeNull();
  });
});
