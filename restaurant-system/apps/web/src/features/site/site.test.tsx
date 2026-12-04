import type { RestaurantInfo } from '@studio-cafe/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useRoutes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { restaurantApi } from '@/features/restaurant/restaurantService';
import { routes } from '@/routes';
import { validateContact } from './contactService';
import { fillTokens, legalTokens } from './pages/LegalPage';

import { BRAND } from '@studio-cafe/shared';
const SLOW = { timeout: 4000 };

const info: RestaurantInfo = {
  name: BRAND.name,
  address: '12 Market Street',
  tableCount: 20,
  allowCashOnDelivery: false,
  deliveryAvailable: true,
  deliveryUntil: '22:00',
  deliveryFeeCents: 300_000,
  serviceFeeCents: 300_000,
  taxRateBps: 800,
  status: { isOpen: true, opensAt: '11:00', closesAt: '22:00', timeZone: 'UTC', label: 'Open now · until 10:00 PM' },
  timeZone: 'UTC',
  deliveryEnabled: true,
  openingHoursText: 'Mon–Sun 11:00–22:00',
  contact: { phone: '+256700000001', whatsapp: '+256 700 000002', email: 'hello@example.com', mapsUrl: null, latitude: null, longitude: null },
  social: { instagram: 'https://instagram.com/studiocafe', facebook: null, tiktok: 'https://tiktok.com/@studiocafe' },
};

function Routes() {
  return useRoutes(routes);
}
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes />
    </MemoryRouter>,
  );

beforeEach(() => {
  window.localStorage.clear();
  restaurantApi.clearCache();
});

describe('site footer', () => {
  it('shows only the social links that have a URL, plus help, legal and visit-us details', () => {
    render(
      <MemoryRouter>
        <SiteFooter info={info} />
      </MemoryRouter>,
    );
    const socials = within(screen.getByRole('list', { name: 'Social media' })).getAllByRole('link');
    expect(socials.map((a) => a.getAttribute('aria-label'))).toEqual([`${BRAND.name} on Instagram`, `${BRAND.name} on TikTok`]);
    expect(screen.queryByRole('link', { name: /Facebook/ })).toBeNull();
    for (const name of ['Contact', 'FAQ', 'Track order', 'Terms', 'Privacy', 'Refunds']) expect(screen.getByRole('link', { name })).toBeTruthy();
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toBe(`https://wa.me/256700000002?text=${encodeURIComponent(`Hello ${BRAND.name}, `)}`);
    expect(screen.getByRole('link', { name: '+256 700 000 001' }).getAttribute('href')).toBe('tel:+256700000001');
    expect(screen.getByText(`© ${new Date().getFullYear()} ${BRAND.name}. All rights reserved.`)).toBeTruthy();
  });

  it('hides the social row and contact links when none are configured', () => {
    render(
      <MemoryRouter>
        <SiteFooter info={{ ...info, social: { instagram: null, facebook: null, tiktok: null }, contact: { ...info.contact!, phone: null, whatsapp: null } }} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('list', { name: 'Social media' })).toBeNull();
    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
  });
});

describe('routes', () => {
  it('unknown paths show the branded 404 page with a way back to the menu', async () => {
    renderAt('/this-page-does-not-exist');
    expect(await screen.findByRole('heading', { name: 'Page not found' }, SLOW)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the menu' }).getAttribute('href')).toBe('/menu');
  });

  it('serves the public pages', async () => {
    for (const [path, heading] of [
      ['/terms', 'Terms of service'],
      ['/privacy', 'Privacy policy'],
      ['/refunds', 'Refund policy'],
      ['/faq', 'Frequently asked questions'],
      ['/contact', 'Contact us'],
    ] as const) {
      const { unmount } = renderAt(path);
      expect(await screen.findByRole('heading', { name: heading, level: 1 }, SLOW)).toBeTruthy();
      unmount();
    }
  });

  it('the legal pages show the dev-only template warning', async () => {
    renderAt('/terms');
    expect(await screen.findByText(/Template\. Have a lawyer review before launch\./, {}, SLOW)).toBeTruthy();
  });
});

describe('legal placeholders', () => {
  it('fill from settings; unknown ones stay visible and highlighted', () => {
    render(<p>{fillTokens('{{COMPANY_NAME}} at {{ADDRESS}}, governed by {{JURISDICTION}}.', legalTokens(info))}</p>);
    expect(screen.getByText(/Studio Cafe at 12 Market Street/)).toBeTruthy();
    expect(screen.getByText('{{JURISDICTION}}').tagName).toBe('MARK');
  });
});

describe('contact form', () => {
  it('validates name, phone and message', () => {
    expect(validateContact({ name: 'A', phone: 'abc', message: 'hi' })).toEqual({
      name: 'Enter your name.',
      phone: expect.stringMatching(/phone number/),
      message: expect.stringMatching(/at least 10/),
    });
    expect(validateContact({ name: 'Ama', phone: '+256 (700) 123-456', message: 'Table for six on Friday?' })).toEqual({});
  });

  it('shows errors, prefills the order number, sends, and shows the success state', async () => {
    const user = userEvent.setup();
    renderAt('/contact?order=SC-8001');
    const message = (await screen.findByRole('textbox', { name: /Message/ }, SLOW)) as HTMLTextAreaElement;
    expect(message.value).toBe('About order #SC-8001: ');

    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(screen.getByText('Enter your name.')).toBeTruthy();

    await user.type(screen.getByRole('textbox', { name: 'Your name' }), 'Ama Mensah');
    await user.type(screen.getByRole('textbox', { name: /Phone number/ }), '+256 700 123456');
    await user.type(message, 'the fries were cold.');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('heading', { name: 'Message sent' }, SLOW)).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem('studio-cafe.mockContactMessages') ?? '[]')).toEqual([
      expect.objectContaining({ name: 'Ama Mensah', phone: '+256700123456', message: 'About order #SC-8001: the fries were cold.' }),
    ]);
  });

  it('explains when the hourly limit is reached', async () => {
    const now = Date.now();
    window.localStorage.setItem('studio-cafe.mockContactMessages', JSON.stringify(Array.from({ length: 5 }, () => ({ at: now }))));
    const user = userEvent.setup();
    renderAt('/contact');
    await user.type(await screen.findByRole('textbox', { name: 'Your name' }, SLOW), 'Ama Mensah');
    await user.type(screen.getByRole('textbox', { name: /Phone number/ }), '+256700123456');
    await user.type(screen.getByRole('textbox', { name: /Message/ }), 'Do you have vegan desserts?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/several messages already/), SLOW);
  });
});
