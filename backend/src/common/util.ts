import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { Tx } from './db';

export function parse<T extends z.ZodTypeAny>(
  schema: T,
  data: unknown,
): z.output<T> {
  let r = schema.safeParse(data);
  // a request without a body arrives as undefined
  if (!r.success && data === undefined) r = schema.safeParse({});
  if (r.success) return r.data;
  throw new BadRequestException(friendly(r.error.issues[0]));
}

/**
 * For PATCH bodies: checks the fields that were sent and returns only those, so a
 * schema default never overwrites a saved value the caller did not touch.
 */
export function parsePatch<T extends z.ZodObject<any>>(
  schema: T,
  data: unknown,
): Partial<z.output<T>> {
  const parsed = parse(schema.partial(), data ?? {}) as Record<string, unknown>;
  const sent = data && typeof data === 'object' ? data : {};
  return Object.fromEntries(
    Object.entries(parsed).filter(([k]) => k in sent),
  ) as Partial<z.output<T>>;
}

/** Field names people recognise, for error messages. */
const FIELD: Record<string, string> = {
  name: 'Naam',
  shopName: 'Dukaan ka naam',
  ownerName: 'Aapka naam',
  phone: 'Mobile',
  email: 'Email',
  password: 'Password',
  sku: 'SKU / code',
  qty: 'Matra',
  quantity: 'Matra',
  price: 'Daam',
  sellingPrice: 'Bikri daam',
  costPrice: 'Kharid daam',
  amount: 'Rakam',
  reason: 'Wajah',
  lines: 'Item',
  productId: 'Product',
  partyId: 'Customer',
  method: 'Paisa kaise',
  otp: 'OTP',
  domain: 'Domain',
  discount: 'Discount',
  creditLimit: 'Udhaar limit',
  address: 'Pata',
  date: 'Tareekh',
};

/**
 * Turns a validation problem into a short line a shopkeeper understands,
 * e.g. "Mobile: sahi mobile number likhein" or "Matra: 0 se zyada honi chahiye".
 */
function friendly(issue: z.core.$ZodIssue) {
  const key = [...issue.path].reverse().find((p) => typeof p === 'string');
  const label = (key && FIELD[key]) ?? (key ? String(key) : 'Form');
  const i = issue as any;
  let msg = issue.message;
  // messages written in Hinglish in the schemas are kept as they are
  if (
    /^(Required|Invalid|Expected|Too (small|big)|String|Number|Array)/.test(msg)
  ) {
    if (issue.code === 'invalid_type' && /received undefined/.test(msg))
      msg = 'bharna zaroori hai';
    else if (issue.code === 'invalid_type') msg = 'sahi roop mein bharein';
    else if (issue.code === 'too_small')
      msg =
        i.origin === 'string'
          ? Number(i.minimum) <= 1
            ? 'bharna zaroori hai'
            : `kam se kam ${i.minimum} akshar`
          : i.origin === 'array'
            ? 'kam se kam ek chahiye'
            : Number(i.minimum) === 0 && !i.inclusive
              ? '0 se zyada honi chahiye'
              : `kam se kam ${i.minimum}`;
    else if (issue.code === 'too_big')
      msg =
        i.origin === 'string'
          ? `zyada se zyada ${i.maximum} akshar`
          : `zyada se zyada ${i.maximum}`;
    else if (issue.code === 'invalid_value') msg = 'list mein se chunein';
    else if (issue.code === 'invalid_format')
      msg =
        i.format === 'email' ? 'sahi email likhein' : 'sahi roop mein bharein';
    else if (issue.code === 'invalid_union')
      msg = /email/i.test(JSON.stringify(i.errors ?? []))
        ? 'sahi email likhein'
        : 'sahi roop mein bharein';
    else msg = 'sahi roop mein bharein';
  }
  // a whole-form rule (no single field) reads better without a label
  return key ? `${label}: ${msg}` : msg;
}

export const zs = {
  id: z.string().uuid(),
  text: z.string().trim().min(1).max(200),
  opt: z.string().trim().max(1000).nullish(),
  money: z.coerce.number().min(0).max(1e11),
  qty: z.coerce.number().positive().max(1e9),
  date: z.coerce.date(),
  method: z
    .enum(['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE', 'CREDIT'])
    .default('CASH'),
};

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
export const today = () =>
  new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // IST
export const startOfDay = (day = today()) => new Date(`${day}T00:00:00+05:30`);
export const addDays = (d: Date, n: number) =>
  new Date(d.getTime() + n * 86_400_000);
export const addMonths = (d: Date, n: number) => {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  if (x.getDate() < d.getDate()) x.setDate(0);
  return x;
};
export const otp = () => String(randomInt(1000, 10000));

export function distanceKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
) {
  const rad = (v: number) => (v * Math.PI) / 180;
  const h =
    Math.sin(rad(bLat - aLat) / 2) ** 2 +
    Math.cos(rad(aLat)) *
      Math.cos(rad(bLat)) *
      Math.sin(rad(bLng - aLng) / 2) ** 2;
  return r2(12742 * Math.asin(Math.sqrt(h)));
}

export async function nextNumber(tx: Tx, tenantId: string, prefix: string) {
  const c = await tx.counter.upsert({
    where: { tenantId_key: { tenantId, key: prefix } },
    create: { tenantId, key: prefix, value: 1001 },
    update: { value: { increment: 1 } },
  });
  return `${prefix}-${c.value}`;
}

/** Throws unless the row exists inside this tenant. */
export async function owned(
  tx: Tx,
  model: string,
  tenantId: string,
  id: string,
) {
  const row = await (tx as any)[model].findFirst({ where: { id, tenantId } });
  if (!row) throw new NotFoundException(`${model} nahi mila`);
  return row;
}
