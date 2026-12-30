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
  if (r.success) return r.data as z.output<T>;
  const issue = r.error.issues[0];
  throw new BadRequestException(
    `${issue.path.join('.') || 'input'}: ${issue.message}`,
  );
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
