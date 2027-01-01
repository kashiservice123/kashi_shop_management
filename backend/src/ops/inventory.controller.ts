import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../common/audit';
import { type Ctx, Me, Perm } from '../common/auth';
import { Db, Tx } from '../common/db';
import { addDays, nextNumber, owned, parse, r2, r3, zs } from '../common/util';
import {
  addStock,
  defaultWarehouse,
  takeStock,
  warnLow,
} from './stock.service';
import { GodamController, grnSchema } from './godam.controller';
import { DECIDERS, NeedsApproval, useApproval } from './approval.util';
import { notify } from '../common/audit';

const item = z.object({
  productId: zs.id,
  qty: zs.qty,
  batchNo: z.string().max(60).optional(),
  expiry: zs.date.nullish(),
  serials: z.array(z.string().trim().min(1)).max(500).optional(),
});

async function addSerials(
  tx: Tx,
  ctx: Ctx,
  productId: string,
  warehouseId: string,
  qty: number,
  serials?: string[],
) {
  const p = await tx.product.findUniqueOrThrow({ where: { id: productId } });
  if (p.tracking !== 'SERIAL') return;
  const list = [...new Set(serials ?? [])];
  if (list.length !== qty)
    throw new BadRequestException(
      `${p.name}: ${qty} alag serial / IMEI chahiye`,
    );
  await tx.serialUnit.createMany({
    data: list.map((serial) => ({
      tenantId: ctx.tenantId,
      productId,
      warehouseId,
      serial,
    })),
  });
}

@Controller('inventory')
export class InventoryController {
  constructor(private readonly db: Db) {}

  @Get()
  @Perm('stock', 'products', 'pos')
  async overview(@Me() ctx: Ctx, @Query('warehouseId') warehouseId?: string) {
    const wh = warehouseId ? parse(zs.id, warehouseId) : undefined;
    const products = await this.db.product.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null },
      include: {
        stocks: { where: wh ? { warehouseId: wh } : {} },
        serials: {
          where: { status: 'IN_STOCK', ...(wh ? { warehouseId: wh } : {}) },
          select: { serial: true },
        },
      },
      orderBy: { name: 'asc' },
      take: 5000,
    });
    const now = new Date();
    return products.map((p) => {
      const quantity = r3(
        p.stocks
          .filter((s) => !s.expiry || s.expiry >= addDays(now, -1))
          .reduce((t, s) => t + Number(s.quantity), 0),
      );
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        category: p.category,
        unit: p.unit,
        tracking: p.tracking,
        condition: p.condition,
        sellingPrice: p.sellingPrice,
        wholesalePrice: p.wholesalePrice,
        taxRate: p.taxRate,
        rack: p.rack,
        attributes: p.attributes,
        reorderAt: p.reorderAt,
        costPrice: p.costPrice,
        size: p.size,
        color: p.color,
        quantity,
        low: Number(p.reorderAt) > 0 && quantity <= Number(p.reorderAt),
        costValue: r2(quantity * Number(p.costPrice)),
        serials: p.serials.map((s) => s.serial),
      };
    });
  }

  /**
   * What to order: suggested = daily sale (last 30 days) x lead days + safety stock - current stock.
   * Grouped by the supplier the item was last bought from.
   */
  @Get('reorder')
  @Perm('purchase', 'stock')
  async reorder(@Me() ctx: Ctx, @Query('leadDays') lead?: string) {
    const leadDays = parse(
      z.coerce.number().int().min(1).max(120).default(7),
      lead,
    );
    const since = addDays(new Date(), -30);
    const [products, sold, pos] = await Promise.all([
      this.db.product.findMany({
        where: {
          tenantId: ctx.tenantId,
          deletedAt: null,
          tracking: { not: 'SERVICE' },
        },
        include: { stocks: true },
      }),
      this.db.saleLine.groupBy({
        by: ['productId'],
        where: {
          tenantId: ctx.tenantId,
          createdAt: { gte: since },
          sale: { status: { not: 'CANCELLED' } },
        },
        _sum: { quantity: true, freeQty: true, returnedQty: true },
      }),
      this.db.purchase.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 500,
        select: { supplierId: true, lines: true },
      }),
    ]);
    const suppliers = new Map(
      (
        await this.db.party.findMany({
          where: { tenantId: ctx.tenantId, type: 'SUPPLIER' },
          select: { id: true, name: true },
        })
      ).map((s) => [s.id, s.name]),
    );
    const out: any[] = [];
    for (const p of products) {
      const s = sold.find((x) => x.productId === p.id)?._sum;
      const qty30 = s
        ? Number(s.quantity) + Number(s.freeQty) - Number(s.returnedQty)
        : 0;
      const daily = qty30 / 30;
      const have = p.stocks.reduce((t, x) => t + Number(x.quantity), 0);
      const safety = Number(p.reorderAt);
      const suggested = Math.ceil(daily * leadDays + safety - have);
      if (suggested <= 0 || (!daily && !safety)) continue;
      const last = pos.find((po) =>
        (po.lines as any[]).some((l) => l.productId === p.id),
      );
      const lastLine = (last?.lines as any[] | undefined)?.find(
        (l) => l.productId === p.id,
      );
      out.push({
        productId: p.id,
        name: p.name,
        unit: p.unit,
        have: r3(have),
        daily: r2(daily),
        safety,
        suggested,
        cost: Number(lastLine?.cost ?? p.costPrice),
        supplierId: last?.supplierId ?? null,
        supplier: last?.supplierId ? suppliers.get(last.supplierId) : null,
      });
    }
    return out.sort((a, b) =>
      String(a.supplier ?? '~').localeCompare(String(b.supplier ?? '~')),
    );
  }

  @Get('moves')
  @Perm('stock', 'log')
  async moves(@Me() ctx: Ctx, @Query('productId') productId?: string) {
    const rows = await this.db.stockMove.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(productId ? { productId: parse(zs.id, productId) } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const names = new Map(
      (
        await this.db.product.findMany({
          where: { id: { in: rows.map((r) => r.productId) } },
          select: { id: true, name: true },
        })
      ).map((p) => [p.id, p.name]),
    );
    return rows.map((r) => ({ ...r, product: names.get(r.productId) }));
  }

  /** Opening stock or direct stock-in without a purchase order. */
  @Post('in')
  @Perm('stock')
  stockIn(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      item.extend({ warehouseId: zs.id.nullish(), note: zs.opt }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      await owned(tx, 'product', ctx.tenantId, b.productId);
      const w = await defaultWarehouse(tx, ctx.tenantId, b.warehouseId);
      await addStock(
        tx,
        ctx,
        {
          productId: b.productId,
          warehouseId: w.id,
          type: 'IN',
          batchNo: b.batchNo,
          expiry: b.expiry,
          note: b.note ?? undefined,
        },
        b.qty,
      );
      await addSerials(tx, ctx, b.productId, w.id, b.qty, b.serials);
      return { ok: true };
    });
  }

  /** Physical count: set the real quantity and record the difference. */
  @Post('count')
  @Perm('count')
  count(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        productId: zs.id,
        warehouseId: zs.id.nullish(),
        actual: z.coerce.number().min(0),
        batchNo: z.string().max(60).default(''),
        note: zs.opt,
        approvalId: zs.id.nullish(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const p = await owned(tx, 'product', ctx.tenantId, b.productId);
      if (p.tracking === 'SERIAL')
        throw new BadRequestException(
          'Serial wale saman ko Damage / Return se ghatayein',
        );
      const w = await defaultWarehouse(tx, ctx.tenantId, b.warehouseId);
      const row = await tx.stock.findUnique({
        where: {
          productId_warehouseId_batchNo: {
            productId: p.id,
            warehouseId: w.id,
            batchNo: b.batchNo,
          },
        },
      });
      const diff = r3(b.actual - Number(row?.quantity ?? 0));
      // godown staff record the count; changing stock by it needs a manager's yes
      if (
        diff !== 0 &&
        !DECIDERS.includes(ctx.role) &&
        !(await useApproval(
          tx,
          ctx,
          b.approvalId,
          'STOCK_ADJUST',
          (a) => a.refId === p.id && a.amount >= Math.abs(diff),
        ))
      )
        throw new NeedsApproval(
          'STOCK_ADJUST',
          `${p.name}: record ${Number(row?.quantity ?? 0)}, gina ${b.actual}. Farq ${diff} ke liye approval maangein.`,
          Math.abs(diff),
        );
      const move = {
        productId: p.id,
        warehouseId: w.id,
        type: 'COUNT',
        batchNo: b.batchNo,
        note: b.note ?? undefined,
      };
      if (diff > 0) await addStock(tx, ctx, move, diff);
      else if (diff < 0)
        await takeStock(tx, ctx, move, -diff, {
          allowExpired: true,
          label: p.name,
        });
      await audit(tx, ctx, 'COUNT', 'product', p.id, `${p.name}: farq ${diff}`);
      await warnLow(tx, ctx.tenantId, [p.id]);
      return { diff };
    });
  }

  @Post('damage')
  @Perm('damage', 'expiry')
  damage(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      item.extend({
        warehouseId: zs.id.nullish(),
        reason: z
          .enum(['DAMAGE', 'EXPIRED', 'THEFT', 'SUPPLIER_RETURN'])
          .default('DAMAGE'),
        note: zs.opt,
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const p = await owned(tx, 'product', ctx.tenantId, b.productId);
      const w = await defaultWarehouse(tx, ctx.tenantId, b.warehouseId);
      await takeStock(
        tx,
        ctx,
        {
          productId: p.id,
          warehouseId: w.id,
          type: b.reason,
          batchNo: b.batchNo,
          note: b.note ?? undefined,
        },
        b.qty,
        { allowExpired: true, label: p.name },
      );
      if (p.tracking === 'SERIAL') {
        const res = await tx.serialUnit.updateMany({
          where: {
            tenantId: ctx.tenantId,
            productId: p.id,
            serial: { in: b.serials ?? [] },
            status: 'IN_STOCK',
          },
          data: { status: b.reason },
        });
        if (res.count !== b.qty)
          throw new BadRequestException('Har piece ka sahi serial dein');
      }
      await audit(tx, ctx, b.reason, 'product', p.id, `${p.name} x ${b.qty}`);
      return { ok: true };
    });
  }

  @Get('expiry')
  @Perm('expiry')
  async expiry(@Me() ctx: Ctx, @Query('days') days?: string) {
    const within = parse(
      z.coerce.number().int().min(0).max(1000).default(90),
      days,
    );
    return this.db.stock.findMany({
      where: {
        tenantId: ctx.tenantId,
        quantity: { gt: 0 },
        expiry: { lte: addDays(new Date(), within) },
      },
      include: {
        product: { select: { name: true, unit: true } },
        warehouse: { select: { name: true } },
      },
      orderBy: { expiry: 'asc' },
    });
  }

  /** Turn raw material into finished goods (mill, bakery, kitchen). */
  @Post('production')
  @Perm('production')
  produce(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        warehouseId: zs.id.nullish(),
        inputs: z.array(item).min(1),
        outputs: z.array(item).min(1),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const w = await defaultWarehouse(tx, ctx.tenantId, b.warehouseId);
      const ref = await nextNumber(tx, ctx.tenantId, 'PRD');
      for (const i of b.inputs) {
        const p = await owned(tx, 'product', ctx.tenantId, i.productId);
        await takeStock(
          tx,
          ctx,
          { productId: p.id, warehouseId: w.id, type: 'PRODUCTION', note: ref },
          i.qty,
          { label: p.name },
        );
      }
      for (const o of b.outputs) {
        await owned(tx, 'product', ctx.tenantId, o.productId);
        await addStock(
          tx,
          ctx,
          {
            productId: o.productId,
            warehouseId: w.id,
            type: 'PRODUCTION',
            note: ref,
            batchNo: o.batchNo,
            expiry: o.expiry,
          },
          o.qty,
        );
      }
      await audit(tx, ctx, 'PRODUCTION', 'stock', undefined, ref);
      return { number: ref };
    });
  }

  @Get('transfers')
  @Perm('transfer')
  async transfers(@Me() ctx: Ctx) {
    const rows = await this.db.transfer.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const names = new Map(
      (
        await this.db.warehouse.findMany({ where: { tenantId: ctx.tenantId } })
      ).map((w) => [w.id, w.name]),
    );
    return rows.map((r) => ({
      ...r,
      from: names.get(r.fromId),
      to: names.get(r.toId),
    }));
  }

  @Post('transfers')
  @Perm('transfer')
  send(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        fromId: zs.id,
        toId: zs.id,
        lines: z.array(item).min(1).max(100),
      }),
      body,
    );
    if (b.fromId === b.toId)
      throw new BadRequestException('Alag godown chunein');
    return this.db.$transaction(async (tx) => {
      await owned(tx, 'warehouse', ctx.tenantId, b.fromId);
      await owned(tx, 'warehouse', ctx.tenantId, b.toId);
      const number = await nextNumber(tx, ctx.tenantId, 'TRF');
      const lines: any[] = [];
      for (const l of b.lines) {
        const p = await owned(tx, 'product', ctx.tenantId, l.productId);
        const batches = await takeStock(
          tx,
          ctx,
          {
            productId: p.id,
            warehouseId: b.fromId,
            type: 'TRANSFER_OUT',
            note: number,
          },
          l.qty,
          { label: p.name },
        );
        if (p.tracking === 'SERIAL') {
          const res = await tx.serialUnit.updateMany({
            where: {
              tenantId: ctx.tenantId,
              productId: p.id,
              warehouseId: b.fromId,
              serial: { in: l.serials ?? [] },
              status: 'IN_STOCK',
            },
            data: { status: 'IN_TRANSIT' },
          });
          if (res.count !== l.qty)
            throw new BadRequestException(`${p.name}: sahi serial dein`);
        }
        lines.push({
          productId: p.id,
          name: p.name,
          qty: l.qty,
          batches,
          serials: l.serials,
        });
      }
      return tx.transfer.create({
        data: {
          tenantId: ctx.tenantId,
          number,
          fromId: b.fromId,
          toId: b.toId,
          lines,
        },
      });
    });
  }

  /** Counted on arrival; whatever did not arrive is written down as shortage for the owner. */
  @Post('transfers/:id/receive')
  @Perm('transfer')
  arrive(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        lines: z
          .array(
            z.object({ productId: zs.id, received: z.coerce.number().min(0) }),
          )
          .max(200)
          .optional(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const t = await owned(tx, 'transfer', ctx.tenantId, parse(zs.id, id));
      const claim = await tx.transfer.updateMany({
        where: { id, status: 'IN_TRANSIT' },
        data: { status: 'RECEIVED', receivedAt: new Date() },
      });
      if (!claim.count)
        throw new BadRequestException('Ye maal pehle hi aa chuka');
      const shortage: any[] = [];
      for (const l of t.lines as any[]) {
        const got = b.lines?.find((x) => x.productId === l.productId);
        let left = got ? Math.min(got.received, Number(l.qty)) : Number(l.qty);
        if (got && l.serials?.length && left !== Number(l.qty))
          throw new BadRequestException(
            `${l.name}: serial wale saman ki ginti poori honi chahiye`,
          );
        const short = r3(Number(l.qty) - left);
        if (short > 0)
          shortage.push({ productId: l.productId, name: l.name, short });
        for (const bt of l.batches) {
          const n = Math.min(left, Number(bt.quantity));
          if (n <= 0) continue;
          left = r3(left - n);
          await addStock(
            tx,
            ctx,
            {
              productId: l.productId,
              warehouseId: t.toId,
              type: 'TRANSFER_IN',
              note: t.number,
              batchNo: bt.batchNo,
              expiry: bt.expiry ? new Date(bt.expiry) : null,
            },
            n,
          );
        }
        if (l.serials?.length)
          await tx.serialUnit.updateMany({
            where: { tenantId: ctx.tenantId, serial: { in: l.serials } },
            data: { status: 'IN_STOCK', warehouseId: t.toId },
          });
      }
      if (shortage.length) {
        await tx.transfer.update({ where: { id: t.id }, data: { shortage } });
        await notify(
          tx,
          ctx.tenantId,
          'Transfer mein maal kam',
          `${t.number}: ${shortage.map((x) => `${x.name} ${x.short}`).join(', ')}`,
          { role: 'OWNER' },
        );
        await audit(
          tx,
          ctx,
          'TRANSFER_SHORT',
          'transfer',
          t.id,
          shortage.map((x) => `${x.name} ${x.short}`).join(', '),
        );
      }
      return { ok: true, shortage };
    });
  }

  // ---- purchase orders and goods receipt (GRN) ----

  @Get('purchases')
  @Perm('purchase', 'grn')
  async purchases(@Me() ctx: Ctx) {
    const rows = await this.db.purchase.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const names = new Map(
      (
        await this.db.party.findMany({
          where: { tenantId: ctx.tenantId, type: 'SUPPLIER' },
        })
      ).map((s) => [s.id, s.name]),
    );
    return rows.map((r) => ({
      ...r,
      supplier: r.supplierId ? names.get(r.supplierId) : null,
    }));
  }

  @Post('purchases')
  @Perm('purchase')
  order(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        supplierId: zs.id,
        warehouseId: zs.id.nullish(),
        expectedAt: zs.date.nullish(),
        notes: zs.opt,
        /** a draft waits for the owner before it goes to the supplier */
        draft: z.boolean().default(false),
        lines: z
          .array(z.object({ productId: zs.id, qty: zs.qty, cost: zs.money }))
          .min(1)
          .max(200),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const s = await owned(tx, 'party', ctx.tenantId, b.supplierId);
      if (s.type !== 'SUPPLIER')
        throw new BadRequestException('Supplier chunein');
      const w = await defaultWarehouse(tx, ctx.tenantId, b.warehouseId);
      const lines: any[] = [];
      for (const l of b.lines)
        lines.push({
          ...l,
          name: (await owned(tx, 'product', ctx.tenantId, l.productId)).name,
        });
      const total = r2(b.lines.reduce((t, l) => t + l.qty * l.cost, 0));
      return tx.purchase.create({
        data: {
          tenantId: ctx.tenantId,
          number: await nextNumber(tx, ctx.tenantId, 'PO'),
          supplierId: s.id,
          warehouseId: w.id,
          expectedAt: b.expectedAt,
          notes: b.notes,
          lines,
          total,
          status: b.draft ? 'DRAFT' : 'ORDERED',
          sentAt: b.draft ? null : new Date(),
        },
      });
    });
  }

  /** Draft to supplier: only the owner or a manager sends an order out. */
  @Post('purchases/:id/send')
  @Perm('purchase')
  async sendPo(@Me() ctx: Ctx, @Param('id') id: string) {
    if (!DECIDERS.includes(ctx.role))
      throw new BadRequestException('Order malik ya manager bhejte hain');
    const res = await this.db.purchase.updateMany({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId, status: 'DRAFT' },
      data: { status: 'ORDERED', sentAt: new Date() },
    });
    if (!res.count)
      throw new BadRequestException('Sirf draft order bhej sakte');
    await audit(this.db, ctx, 'PO_SEND', 'purchase', id);
    return { ok: true };
  }

  /** A part-received order that will not be completed. */
  @Post('purchases/:id/close')
  @Perm('purchase')
  async closePo(@Me() ctx: Ctx, @Param('id') id: string) {
    const res = await this.db.purchase.updateMany({
      where: {
        id: parse(zs.id, id),
        tenantId: ctx.tenantId,
        status: 'PART_RECEIVED',
      },
      data: { status: 'CLOSED' },
    });
    if (!res.count)
      throw new BadRequestException('Sirf aadha aaya order band hota hai');
    await audit(this.db, ctx, 'PO_CLOSE', 'purchase', id);
    return { ok: true };
  }

  /** The one-step receive (older screens): a GRN that closes the order. */
  @Post('purchases/:id/receive')
  @Perm('grn', 'purchase')
  async receive(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(grnSchema.omit({ purchaseId: true }), body);
    const grn = await this.db.$transaction((tx) =>
      new GodamController(this.db).receiveIn(tx, ctx, {
        ...b,
        purchaseId: parse(zs.id, id),
        final: true,
      }),
    );
    return { total: Number(grn.total), grn };
  }

  @Post('purchases/:id/cancel')
  @Perm('purchase')
  async cancel(@Me() ctx: Ctx, @Param('id') id: string) {
    const res = await this.db.purchase.updateMany({
      where: {
        id: parse(zs.id, id),
        tenantId: ctx.tenantId,
        status: { in: ['DRAFT', 'ORDERED'] },
      },
      data: { status: 'CANCELLED' },
    });
    if (!res.count) throw new BadRequestException('Cancel nahi ho sakta');
    return { ok: true };
  }
}
