import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { activateInvoice } from '../admin/invoices';
import {
  gatewaySchema,
  readPlatform,
  type GatewayConfig,
} from '../admin/platform';
import { audit, notify } from '../common/audit';
import {
  AlwaysWritable,
  type Ctx,
  Me,
  Perm,
  Public,
  Roles,
} from '../common/auth';
import { Db } from '../common/db';
import { setRequestTenant } from '../common/tenant-db';
import { owned, parse, r2, zs, parsePatch } from '../common/util';
import { open, seal } from '../comms/secret';
import { balances } from './money.service';
import { DUMMY_SECRET, gatewayFor, sign } from './gateway';
import { SalesService } from './sales.service';

const web = () =>
  (process.env.WEB_ORIGIN ?? 'http://localhost:3600').split(',')[0];

/**
 * Online payments: plan invoices through the platform's gateway, customer bills and khata
 * through the shop's own gateway. The webhook marks them paid with no one pressing a button.
 */
@Controller()
export class PaymentsController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  /** The shop's gateway, secrets opened; DUMMY when nothing is set. */
  private async shopGateway(tenantId: string): Promise<GatewayConfig> {
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { comms: true },
    });
    const g = (t.comms as any)?.gateway ?? {};
    const openIt = (v?: string) => {
      try {
        return v ? open(v) : null;
      } catch {
        return null;
      }
    };
    return gatewaySchema.parse({
      ...g,
      keySecret: openIt(g.keySecret),
      webhookSecret: openIt(g.webhookSecret),
    });
  }

  @Get('comms/gateway')
  @Roles('OWNER')
  async gateway(@Me() ctx: Ctx) {
    const g = await this.shopGateway(ctx.tenantId);
    return {
      provider: g.provider,
      mode: g.mode,
      keyId: g.keyId,
      hasKeySecret: !!g.keySecret,
      hasWebhookSecret: !!g.webhookSecret,
      webhookUrl: `${web()}/api/v1/public/webhooks/${g.provider.toLowerCase()}/${ctx.tenantId}`,
    };
  }

  /** The owner enters their own gateway keys; empty secret boxes keep what is saved. */
  @Put('comms/gateway')
  @Roles('OWNER')
  @AlwaysWritable()
  async saveGateway(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parsePatch(gatewaySchema, body);
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
      select: { comms: true },
    });
    const comms = (t.comms as any) ?? {};
    const old = comms.gateway ?? {};
    const gateway = {
      provider: b.provider ?? old.provider ?? 'DUMMY',
      mode: b.mode ?? old.mode ?? 'TEST',
      keyId: b.keyId !== undefined ? b.keyId : old.keyId,
      keySecret: b.keySecret ? seal(b.keySecret) : old.keySecret,
      webhookSecret: b.webhookSecret
        ? seal(b.webhookSecret)
        : old.webhookSecret,
    };
    await this.db.tenant.update({
      where: { id: ctx.tenantId },
      data: { comms: { ...comms, gateway } },
    });
    await audit(
      this.db,
      ctx,
      'SETTINGS',
      'gateway',
      ctx.tenantId,
      gateway.provider,
    );
    return this.gateway(ctx);
  }

  /** A payment link for a bill or for what a customer owes, to send on WhatsApp / SMS. */
  @Post('payments/link')
  @Perm('bills', 'pos', 'customers', 'cash')
  async link(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        saleId: zs.id.nullish(),
        partyId: zs.id.nullish(),
        amount: zs.qty.optional(),
      }),
      body,
    );
    let amount = b.amount;
    let partyId = b.partyId ?? null;
    let label = '';
    if (b.saleId) {
      const s = await owned(this.db, 'sale', ctx.tenantId, b.saleId);
      if (s.status === 'CANCELLED')
        throw new BadRequestException('Bill cancel hai');
      const due = r2(Number(s.total) - Number(s.returned) - Number(s.paid));
      if (due <= 0)
        throw new BadRequestException('Is bill par kuch baaki nahi');
      amount = Math.min(amount ?? due, due);
      partyId = s.partyId;
      label = `Bill ${s.number}`;
    } else if (partyId) {
      const p = await owned(this.db, 'party', ctx.tenantId, partyId);
      const due =
        (await balances(this.db, ctx.tenantId, 'CUSTOMER', [p.id])).get(p.id) ??
        0;
      amount = amount ?? due;
      label = `${p.name}: khata`;
    }
    if (!amount || amount <= 0) throw new BadRequestException('Rakam batayein');
    const party = partyId
      ? await owned(this.db, 'party', ctx.tenantId, partyId)
      : null;
    const cfg = await this.shopGateway(ctx.tenantId);
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    const intent = await this.createIntent({
      tenantId: ctx.tenantId,
      scope: 'SHOP',
      kind: b.saleId ? 'SALE' : 'KHATA',
      refId: b.saleId ?? null,
      partyId,
      amount: r2(amount),
      cfg,
      description: `${shop.name}: ${label}`,
      customer: party,
    });
    await audit(
      this.db,
      ctx,
      'PAY_LINK',
      'payment',
      intent.id,
      `${label} ₹${amount}`,
    );
    return intent;
  }

  /** The owner pays a plan invoice online; the plan switches on by itself when paid. */
  @Post('account/invoices/:id/pay')
  @Roles('OWNER')
  @AlwaysWritable()
  async payInvoice(@Me() ctx: Ctx, @Param('id') id: string) {
    const inv = await owned(
      this.db,
      'subscriptionInvoice',
      ctx.tenantId,
      parse(zs.id, id),
    );
    if (inv.status !== 'PENDING')
      throw new BadRequestException('Invoice pending nahi hai');
    const platform = await readPlatform(this.db);
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
      include: { brand: { select: { name: true } } },
    });
    return this.createIntent({
      tenantId: ctx.tenantId,
      scope: 'PLATFORM',
      kind: 'PLAN',
      refId: inv.id,
      partyId: null,
      amount: Number(inv.amount),
      cfg: platform.gateway,
      description: `${shop.brand?.name ?? platform.branding.name ?? 'KashiShop'} ${inv.plan} plan (${inv.number})`,
      customer: { name: shop.name, phone: shop.phone, email: shop.email },
    });
  }

  private async createIntent(i: {
    tenantId: string;
    scope: 'SHOP' | 'PLATFORM';
    kind: string;
    refId: string | null;
    partyId: string | null;
    amount: number;
    cfg: GatewayConfig;
    description: string;
    customer?: {
      name?: string | null;
      phone?: string | null;
      email?: string | null;
    } | null;
  }) {
    if (i.cfg.mode === 'LIVE' && i.cfg.provider === 'DUMMY')
      throw new BadRequestException('Test gateway LIVE mode mein nahi chalta');
    const token = randomBytes(18).toString('base64url');
    const row = await this.db.paymentIntent.create({
      data: {
        tenantId: i.tenantId,
        scope: i.scope,
        kind: i.kind,
        refId: i.refId,
        partyId: i.partyId,
        amount: i.amount,
        provider: i.cfg.provider,
        mode: i.cfg.mode,
        token,
        note: i.description,
      },
    });
    const link = await gatewayFor(i.cfg).createLink({
      intentId: row.id,
      token,
      amount: i.amount,
      description: i.description,
      customer: i.customer ?? undefined,
      callbackUrl: `${web()}/pay/${token}`,
    });
    return this.db.paymentIntent.update({
      where: { id: row.id },
      data: { url: link.url, providerRef: link.ref },
      select: {
        id: true,
        url: true,
        amount: true,
        status: true,
        provider: true,
        mode: true,
        token: true,
      },
    });
  }

  /** The pay page: what is being paid and whether it went through. */
  @Public()
  @Get('public/pay/:token')
  async payPage(@Param('token') token: string) {
    const i = await this.db.paymentIntent.findUnique({
      where: { token: String(token) },
    });
    if (!i) throw new NotFoundException('Payment link sahi nahi');
    const shop = i.tenantId
      ? await this.db.tenant.findUnique({
          where: { id: i.tenantId },
          select: { name: true, brand: { select: { name: true } } },
        })
      : null;
    const platform = (await readPlatform(this.db)).branding.name ?? 'KashiShop';
    return {
      amount: Number(i.amount),
      status: i.status,
      provider: i.provider,
      mode: i.mode,
      note: i.note,
      payTo:
        i.scope === 'PLATFORM' ? (shop?.brand?.name ?? platform) : shop?.name,
      url: i.provider === 'DUMMY' ? null : i.url,
    };
  }

  /**
   * Test mode only: the pay page plays the bank. It sends the same signed webhook a real
   * gateway would, so the whole automatic flow is exercised.
   */
  @Public()
  @Post('public/pay/:token/dummy')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async dummyPay(@Param('token') token: string, @Body() body: unknown) {
    const b = parse(z.object({ result: z.enum(['PAID', 'FAILED']) }), body);
    const i = await this.db.paymentIntent.findUnique({
      where: { token: String(token) },
    });
    if (!i || i.provider !== 'DUMMY' || i.mode !== 'TEST')
      throw new NotFoundException('Test payment nahi mila');
    const raw = Buffer.from(
      JSON.stringify({ ref: i.providerRef, status: b.result }),
    );
    const cfg =
      i.scope === 'PLATFORM'
        ? (await readPlatform(this.db)).gateway
        : await this.shopGateway(i.tenantId!);
    const headers = {
      'x-ksm-signature': sign(raw, cfg.webhookSecret || DUMMY_SECRET),
    };
    return this.settle(
      i.scope === 'PLATFORM' ? null : i.tenantId,
      'dummy',
      raw,
      headers,
    );
  }

  /** Platform webhook (plan payments). */
  @Public()
  @Post('public/webhooks/:provider')
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  platformHook(
    @Param('provider') provider: string,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    return this.settle(null, provider, this.raw(req), req.headers);
  }

  /** A shop's own webhook (customer payments). */
  @Public()
  @Post('public/webhooks/:provider/:tenantId')
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  shopHook(
    @Param('provider') provider: string,
    @Param('tenantId') tenantId: string,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    return this.settle(
      parse(zs.id, tenantId),
      provider,
      this.raw(req),
      req.headers,
    );
  }

  private raw(req: Request & { rawBody?: Buffer }) {
    if (!req.rawBody) throw new BadRequestException('Body nahi mila');
    return req.rawBody;
  }

  /** Verifies the signature, then marks the payment done exactly once. */
  private async settle(
    tenantId: string | null,
    provider: string,
    raw: Buffer,
    headers: Record<string, any>,
  ) {
    const cfg = tenantId
      ? await this.shopGateway(tenantId)
      : (await readPlatform(this.db)).gateway;
    if (cfg.provider.toLowerCase() !== provider.toLowerCase())
      throw new BadRequestException('Gateway mel nahi khata');
    let ev;
    try {
      ev = gatewayFor(cfg).parse(raw, headers);
    } catch {
      ev = null;
    }
    if (!ev) throw new ForbiddenException('Signature galat');
    const i = await this.db.paymentIntent.findUnique({
      where: { providerRef: ev.ref },
    });
    if (
      !i ||
      i.tenantId !== (tenantId ?? i.tenantId) ||
      (tenantId === null && i.scope !== 'PLATFORM')
    )
      throw new NotFoundException('Payment nahi mila');
    // webhooks repeat: only the first one counts
    const claim = await this.db.paymentIntent.updateMany({
      where: { id: i.id, status: 'CREATED' },
      data: {
        status: ev.status,
        paidAt: ev.status === 'PAID' ? new Date() : null,
        raw: ev.raw,
      },
    });
    if (!claim.count) return { ok: true, repeat: true };
    if (ev.status !== 'PAID') return { ok: true, status: ev.status };
    // a shop payment is booked in the shop's own database if it has one
    if (i.kind !== 'PLAN' && i.tenantId) setRequestTenant(i.tenantId);
    await this.db.$transaction(async (tx) => {
      if (i.kind === 'PLAN' && i.refId) {
        await activateInvoice(tx, i.refId, 'Online payment', ev.ref);
        return;
      }
      const ctx: Ctx = {
        tenantId: i.tenantId!,
        userId: null as any,
        role: 'SYSTEM',
        name: 'Online payment',
        partyId: null,
        modules: [],
      };
      if (i.partyId)
        await this.sales.receive(tx, ctx, {
          partyId: i.partyId,
          amount: Number(i.amount),
          method: 'ONLINE',
          reference: ev.ref,
          saleId: i.refId ?? undefined,
          note: 'Online payment',
        });
      else if (i.refId) {
        // a walk-in bill has no khata: the payment sits on the bill itself
        const s = await tx.sale.findUniqueOrThrow({ where: { id: i.refId } });
        const paid = r2(Number(s.paid) + Number(i.amount));
        await tx.payment.create({
          data: {
            tenantId: i.tenantId!,
            saleId: s.id,
            amount: i.amount,
            method: 'ONLINE',
            reference: ev.ref,
            note: 'Online payment',
          },
        });
        await tx.sale.update({
          where: { id: s.id },
          data: {
            paid,
            status:
              paid >= Number(s.total) - Number(s.returned) ? 'PAID' : 'PARTIAL',
          },
        });
      }
      await notify(
        tx,
        i.tenantId!,
        'Online payment mila',
        `₹${Number(i.amount)} · ${i.note ?? ''}`,
        {
          role: 'OWNER',
        },
      );
    });
    return { ok: true, status: 'PAID' };
  }
}
