/**
 * End-to-end API server on an in-memory database (never a real one): the real Express app, services,
 * sockets and rules, with src/utils/prisma.js swapped for the fake through hook.mjs.
 * Used by the Playwright "fullstack" project:  npx tsx src/test/e2e/server.ts
 *
 * Seeded: the catalog, restaurant settings (open around the clock for tests) and one admin
 * (admin@studiocafe.test / e2e-admin-pass-2026).
 */
import { createServer } from 'node:http';
import { register } from 'node:module';

// A dummy database URL: if anything tried to reach a real database it would fail, not write.
process.env.DATABASE_URL = 'postgresql://e2e:e2e@127.0.0.1:1/e2e';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ??= 'e2e-secret-at-least-16-characters';
process.env.CORS_ORIGIN ??= 'http://localhost:5182';
process.env.UPLOAD_DIR ??= '../../node_modules/.cache/studio-cafe-e2e-uploads';
const port = Number(process.env.E2E_API_PORT ?? 4100);

register('./hook.mjs', import.meta.url);

const { fake } = await import('./prismaShim.js');
const bcrypt = (await import('bcryptjs')).default;
fake.setClock(new Date());
Object.assign(fake.db.restaurantSettings[0], {
  timezone: 'Africa/Kampala',
  // Same opening and closing time = open around the clock, so the test never hits "closed".
  openingTime: new Date('1970-01-01T00:00:00Z'),
  closingTime: new Date('1970-01-01T00:00:00Z'),
});
fake.db.user.push({
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'E2E Admin',
  email: 'admin@studiocafe.test',
  phone: null,
  passwordHash: await bcrypt.hash('e2e-admin-pass-2026', 10),
  role: 'ADMIN',
  isActive: true,
  lastSignInAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const { createApp } = await import('../../app.js');
const { attachSocket } = await import('../../modules/notifications/socket.js');
const server = createServer(createApp());
attachSocket(server);
server.listen(port, () => process.stdout.write(`e2e API (in-memory database) on http://localhost:${port}\n`));
