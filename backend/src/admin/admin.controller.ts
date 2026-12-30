import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { notify } from '../common/audit';
import { type Ctx, Me, Roles } from '../common/auth';
import { Db } from '../common/db';
import * as passwords from '../common/password';
import { addDays, addMonths, parse, r2, zs } from '../common/util';
import { BUSINESS_GROUPS } from '../catalog/business-types';
import { readSite, siteSchema } from './site';

const ids = z.array(zs.id).min(1).max(500);

/** The platform owner's console: shops, subscriptions, plans, leads, complaints. */
@Controller('admin')
@Roles('SUPERADMIN')
export class AdminController {
  constructor(private readonly db: Db) {}

  @Get('stats')
  async stats() {
    const [
      shops,
      byStatus,
      byType,
      leads,
      tickets,
      pending,
      paid,
      plans,
      users,
    ] = await Promise.all([
      this.db.tenant.count(),
      this.db.tenant.groupBy({ by: ['subStatus'], _count: true }),
      this.db.tenant.groupBy({
        by: ['businessType'],
        _count: true,
        orderBy: { _count: { businessType: 'desc' } },
        take: 8,
      }),
      this.db.lead.count({ where: { status: 'NEW' } }),
      this.db.ticket.count({ where: { status: 'OPEN', deletedAt: null } }),
      this.db.subscriptionInvoice.count({ where: { status: 'PENDING' } }),
      this.db.subscriptionInvoice.findMany({
        where: { status: 'PAID' },
        select: { amount: true, paidAt: true },
      }),
      this.db.plan.findMany(),
      this.db.user.count({
        where: { deletedAt: null, role: { not: 'SUPERADMIN' } },
      }),
    ]);
    const active = await this.db.tenant.findMany({
      where: { subStatus: 'ACTIVE', active: true },
      select: { plan: true },
    });
    const month = new Map<string, number>();
    for (const i of paid) {
      const k = (i.paidAt ?? new Date()).toISOString().slice(0, 7);
      month.set(k, r2((month.get(k) ?? 0) + Number(i.amount)));
    }
    return {
      shops,
      users,
      leads,
      tickets,
      pending,
      mrr: r2(
        active.reduce(
          (t, s) =>
            t + Number(plans.find((p) => p.name === s.plan)?.price ?? 0),
          0,
        ),
      ),
      collected: r2(paid.reduce((t, i) => t + Number(i.amount), 0)),
      status: byStatus.map((s) => ({ name: s.subStatus, amount: s._count })),
      types: byType.map((s) => ({ name: s.businessType, amount: s._count })),
      monthly: [...month]
        .sort()
        .slice(-12)
        .map(([name, amount]) => ({ name, amount })),
    };
  }

  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('shops')
  shops(@Query('q') q?: string) {
    return this.db.tenant.findMany({
      where: q
        ? {
            OR: ['name', 'businessType', 'phone'].map((f) => ({
              [f]: { contains: String(q), mode: 'insensitive' as const },
            })),
          }
        : {},
      include: {
        users: {
          where: { role: 'OWNER' },
          select: { name: true, email: true, phone: true, lastLoginAt: true },
        },
        _count: { select: { users: true, rSale: true, rProduct: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  @Post('shops/bulk')
  async bulk(@Body() body: unknown) {
    const b = parse(
      z.object({
        ids,
        action: z.enum(['ENABLE', 'DISABLE', 'EXTEND']),
        days: z.coerce.number().int().min(1).max(730).default(30),
      }),
      body,
    );
    if (b.action !== 'EXTEND') {
      const res = await this.db.tenant.updateMany({
        where: { id: { in: b.ids } },
        data: { active: b.action === 'ENABLE' },
      });
      return { updated: res.count };
    }
    const shops = await this.db.tenant.findMany({
      where: { id: { in: b.ids } },
    });
    for (const s of shops) {
      const from = s.periodEnd > new Date() ? s.periodEnd : new Date();
      await this.db.tenant.update({
        where: { id: s.id },
        data: {
          periodEnd: addDays(from, b.days),
          subStatus: s.subStatus === 'EXPIRED' ? 'ACTIVE' : s.subStatus,
        },
      });
    }
    return { updated: shops.length };
  }

  @Patch('shops/:id')
  shop(@Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z
        .object({
          plan: zs.text,
          active: z.boolean(),
          periodEnd: zs.date,
          subStatus: z.enum(['TRIAL', 'ACTIVE', 'EXPIRED']),
          addons: z.array(z.string()),
        })
        .partial(),
      body,
    );
    return this.db.tenant.update({ where: { id: parse(zs.id, id) }, data: b });
  }

  @Get('invoices')
  invoices() {
    return this.db.subscriptionInvoice.findMany({
      include: { tenant: { select: { name: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  @Post('invoices/:id/paid')
  async paid(@Param('id') id: string) {
    return this.db.$transaction(async (tx) => {
      const claim = await tx.subscriptionInvoice.updateMany({
        where: { id: parse(zs.id, id), status: 'PENDING' },
        data: { status: 'PAID', paidAt: new Date() },
      });
      if (!claim.count)
        throw new BadRequestException('Invoice pending nahi hai');
      const inv = await tx.subscriptionInvoice.findUniqueOrThrow({
        where: { id },
      });
      const shop = await tx.tenant.findUniqueOrThrow({
        where: { id: inv.tenantId },
      });
      const from =
        shop.periodEnd > new Date() && shop.subStatus === 'ACTIVE'
          ? shop.periodEnd
          : new Date();
      await tx.tenant.update({
        where: { id: shop.id },
        data: {
          plan: inv.plan,
          addons: inv.addons,
          yearly: inv.yearly,
          subStatus: 'ACTIVE',
          periodEnd: addMonths(from, inv.yearly ? 12 : 1),
        },
      });
      await notify(
        tx,
        shop.id,
        'Payment mil gaya',
        `${inv.plan} plan chalu hai.`,
        { role: 'OWNER' },
      );
      return { ok: true };
    });
  }

  @Get('plans')
  async plans() {
    return {
      plans: await this.db.plan.findMany({ orderBy: { sort: 'asc' } }),
      addons: await this.db.addon.findMany({ orderBy: { name: 'asc' } }),
    };
  }

  @Patch('plans/:id')
  plan(@Param('id') id: string, @Body() body: unknown) {
    const n = z.coerce.number().int().min(1);
    const b = parse(
      z
        .object({
          price: zs.money,
          branches: n,
          staff: n,
          warehouses: n,
          active: z.boolean(),
        })
        .partial(),
      body,
    );
    return this.db.plan.update({ where: { id: parse(zs.id, id) }, data: b });
  }

  @Post('addons')
  addon(@Body() body: unknown) {
    const b = parse(
      z.object({
        key: z.string().regex(/^[a-z0-9_-]{2,20}$/),
        name: zs.text,
        price: zs.money,
        description: zs.text,
        once: z.boolean().default(false),
        active: z.boolean().default(true),
      }),
      body,
    );
    return this.db.addon.upsert({
      where: { key: b.key },
      create: b,
      update: b,
    });
  }

  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('leads')
  leads() {
    return this.db.lead.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  }

  @Roles('SUPERADMIN', 'SUPPORT')
  @Patch('leads/:id')
  lead(@Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z
        .object({
          status: z.enum(['NEW', 'CALLED', 'DEMO', 'WON', 'LOST']),
          notes: zs.opt,
        })
        .partial(),
      body,
    );
    return this.db.lead.update({ where: { id: parse(zs.id, id) }, data: b });
  }

  @Post('leads/bulk-delete')
  async dropLeads(@Body() body: unknown) {
    const res = await this.db.lead.deleteMany({
      where: { id: { in: parse(z.object({ ids }), body).ids } },
    });
    return { deleted: res.count };
  }

  @Delete('leads/:id')
  async dropLead(@Param('id') id: string) {
    await this.db.lead.delete({ where: { id: parse(zs.id, id) } });
    return { ok: true };
  }

  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('tickets')
  tickets() {
    return this.db.ticket.findMany({
      where: { deletedAt: null },
      include: { tenant: { select: { name: true, phone: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  @Roles('SUPERADMIN', 'SUPPORT')
  @Post('tickets/:id/reply')
  async reply(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        message: zs.text,
        status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']).default('ANSWERED'),
      }),
      body,
    );
    const t = await this.db.ticket.findUniqueOrThrow({
      where: { id: parse(zs.id, id) },
    });
    await this.db.ticket.update({
      where: { id: t.id },
      data: {
        status: b.status,
        replies: [
          ...(t.replies as any[]),
          { by: ctx.name, message: b.message, at: new Date().toISOString() },
        ],
      },
    });
    await notify(this.db, t.tenantId, 'KSM support ka jawab', b.message, {
      userId: t.userId ?? undefined,
    });
    return { ok: true };
  }

  /** How far each shop has got, from first product to first bill. */
  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('setup')
  async setup() {
    const shops = await this.db.tenant.findMany({
      select: {
        id: true,
        name: true,
        phone: true,
        businessType: true,
        createdAt: true,
        _count: {
          select: {
            rProduct: true,
            rStock: true,
            rParty: true,
            rSale: true,
            users: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    return shops.map(({ _count, ...s }) => {
      const steps = {
        product: _count.rProduct > 0,
        stock: _count.rStock > 0,
        customer: _count.rParty > 0,
        bill: _count.rSale > 0,
        staff: _count.users > 1,
      };
      const done = Object.values(steps).filter(Boolean).length;
      return {
        ...s,
        ...steps,
        done,
        status: done === 5 ? 'DONE' : done === 0 ? 'NEW' : 'PENDING',
      };
    });
  }

  @Get('site')
  site() {
    return readSite(this.db);
  }

  @Put('site')
  async saveSite(@Body() body: unknown) {
    const next = {
      ...(await readSite(this.db)),
      ...parse(siteSchema.partial().strip(), body),
    };
    const data = siteSchema.parse(next);
    await this.db.siteSetting.upsert({
      where: { id: 'site' },
      create: { id: 'site', data },
      update: { data },
    });
    return data;
  }

  /** Built-in business types and the ones shop owners typed themselves. */
  @Get('types')
  async types() {
    const used = await this.db.tenant.groupBy({
      by: ['businessType'],
      _count: { _all: true },
    });
    const count = new Map(used.map((u) => [u.businessType, u._count._all]));
    const { extraTypes } = await readSite(this.db);
    const built = BUSINESS_GROUPS.flatMap((g) =>
      g.types.map((name) => ({
        id: name,
        name,
        group: g.name,
        source: 'BUILT_IN',
        shops: count.get(name) ?? 0,
      })),
    );
    const added = extraTypes.map((name) => ({
      id: name,
      name,
      group: 'Master',
      source: 'ADDED',
      shops: count.get(name) ?? 0,
    }));
    const known = new Set([...built, ...added].map((x) => x.name));
    const custom = used
      .filter((u) => !known.has(u.businessType))
      .map((u) => ({
        id: u.businessType,
        name: u.businessType,
        group: 'Dukaandar ka',
        source: 'CUSTOM',
        shops: u._count._all,
      }));
    return [...custom, ...added, ...built];
  }

  @Get('support')
  support() {
    return this.db.user.findMany({
      where: { role: 'SUPPORT', tenantId: null, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        active: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  }

  @Post('support')
  async addSupport(@Body() body: unknown) {
    const b = parse(
      z.object({
        name: zs.text,
        email: z.string().trim().toLowerCase().email(),
        password: z.string().min(8).max(100),
      }),
      body,
    );
    await this.db.user.create({
      data: {
        name: b.name,
        email: b.email,
        role: 'SUPPORT',
        passwordHash: await passwords.hash(b.password),
      },
    });
    return { ok: true };
  }

  @Delete('support/:id')
  async dropSupport(@Param('id') id: string) {
    await this.db.user.updateMany({
      where: { id: parse(zs.id, id), role: 'SUPPORT', tenantId: null },
      data: {
        deletedAt: new Date(),
        active: false,
        email: null,
        tokenVersion: { increment: 1 },
      },
    });
    return { ok: true };
  }

  /** For an owner who forgot the password; signs out their other devices. */
  @Post('shops/:id/password')
  async resetOwner(@Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ password: z.string().min(8).max(100) }), body);
    const res = await this.db.user.updateMany({
      where: { tenantId: parse(zs.id, id), role: 'OWNER', deletedAt: null },
      data: {
        passwordHash: await passwords.hash(b.password),
        tokenVersion: { increment: 1 },
      },
    });
    if (!res.count) throw new BadRequestException('Owner nahi mila');
    return { ok: true };
  }
}
