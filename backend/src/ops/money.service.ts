import type { Tx } from '../common/db';
import { r2 } from '../common/util';

/** Outstanding balance per party. Customers: what they owe us. Suppliers: what we owe them. */
export async function balances(
  db: Tx,
  tenantId: string,
  type: 'CUSTOMER' | 'SUPPLIER',
  ids?: string[],
) {
  const parties = await db.party.findMany({
    where: { tenantId, type, ...(ids ? { id: { in: ids } } : {}) },
    select: { id: true, openingBalance: true },
  });
  const out = new Map(parties.map((p) => [p.id, Number(p.openingBalance)]));
  const add = (id: string | null, v: number) => {
    if (id && out.has(id)) out.set(id, r2(out.get(id)! + v));
  };
  const partyId = ids ? { in: ids } : { not: null };
  const pays = await db.payment.groupBy({
    by: ['partyId', 'direction'],
    where: { tenantId, partyId },
    _sum: { amount: true },
  });
  if (type === 'CUSTOMER') {
    const sales = await db.sale.groupBy({
      by: ['partyId'],
      where: { tenantId, partyId, status: { not: 'CANCELLED' } },
      _sum: { total: true, returned: true },
    });
    for (const s of sales)
      add(s.partyId, Number(s._sum.total ?? 0) - Number(s._sum.returned ?? 0));
    const emis = await db.emiPlan.findMany({
      where: {
        tenantId,
        status: { not: 'CANCELLED' },
        ...(ids ? { partyId: { in: ids } } : {}),
      },
    });
    for (const e of emis)
      add(e.partyId, Number(e.totalPayable) - Number(e.principal));
    for (const p of pays)
      add(
        p.partyId,
        (p.direction === 'IN' ? -1 : 1) * Number(p._sum.amount ?? 0),
      );
  } else {
    const purchases = await db.purchase.groupBy({
      by: ['supplierId'],
      where: {
        tenantId,
        status: { in: ['RECEIVED', 'PART_RECEIVED', 'CLOSED'] },
        deletedAt: null,
      },
      _sum: { total: true },
    });
    for (const p of purchases) add(p.supplierId, Number(p._sum.total ?? 0));
    for (const p of pays)
      add(
        p.partyId,
        (p.direction === 'OUT' ? -1 : 1) * Number(p._sum.amount ?? 0),
      );
  }
  return out;
}

export const saleStatus = (total: number, returned: number, paid: number) =>
  paid >= r2(total - returned) ? 'PAID' : paid > 0 ? 'PARTIAL' : 'OPEN';

/** Spread money a customer paid across their open bills, oldest first. */
export async function allocate(
  tx: Tx,
  tenantId: string,
  partyId: string,
  amount: number,
  firstSaleId?: string,
) {
  const open = await tx.sale.findMany({
    where: { tenantId, partyId, status: { in: ['OPEN', 'PARTIAL'] } },
    orderBy: { createdAt: 'asc' },
  });
  open.sort(
    (a, b) => Number(b.id === firstSaleId) - Number(a.id === firstSaleId),
  );
  let left = amount;
  for (const s of open) {
    if (left <= 0) break;
    const due = r2(Number(s.total) - Number(s.returned) - Number(s.paid));
    const n = Math.min(left, due);
    if (n <= 0) continue;
    left = r2(left - n);
    const paid = r2(Number(s.paid) + n);
    await tx.sale.update({
      where: { id: s.id },
      data: {
        paid,
        status: saleStatus(Number(s.total), Number(s.returned), paid),
      },
    });
  }
}
