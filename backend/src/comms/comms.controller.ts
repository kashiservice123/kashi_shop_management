import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { audit } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Perm, Roles } from '../common/auth';
import { Db } from '../common/db';
import { owned, parse, zs } from '../common/util';
import { balances } from '../ops/money.service';
import { CommsService, type CommsSettings } from './comms.service';
import { seal } from './secret';

const line = z.string().trim().max(500).optional();
const settingsSchema = z.object({
  smtp: z
    .object({
      host: line,
      port: z.coerce.number().int().min(1).max(65535).optional(),
      user: line,
      pass: line,
      from: line,
    })
    .optional(),
  sms: z
    .object({
      url: line,
      method: z.enum(['GET', 'POST']).optional(),
      auth: line,
      body: z.string().max(2000).optional(),
    })
    .optional(),
  whatsapp: z
    .object({
      phoneId: z
        .string()
        .trim()
        .regex(/^\d{0,30}$/, 'sirf ank')
        .optional(),
      token: z.string().trim().max(1000).optional(),
    })
    .optional(),
  autoBill: z.boolean().optional(),
  autoOtp: z.boolean().optional(),
  lowStockEmail: z.boolean().optional(),
});

/** Passwords and tokens go out only as "set / not set". */
const view = (s: CommsSettings) => ({
  smtp: { ...s.smtp, pass: undefined, hasPass: !!s.smtp?.pass },
  sms: { ...s.sms, auth: undefined, hasAuth: !!s.sms?.auth },
  whatsapp: {
    ...s.whatsapp,
    token: undefined,
    hasToken: !!s.whatsapp?.token,
  },
  autoBill: !!s.autoBill,
  autoOtp: !!s.autoOtp,
  lowStockEmail: !!s.lowStockEmail,
});

@Controller('comms')
export class CommsController {
  constructor(
    private readonly db: Db,
    private readonly comms: CommsService,
  ) {}

  @Get('settings')
  @Roles('OWNER')
  async settings(@Me() ctx: Ctx) {
    return view(await this.comms.settings(ctx.tenantId));
  }

  @Put('settings')
  @Roles('OWNER')
  @AlwaysWritable()
  async save(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(settingsSchema, body);
    const old = await this.comms.settings(ctx.tenantId);
    // an empty secret box keeps the stored one
    const keep = (next: string | undefined, prev: string | undefined) =>
      next ? seal(next) : prev;
    const next: CommsSettings = {
      ...old,
      ...b,
      smtp: b.smtp
        ? { ...b.smtp, pass: keep(b.smtp.pass, old.smtp?.pass) }
        : old.smtp,
      sms: b.sms
        ? { ...b.sms, auth: keep(b.sms.auth, old.sms?.auth) }
        : old.sms,
      whatsapp: b.whatsapp
        ? { ...b.whatsapp, token: keep(b.whatsapp.token, old.whatsapp?.token) }
        : old.whatsapp,
    };
    // a stored password must not follow the settings to a different server
    if (b.smtp && !b.smtp.pass && b.smtp.host !== old.smtp?.host)
      next.smtp!.pass = undefined;
    if (b.sms && !b.sms.auth && b.sms.url !== old.sms?.url)
      next.sms!.auth = undefined;
    await this.db.tenant.update({
      where: { id: ctx.tenantId },
      data: { comms: next },
    });
    await audit(this.db, ctx, 'SETTINGS', 'comms', ctx.tenantId);
    return view(next);
  }

  @Post('test')
  @Roles('OWNER')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  test(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
        to: z.string().trim().min(5).max(200),
      }),
      body,
    );
    return this.comms.send(ctx.tenantId, {
      ...b,
      subject: 'Test sandesh',
      text: 'Ye aapki dukaan ke system se test sandesh hai.',
    });
  }

  /** A bill or a payment reminder; the wording is fixed here, not by the caller. */
  @Post('send')
  @Perm('bills', 'pos', 'customers', 'cash')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async send(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        kind: z.enum(['BILL', 'DUE']),
        id: zs.id,
        channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']),
      }),
      body,
    );
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    let party: any;
    let subject: string;
    let text: string;
    if (b.kind === 'BILL') {
      const sale = await owned(this.db, 'sale', ctx.tenantId, b.id);
      if (!sale.partyId)
        throw new BadRequestException('Is bill par customer nahi hai');
      party = await owned(this.db, 'party', ctx.tenantId, sale.partyId);
      subject = `${shop.name}: bill ${sale.number}`;
      text = `${shop.name}\nBill ${sale.number}: ₹${Number(sale.total)}, mila ₹${Number(sale.paid)}.\nDhanyavaad!`;
    } else {
      party = await owned(this.db, 'party', ctx.tenantId, b.id);
      const due =
        (await balances(this.db, ctx.tenantId, 'CUSTOMER', [party.id])).get(
          party.id,
        ) ?? 0;
      if (due <= 0) throw new BadRequestException('Kuch baki nahi hai');
      subject = `${shop.name}: baki rakam`;
      text = `Namaste ${party.name} ji, ${shop.name} ka ₹${due} baki hai. Kripya jama karein.${shop.upiId ? ` UPI: ${shop.upiId}` : ''}`;
    }
    const to = b.channel === 'EMAIL' ? party.email : party.phone;
    if (!to)
      throw new BadRequestException(
        b.channel === 'EMAIL'
          ? 'Customer ka email nahi hai'
          : 'Customer ka mobile nahi hai',
      );
    const res = await this.comms.send(ctx.tenantId, {
      channel: b.channel,
      to,
      subject,
      text,
    });
    if (!res.ok) throw new BadRequestException(res.error);
    return res;
  }

  @Get('log')
  @Perm('messages')
  logs(@Me() ctx: Ctx) {
    return this.db.messageLog.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }
}
