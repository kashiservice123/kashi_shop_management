import { BadRequestException } from '@nestjs/common';
import type { Ctx } from '../common/auth';
import type { Tx } from '../common/db';
import { notify } from '../common/audit';
import { r3, startOfDay } from '../common/util';

type Move = {
  productId: string;
  warehouseId: string;
  type: string;
  batchNo?: string;
  expiry?: Date | null;
  refId?: string;
  note?: string;
};

export async function defaultWarehouse(
  tx: Tx,
  tenantId: string,
  id?: string | null,
) {
  const w = await tx.warehouse.findFirst({
    where: { tenantId, deletedAt: null, ...(id ? { id } : {}) },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  if (!w)
    throw new BadRequestException(
      'Pehle ek godown / dukaan ka stock location banayein',
    );
  return w;
}

async function ledger(tx: Tx, ctx: Ctx, m: Move, quantity: number) {
  await tx.stockMove.create({
    data: {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      productId: m.productId,
      warehouseId: m.warehouseId,
      type: m.type,
      batchNo: m.batchNo || null,
      refId: m.refId,
      note: m.note,
      quantity,
    },
  });
}

export async function addStock(tx: Tx, ctx: Ctx, m: Move, qty: number) {
  const batchNo = m.batchNo ?? '';
  await tx.stock.upsert({
    where: {
      productId_warehouseId_batchNo: {
        productId: m.productId,
        warehouseId: m.warehouseId,
        batchNo,
      },
    },
    create: {
      tenantId: ctx.tenantId,
      productId: m.productId,
      warehouseId: m.warehouseId,
      batchNo,
      expiry: m.expiry,
      quantity: qty,
    },
    update: {
      quantity: { increment: qty },
      ...(m.expiry ? { expiry: m.expiry } : {}),
    },
  });
  await ledger(tx, ctx, m, qty);
}

/**
 * Removes stock, earliest expiry first. Expired batches are skipped unless the caller is writing them off.
 * The conditional update stops two simultaneous bills from selling the same unit.
 */
export async function takeStock(
  tx: Tx,
  ctx: Ctx,
  m: Move,
  qty: number,
  opts: { allowExpired?: boolean; label?: string } = {},
) {
  const rows = await tx.stock.findMany({
    where: {
      tenantId: ctx.tenantId,
      productId: m.productId,
      warehouseId: m.warehouseId,
      quantity: { gt: 0 },
      ...(m.batchNo !== undefined ? { batchNo: m.batchNo } : {}),
      ...(opts.allowExpired
        ? {}
        : { OR: [{ expiry: null }, { expiry: { gte: startOfDay() } }] }),
    },
    orderBy: [{ expiry: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
  });
  let left = qty;
  const used: { batchNo: string; expiry: Date | null; quantity: number }[] = [];
  for (const row of rows) {
    if (left <= 0) break;
    const n = Math.min(left, Number(row.quantity));
    const res = await tx.stock.updateMany({
      where: { id: row.id, quantity: { gte: n } },
      data: { quantity: { decrement: n } },
    });
    if (!res.count) continue;
    left = r3(left - n);
    used.push({ batchNo: row.batchNo, expiry: row.expiry, quantity: n });
    await ledger(tx, ctx, { ...m, batchNo: row.batchNo }, -n);
  }
  if (left > 0)
    throw new BadRequestException(
      `Stock kam hai: ${opts.label ?? 'item'} (${r3(qty - left)} hi bacha hai)`,
    );
  return used;
}

export async function warnLow(tx: Tx, tenantId: string, productIds: string[]) {
  const products = await tx.product.findMany({
    where: { id: { in: productIds }, tenantId, reorderAt: { gt: 0 } },
    include: { stocks: true },
  });
  for (const p of products) {
    const have = p.stocks.reduce((t, s) => t + Number(s.quantity), 0);
    if (have <= Number(p.reorderAt)) {
      await notify(
        tx,
        tenantId,
        'Stock kam',
        `${p.name}: sirf ${have} ${p.unit} bacha hai`,
        { key: `low:${p.id}:${new Date().toISOString().slice(0, 10)}` },
      );
    }
  }
}
