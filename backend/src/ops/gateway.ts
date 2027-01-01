import { BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { GatewayConfig } from '../admin/platform';

export type LinkInput = {
  intentId: string;
  token: string;
  amount: number;
  description: string;
  customer?: {
    name?: string | null;
    phone?: string | null;
    email?: string | null;
  };
  callbackUrl: string;
};
export type PaidEvent = { ref: string; status: 'PAID' | 'FAILED'; raw: any };

export const sign = (raw: Buffer | string, secret: string) =>
  createHmac('sha256', secret).update(raw).digest('hex');

function sameSig(a: string, b: string) {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The built-in test gateway: no real money; the pay page itself acts as the bank. */
export const DUMMY_SECRET = 'ksm-dummy-webhook-secret';

export interface Gateway {
  createLink(i: LinkInput): Promise<{ url: string; ref: string }>;
  /** Checks the signature on the raw webhook body and says which payment it is about. */
  parse(raw: Buffer, headers: Record<string, any>): PaidEvent | null;
}

class Dummy implements Gateway {
  constructor(private readonly cfg: GatewayConfig) {}
  createLink(i: LinkInput) {
    const web = (process.env.WEB_ORIGIN ?? 'http://localhost:3600').split(
      ',',
    )[0];
    return Promise.resolve({
      url: `${web}/pay/${i.token}`,
      ref: `dummy_${i.intentId}`,
    });
  }
  parse(raw: Buffer, headers: Record<string, any>) {
    const secret = this.cfg.webhookSecret || DUMMY_SECRET;
    const got = String(headers['x-ksm-signature'] ?? '');
    if (!got || !sameSig(got, sign(raw, secret))) return null;
    const body = JSON.parse(raw.toString('utf8'));
    return {
      ref: String(body.ref),
      status: body.status === 'PAID' ? ('PAID' as const) : ('FAILED' as const),
      raw: body,
    };
  }
}

/** Razorpay payment links; the webhook event payment_link.paid marks it paid. */
class Razorpay implements Gateway {
  constructor(private readonly cfg: GatewayConfig) {}
  async createLink(i: LinkInput) {
    if (!this.cfg.keyId || !this.cfg.keySecret)
      throw new BadRequestException(
        'Razorpay key ID / secret admin panel mein bharein',
      );
    const res = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${this.cfg.keyId}:${this.cfg.keySecret}`).toString('base64')}`,
      },
      body: JSON.stringify({
        amount: Math.round(i.amount * 100),
        currency: 'INR',
        description: i.description.slice(0, 2048),
        reference_id: i.intentId,
        customer: {
          name: i.customer?.name ?? undefined,
          contact: i.customer?.phone ?? undefined,
          email: i.customer?.email ?? undefined,
        },
        notify: { sms: !!i.customer?.phone, email: !!i.customer?.email },
        callback_url: i.callbackUrl,
        callback_method: 'get',
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new BadRequestException(
        `Gateway ne mana kiya: ${body?.error?.description ?? res.status}`,
      );
    return { url: body.short_url as string, ref: body.id as string };
  }
  parse(raw: Buffer, headers: Record<string, any>) {
    const secret = this.cfg.webhookSecret;
    const got = String(headers['x-razorpay-signature'] ?? '');
    if (!secret || !got || !sameSig(got, sign(raw, secret))) return null;
    const body = JSON.parse(raw.toString('utf8'));
    const link = body?.payload?.payment_link?.entity;
    if (!link?.id) return null;
    if (body.event === 'payment_link.paid')
      return { ref: link.id, status: 'PAID' as const, raw: body };
    if (['payment_link.cancelled', 'payment_link.expired'].includes(body.event))
      return { ref: link.id, status: 'FAILED' as const, raw: body };
    return null;
  }
}

export function gatewayFor(cfg: GatewayConfig): Gateway {
  return cfg.provider === 'RAZORPAY' ? new Razorpay(cfg) : new Dummy(cfg);
}
