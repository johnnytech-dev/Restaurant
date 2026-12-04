import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fake } from '../../test/fakePrisma.js';

import { BRAND } from '@studio-cafe/shared';
vi.mock('../../utils/prisma.js', async () => {
  const actual = await vi.importActual<typeof import('../../utils/prisma.js')>('../../utils/prisma.js');
  return { ...actual, prisma: (await import('../../test/fakePrisma.js')).fake.prisma };
});

const { createApp } = await import('../../app.js');
const { contactLimiter, CONTACT_LIMIT_PER_HOUR } = await import('./contact.routes.js');
const { clearSettingsCache } = await import('../settings/settings.service.js');
const app = createApp();

const valid = { name: 'Ama Mensah', phone: '+256 700 123456', message: 'Do you have a table for six on Friday evening?' };

beforeEach(() => {
  fake.reset();
  contactLimiter.reset();
  clearSettingsCache();
});

describe('POST /api/contact', () => {
  it('stores a valid message in contact_messages (phone normalised)', async () => {
    const res = await request(app).post('/api/contact').send(valid);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: expect.any(String), receivedAt: expect.any(String) });
    expect(fake.db.contactMessage).toEqual([expect.objectContaining({ name: 'Ama Mensah', phone: '+256700123456', handledAt: null })]);
  });

  it('rejects missing or invalid fields with field errors', async () => {
    const res = await request(app).post('/api/contact').send({ name: 'A', phone: 'call me', message: 'hi' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.error.details.fields).sort()).toEqual(['message', 'name', 'phone']);
    expect(fake.db.contactMessage).toEqual([]);
  });

  it(`allows ${CONTACT_LIMIT_PER_HOUR} messages per hour per IP, then answers 429 with Retry-After`, async () => {
    for (let i = 0; i < CONTACT_LIMIT_PER_HOUR; i++) expect((await request(app).post('/api/contact').send(valid)).status).toBe(201);
    const blocked = await request(app).post('/api/contact').send(valid);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(fake.db.contactMessage).toHaveLength(CONTACT_LIMIT_PER_HOUR);
  });
});

describe('GET /api/restaurant', () => {
  it('returns public contact details and only social links that exist; never internal settings', async () => {
    Object.assign(fake.db.restaurantSettings[0], {
      contactPhone: '+256700000001',
      whatsappNumber: '+256700000002',
      contactEmail: 'hello@example.com',
      instagramUrl: 'https://instagram.com/studiocafe',
      facebookUrl: '  ',
      openingHoursText: 'Mon–Sun 11:00–22:00',
    });
    const res = await request(app).get('/api/restaurant');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name: BRAND.name,
      deliveryEnabled: true,
      openingHoursText: 'Mon–Sun 11:00–22:00',
      contact: { phone: '+256700000001', whatsapp: '+256700000002', email: 'hello@example.com', mapsUrl: null },
      social: { instagram: 'https://instagram.com/studiocafe', facebook: null, tiktok: null },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/paymentTimeout|password|staff/i);
  });

  it('falls back to the opening times when no hours text is set', async () => {
    const res = await request(app).get('/api/restaurant');
    expect(res.body.openingHoursText).toBe('Daily 11:00–22:00');
  });
});
