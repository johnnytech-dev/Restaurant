/**
 * Completes the seed data from prisma/migrations/0_init/migration.sql (which already inserted the
 * settings row, menu and staff users). It never inserts duplicates and never deletes anything:
 *
 * 1. Staff passwords: replaces the 'REPLACE_WITH_BCRYPT_HASH' placeholders (and only those) with a
 *    bcrypt hash of SEED_STAFF_PASSWORD, as the SQL comment asks. Existing real hashes are untouched.
 * 2. Makes sure the single restaurant_settings row exists (inserts the defaults only if missing).
 *
 * Run with: npm run db:seed (from the repo root). Needs SEED_STAFF_PASSWORD in .env.
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const PLACEHOLDER = 'REPLACE_WITH_BCRYPT_HASH';
const prisma = new PrismaClient();

async function main() {
  const settings = await prisma.restaurantSettings.findUnique({ where: { id: 1 } });
  if (!settings) {
    await prisma.restaurantSettings.create({ data: { id: 1 } });
    console.log('restaurant_settings: inserted the default row (edit address/timezone in the database).');
  } else {
    console.log('restaurant_settings: present, left unchanged.');
  }
  // Footer and contact page details, each only if nobody has entered one yet (same values as migrations 11, 12 and 13).
  // Social links stay empty until the owner adds them in Admin > Settings.
  const defaults = {
    contactPhone: '+256709477864',
    whatsappNumber: '+256709477864',
    contactEmail: 'onyangojohnsteven@gmail.com',
    openingHoursText: 'Daily 11:00-22:00',
    googleMapsUrl:
      'https://www.google.com/maps/place/Cavendish+University+Uganda/@0.3012101,32.5909108,17z/data=!3m1!4b1!4m6!3m5!1s0x177dbc67ddc9e6ad:0x8814787937ee280!8m2!3d0.3012047!4d32.5934857!16s%2Fm%2F0hhrqq7',
  } as const;
  for (const [field, value] of Object.entries(defaults)) {
    const filled = await prisma.restaurantSettings.updateMany({ where: { id: 1, OR: [{ [field]: null }, { [field]: '' }] }, data: { [field]: value } });
    if (filled.count) console.log(`restaurant_settings: ${field} set to "${value}".`);
  }
  const address = await prisma.restaurantSettings.updateMany({
    where: { id: 1, OR: [{ address: '' }, { address: { startsWith: 'Update with your restaurant address' } }] },
    data: { address: 'Plot 1469 Ggaba Road, Kampala' },
  });
  if (address.count) console.log('restaurant_settings: address set to "Plot 1469 Ggaba Road, Kampala".');
  await prisma.restaurantSettings.updateMany({ where: { id: 1, latitude: null, longitude: null }, data: { latitude: 0.301205, longitude: 32.593486 } });

  const placeholders = await prisma.user.findMany({ where: { passwordHash: PLACEHOLDER }, select: { email: true, role: true } });
  if (placeholders.length === 0) {
    console.log('Staff passwords: no placeholders left, nothing to do.');
    return;
  }
  const password = process.env.SEED_STAFF_PASSWORD;
  if (!password || password.length < 8) {
    console.error(
      `Staff accounts still have placeholder passwords (${placeholders.map((u) => u.email).join(', ')}).\n` +
        'Set SEED_STAFF_PASSWORD (at least 8 characters) in .env, then run npm run db:seed again.',
    );
    process.exitCode = 1;
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  const { count } = await prisma.user.updateMany({ where: { passwordHash: PLACEHOLDER }, data: { passwordHash: hash } });
  console.log(`Staff passwords: set for ${count} account(s): ${placeholders.map((u) => `${u.email} (${u.role})`).join(', ')}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
