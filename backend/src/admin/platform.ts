import { z } from 'zod';
import type { Db } from '../common/db';
import { open, seal } from '../comms/secret';

/**
 * Everything the platform needs that used to sit in .env: payment gateway, mail, SMS and branding.
 * The super admin fills it from the admin panel; secrets are stored encrypted and never sent back.
 */
export const GATEWAYS = ['DUMMY', 'RAZORPAY'] as const;

const opt = (max = 300) => z.string().trim().max(max).nullish();
export const gatewaySchema = z.object({
  provider: z.enum(GATEWAYS).default('DUMMY'),
  mode: z.enum(['TEST', 'LIVE']).default('TEST'),
  keyId: opt(),
  keySecret: opt(),
  webhookSecret: opt(),
});
export type GatewayConfig = z.output<typeof gatewaySchema>;

export const platformSchema = z.object({
  gateway: gatewaySchema.default({}),
  smtp: z
    .object({
      host: opt(),
      port: z.coerce.number().int().min(1).max(65535).nullish(),
      user: opt(),
      pass: opt(),
      from: opt(),
    })
    .default({}),
  sms: z
    .object({
      url: opt(1000),
      method: z.enum(['GET', 'POST']).default('GET'),
      auth: opt(),
      body: opt(2000),
    })
    .default({}),
  branding: z
    .object({
      name: opt(80),
      logo: z
        .string()
        .max(300_000)
        .regex(/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/)
        .nullish(),
      banner: z
        .string()
        .max(800_000)
        .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
        .nullish(),
      theme: z
        .enum(['indigo', 'emerald', 'rose', 'amber', 'slate'])
        .default('indigo'),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .nullish(),
      tagline: opt(160),
    })
    .default({}),
});
export type Platform = z.output<typeof platformSchema>;

const SECRET = [
  ['gateway', 'keySecret'],
  ['gateway', 'webhookSecret'],
  ['smtp', 'pass'],
  ['sms', 'auth'],
] as const;

export async function readPlatform(db: Db): Promise<Platform> {
  const row = await db.siteSetting.findUnique({ where: { id: 'platform' } });
  const p = platformSchema.parse(row?.data ?? {});
  for (const [a, b] of SECRET) {
    const v = (p[a] as any)[b];
    if (v) {
      try {
        (p[a] as any)[b] = open(v);
      } catch {
        (p[a] as any)[b] = null;
      }
    }
  }
  return p;
}

/** Saves a partial change; an empty secret box keeps the old secret. */
export async function writePlatform(db: Db, patch: unknown) {
  const cur = await readPlatform(db);
  const input = z
    .object({
      gateway: gatewaySchema.partial(),
      smtp: platformSchema.shape.smtp.removeDefault().partial(),
      sms: platformSchema.shape.sms.removeDefault().partial(),
      branding: platformSchema.shape.branding.removeDefault().partial(),
    })
    .partial()
    .parse(patch ?? {});
  const next: any = {
    gateway: { ...cur.gateway, ...strip(input.gateway) },
    smtp: { ...cur.smtp, ...strip(input.smtp) },
    sms: { ...cur.sms, ...strip(input.sms) },
    branding: { ...cur.branding, ...(input.branding ?? {}) },
  };
  const checked = platformSchema.parse(next);
  const stored: any = JSON.parse(JSON.stringify(checked));
  for (const [a, b] of SECRET)
    if (stored[a][b]) stored[a][b] = seal(stored[a][b]);
  await db.siteSetting.upsert({
    where: { id: 'platform' },
    create: { id: 'platform', data: stored },
    update: { data: stored },
  });
  return view(checked);
}

// an empty secret field means "keep what is saved"
const strip = (o?: Record<string, any>) =>
  Object.fromEntries(
    Object.entries(o ?? {}).filter(
      ([k, v]) =>
        !(['keySecret', 'webhookSecret', 'pass', 'auth'].includes(k) && !v),
    ),
  );

/** What the admin screen may see: secrets only as "saved / not saved". */
export function view(p: Platform) {
  return {
    gateway: {
      provider: p.gateway.provider,
      mode: p.gateway.mode,
      keyId: p.gateway.keyId,
      hasKeySecret: !!p.gateway.keySecret,
      hasWebhookSecret: !!p.gateway.webhookSecret,
    },
    smtp: { ...p.smtp, pass: undefined, hasPass: !!p.smtp.pass },
    sms: { ...p.sms, auth: undefined, hasAuth: !!p.sms.auth },
    branding: p.branding,
  };
}
