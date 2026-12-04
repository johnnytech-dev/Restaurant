/**
 * Production seed: `npm run db:seed:prod`, or in the API container (Render Shell): `node prisma/seed.prod.mjs`.
 * Plain JavaScript so it runs in the production image without dev tools. Reads DATABASE_URL and SEED_ADMIN_*. Creates ONLY:
 *   - the restaurant_settings row (id = 1) with its defaults, if missing
 *   - the menu categories (Starters, Mains, Drinks, Dessert), if missing
 *   - the first admin user from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD, who must change the password at first sign-in
 * No dishes, demo orders or demo customers. Safe to run more than once: existing rows are never changed or deleted
 * (an existing admin with that email is left as is).
 */
import { MENU_CATEGORIES } from '@studio-cafe/shared';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const PLACEHOLDERS = /change-?me|password|admin123|example|placeholder/i;

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  const problems = [];
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('SEED_ADMIN_EMAIL must be a valid email address');
  if (password.length < 12) problems.push('SEED_ADMIN_PASSWORD must be at least 12 characters');
  if (PLACEHOLDERS.test(password)) problems.push('SEED_ADMIN_PASSWORD looks like a placeholder; use a random one');
  if (problems.length) {
    console.error(`db:seed:prod refused:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const settings = await prisma.restaurantSettings.findUnique({ where: { id: 1 } });
    if (!settings) await prisma.restaurantSettings.create({ data: { id: 1 } });
    console.log(settings ? 'settings: already there' : 'settings: created with defaults (edit them in Admin > Restaurant Settings)');

    let created = 0;
    for (const [index, category] of MENU_CATEGORIES.entries()) {
      const exists = await prisma.menuCategory.findFirst({ where: { OR: [{ slug: category.id }, { name: category.name }] } });
      if (!exists) {
        await prisma.menuCategory.create({ data: { slug: category.id, name: category.name, sortOrder: index } });
        created++;
      }
    }
    console.log(`categories: ${created} created, ${MENU_CATEGORIES.length - created} already there`);

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      console.log(`admin: ${email} already exists (not changed)`);
    } else {
      await prisma.user.create({
        data: { email, fullName: 'Administrator', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12), mustChangePassword: true },
      });
      console.log(`admin: ${email} created; they must choose a new password at first sign-in`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('db:seed:prod failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
