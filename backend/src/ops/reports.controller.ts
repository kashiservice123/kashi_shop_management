import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { type Ctx, Me, Perm } from '../common/auth';
import { Db } from '../common/db';
import { addDays, parse, r2, startOfDay, today } from '../common/util';
import { balances } from './money.service';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const ist = (d: Date) =>
  new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
const sumMap = <T>(
  rows: T[],
  key: (r: T) => string,
  value: (r: T) => number,
) => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), r2((m.get(key(r)) ?? 0) + value(r)));
  return [...m].map(([name, amount]) => ({ name, amount }));
};

@Controller('reports')
export class ReportsController {
  constructor(private readonly db: Db) {}

  private range(from?: string, to?: string) {
    const end = parse(day.default(today()), to);
    const start = parse(day.default(ist(addDays(startOfDay(end), -29))), from);
    return {
      from: start,
      to: end,
      where: { gte: startOfDay(start), lt: addDays(startOfDay(end), 1) },
    };
  }

  @Get('dashboard')
  @Perm('home')
  async dashboard(@Me() ctx: Ctx) {
    const t = ctx.tenantId;
    const since = addDays(startOfDay(), -13);
    const [
      days,
      lines,
      payments,
      expenses,
      products,
      dues,
      supplierDues,
      jobs,
      deliveries,
      emi,
      expiring,
    ] = await Promise.all([
      // summed in the database: the dashboard stays fast however many bills there are
      this.db.$queryRaw<
        { day: string; sales: number; bills: number; profit: number }[]
      >`
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
               COALESCE(SUM("total" - "returned"), 0)::float AS sales,
               COUNT(*)::int AS bills,
               COALESCE(SUM("total" - "returned" - "tax" - "cost"), 0)::float AS profit
        FROM "Sale"
        WHERE "tenantId" = ${t}::uuid AND "createdAt" >= ${since} AND "status" <> 'CANCELLED'
        GROUP BY 1`,
      this.db.$queryRaw<
        { productId: string | null; name: string; amount: number }[]
      >`
        SELECT l."productId", l."name", COALESCE(SUM(l."total"), 0)::float AS amount
        FROM "SaleLine" l JOIN "Sale" s ON s."id" = l."saleId"
        WHERE s."tenantId" = ${t}::uuid AND s."createdAt" >= ${since} AND s."status" <> 'CANCELLED'
        GROUP BY 1, 2`,
      this.db.payment.findMany({
        where: { tenantId: t, createdAt: { gte: since }, direction: 'IN' },
      }),
      this.db.expense.aggregate({
        where: { tenantId: t, deletedAt: null, spentAt: { gte: startOfDay() } },
        _sum: { amount: true },
      }),
      this.db.product.findMany({
        where: { tenantId: t, deletedAt: null },
        include: { stocks: true },
      }),
      balances(this.db, t, 'CUSTOMER'),
      balances(this.db, t, 'SUPPLIER'),
      this.db.job.count({
        where: {
          tenantId: t,
          deletedAt: null,
          status: { notIn: ['DELIVERED', 'CANCELLED'] },
        },
      }),
      this.db.delivery.count({
        where: {
          tenantId: t,
          status: { notIn: ['DELIVERED', 'CANCELLED', 'FAILED'] },
        },
      }),
      this.db.emiInstallment.aggregate({
        where: {
          tenantId: t,
          status: { not: 'PAID' },
          dueDate: { lt: startOfDay() },
          plan: { status: 'ACTIVE' },
        },
        _sum: { amount: true },
        _count: true,
      }),
      this.db.stock.count({
        where: {
          tenantId: t,
          quantity: { gt: 0 },
          expiry: { lte: addDays(new Date(), 30) },
        },
      }),
    ]);
    const byDay = new Map(days.map((d) => [d.day, d]));
    const todayRow = byDay.get(today());
    const trend = Array.from({ length: 14 }, (_, i) => {
      const date = ist(addDays(since, i));
      return {
        date,
        sales: r2(byDay.get(date)?.sales ?? 0),
        received: r2(
          payments
            .filter((p) => ist(p.createdAt) === date)
            .reduce((a, p) => a + Number(p.amount), 0),
        ),
      };
    });
    const low = products
      .map((p) => ({
        id: p.id,
        name: p.name,
        unit: p.unit,
        have: p.stocks.reduce((a, s) => a + Number(s.quantity), 0),
        reorderAt: Number(p.reorderAt),
      }))
      .filter((p) => p.reorderAt > 0 && p.have <= p.reorderAt);
    const category = new Map(products.map((p) => [p.id, p.category]));
    const total = (m: Map<string, number>) =>
      r2([...m.values()].filter((v) => v > 0).reduce((a, v) => a + v, 0));
    return {
      today: {
        sales: r2(todayRow?.sales ?? 0),
        bills: todayRow?.bills ?? 0,
        profit: r2(todayRow?.profit ?? 0),
        received: trend[13].received,
        expense: Number(expenses._sum.amount ?? 0),
      },
      receivable: total(dues),
      payable: total(supplierDues),
      stockValue: r2(
        products.reduce(
          (a, p) =>
            a +
            p.stocks.reduce((b, s) => b + Number(s.quantity), 0) *
              Number(p.costPrice),
          0,
        ),
      ),
      openJobs: jobs,
      openDeliveries: deliveries,
      complaints: await this.db.serviceRequest.count({
        where: { tenantId: t, status: 'PENDING' },
      }),
      approvals: await this.db.approval.count({
        where: { tenantId: t, status: 'PENDING' },
      }),
      setup: await this.setup(t),
      emiOverdue: { count: emi._count, amount: Number(emi._sum.amount ?? 0) },
      expiring,
      low: low.slice(0, 20),
      lowCount: low.length,
      trend,
      methods: sumMap(
        payments,
        (p) => p.method,
        (p) => Number(p.amount),
      ),
      categories: sumMap(
        lines,
        (l) => category.get(l.productId ?? '') ?? 'Other',
        (l) => l.amount,
      )
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 8),
      top: sumMap(
        lines,
        (l) => l.name,
        (l) => l.amount,
      )
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 8),
    };
  }

  /** First-time setup checklist shown on the owner's dashboard. */
  private async setup(t: string) {
    const [shop, products, stock, customers, suppliers, staff, bills] =
      await Promise.all([
        this.db.tenant.findUniqueOrThrow({ where: { id: t } }),
        this.db.product.count({ where: { tenantId: t, deletedAt: null } }),
        this.db.stock.count({ where: { tenantId: t, quantity: { gt: 0 } } }),
        this.db.party.count({ where: { tenantId: t, type: 'CUSTOMER' } }),
        this.db.party.count({ where: { tenantId: t, type: 'SUPPLIER' } }),
        this.db.user.count({
          where: {
            tenantId: t,
            deletedAt: null,
            role: { notIn: ['OWNER', 'CUSTOMER', 'SUPPLIER', 'AGENT'] },
          },
        }),
        this.db.sale.count({ where: { tenantId: t } }),
      ]);
    const steps: [string, string, boolean][] = [
      [
        'settings',
        'Dukaan ki jaankari (phone, pata)',
        !!(shop.phone && shop.address),
      ],
      ['settings', 'GSTIN / UPI ID', !!(shop.gstin || shop.upiId)],
      ['products', 'Pehla product', products > 0],
      ['stock', 'Opening stock', stock > 0],
      ['suppliers', 'Supplier', suppliers > 0],
      ['customers', 'Customer', customers > 0],
      ['staff', 'Staff jodein', staff > 0],
      ['pos', 'Pehla bill', bills > 0],
    ];
    return {
      score: Math.round(
        (steps.filter((s) => s[2]).length / steps.length) * 100,
      ),
      steps: steps.map(([module, label, done]) => ({ module, label, done })),
    };
  }

  @Get('profit')
  @Perm('reports')
  async profit(
    @Me() ctx: Ctx,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const r = this.range(from, to);
    const [sales, expenses] = await Promise.all([
      this.db.sale.findMany({
        where: {
          tenantId: ctx.tenantId,
          createdAt: r.where,
          status: { not: 'CANCELLED' },
        },
      }),
      this.db.expense.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null, spentAt: r.where },
      }),
    ]);
    const s = (f: (x: (typeof sales)[number]) => number) =>
      r2(sales.reduce((a, x) => a + f(x), 0));
    const revenue = s(
      (x) => Number(x.total) - Number(x.returned) - Number(x.tax),
    );
    const cost = s(
      (x) =>
        Number(x.cost) *
        (Number(x.total) > 0 ? 1 - Number(x.returned) / Number(x.total) : 1),
    );
    const expense = r2(expenses.reduce((a, x) => a + Number(x.amount), 0));
    return {
      ...r,
      bills: sales.length,
      revenue,
      cost,
      gross: r2(revenue - cost),
      expense,
      net: r2(revenue - cost - expense),
      expenses: sumMap(
        expenses,
        (e) => e.category,
        (e) => Number(e.amount),
      ),
      daily: sumMap(
        sales,
        (x) => ist(x.createdAt),
        (x) => Number(x.total) - Number(x.returned),
      ).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Output tax by rate, after returns. A working summary, not a filed return. */
  @Get('gst')
  @Perm('gst')
  async gst(
    @Me() ctx: Ctx,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const r = this.range(from, to);
    const sales = await this.db.sale.findMany({
      where: {
        tenantId: ctx.tenantId,
        createdAt: r.where,
        status: { not: 'CANCELLED' },
      },
      include: {
        lines: true,
        party: { select: { gstin: true, state: true } },
      },
    });
    const [shop, products] = await Promise.all([
      this.db.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } }),
      this.db.product.findMany({
        where: { tenantId: ctx.tenantId },
        select: { id: true, hsn: true },
      }),
    ]);
    const hsnOf = new Map(products.map((p) => [p.id, p.hsn]));
    const home = shop.state?.trim().toLowerCase();
    const hsn = new Map<
      string,
      { hsn: string; taxable: number; tax: number }
    >();
    const split = { b2b: 0, b2c: 0, igst: 0 };
    const rates = new Map<
      number,
      { rate: number; taxable: number; tax: number }
    >();
    for (const { l, party } of sales.flatMap((s) =>
      s.lines.map((l) => ({ l, party: s.party })),
    )) {
      const rate = Number(l.taxRate);
      const kept =
        Number(l.quantity) > 0
          ? 1 - Number(l.returnedQty) / Number(l.quantity)
          : 1;
      const amount = Number(l.total) * kept;
      const taxable = amount / (1 + rate / 100);
      const row = rates.get(rate) ?? { rate, taxable: 0, tax: 0 };
      row.taxable = r2(row.taxable + taxable);
      row.tax = r2(row.tax + amount - taxable);
      rates.set(rate, row);

      const code = hsnOf.get(l.productId ?? '') || 'HSN nahi';
      const h = hsn.get(code) ?? { hsn: code, taxable: 0, tax: 0 };
      h.taxable = r2(h.taxable + taxable);
      h.tax = r2(h.tax + amount - taxable);
      hsn.set(code, h);
      if (party?.gstin) split.b2b = r2(split.b2b + taxable);
      else split.b2c = r2(split.b2c + taxable);
      // a buyer in another state pays IGST instead of CGST + SGST
      const away = party?.state?.trim().toLowerCase();
      if (home && away && away !== home)
        split.igst = r2(split.igst + amount - taxable);
    }
    const rows = [...rates.values()]
      .sort((a, b) => a.rate - b.rate)
      .map((x) => ({ ...x, cgst: r2(x.tax / 2), sgst: r2(x.tax / 2) }));
    const total = r2(rows.reduce((a, x) => a + x.tax, 0));
    return {
      from: r.from,
      to: r.to,
      bills: sales.length,
      rows,
      taxable: r2(rows.reduce((a, x) => a + x.taxable, 0)),
      tax: total,
      ...split,
      cgst: r2((total - split.igst) / 2),
      sgst: r2((total - split.igst) / 2),
      hsn: [...hsn.values()].sort((a, b) => a.hsn.localeCompare(b.hsn)),
    };
  }
}
