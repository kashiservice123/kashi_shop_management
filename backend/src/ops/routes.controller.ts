import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { audit, notify } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Perm } from '../common/auth';
import { Db } from '../common/db';
import { owned, parse, r2, r3, today, zs } from '../common/util';
import { CARRIER_ROLES } from './carrier.util';
import { DECIDERS } from './approval.util';
import { SalesService } from './sales.service';
import { defaultWarehouse, takeStock } from './stock.service';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const paused = (
  s: { pauseFrom: string | null; pauseTo: string | null },
  d: string,
) => !!s.pauseFrom && s.pauseFrom <= d && (!s.pauseTo || d <= s.pauseTo);

/** Daily milk / water-jar rounds: subscriptions, the day's list, jars, prepaid and month bills. */
@Controller('routes')
export class RoutesController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  @Get('subscriptions')
  @Perm('empties', 'delivery')
  async subscriptions(@Me() ctx: Ctx) {
    const rows = await this.db.subscription.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const [parties, products, boys] = await Promise.all([
      this.db.party.findMany({
        where: { id: { in: rows.map((r) => r.partyId) } },
        select: { id: true, name: true, phone: true, address: true },
      }),
      this.db.product.findMany({
        where: { id: { in: rows.map((r) => r.productId) } },
        select: { id: true, name: true, unit: true, sellingPrice: true },
      }),
      this.db.user.findMany({
        where: { tenantId: ctx.tenantId, role: { in: CARRIER_ROLES } },
        select: { id: true, name: true },
      }),
    ]);
    return rows.map((r) => ({
      ...r,
      party: parties.find((p) => p.id === r.partyId),
      product: products.find((p) => p.id === r.productId),
      boy: boys.find((b) => b.id === r.deliveryBoyId)?.name,
    }));
  }

  @Post('subscriptions')
  @Perm('empties', 'delivery')
  async subscribe(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        id: zs.id.optional(),
        partyId: zs.id,
        productId: zs.id,
        qty: zs.qty,
        deliveryBoyId: zs.id.nullish(),
        route: zs.opt,
        prepaid: z.boolean().default(false),
        jarDeposit: z.coerce.number().int().min(0).max(1000).default(0),
        pauseFrom: day.nullish(),
        pauseTo: day.nullish(),
        active: z.boolean().default(true),
      }),
      body,
    );
    const party = await owned(this.db, 'party', ctx.tenantId, b.partyId);
    if (party.type !== 'CUSTOMER')
      throw new BadRequestException('Customer chunein');
    await owned(this.db, 'product', ctx.tenantId, b.productId);
    if (b.deliveryBoyId)
      await owned(this.db, 'user', ctx.tenantId, b.deliveryBoyId);
    if (b.pauseFrom && b.pauseTo && b.pauseTo < b.pauseFrom)
      throw new BadRequestException('Pause ki aakhri tareekh pehle se baad ho');
    const { id, ...data } = b;
    if (id) {
      await owned(this.db, 'subscription', ctx.tenantId, id);
      return this.db.subscription.update({ where: { id }, data });
    }
    return this.db.subscription.create({
      data: { ...data, tenantId: ctx.tenantId },
    });
  }

  /** The customer pays in advance; the money sits on their khata as advance. */
  @Post('subscriptions/:id/recharge')
  @Perm('empties', 'cash', 'delivery')
  async recharge(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({ amount: zs.qty, method: zs.method, reference: zs.opt }),
      body,
    );
    const s = await owned(
      this.db,
      'subscription',
      ctx.tenantId,
      parse(zs.id, id),
    );
    await this.db.$transaction(async (tx) => {
      await this.sales.receive(tx, ctx, {
        partyId: s.partyId,
        amount: b.amount,
        method: b.method,
        reference: b.reference,
        note: 'Subscription recharge',
      });
      await tx.subscription.update({
        where: { id: s.id },
        data: { wallet: { increment: b.amount } },
      });
    });
    return { ok: true };
  }

  /**
   * Today's round, made from the active subscriptions (paused ones left out).
   * A delivery boy sees only their own customers.
   */
  @Get('today')
  @Perm('empties', 'delivery', 'tracking')
  async today(@Me() ctx: Ctx, @Query('date') date?: string) {
    const d = parse(day.default(today()), date);
    const subs = await this.db.subscription.findMany({
      where: {
        tenantId: ctx.tenantId,
        deletedAt: null,
        active: true,
        ...(CARRIER_ROLES.includes(ctx.role)
          ? { deliveryBoyId: ctx.userId }
          : {}),
      },
    });
    for (const s of subs.filter((x) => !paused(x, d)))
      await this.db.routeDrop.upsert({
        where: { subscriptionId_date: { subscriptionId: s.id, date: d } },
        create: {
          tenantId: ctx.tenantId,
          subscriptionId: s.id,
          date: d,
          qty: s.qty,
        },
        update: {},
      });
    const drops = await this.db.routeDrop.findMany({
      where: {
        tenantId: ctx.tenantId,
        date: d,
        subscriptionId: { in: subs.map((s) => s.id) },
      },
    });
    const parties = await this.db.party.findMany({
      where: { id: { in: subs.map((s) => s.partyId) } },
      select: { id: true, name: true, phone: true, address: true, route: true },
    });
    const products = await this.db.product.findMany({
      where: { id: { in: subs.map((s) => s.productId) } },
      select: { id: true, name: true, unit: true },
    });
    return drops
      .map((dr) => {
        const s = subs.find((x) => x.id === dr.subscriptionId)!;
        return {
          ...dr,
          route: s.route,
          prepaid: s.prepaid,
          wallet: s.wallet,
          party: parties.find((p) => p.id === s.partyId),
          product: products.find((p) => p.id === s.productId),
        };
      })
      .sort((a, b) =>
        String(a.route ?? a.party?.route ?? '').localeCompare(
          String(b.route ?? b.party?.route ?? ''),
        ),
      );
  }

  /** At the door: how much was given (extra or less), skipped, jars given and taken back. */
  @Post('drops/:id')
  @Perm('empties', 'delivery', 'tracking')
  @AlwaysWritable()
  async drop(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        status: z.enum(['DELIVERED', 'SKIPPED']),
        delivered: z.coerce.number().min(0).max(1e6).optional(),
        emptiesGiven: z.coerce.number().int().min(0).max(1000).default(0),
        emptiesBack: z.coerce.number().int().min(0).max(1000).default(0),
        note: zs.opt,
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const dr = await owned(tx, 'routeDrop', ctx.tenantId, parse(zs.id, id));
      const s = await tx.subscription.findUniqueOrThrow({
        where: { id: dr.subscriptionId },
      });
      if (CARRIER_ROLES.includes(ctx.role) && s.deliveryBoyId !== ctx.userId)
        throw new ForbiddenException('Ye aapke route ka nahi');
      const claim = await tx.routeDrop.updateMany({
        where: { id: dr.id, status: 'PENDING' },
        data: { status: b.status },
      });
      if (!claim.count) throw new BadRequestException('Ye ghar ho chuka');
      const p = await tx.product.findUniqueOrThrow({
        where: { id: s.productId },
      });
      const qty = b.status === 'SKIPPED' ? 0 : (b.delivered ?? Number(dr.qty));
      const amount = r2(qty * Number(p.sellingPrice));
      if (qty > 0 && p.tracking !== 'SERVICE') {
        const w = await defaultWarehouse(tx, ctx.tenantId);
        await takeStock(
          tx,
          ctx,
          { productId: p.id, warehouseId: w.id, type: 'ROUTE', refId: dr.id },
          qty,
          { label: p.name },
        );
      }
      await tx.routeDrop.update({
        where: { id: dr.id },
        data: {
          delivered: qty,
          amount,
          emptiesGiven: b.emptiesGiven,
          emptiesBack: b.emptiesBack,
          userId: ctx.userId,
          note: b.note,
        },
      });
      const warnings: string[] = [];
      if (b.emptiesGiven || b.emptiesBack) {
        const row = await tx.empty.findFirst({
          where: {
            tenantId: ctx.tenantId,
            partyId: s.partyId,
            item: p.name,
            deletedAt: null,
          },
        });
        const e = row
          ? await tx.empty.update({
              where: { id: row.id },
              data: {
                given: { increment: b.emptiesGiven },
                received: { increment: b.emptiesBack },
              },
            })
          : await tx.empty.create({
              data: {
                tenantId: ctx.tenantId,
                partyId: s.partyId,
                item: p.name,
                given: b.emptiesGiven,
                received: b.emptiesBack,
              },
            });
        const out = e.given - e.received;
        if (s.jarDeposit && out > s.jarDeposit) {
          warnings.push(
            `${out} jar customer ke paas, deposit ${s.jarDeposit} ka`,
          );
          await notify(tx, ctx.tenantId, 'Jar zyada bahar', warnings[0], {
            role: 'OWNER',
            key: `jar:${s.id}:${dr.date}`,
          });
        }
      }
      if (s.prepaid && amount > 0) {
        const left = r2(Number(s.wallet) - amount);
        await tx.subscription.update({
          where: { id: s.id },
          data: { wallet: left },
        });
        if (left < amount * 3) {
          warnings.push(`Wallet mein ₹${left} bacha, recharge karwayein`);
          await notify(
            tx,
            ctx.tenantId,
            'Recharge karwayein',
            warnings.at(-1)!,
            {
              role: 'OWNER',
              key: `wallet:${s.id}:${dr.date}`,
            },
          );
        }
      }
      return { ok: true, amount, warnings };
    });
  }

  /** End of round: milk taken out = delivered + brought back + wastage (with a reason). */
  @Post('close')
  @Perm('empties', 'delivery', 'tracking')
  @AlwaysWritable()
  async close(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        date: day.default(today()),
        taken: z.coerce.number().min(0).max(1e6),
        back: z.coerce.number().min(0).max(1e6).default(0),
        reason: zs.opt,
      }),
      body,
    );
    const mine = CARRIER_ROLES.includes(ctx.role);
    const drops = await this.db.routeDrop.findMany({
      where: {
        tenantId: ctx.tenantId,
        date: b.date,
        ...(mine ? { userId: ctx.userId } : {}),
      },
    });
    const pending = drops.filter((d) => d.status === 'PENDING').length;
    if (mine && pending)
      throw new BadRequestException(`${pending} ghar abhi baaki hain`);
    const delivered = r3(drops.reduce((t, d) => t + Number(d.delivered), 0));
    const wastage = r3(b.taken - delivered - b.back);
    if (wastage < 0)
      throw new BadRequestException(
        `Diya ${delivered} + wapas ${b.back}, nikala sirf ${b.taken}?`,
      );
    if (wastage > 0 && !b.reason)
      throw new BadRequestException(`${wastage} ka wastage: wajah likhein`);
    await audit(
      this.db,
      ctx,
      'ROUTE_CLOSE',
      'route',
      undefined,
      `${b.date}: nikala ${b.taken}, diya ${delivered}, wapas ${b.back}, wastage ${wastage}${b.reason ? ` (${b.reason})` : ''}`,
    );
    return { delivered, wastage };
  }

  /** Month bill from the actual drops: one udhaar bill per customer; advance on the khata pays it. */
  @Post('bill-month')
  @Perm('empties', 'bills')
  async billMonth(@Me() ctx: Ctx, @Body() body: unknown) {
    if (!DECIDERS.includes(ctx.role))
      throw new ForbiddenException('Mahine ka bill malik ya manager banaye');
    const b = parse(
      z.object({ month: z.string().regex(/^\d{4}-\d\d$/) }),
      body,
    );
    const drops = await this.db.routeDrop.findMany({
      where: {
        tenantId: ctx.tenantId,
        date: { startsWith: b.month },
        status: 'DELIVERED',
        saleId: null,
      },
    });
    if (!drops.length) throw new BadRequestException('Bill karne ko kuch nahi');
    const subs = await this.db.subscription.findMany({
      where: { id: { in: [...new Set(drops.map((d) => d.subscriptionId))] } },
    });
    const products = await this.db.product.findMany({
      where: { id: { in: subs.map((s) => s.productId) } },
    });
    const byParty = new Map<string, typeof drops>();
    for (const d of drops) {
      const s = subs.find((x) => x.id === d.subscriptionId)!;
      byParty.set(s.partyId, [...(byParty.get(s.partyId) ?? []), d]);
    }
    const bills: { partyId: string; number: string; total: number }[] = [];
    for (const [partyId, list] of byParty) {
      const sale = await this.db.$transaction(async (tx) => {
        const lines = subs
          .filter((s) => s.partyId === partyId)
          .map((s) => {
            const mine = list.filter((d) => d.subscriptionId === s.id);
            const p = products.find((x) => x.id === s.productId)!;
            const qty = r3(mine.reduce((t, d) => t + Number(d.delivered), 0));
            // stock already left day by day, so the bill line carries no product
            return {
              name: `${p.name} (${b.month}, ${mine.length} din)`,
              qty,
              price: Number(p.sellingPrice),
              taxRate: Number(p.taxRate),
            };
          })
          .filter((l) => l.qty > 0);
        const created = await this.sales.createIn(
          tx,
          { ...ctx, role: 'OWNER' },
          {
            partyId,
            channel: 'ROUTE',
            lines,
            discount: 0,
            method: 'CREDIT',
            approvalIds: [],
            notes: `Subscription ${b.month}`,
          } as any,
        );
        await tx.routeDrop.updateMany({
          where: { id: { in: list.map((d) => d.id) } },
          data: { saleId: created.id },
        });
        return created;
      });
      bills.push({ partyId, number: sale.number, total: Number(sale.total) });
    }
    await audit(
      this.db,
      ctx,
      'ROUTE_BILL',
      'route',
      undefined,
      `${b.month}: ${bills.length} bill`,
    );
    return { bills };
  }
}
