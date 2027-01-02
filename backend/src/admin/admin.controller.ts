import {
  BadRequestException,
  ForbiddenException,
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
import { notify, platformAudit } from '../common/audit';
import { type Ctx, Me, Roles } from '../common/auth';
import { Db } from '../common/db';
import * as passwords from '../common/password';
import { addDays, parse, r2, zs, parsePatch } from '../common/util';
import { BUSINESS_GROUPS } from '../catalog/business-types';
import { readSite, siteSchema } from './site';
import { activateInvoice } from './invoices';
import { readPlatform, view, writePlatform } from './platform';
import { limitPlan } from '../common/plans';
import { safeShop } from '../common/settings';
import { CommsService } from '../comms/comms.service';
import { ownDbTenants } from '../common/tenant-db';

const ids = z.array(zs.id).min(1).max(500);

/** The platform owner's console: shops, subscriptions, plans, leads, complaints. */
@Controller('admin')
@Roles('SUPERADMIN')
export class AdminController {
  constructor(
    private readonly db: Db,
    private readonly comms: CommsService,
  ) {}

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
  async shops(@Query('q') q?: string) {
    const rows = await this.db.tenant.findMany({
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
    // a shop on its own database has its bills and products there, not here
    const own = await this.ownCounts(
      rows.map((r) => r.id),
      { rSale: 'sale', rProduct: 'product' },
    );
    return rows.map((r) =>
      safeShop(
        own.has(r.id) ? { ...r, _count: { ...r._count, ...own.get(r.id) } } : r,
      ),
    );
  }

  /** Counts for shops on their own database, read there (relation counts see only this one). */
  private async ownCounts(
    ids: string[],
    models: Record<string, string>,
    since?: Date,
  ) {
    const mine = new Set(ownDbTenants());
    const out = new Map<string, Record<string, number>>();
    for (const tenantId of ids.filter((id) => mine.has(id))) {
      const row: Record<string, number> = {};
      for (const [key, model] of Object.entries(models)) {
        const where: Record<string, unknown> = { tenantId };
        if (model === 'branch' || model === 'warehouse') where.deletedAt = null;
        if (since) where.createdAt = { gte: since };
        row[key] = await (this.db as any)[model].count({ where });
      }
      out.set(tenantId, row);
    }
    return out;
  }

  /** Status changes made by the platform go into the shop's own activity log. */
  private trail(tenantId: string, ctx: Ctx, summary: string) {
    return this.db.auditLog.create({
      data: {
        tenantId,
        userId: null,
        userName: `KSM: ${ctx.name}`,
        action: 'PLAN_STATUS',
        entity: 'shop',
        entityId: tenantId,
        summary,
      },
    });
  }

  @Post('shops/bulk')
  async bulk(@Me() ctx: Ctx, @Body() body: unknown) {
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
      for (const id of b.ids)
        await this.db.auditLog
          .create({
            data: {
              tenantId: id,
              userName: `KSM: ${ctx.name}`,
              action: 'PLAN_STATUS',
              entity: 'shop',
              entityId: id,
              summary: b.action === 'ENABLE' ? 'chalu kiya' : 'band kiya',
            },
          })
          .catch(() => undefined);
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
          subStatus: ['EXPIRED', 'GRACE'].includes(s.subStatus)
            ? 'ACTIVE'
            : s.subStatus,
        },
      });
      await this.trail(s.id, ctx, `${b.days} din badhaye`);
    }
    return { updated: shops.length };
  }

  @Patch('shops/:id')
  async shop(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z
        .object({
          plan: zs.text,
          active: z.boolean(),
          periodEnd: zs.date,
          subStatus: z.enum(['TRIAL', 'ACTIVE', 'GRACE', 'EXPIRED']),
          addons: z.array(z.string()),
        })
        .partial(),
      body,
    );
    const before = await this.db.tenant.findUniqueOrThrow({
      where: { id: parse(zs.id, id) },
    });
    const after = await this.db.tenant.update({ where: { id }, data: b });
    const changed = (Object.keys(b) as (keyof typeof b)[])
      .filter((k) => String(before[k]) !== String(after[k]))
      .map((k) => `${k}: ${String(before[k])} -> ${String(after[k])}`);
    if (changed.length) await this.trail(id, ctx, changed.join(', '));
    return safeShop(after);
  }

  /**
   * Who uses KSM and who is stuck: bills in 30 days, last login, limits used.
   * No bill for 7 days on a shop older than a week is tagged AT_RISK.
   */
  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('usage')
  async usage() {
    const since = addDays(new Date(), -30);
    const [shops, bills, last, plans] = await Promise.all([
      this.db.tenant.findMany({
        select: {
          id: true,
          name: true,
          businessType: true,
          plan: true,
          subStatus: true,
          active: true,
          createdAt: true,
          users: {
            where: { deletedAt: null },
            select: { role: true, lastLoginAt: true },
          },
          _count: {
            select: {
              rBranch: { where: { deletedAt: null } },
              rWarehouse: { where: { deletedAt: null } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
      this.db.sale.groupBy({
        by: ['tenantId'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.db.sale.groupBy({ by: ['tenantId'], _max: { createdAt: true } }),
      this.db.plan.findMany(),
    ]);
    // shops on their own database: their bills, branches and godowns are counted there
    const ids = shops.map((s) => s.id);
    const ownLimits = await this.ownCounts(ids, {
      rBranch: 'branch',
      rWarehouse: 'warehouse',
    });
    const ownBills = await this.ownCounts(ids, { n: 'sale' }, since);
    for (const [tenantId, { n }] of ownBills) {
      bills.push({ tenantId, _count: { _all: n } });
      const l = await this.db.sale.aggregate({
        where: { tenantId },
        _max: { createdAt: true },
      });
      last.push({ tenantId, _max: l._max });
    }
    const OUT = ['CUSTOMER', 'SUPPLIER', 'AGENT'];
    return shops.map(({ users, _count: relCount, ...s }) => {
      const _count = { ...relCount, ...ownLimits.get(s.id) };
      const plan = plans.find((p) => p.name === limitPlan(s));
      const staff = users.filter((u) => !OUT.includes(u.role)).length;
      const lastBill = last.find((l) => l.tenantId === s.id)?._max.createdAt;
      const lastLogin = users
        .map((u) => u.lastLoginAt)
        .filter(Boolean)
        .sort((a, b) => b!.getTime() - a!.getTime())[0];
      const week = addDays(new Date(), -7);
      const use = (n: number, max?: number) =>
        max ? Math.round((n / max) * 100) : 0;
      const limits = {
        staff: use(staff, plan?.staff),
        branches: use(_count.rBranch, plan?.branches),
        warehouses: use(_count.rWarehouse, plan?.warehouses),
      };
      const tags: string[] = [];
      if (s.createdAt < week && (!lastBill || lastBill < week))
        tags.push('AT_RISK');
      if (Object.values(limits).some((v) => v >= 80)) tags.push('LIMIT_80');
      if (!tags.length) tags.push('HEALTHY');
      return {
        ...s,
        bills30: bills.find((b) => b.tenantId === s.id)?._count._all ?? 0,
        lastBill,
        lastLogin,
        staff,
        limits,
        tags,
      };
    });
  }

  /** Recent failed logins and locked accounts, for spotting attacks. */
  @Get('security')
  async security() {
    const since = addDays(new Date(), -7);
    const [failed, byIp, locked] = await Promise.all([
      this.db.loginLog.findMany({
        where: { ok: false, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.db.loginLog.groupBy({
        by: ['ip'],
        where: { ok: false, createdAt: { gte: since } },
        _count: { _all: true },
        orderBy: { _count: { ip: 'desc' } },
        take: 20,
      }),
      this.db.user.findMany({
        where: { lockedUntil: { gt: new Date() } },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          lockedUntil: true,
          tenantId: true,
        },
      }),
    ]);
    return {
      failed,
      byIp: byIp.map((r) => ({ ip: r.ip, count: r._count._all })),
      locked,
    };
  }

  /** Unlock an account that was locked by wrong passwords. */
  @Post('users/:id/unlock')
  async unlock(@Param('id') id: string) {
    await this.db.user.update({
      where: { id: parse(zs.id, id) },
      data: { lockedUntil: null, failedLogins: 0 },
    });
    return { ok: true };
  }

  /**
   * Support sees a shop's summary only while its owner allows it (Settings > Support access).
   * Every look is written to the shop's activity log and the owner is told.
   */
  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('shops/:id/peek')
  async peek(@Me() ctx: Ctx, @Param('id') id: string) {
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: parse(zs.id, id) },
    });
    if (!shop.supportUntil || shop.supportUntil < new Date())
      throw new ForbiddenException(
        'Owner ne support access nahi diya. Owner se Settings mein "Support ko dikhane dein" dabane ko kahein.',
      );
    const [counts, bills, tickets, logs] = await Promise.all([
      this.db.tenant.findUniqueOrThrow({
        where: { id },
        select: {
          _count: {
            select: {
              rProduct: true,
              rSale: true,
              rParty: true,
              users: true,
              rDelivery: true,
            },
          },
        },
      }),
      this.db.sale.findMany({
        where: { tenantId: id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          number: true,
          total: true,
          status: true,
          createdAt: true,
          channel: true,
        },
      }),
      this.db.ticket.findMany({
        where: { tenantId: id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.db.auditLog.findMany({
        where: { tenantId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);
    await this.db.auditLog.create({
      data: {
        tenantId: id,
        userName: `KSM support: ${ctx.name}`,
        action: 'SUPPORT_VIEW',
        entity: 'shop',
        entityId: id,
        summary: 'Support ne dukaan ki jaankari dekhi',
      },
    });
    await notify(
      this.db,
      id,
      'Support ne dekha',
      `${ctx.name} (KSM support) ne aapki dukaan ki jaankari dekhi`,
      { role: 'OWNER' },
    );
    return {
      shop: safeShop(shop),
      counts: {
        ...counts._count,
        ...(
          await this.ownCounts([id], {
            rProduct: 'product',
            rSale: 'sale',
            rParty: 'party',
            rDelivery: 'delivery',
          })
        ).get(id),
      },
      bills,
      tickets,
      logs,
      until: shop.supportUntil,
    };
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
  async paid(@Me() ctx: Ctx, @Param('id') id: string) {
    await this.db.$transaction((tx) =>
      activateInvoice(tx, parse(zs.id, id), `KSM: ${ctx.name}`),
    );
    return { ok: true };
  }

  /** Payment gateway, mail, SMS and branding for the whole platform (secrets never shown). */
  @Get('platform')
  async platform() {
    return view(await readPlatform(this.db));
  }

  @Put('platform')
  async savePlatform(@Me() ctx: Ctx, @Body() body: unknown) {
    const saved = await writePlatform(this.db, body);
    this.comms.forgetPlatform();
    await platformAudit(
      this.db,
      ctx,
      'SETTINGS',
      'platform',
      'platform',
      Object.keys((body as object) ?? {}).join(', '),
    );
    return saved;
  }

  /** What the platform team changed outside shops: brands, platform settings. */
  @Get('audit')
  audit() {
    return this.db.platformAudit.findMany({
      orderBy: { createdAt: 'desc' },
      take: 300,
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

  /** Leads, each marked when the same mobile already has a lead or a shop. */
  @Roles('SUPERADMIN', 'SUPPORT')
  @Get('leads')
  async leads() {
    const rows = await this.db.lead.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const phones = [...new Set(rows.map((r) => r.phone.slice(-10)))];
    const shops = await this.db.tenant.findMany({
      where: { OR: phones.map((p) => ({ phone: { endsWith: p } })) },
      select: { phone: true, name: true },
    });
    const seen = new Map<string, number>();
    for (const r of rows)
      seen.set(r.phone.slice(-10), (seen.get(r.phone.slice(-10)) ?? 0) + 1);
    return rows.map((r) => {
      const p = r.phone.slice(-10);
      const shop = shops.find((s) => s.phone?.endsWith(p));
      return {
        ...r,
        duplicate: shop
          ? `Dukaan pehle se: ${shop.name}`
          : (seen.get(p) ?? 0) > 1
            ? 'Isi mobile se aur lead'
            : null,
      };
    });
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
      ...parsePatch(siteSchema, body),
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
