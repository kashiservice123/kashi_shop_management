import type { PrismaClient } from '@prisma/client';
import * as passwords from './common/password';

const PLANS = [
  { name: 'Basic', price: 299, branches: 1, staff: 3, warehouses: 1, sort: 1 },
  {
    name: 'Business',
    price: 799,
    branches: 3,
    staff: 15,
    warehouses: 3,
    sort: 2,
  },
  {
    name: 'Enterprise',
    price: 1999,
    branches: 999,
    staff: 999,
    warehouses: 999,
    sort: 3,
  },
];
const ADDONS = [
  {
    key: 'br',
    name: '1 extra branch',
    price: 149,
    description: 'Nayi dukaan ya godam',
  },
  {
    key: 'svc',
    name: 'Repair aur service pack',
    price: 199,
    description: 'Job card, AMC, warranty',
  },
  {
    key: 'med',
    name: 'Medical pack',
    price: 199,
    description: 'Batch, expiry, parcha',
  },
  {
    key: 'gps',
    name: 'Driver tracking pack',
    price: 249,
    description: 'Live map aur OTP',
  },
  {
    key: 'wa',
    name: 'WhatsApp pack',
    price: 149,
    description: 'Bill aur udhaar yaad-dehani',
  },
  {
    key: 'set',
    name: 'Setup hamare staff se',
    price: 999,
    description: 'Product aur staff hum daalenge',
    once: true,
  },
];

/** Creates plans, add-ons and the first super admin if they are missing. Safe to run on every start. */
export async function seedPlatform(db: PrismaClient, say = console.log) {
  // only creates what is missing, so prices edited by the super admin survive a re-run
  for (const p of PLANS)
    await db.plan.upsert({ where: { name: p.name }, create: p, update: {} });
  for (const a of ADDONS)
    await db.addon.upsert({ where: { key: a.key }, create: a, update: {} });

  const email = process.env.SUPERADMIN_EMAIL?.toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!email || !password || password.length < 8) {
    say(
      'SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD (8+) not set: super admin skipped.',
    );
    return;
  }
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) return;
  await db.user.create({
    data: {
      email,
      name: 'Super Admin',
      role: 'SUPERADMIN',
      passwordHash: await passwords.hash(password),
    },
  });
  say(`Super admin created: ${email}`);
}
