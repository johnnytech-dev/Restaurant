/**
 * Footer contact details: GET /restaurant exposes the public contact fields (and nothing internal), admin
 * edits normalise phone numbers, are validated, audited and visible without a redeploy (short cache).
 */
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';

vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../../app.js');
const { env } = await import('../../config/env.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');
const app = createApp();
const asAdmin = `Bearer ${jwt.sign({ sub: '00000000-0000-4000-8000-0000000000ad', role: 'ADMIN' }, env.JWT_SECRET)}`;

beforeEach(() => {
  fake.reset();
  Object.assign(fake.db.restaurantSettings[0], { address: '', contactPhone: '+256709477864', whatsappNumber: '+256709477864', openingHoursText: 'Daily 11:00-22:00' });
  clearSettingsCache();
});

describe('GET /restaurant: footer details', () => {
  it('exposes phone, WhatsApp, hours and empty address/email/social/maps; no internal fields; cached at most 60 s', async () => {
    const res = await request(app).get('/api/restaurant');
    expect(res.body).toMatchObject({
      address: '',
      openingHoursText: 'Daily 11:00-22:00',
      contact: { phone: '+256709477864', whatsapp: '+256709477864', email: null, mapsUrl: null },
      social: { instagram: null, facebook: null, tiktok: null },
    });
    for (const internal of ['paymentTimeoutMinutes', 'pilotMaxActiveOrders', 'pilotAllowedTables', 'updatedAt']) expect(res.body).not.toHaveProperty(internal);
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers['cache-control'])?.[1]);
    expect(maxAge).toBeGreaterThan(0);
    expect(maxAge).toBeLessThanOrEqual(60);
  });
});

describe('Admin > Settings: contact and social', () => {
  it('normalises "0709477864" to +256709477864, audits the change, and the site shows it at once', async () => {
    const res = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ contactPhone: '0709 477 864', whatsappNumber: '256709477864' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ contactPhone: '+256709477864', whatsappNumber: '+256709477864' });
    await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ contactPhone: '+254712345678' });
    expect((await request(app).get('/api/restaurant')).body.contact.phone).toBe('+254712345678');
    expect(fake.db.adminAuditLog.some((a) => a.action === 'settings.update')).toBe(true);
  });

  it('rejects invalid phone numbers, emails and non-https links; empty clears a field', async () => {
    for (const body of [{ contactPhone: '12' }, { contactEmail: 'not-an-email' }, { instagramUrl: 'http://instagram.com/x' }, { googleMapsUrl: 'maps.google.com' }]) {
      const res = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    const cleared = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({ whatsappNumber: '' });
    expect(cleared.body.whatsappNumber).toBeNull();
  });

  it('applies the shared contact rules: right network, Google Maps only, real email and address', async () => {
    const bad = [
      { instagramUrl: 'https://www.facebook.com/studiocafe' },
      { tiktokUrl: 'https://www.tiktok.com/studiocafe' },
      { googleMapsUrl: 'https://www.openstreetmap.org/#map=15/0.34/32.58' },
      { contactEmail: 'hello@example.com' },
      { address: 'Update with your restaurant address, Kampala' },
    ];
    for (const body of bad) expect((await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send(body)).status, JSON.stringify(body)).toBe(400);
    const ok = await request(app).patch('/api/admin/settings').set('Authorization', asAdmin).send({
      contactEmail: 'onyangojohnsteven@gmail.com',
      instagramUrl: 'https://www.instagram.com/studiocafe.ug',
      googleMapsUrl: 'https://maps.app.goo.gl/x7Rk2pQe9dFv3',
      address: 'Plot 12, Kampala Road, Kampala',
    });
    expect(ok.status).toBe(200);
    const info = (await request(app).get('/api/restaurant')).body;
    expect(info).toMatchObject({ address: 'Plot 12, Kampala Road, Kampala', contact: { email: 'onyangojohnsteven@gmail.com', mapsUrl: 'https://maps.app.goo.gl/x7Rk2pQe9dFv3' }, social: { instagram: 'https://www.instagram.com/studiocafe.ug' } });
  });
});
