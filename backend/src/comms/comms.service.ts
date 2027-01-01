import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { readPlatform } from '../admin/platform';
import { Db } from '../common/db';
import { privateAllowed, publicAddress, safeRequest } from './net';
import { open } from './secret';

export type Smtp = {
  host?: string;
  port?: number;
  user?: string;
  pass?: string;
  from?: string;
};
export type CommsSettings = {
  smtp?: Smtp;
  sms?: {
    url?: string;
    method?: 'GET' | 'POST';
    auth?: string;
    body?: string;
  };
  whatsapp?: { phoneId?: string; token?: string };
  autoBill?: boolean;
  autoOtp?: boolean;
  lowStockEmail?: boolean;
};
export type Channel = 'EMAIL' | 'SMS' | 'WHATSAPP';
type PlatformComms = {
  smtp?: Smtp;
  sms?: CommsSettings['sms'];
  brand?: string;
};
type Message = {
  channel: Channel;
  to: string;
  subject?: string;
  text: string;
};

const digits = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  return d.length === 10 ? `91${d}` : d;
};

/** The .env mailbox, only a fallback for when the super admin has not filled one in. */
export const envSmtp = (): Smtp | undefined =>
  process.env.SMTP_HOST
    ? {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
      }
    : undefined;

@Injectable()
export class CommsService {
  private readonly log = new Logger('Comms');
  constructor(private readonly db: Db) {}
  private platformCache?: { at: number; v: Promise<PlatformComms> };

  /** The platform's own mail and SMS from the admin panel (secrets opened), read at most once a minute. */
  platform(): Promise<PlatformComms> {
    const now = Date.now();
    if (!this.platformCache || now - this.platformCache.at > 60_000)
      this.platformCache = {
        at: now,
        v: readPlatform(this.db)
          .then((p) => ({
            smtp: p.smtp.host
              ? {
                  host: p.smtp.host,
                  port: p.smtp.port ?? 587,
                  user: p.smtp.user ?? undefined,
                  pass: p.smtp.pass ?? undefined,
                  from: p.smtp.from ?? p.smtp.user ?? undefined,
                }
              : envSmtp(),
            sms: p.sms.url
              ? {
                  url: p.sms.url,
                  method: p.sms.method,
                  auth: p.sms.auth ?? undefined,
                  body: p.sms.body ?? undefined,
                }
              : undefined,
            brand: p.branding.name ?? undefined,
          }))
          .catch(() => ({ smtp: envSmtp() })),
      };
    return this.platformCache.v;
  }

  /** Called after the super admin saves settings, so the next message uses them. */
  forgetPlatform() {
    this.platformCache = undefined;
  }

  async settings(tenantId: string) {
    const t = await this.db.tenant.findUnique({
      where: { id: tenantId },
      select: { comms: true },
    });
    return (t?.comms ?? {}) as CommsSettings;
  }

  private async email(smtp: Smtp, m: Message, trusted: boolean) {
    const port = Number(smtp.port || 587);
    if (!trusted && !privateAllowed() && ![25, 465, 587, 2525].includes(port))
      throw new Error('SMTP port 25, 465, 587 ya 2525 hona chahiye');
    // a shop's host is resolved and checked first; the platform's own host is trusted
    const host = trusted
      ? smtp.host!
      : (await publicAddress(smtp.host!)).address;
    const transport = createTransport({
      host,
      port,
      secure: port === 465,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      tls: { servername: smtp.host },
      connectionTimeout: 15_000,
      socketTimeout: 20_000,
    });
    await transport.sendMail({
      from: smtp.from || smtp.user,
      to: m.to,
      subject: m.subject,
      text: m.text,
    });
  }

  private async deliver(s: CommsSettings, m: Message) {
    if (m.channel === 'EMAIL') {
      if (s.smtp?.host)
        return this.email(
          { ...s.smtp, pass: s.smtp.pass ? open(s.smtp.pass) : undefined },
          m,
          false,
        );
      const own = (await this.platform()).smtp;
      if (!own?.host) throw new Error('Email (SMTP) set nahi hai');
      return this.email(own, m, true);
    }
    if (m.channel === 'SMS') {
      // the shop's own SMS gateway first (auth sealed), else the platform's (auth already open)
      const shop = s.sms?.url ? s.sms : undefined;
      const c = shop ?? (await this.platform()).sms;
      if (!c?.url) throw new Error('SMS gateway set nahi hai');
      const auth = c.auth ? (shop ? open(c.auth) : c.auth) : undefined;
      const fill = (tpl: string, esc: (v: string) => string) =>
        tpl
          .replaceAll('{phone}', esc(digits(m.to)))
          .replaceAll('{message}', esc(m.text));
      const post = c.method === 'POST';
      return safeRequest(fill(c.url, encodeURIComponent), {
        method: post ? 'POST' : 'GET',
        headers: {
          ...(auth ? { Authorization: auth } : {}),
          ...(post ? { 'Content-Type': 'application/json' } : {}),
        },
        body:
          post && c.body
            ? fill(c.body, (v) => JSON.stringify(v).slice(1, -1))
            : undefined,
      });
    }
    const w = s.whatsapp;
    if (!w?.phoneId || !w.token) throw new Error('WhatsApp API set nahi hai');
    return safeRequest(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(w.phoneId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${open(w.token)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: digits(m.to),
          type: 'text',
          text: { body: m.text },
        }),
      },
    );
  }

  /** Sends and records the attempt. Never throws; the message text is not stored. */
  async send(tenantId: string | null, m: Message) {
    let error: string | undefined;
    try {
      await this.deliver(tenantId ? await this.settings(tenantId) : {}, m);
    } catch (e: any) {
      error = String(e.message).slice(0, 300);
      this.log.warn(`${m.channel}: ${error}`);
    }
    if (tenantId)
      await this.db.messageLog
        .create({
          data: {
            tenantId,
            channel: m.channel,
            recipient: m.to,
            subject: m.subject,
            status: error ? 'FAILED' : 'SENT',
            error,
          },
        })
        .catch(() => undefined);
    return { ok: !error, error };
  }

  /** Every channel the shop has set up for which the person has an address. */
  async channels(tenantId: string, who: { email?: any; phone?: any }) {
    const s = await this.settings(tenantId);
    const p = await this.platform();
    const out: { channel: Channel; to: string }[] = [];
    if (who.email && (s.smtp?.host || p.smtp?.host))
      out.push({ channel: 'EMAIL', to: who.email });
    if (who.phone && s.whatsapp?.token)
      out.push({ channel: 'WHATSAPP', to: who.phone });
    else if (who.phone && (s.sms?.url || p.sms?.url))
      out.push({ channel: 'SMS', to: who.phone });
    return out;
  }

  async notifyPerson(
    tenantId: string,
    who: { email?: any; phone?: any },
    subject: string,
    text: string,
  ) {
    for (const c of await this.channels(tenantId, who))
      await this.send(tenantId, { ...c, subject, text });
  }
}

@Global()
@Module({ providers: [CommsService], exports: [CommsService] })
export class CommsModule {}
