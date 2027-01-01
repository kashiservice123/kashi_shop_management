import { z } from 'zod';
import type { Tx } from './db';

/** What one role may do alone; above this a manager or the owner has to approve. */
const roleLimit = z.object({
  /** bill discount in percent */
  discountPct: z.coerce.number().min(0).max(100),
  /** one return's value in rupees (0 = no returns without approval) */
  returnMax: z.coerce.number().min(0).max(1e9),
  /** may give udhaar (credit) on a bill */
  credit: z.boolean(),
});
export type RoleLimit = z.output<typeof roleLimit>;

export const settingsSchema = z.object({
  limits: z.record(z.string().max(30), roleLimit).default({}),
  /** a cashier has to open a shift (opening cash) before the first bill */
  requireShift: z.boolean().default(false),
  /** days after the bill in which a return is accepted; 0 = any time */
  returnWindowDays: z.coerce.number().int().min(0).max(3650).default(0),
  /** a counted drawer that differs by more than this needs a written reason */
  cashDiffNote: z.coerce.number().min(0).max(1e6).default(50),
  /** cash a delivery boy or driver may carry before depositing */
  codLimit: z.coerce.number().min(0).max(1e9).default(10000),
  /** open orders one delivery boy may hold */
  maxOpenOrders: z.coerce.number().int().min(1).max(200).default(8),
  /** held bills older than this are dropped */
  holdHours: z.coerce.number().int().min(1).max(720).default(24),
  /** a driver with an unsettled trip cannot start another */
  lockUnsettledDriver: z.boolean().default(true),
  /** trip value above which an e-way bill number is needed */
  ewayLimit: z.coerce.number().min(0).max(1e10).default(50000),
  /** stock from a GRN goes in at once (small shop) or waits for the owner's approval */
  grnAutoApprove: z.boolean().default(true),
  /** goods may be received without a purchase order */
  grnWithoutPo: z.boolean().default(true),
  /** shift start time (HH:MM); opening a shift 15+ minutes later marks the day late */
  shiftStart: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish(),
  /** delivery boy gets the order only after accepting it */
  requireAccept: z.boolean().default(false),
  /** GST composition dealers charge no tax and print a "Bill of Supply" */
  gstScheme: z.enum(['REGULAR', 'COMPOSITION']).default('REGULAR'),
  /** loyalty: 1 point for every `earnPer` rupees of a customer's bill (0 = off); 1 point = `pointValue` rupees */
  loyaltyEarnPer: z.coerce.number().min(0).max(1e6).default(0),
  loyaltyPointValue: z.coerce.number().min(0).max(1e4).default(1),
  /** an OTP on the customer's phone is needed before a bill goes on udhaar */
  creditOtp: z.boolean().default(false),
});
export type ShopSettings = z.output<typeof settingsSchema>;

/** Sensible defaults for the usual staff roles; the owner can change each one. */
export const DEFAULT_LIMITS: Record<string, RoleLimit> = {
  MANAGER: { discountPct: 100, returnMax: 1e9, credit: true },
  ACCOUNTANT: { discountPct: 0, returnMax: 0, credit: true },
  CASHIER: { discountPct: 5, returnMax: 1000, credit: false },
  SALESMAN: { discountPct: 5, returnMax: 0, credit: false },
  RECEPTION: { discountPct: 0, returnMax: 0, credit: false },
  // an online order from the customer's own login is udhaar until paid, within their limit
  CUSTOMER: { discountPct: 0, returnMax: 0, credit: true },
};
const NOBODY: RoleLimit = { discountPct: 0, returnMax: 0, credit: false };
const EVERYTHING: RoleLimit = {
  discountPct: 100,
  returnMax: 1e9,
  credit: true,
};

export function readSettings(raw: unknown): ShopSettings {
  const r = settingsSchema.safeParse(raw ?? {});
  return r.success ? r.data : settingsSchema.parse({});
}

export async function shopSettings(db: Tx, tenantId: string) {
  const t = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settings: true },
  });
  return readSettings(t?.settings);
}

export function limitFor(s: ShopSettings, role: string): RoleLimit {
  if (role === 'OWNER') return EVERYTHING;
  return s.limits[role] ?? DEFAULT_LIMITS[role] ?? NOBODY;
}

/** Tenant row without secrets (mail / SMS passwords live in `comms`). */
export function safeShop<T extends Record<string, any> | null>(t: T) {
  if (!t) return t;
  const rest: Record<string, any> = { ...t };
  delete rest.comms;
  delete rest.domainToken;
  return { ...rest, settings: readSettings(rest.settings) };
}
