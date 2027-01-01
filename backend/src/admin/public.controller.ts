import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { PLAN_MODULES } from '../common/plans';
import { notify } from '../common/audit';
import { Public } from '../common/auth';
import { Db } from '../common/db';
import { ownClient, ownDbTenants, setRequestTenant } from '../common/tenant-db';
import { nextNumber, parse, zs } from '../common/util';
import { BUSINESS_GROUPS } from '../catalog/business-types';
import { DEMO_DOMAIN, DEMO_PASSWORD } from '../demo';
import { readSite } from './site';

@Controller('public')
@Public()
export class PublicController {
  constructor(private readonly db: Db) {}

  @Get('health')
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { ok: true };
  }

  @Get('business-types')
  async types() {
    // types the platform owner added from the master screen appear in their own group
    const { extraTypes } = await readSite(this.db);
    return BUSINESS_GROUPS.map((g) =>
      g.id === 'custom' ? { ...g, types: extraTypes } : g,
    );
  }

  @Get('site')
  site() {
    return readSite(this.db);
  }

  /** Ready-made logins for trying the app; only when DEMO_LOGINS=true is set on the server. */
  @Get('demo-logins')
  async demoLogins() {
    if (process.env.DEMO_LOGINS !== 'true') return [];
    const users = await this.db.user.findMany({
      where: { email: { endsWith: DEMO_DOMAIN }, deletedAt: null },
      select: {
        name: true,
        role: true,
        email: true,
        tenant: { select: { name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return users.map((u) => ({
      name: u.name,
      role: u.role,
      login: u.email,
      shop: u.tenant?.name ?? 'Platform',
      password: DEMO_PASSWORD,
    }));
  }

  @Get('plans')
  async plans() {
    const plans = await this.db.plan.findMany({
      where: { active: true },
      orderBy: { sort: 'asc' },
    });
    return {
      plans: plans.map((p) => ({ ...p, modules: PLAN_MODULES[p.name] ?? [] })),
      addons: await this.db.addon.findMany({ where: { active: true } }),
    };
  }

  @Post('lead')
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  async lead(@Body() body: unknown) {
    const b = parse(
      z.object({
        name: zs.text,
        phone: z
          .string()
          .trim()
          .regex(/^\+?\d{10,13}$/, 'sahi mobile number likhein'),
        business: zs.opt,
        message: zs.opt,
      }),
      body,
    );
    await this.db.lead.create({ data: b });
    return { ok: true };
  }

  /** A tracking link works for shops on their own database too: find whose delivery it is. */
  private async trackShop(token: string) {
    const here = await this.db.delivery.findUnique({
      where: { trackToken: String(token) },
      select: { tenantId: true },
    });
    if (here) return;
    for (const tenantId of ownDbTenants()) {
      const d = await ownClient(tenantId)
        ?.delivery.findUnique({
          where: { trackToken: String(token) },
          select: { id: true },
        })
        .catch(() => null);
      if (d) return setRequestTenant(tenantId);
    }
  }

  /** The customer rates the delivery once; it counts for the driver and whoever billed. */
  @Post('track/:token/review')
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  async review(@Param('token') token: string, @Body() body: unknown) {
    await this.trackShop(token);
    const b = parse(
      z.object({
        rating: z.coerce.number().int().min(1).max(5),
        comment: z.string().trim().max(500).optional(),
      }),
      body,
    );
    const d = await this.db.delivery.findUnique({
      where: { trackToken: String(token) },
    });
    if (!d || d.status !== 'DELIVERED')
      throw new NotFoundException('Delivery poori hone ke baad rating dein');
    const sale = d.saleId
      ? await this.db.sale.findUnique({ where: { id: d.saleId } })
      : null;
    const people = [...new Set([d.driverId, sale?.servedById])].filter(
      (x): x is string => !!x,
    );
    // serialised on the delivery row so the link cannot rate twice
    await this.db.$transaction(async (tx) => {
      await tx.delivery.update({
        where: { id: d.id },
        data: { status: 'DELIVERED' },
      });
      if (await tx.review.findFirst({ where: { refId: d.id } }))
        throw new BadRequestException('Rating pehle hi mil chuki hai');
      for (const userId of people)
        await tx.review.create({
          data: {
            tenantId: d.tenantId,
            userId,
            kind: 'CUSTOMER',
            rating: b.rating,
            comment: b.comment,
            refId: d.id,
            byName: 'Customer',
          },
        });
      await notify(
        tx,
        d.tenantId,
        `Customer rating ${b.rating}/5`,
        `${d.number}${b.comment ? `: ${b.comment}` : ''}`,
        { role: 'OWNER' },
      );
    });
    return { ok: true };
  }

  /** A complaint from the tracking link reaches the shop's requests screen. */
  @Post('track/:token/complaint')
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  async complaint(@Param('token') token: string, @Body() body: unknown) {
    await this.trackShop(token);
    const b = parse(
      z.object({ message: z.string().trim().min(5).max(1000) }),
      body,
    );
    const d = await this.db.delivery.findUnique({
      where: { trackToken: String(token) },
    });
    if (!d) throw new NotFoundException('Tracking link sahi nahi');
    await this.db.$transaction(async (tx) => {
      if (d.partyId)
        await tx.serviceRequest.create({
          data: {
            tenantId: d.tenantId,
            number: await nextNumber(tx, d.tenantId, 'REQ'),
            type: 'COMPLAINT',
            partyId: d.partyId,
            refId: d.saleId,
            message: `${d.number}: ${b.message}`,
          },
        });
      await notify(
        tx,
        d.tenantId,
        'Customer ki shikayat',
        `${d.number}: ${b.message}`,
        { role: 'OWNER' },
      );
    });
    return { ok: true };
  }

  /** Anyone holding the unguessable link can follow one delivery. */
  @Get('track/:token')
  async track(@Param('token') token: string) {
    await this.trackShop(token);
    const d = await this.db.delivery.findUnique({
      where: { trackToken: String(token) },
      include: { tenant: { select: { name: true, phone: true, upiId: true } } },
    });
    if (!d) throw new NotFoundException('Tracking link sahi nahi');
    // only this order's bill: no khata, no other bills
    const sale = d.saleId
      ? await this.db.sale.findUnique({
          where: { id: d.saleId },
          select: {
            number: true,
            total: true,
            paid: true,
            returned: true,
            status: true,
            lines: { select: { name: true, quantity: true, total: true } },
          },
        })
      : null;
    const done = ['DELIVERED', 'CANCELLED', 'FAILED'].includes(d.status);
    const driver =
      d.driverId && !done
        ? await this.db.user.findUnique({
            where: { id: d.driverId },
            select: {
              name: true,
              lastLat: true,
              lastLng: true,
              lastSeenAt: true,
            },
          })
        : null;
    const rated =
      d.status === 'DELIVERED' &&
      !!(await this.db.review.findFirst({ where: { refId: d.id } }));
    return {
      rated,
      number: d.number,
      status: d.status,
      address: d.address,
      lat: d.lat,
      lng: d.lng,
      shop: d.tenant,
      driver,
      cashToCollect: d.cashToCollect,
      bill: sale,
      otp: done ? null : d.otp,
      history: (d.history as any[]).map((h) => ({
        status: h.status,
        at: h.at,
      })),
    };
  }
}
