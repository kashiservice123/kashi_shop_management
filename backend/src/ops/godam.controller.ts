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
import { type Ctx, Me, Perm } from '../common/auth';
import { Db, Tx } from '../common/db';
import { shopSettings } from '../common/settings';
import { addDays, nextNumber, owned, parse, r2, r3, zs } from '../common/util';
import { DECIDERS, NeedsApproval, useApproval } from './approval.util';
import { addStock, defaultWarehouse } from './stock.service';

const grnLine = z.object({
  productId: zs.id,
  received: z.coerce.number().min(0).max(1e9),
  damaged: z.coerce.number().min(0).max(1e9).default(0),
  batchNo: z.string().trim().max(60).optional(),
  expiry: zs.date.nullish(),
  serials: z.array(z.string().trim().min(1).max(100)).max(1000).optional(),
  /** only without a PO; with a PO the ordered price is used */
  cost: zs.money.optional(),
  rack: z.string().trim().max(40).optional(),
});

export const grnSchema = z.object({
  purchaseId: zs.id.nullish(),
  supplierId: zs.id.nullish(),
  warehouseId: zs.id.nullish(),
  supplierBillNo: z.string().trim().max(60).nullish(),
  vehicleNo: z.string().trim().max(30).nullish(),
  notes: zs.opt,
  approvalId: zs.id.nullish(),
  /** the old single-step receive: closes the PO even if something is short */
  final: z.boolean().default(false),
  lines: z.array(grnLine).min(1).max(300),
});

type GrnRow = {
  productId: string;
  name: string;
  ordered: number;
  before: number;
  received: number;
  damaged: number;
  accepted: number;
  short: number;
  excess: number;
  cost: number;
  batchNo?: string;
  expiry?: Date | null;
  serials?: string[];
  rack?: string;
};

/** Receiving (GRN), pick lists, goods coming back from deliveries. */
@Controller('godam')
export class GodamController {
  constructor(private readonly db: Db) {}

  @Get('grn')
  @Perm('purchase', 'stock')
  list(@Me() ctx: Ctx) {
    return this.db.grn.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  /** Goods arrived: count against the PO, short / damaged / excess, batch and serials. */
  @Post('grn')
  @Perm('purchase', 'stock')
  receive(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(grnSchema, body);
    return this.db.$transaction((tx) => this.receiveIn(tx, ctx, b));
  }

  async receiveIn(tx: Tx, ctx: Ctx, b: z.output<typeof grnSchema>) {
    const t = ctx.tenantId;
    const rules = await shopSettings(tx, t);
    const po = b.purchaseId
      ? await owned(tx, 'purchase', t, b.purchaseId)
      : null;
    if (po && !['ORDERED', 'PART_RECEIVED'].includes(po.status))
      throw new BadRequestException(
        'Ye order pehle hi receive / cancel ho chuka',
      );
    if (!po && !rules.grnWithoutPo)
      throw new BadRequestException(
        'Bina purchase order maal lena band hai (Settings > niyam)',
      );
    const supplierId = po?.supplierId ?? b.supplierId;
    if (!supplierId) throw new BadRequestException('Supplier chunein');
    const supplier = await owned(tx, 'party', t, supplierId);
    if (supplier.type !== 'SUPPLIER')
      throw new BadRequestException('Supplier chunein');
    const wh = await defaultWarehouse(tx, t, po?.warehouseId ?? b.warehouseId);
    const ordered = (po?.lines as any[] | undefined) ?? [];
    const rows: GrnRow[] = [];
    const warnings: string[] = [];
    for (const l of b.lines) {
      const p = await owned(tx, 'product', t, l.productId);
      const want = ordered.find((o) => o.productId === l.productId);
      if (po && !want)
        throw new BadRequestException(
          `${p.name} is order mein nahi. Galat maal wapas karein.`,
        );
      const good = r3(l.received - l.damaged);
      if (good < 0)
        throw new BadRequestException(
          `${p.name}: kharab maal mile maal se zyada`,
        );
      const before = Number(want?.receivedSoFar ?? 0);
      const orderedQty = Number(want?.qty ?? 0);
      const excess = po ? Math.max(0, r3(before + good - orderedQty)) : 0;
      const short = po ? Math.max(0, r3(orderedQty - before - good)) : 0;
      if (
        l.expiry &&
        new Date(l.expiry).getTime() < addDays(new Date(), 90).getTime()
      )
        warnings.push(`${p.name}: expiry 3 mahine se kam`);
      if (p.tracking === 'SERIAL' && (l.serials?.length ?? 0) !== good)
        throw new BadRequestException(
          `${p.name}: ${good} alag serial / IMEI chahiye`,
        );
      if (l.serials && new Set(l.serials).size !== l.serials.length)
        throw new BadRequestException(`${p.name}: serial dobara likha hai`);
      rows.push({
        productId: p.id,
        name: p.name,
        ordered: orderedQty,
        before,
        received: l.received,
        damaged: l.damaged,
        accepted: good,
        short,
        excess,
        cost: Number(want?.cost ?? l.cost ?? p.costPrice),
        batchNo: l.batchNo,
        expiry: l.expiry,
        serials: l.serials,
        rack: l.rack,
      });
    }
    // more than ordered is taken only with a manager's yes
    const extra = r3(rows.reduce((s, r) => s + r.excess, 0));
    if (
      extra > 0 &&
      !DECIDERS.includes(ctx.role) &&
      !(await useApproval(
        tx,
        ctx,
        b.approvalId,
        'GRN_EXCESS',
        (a) => a.refId === po!.id && a.amount >= extra,
      ))
    )
      throw new NeedsApproval(
        'GRN_EXCESS',
        `Order se ${extra} zyada maal aaya. Lene ke liye approval maangein, warna wapas karein.`,
        extra,
      );
    const total = r2(rows.reduce((s, r) => s + r.accepted * r.cost, 0));
    // damaged pieces go back to the supplier now; what is short only once the order is closed
    const debitNote = r2(
      rows.reduce(
        (s, r) => s + (r.damaged + (b.final ? r.short : 0)) * r.cost,
        0,
      ),
    );
    const approve = rules.grnAutoApprove || DECIDERS.includes(ctx.role);
    const grn = await tx.grn.create({
      data: {
        tenantId: t,
        number: await nextNumber(tx, t, 'GRN'),
        purchaseId: po?.id,
        supplierId,
        warehouseId: wh.id,
        supplierBillNo: b.supplierBillNo,
        vehicleNo: b.vehicleNo,
        notes: b.notes,
        lines: rows as any,
        total,
        debitNote,
        status: 'SUBMITTED',
        userId: ctx.userId,
        userName: ctx.name,
      },
    });
    if (approve) await this.approveIn(tx, ctx, grn.id, b.final);
    else
      await notify(
        tx,
        t,
        'GRN approve karein',
        `${grn.number}: ${supplier.name} ₹${total}`,
        { role: 'OWNER' },
      );
    await audit(
      tx,
      ctx,
      'GRN',
      'grn',
      grn.id,
      `${grn.number} ₹${total}${debitNote ? `, debit note ₹${debitNote}` : ''}`,
    );
    return {
      ...(await tx.grn.findUniqueOrThrow({ where: { id: grn.id } })),
      warnings,
    };
  }

  /** Stock goes up only here; the PO and the supplier's khata follow. */
  private async approveIn(tx: Tx, ctx: Ctx, id: string, final = false) {
    const claim = await tx.grn.updateMany({
      where: { id, tenantId: ctx.tenantId, status: 'SUBMITTED' },
      data: {
        status: 'APPROVED',
        approvedBy: ctx.name,
        approvedAt: new Date(),
      },
    });
    if (!claim.count) throw new BadRequestException('GRN ka faisla ho chuka');
    const grn = await tx.grn.findUniqueOrThrow({ where: { id } });
    const rows = grn.lines as unknown as GrnRow[];
    for (const r of rows) {
      if (r.accepted <= 0) continue;
      await addStock(
        tx,
        ctx,
        {
          productId: r.productId,
          warehouseId: grn.warehouseId,
          type: 'GRN',
          batchNo: r.batchNo,
          expiry: r.expiry ? new Date(r.expiry) : null,
          refId: grn.id,
          note: grn.number,
        },
        r.accepted,
      );
      if (r.serials?.length)
        await tx.serialUnit.createMany({
          data: r.serials.map((serial) => ({
            tenantId: ctx.tenantId,
            productId: r.productId,
            warehouseId: grn.warehouseId,
            serial,
          })),
        });
      await tx.product.update({
        where: { id: r.productId },
        data: { costPrice: r.cost, ...(r.rack ? { rack: r.rack } : {}) },
      });
    }
    if (grn.purchaseId) {
      const po = await tx.purchase.findUniqueOrThrow({
        where: { id: grn.purchaseId },
      });
      const lines = (po.lines as any[]).map((l) => {
        const r = rows.find((x) => x.productId === l.productId);
        return {
          ...l,
          receivedSoFar: r3(Number(l.receivedSoFar ?? 0) + (r?.accepted ?? 0)),
          damaged: r3(Number(l.damaged ?? 0) + (r?.damaged ?? 0)),
          // kept for the old screens that read these
          received: r3(Number(l.received ?? 0) + (r?.received ?? 0)),
        };
      });
      const complete = lines.every(
        (l) => Number(l.receivedSoFar) >= Number(l.qty),
      );
      // the supplier is owed only for good pieces that arrived
      const total = r2(
        lines.reduce((s, l) => s + Number(l.receivedSoFar) * Number(l.cost), 0),
      );
      await tx.purchase.update({
        where: { id: po.id },
        data: {
          lines,
          total,
          billNo: grn.supplierBillNo ?? po.billNo,
          status: complete || final ? 'RECEIVED' : 'PART_RECEIVED',
          receivedAt: new Date(),
        },
      });
    } else {
      // goods without an order still need a purchase entry for the supplier's khata
      await tx.purchase.create({
        data: {
          tenantId: ctx.tenantId,
          number: await nextNumber(tx, ctx.tenantId, 'PO'),
          supplierId: grn.supplierId,
          warehouseId: grn.warehouseId,
          status: 'RECEIVED',
          receivedAt: new Date(),
          billNo: grn.supplierBillNo,
          notes: `Bina PO: ${grn.number}`,
          total: grn.total,
          lines: rows.map((r) => ({
            productId: r.productId,
            name: r.name,
            qty: r.accepted,
            cost: r.cost,
            receivedSoFar: r.accepted,
            received: r.received,
            damaged: r.damaged,
          })),
        },
      });
    }
  }

  @Post('grn/:id/approve')
  @Perm('purchase')
  approve(@Me() ctx: Ctx, @Param('id') id: string) {
    if (!DECIDERS.includes(ctx.role))
      throw new ForbiddenException('GRN sirf malik ya manager approve kare');
    return this.db.$transaction(async (tx) => {
      await this.approveIn(tx, ctx, parse(zs.id, id));
      await audit(tx, ctx, 'APPROVE', 'grn', id);
      return { ok: true };
    });
  }

  @Post('grn/:id/reject')
  @Perm('purchase')
  async reject(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: any) {
    if (!DECIDERS.includes(ctx.role))
      throw new ForbiddenException('GRN sirf malik ya manager reject kare');
    const reason = parse(zs.text, body?.reason ?? '');
    const res = await this.db.grn.updateMany({
      where: {
        id: parse(zs.id, id),
        tenantId: ctx.tenantId,
        status: 'SUBMITTED',
      },
      data: { status: 'REJECTED', notes: reason, approvedBy: ctx.name },
    });
    if (!res.count) throw new BadRequestException('GRN ka faisla ho chuka');
    return { ok: true };
  }

  /** What to pick for open deliveries (or chosen ones), in rack order, earliest expiry first. */
  @Get('picklist')
  @Perm('pack', 'stock', 'delivery')
  async picklist(@Me() ctx: Ctx, @Query('ids') ids?: string) {
    const chosen = ids
      ? parse(z.array(zs.id).max(200), ids.split(','))
      : undefined;
    const deliveries = await this.db.delivery.findMany({
      where: {
        tenantId: ctx.tenantId,
        saleId: { not: null },
        ...(chosen
          ? { id: { in: chosen } }
          : { status: { in: ['CREATED', 'ASSIGNED'] }, packedAt: null }),
      },
      select: { id: true, number: true, saleId: true },
    });
    const lines = await this.db.saleLine.findMany({
      where: {
        tenantId: ctx.tenantId,
        saleId: { in: deliveries.map((d) => d.saleId!) },
        productId: { not: null },
      },
    });
    const products = await this.db.product.findMany({
      where: { id: { in: lines.map((l) => l.productId!) } },
      select: { id: true, name: true, unit: true, rack: true },
    });
    const map = new Map<string, any>();
    for (const l of lines) {
      const p = products.find((x) => x.id === l.productId);
      const row = map.get(l.productId!) ?? {
        productId: l.productId,
        name: p?.name ?? l.name,
        unit: p?.unit,
        rack: p?.rack ?? '',
        qty: 0,
        batches: new Set<string>(),
        orders: [] as string[],
      };
      row.qty = r3(
        row.qty +
          Number(l.quantity) +
          Number(l.freeQty) -
          Number(l.returnedQty),
      );
      if (l.batchNo) for (const b of l.batchNo.split(', ')) row.batches.add(b);
      const d = deliveries.find((x) => x.saleId === l.saleId);
      if (d && !row.orders.includes(d.number)) row.orders.push(d.number);
      map.set(l.productId!, row);
    }
    return [...map.values()]
      .map((r) => ({ ...r, batches: [...r.batches] }))
      .sort((a, b) =>
        String(a.rack).localeCompare(String(b.rack), undefined, {
          numeric: true,
        }),
      );
  }

  /** Goods a driver or delivery boy brought back, waiting to be counted into the godown. */
  @Get('returns')
  @Perm('stock', 'pack', 'delivery')
  async returns(@Me() ctx: Ctx) {
    const rows = await this.db.delivery.findMany({
      where: { tenantId: ctx.tenantId, returnStatus: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const people = await this.db.user.findMany({
      where: { id: { in: rows.map((r) => r.driverId!).filter(Boolean) } },
      select: { id: true, name: true },
    });
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      status: r.status,
      driver: people.find((p) => p.id === r.driverId)?.name,
      driverId: r.driverId,
      lines: r.returnLines,
    }));
  }

  /** Good pieces back into stock, damaged ones stay out; missing pieces go on the carrier's khata. */
  @Post('returns/:id')
  @Perm('stock', 'pack')
  receiveReturn(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({
        lines: z
          .array(
            z.object({
              productId: zs.id,
              good: z.coerce.number().min(0),
              damaged: z.coerce.number().min(0).default(0),
            }),
          )
          .max(200),
        warehouseId: zs.id.nullish(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const d = await owned(tx, 'delivery', ctx.tenantId, parse(zs.id, id));
      const claim = await tx.delivery.updateMany({
        where: { id: d.id, returnStatus: 'PENDING' },
        data: { returnStatus: 'RECEIVED' },
      });
      if (!claim.count)
        throw new BadRequestException('Ye maal pehle hi godown mein aa chuka');
      const sale = d.saleId
        ? await tx.sale.findUnique({ where: { id: d.saleId } })
        : null;
      const wh = await defaultWarehouse(
        tx,
        ctx.tenantId,
        b.warehouseId ?? sale?.warehouseId,
      );
      let missingValue = 0;
      const said = d.returnLines as any[];
      for (const s of said) {
        const got = b.lines.find((l) => l.productId === s.productId);
        const good = got?.good ?? 0;
        const damaged = got?.damaged ?? 0;
        if (good + damaged > Number(s.qty))
          throw new BadRequestException(`${s.name}: batae se zyada`);
        if (good > 0)
          await addStock(
            tx,
            ctx,
            {
              productId: s.productId,
              warehouseId: wh.id,
              type: 'RETURN',
              batchNo: s.batchNo ?? '',
              refId: d.id,
              note: d.number,
            },
            good,
          );
        const missing = r3(Number(s.qty) - good - damaged);
        missingValue = r2(missingValue + missing * Number(s.price ?? 0));
      }
      if (missingValue > 0 && d.driverId)
        await tx.staffLedger.create({
          data: {
            tenantId: ctx.tenantId,
            userId: d.driverId,
            amount: missingValue,
            reason: `Wapas maal kam ${d.number}`,
            refId: d.id,
            byName: ctx.name,
          },
        });
      // a settled trip closes once the godown has everything back
      if (
        d.tripId &&
        !(await tx.delivery.count({
          where: { tripId: d.tripId, returnStatus: 'PENDING' },
        }))
      )
        await tx.trip.updateMany({
          where: { id: d.tripId, status: 'SETTLED' },
          data: { status: 'CLOSED' },
        });
      await audit(
        tx,
        ctx,
        'RETURN_IN',
        'delivery',
        d.id,
        `${d.number}${missingValue ? `, kam ₹${missingValue}` : ''}`,
      );
      return { ok: true, missingValue };
    });
  }
}
