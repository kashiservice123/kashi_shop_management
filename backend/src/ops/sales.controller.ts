import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { audit, notify } from '../common/audit';
import { DECIDERS } from './approval.util';
import { type Ctx, Me, Perm } from '../common/auth';
import { CommsService } from '../comms/comms.service';
import { Db } from '../common/db';
import { readSettings } from '../common/settings';
import { owned, parse, r2, startOfDay, zs } from '../common/util';
import { balances } from './money.service';
import { otpHash, SalesService } from './sales.service';
import { randomInt } from 'node:crypto';
import { Throttle } from '@nestjs/throttler';

const pageQuery = z.object({
  q: z.string().max(100).optional(),
  status: z.string().max(20).optional(),
  due: z.enum(['true']).optional(),
  sort: z
    .enum(['createdAt', 'number', 'total', 'paid', 'status'])
    .default('createdAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  channel: z.string().max(20).optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d\d-\d\d$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d\d-\d\d$/)
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(25),
});

@Controller('sales')
export class SalesController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
    private readonly comms: CommsService,
  ) {}

  /** Sends the customer a code to read out before a bill goes on their udhaar. */
  @Post('credit-otp')
  @Perm('pos')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async creditOtp(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ partyId: zs.id, amount: zs.qty }), body);
    const party = await owned(this.db, 'party', ctx.tenantId, b.partyId);
    if (!party.phone)
      throw new BadRequestException('Is customer ka mobile number nahi hai');
    const channels = await this.comms.channels(ctx.tenantId, {
      phone: party.phone,
    });
    if (!channels.length)
      throw new BadRequestException(
        'OTP bhejne ke liye Settings mein SMS ya WhatsApp jodein',
      );
    const code = String(randomInt(1000, 10000));
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
      select: { name: true },
    });
    const text = `${shop.name}: ₹${b.amount} udhaar ke liye OTP ${code}. Ye sirf dukaan par batayein. 10 minute tak chalega.`;
    let sent = false;
    for (const c of channels)
      sent = (await this.comms.send(ctx.tenantId, { ...c, text })).ok || sent;
    if (!sent)
      throw new BadRequestException(
        'OTP nahi ja saka. SMS / WhatsApp ki settings jaanchein.',
      );
    await this.db.creditOtp.create({
      data: {
        tenantId: ctx.tenantId,
        partyId: party.id,
        codeHash: otpHash(ctx.tenantId, party.id, code),
        amount: b.amount,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    return { sent: true, to: `xxxxxx${party.phone.slice(-4)}` };
  }

  @Get()
  @Perm('bills', 'pos', 'returns', 'kitchen')
  async list(@Me() ctx: Ctx, @Query() query: unknown) {
    const q = parse(pageQuery, query);
    const where: any = { tenantId: ctx.tenantId };
    if (q.status) where.status = q.status;
    if (q.due) where.status = { in: ['OPEN', 'PARTIAL'] };
    if (q.channel) where.channel = q.channel;
    if (q.from || q.to)
      where.createdAt = {
        ...(q.from && { gte: startOfDay(q.from) }),
        ...(q.to && { lt: new Date(startOfDay(q.to).getTime() + 86_400_000) }),
      };
    if (q.q)
      where.OR = [
        { number: { contains: q.q, mode: 'insensitive' } },
        { party: { name: { contains: q.q, mode: 'insensitive' } } },
        { party: { phone: { contains: q.q } } },
      ];
    const [items, total] = await Promise.all([
      this.db.sale.findMany({
        where,
        include: {
          party: { select: { name: true, phone: true } },
          lines: true,
        },
        orderBy: [{ [q.sort]: q.dir }, { id: 'asc' }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.db.sale.count({ where }),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  }

  @Get('summary')
  @Perm('bills', 'pos', 'returns')
  async summary(@Me() ctx: Ctx, @Query() query: unknown) {
    const q = parse(pageQuery, query);
    const where: any = { tenantId: ctx.tenantId };
    if (q.from || q.to)
      where.createdAt = {
        ...(q.from && { gte: startOfDay(q.from) }),
        ...(q.to && { lt: new Date(startOfDay(q.to).getTime() + 86_400_000) }),
      };
    const rows = await this.db.sale.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
      _sum: { total: true, paid: true, returned: true },
    });
    const live = rows.filter((r) => r.status !== 'CANCELLED');
    const sum = (f: 'total' | 'paid' | 'returned') =>
      r2(live.reduce((t, r) => t + Number(r._sum[f] ?? 0), 0));
    return {
      count: rows.reduce((t, r) => t + r._count._all, 0),
      status: Object.fromEntries(rows.map((r) => [r.status, r._count._all])),
      total: sum('total'),
      paid: sum('paid'),
      due: r2(sum('total') - sum('returned') - sum('paid')),
    };
  }

  @Get(':id')
  @Perm('bills', 'pos', 'returns')
  async one(@Me() ctx: Ctx, @Param('id') id: string) {
    const sale = await this.db.sale.findFirst({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId },
      include: { lines: true, party: true },
    });
    if (!sale) throw new NotFoundException('Bill nahi mila');
    const payments = await this.db.payment.findMany({
      where: { tenantId: ctx.tenantId, saleId: sale.id },
      orderBy: { createdAt: 'asc' },
    });
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
      select: {
        name: true,
        address: true,
        phone: true,
        gstin: true,
        state: true,
        upiId: true,
        logo: true,
        legal: true,
        settings: true,
        brand: { select: { name: true, footer: true, active: true } },
      },
    });
    const rules = readSettings(shop.settings);
    const gst = await this.gstSummary(
      ctx.tenantId,
      sale,
      shop.state,
      rules.gstScheme,
    );
    const [servedBy, agent] = await Promise.all([
      sale.servedById
        ? this.db.user.findFirst({
            where: { id: sale.servedById, tenantId: ctx.tenantId },
            select: { name: true },
          })
        : null,
      sale.agentId
        ? this.db.agent.findFirst({
            where: { id: sale.agentId, tenantId: ctx.tenantId },
            select: { name: true },
          })
        : null,
    ]);
    return {
      ...sale,
      payments,
      shop: {
        ...shop,
        settings: undefined,
        // composition dealers print a Bill of Supply, not a tax invoice
        billTitle:
          rules.gstScheme === 'COMPOSITION'
            ? 'Bill of Supply'
            : shop.gstin
              ? 'Tax Invoice'
              : 'Bill',
        footer: shop.brand?.active ? shop.brand.footer : null,
      },
      servedByName: servedBy?.name,
      agentName: agent?.name,
      gst,
    };
  }

  /**
   * The GST part of a printed bill: HSN per line and the tax split. Bill prices include GST.
   * A buyer in another state pays IGST; inside the state it is half CGST and half SGST.
   */
  private async gstSummary(
    tenantId: string,
    sale: { lines: any[]; party: any },
    homeState: string | null,
    scheme: string,
  ) {
    if (scheme === 'COMPOSITION') return null;
    const ids = sale.lines.map((l) => l.productId).filter(Boolean);
    const products = ids.length
      ? await this.db.product.findMany({
          where: { tenantId, id: { in: ids } },
          select: { id: true, hsn: true },
        })
      : [];
    const hsnOf = new Map(products.map((p) => [p.id, p.hsn]));
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const home = homeState?.trim().toLowerCase();
    const away = sale.party?.state?.trim().toLowerCase();
    const interState = !!(home && away && home !== away);
    const rates = new Map<
      number,
      { rate: number; taxable: number; tax: number }
    >();
    const hsn: Record<string, string | null> = {};
    for (const l of sale.lines) {
      hsn[l.id] = hsnOf.get(l.productId) ?? null;
      const rate = Number(l.taxRate);
      if (!rate) continue;
      const amount = Number(l.total);
      const taxable = amount / (1 + rate / 100);
      const row = rates.get(rate) ?? { rate, taxable: 0, tax: 0 };
      row.taxable = r2(row.taxable + taxable);
      row.tax = r2(row.tax + amount - taxable);
      rates.set(rate, row);
    }
    const rows = [...rates.values()]
      .sort((a, b) => a.rate - b.rate)
      .map((x) => ({
        ...x,
        cgst: interState ? 0 : r2(x.tax / 2),
        sgst: interState ? 0 : r2(x.tax / 2),
        igst: interState ? x.tax : 0,
      }));
    return {
      interState,
      hsn,
      rows,
      taxable: r2(rows.reduce((a, x) => a + x.taxable, 0)),
      tax: r2(rows.reduce((a, x) => a + x.tax, 0)),
      buyer: sale.party
        ? {
            gstin: sale.party.gstin ?? null,
            state: sale.party.state ?? null,
            address: sale.party.address ?? null,
          }
        : null,
    };
  }

  @Post()
  @Perm('pos')
  async create(@Me() ctx: Ctx, @Body() body: unknown) {
    const sale = await this.sales.create(ctx, body);
    // sent after the bill is saved, so a slow mail server never delays the counter
    if (sale.party) void this.sendBill(ctx.tenantId, sale);
    return sale;
  }

  private async sendBill(tenantId: string, sale: any) {
    try {
      if (!(await this.comms.settings(tenantId)).autoBill) return;
      const shop = await this.db.tenant.findUniqueOrThrow({
        where: { id: tenantId },
      });
      await this.comms.notifyPerson(
        tenantId,
        sale.party,
        `${shop.name}: bill ${sale.number}`,
        `${shop.name}\nBill ${sale.number}: ₹${Number(sale.total)}, mila ₹${Number(sale.paid)}.\nDhanyavaad!`,
      );
    } catch {
      // the send itself is logged; a failure here must not affect the bill
    }
  }

  /** Owner / manager cancel at once; anyone else's cancel waits for their approval. */
  @Post(':id/cancel')
  @Perm('bills', 'pos')
  async cancel(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: any) {
    const reason = parse(
      z.string().trim().min(3, 'cancel ki wajah likhein').max(300),
      body?.reason ?? '',
    );
    const sale = await owned(this.db, 'sale', ctx.tenantId, parse(zs.id, id));
    if (sale.status === 'CANCELLED')
      throw new BadRequestException('Bill pehle hi cancel hai');
    if (DECIDERS.includes(ctx.role))
      return this.sales.cancel(ctx, sale.id, reason);
    const pending = await this.db.approval.findFirst({
      where: {
        tenantId: ctx.tenantId,
        type: 'CANCEL',
        refId: sale.id,
        status: 'PENDING',
      },
    });
    if (pending) return { pending: true, approvalId: pending.id };
    const a = await this.db.approval.create({
      data: {
        tenantId: ctx.tenantId,
        type: 'CANCEL',
        refId: sale.id,
        amount: sale.total,
        reason,
        summary: `${ctx.name}: bill ${sale.number} cancel (${reason})`,
        requestedById: ctx.userId,
        requestedBy: ctx.name,
      },
    });
    for (const role of DECIDERS)
      await notify(this.db, ctx.tenantId, 'Bill cancel ki arzi', a.summary, {
        role,
      });
    return { pending: true, approvalId: a.id };
  }

  /** Printing again marks the copy DUPLICATE. */
  @Post(':id/print')
  @Perm('bills', 'pos')
  async print(@Me() ctx: Ctx, @Param('id') id: string) {
    const sale = await owned(this.db, 'sale', ctx.tenantId, parse(zs.id, id));
    const row = await this.db.sale.update({
      where: { id: sale.id },
      data: { printCount: { increment: 1 } },
      select: { printCount: true },
    });
    return { copy: row.printCount > 1 ? 'DUPLICATE' : 'ORIGINAL', ...row };
  }

  @Post(':id/kitchen')
  @Perm('kitchen')
  async kitchen(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({ status: z.enum(['NEW', 'COOKING', 'READY', 'SERVED']) }),
      body,
    );
    await this.db.sale.updateMany({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId, channel: 'TABLE' },
      data: { kitchenStatus: b.status },
    });
    return { ok: true };
  }

  @Post(':id/return')
  @Perm('returns')
  giveBack(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    return this.sales.giveBack(ctx, parse(zs.id, id), body);
  }
}

@Controller('money')
export class MoneyController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  @Get('dues')
  @Perm('customers', 'paisa', 'pos')
  async dues(@Me() ctx: Ctx, @Query('type') type?: string) {
    const kind = type === 'SUPPLIER' ? 'SUPPLIER' : 'CUSTOMER';
    const map = await balances(this.db, ctx.tenantId, kind);
    const parties = await this.db.party.findMany({
      where: { tenantId: ctx.tenantId, type: kind, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    // how old the oldest unpaid bill is, so 30+ day udhaar shows in red
    const oldest =
      kind === 'CUSTOMER'
        ? await this.db.sale.groupBy({
            by: ['partyId'],
            where: {
              tenantId: ctx.tenantId,
              status: { in: ['OPEN', 'PARTIAL'] },
            },
            _min: { createdAt: true },
          })
        : [];
    return parties.map((p) => {
      const since = oldest.find((o) => o.partyId === p.id)?._min.createdAt;
      const balance = map.get(p.id) ?? 0;
      return {
        ...p,
        balance,
        dueDays:
          since && balance > 0
            ? Math.floor((Date.now() - since.getTime()) / 86_400_000)
            : 0,
        overLimit: Number(p.creditLimit) > 0 && balance > Number(p.creditLimit),
      };
    });
  }

  @Get('khata/:partyId')
  @Perm('customers', 'suppliers', 'paisa')
  async khata(@Me() ctx: Ctx, @Param('partyId') id: string) {
    const party = await owned(this.db, 'party', ctx.tenantId, parse(zs.id, id));
    const [sales, purchases, payments] = await Promise.all([
      this.db.sale.findMany({
        where: {
          tenantId: ctx.tenantId,
          partyId: id,
          status: { not: 'CANCELLED' },
        },
      }),
      this.db.purchase.findMany({
        where: {
          tenantId: ctx.tenantId,
          supplierId: id,
          status: { in: ['RECEIVED', 'PART_RECEIVED', 'CLOSED'] },
        },
      }),
      this.db.payment.findMany({
        where: { tenantId: ctx.tenantId, partyId: id },
      }),
    ]);
    const entries = [
      ...sales.map((s) => ({
        at: s.createdAt,
        label: `Bill ${s.number}`,
        amount: r2(Number(s.total) - Number(s.returned)),
      })),
      ...purchases.map((p) => ({
        at: p.receivedAt ?? p.createdAt,
        label: `Maal ${p.number}`,
        amount: Number(p.total),
      })),
      ...payments.map((p) => ({
        at: p.createdAt,
        label: `${p.direction === 'IN' ? 'Paisa mila' : 'Paisa diya'} (${p.method})`,
        amount:
          ((p.direction === 'IN') === (party.type === 'CUSTOMER') ? -1 : 1) *
          Number(p.amount),
      })),
    ].sort((a, b) => a.at.getTime() - b.at.getTime());
    const balance =
      (
        await balances(this.db, ctx.tenantId, party.type as 'CUSTOMER', [id])
      ).get(id) ?? 0;
    return { party, entries, balance };
  }

  /** Collect from a customer or pay a supplier. */
  @Post('payments')
  @Perm('customers', 'suppliers', 'paisa', 'cash')
  async pay(@Me() ctx: Ctx, @Body() body: unknown) {
    const p = parse(
      z.object({
        partyId: zs.id,
        amount: zs.qty,
        method: zs.method,
        reference: zs.opt,
        note: zs.opt,
      }),
      body,
    );
    const party = await owned(this.db, 'party', ctx.tenantId, p.partyId);
    await this.db.$transaction(async (tx) => {
      if (party.type === 'CUSTOMER')
        await this.sales.receive(tx, ctx, { ...p, note: p.note ?? undefined });
      else
        await tx.payment.create({
          data: {
            tenantId: ctx.tenantId,
            userId: ctx.userId,
            direction: 'OUT',
            partyId: p.partyId,
            amount: p.amount,
            method: p.method,
            reference: p.reference,
            note: p.note,
          },
        });
      await audit(
        tx,
        ctx,
        'PAYMENT',
        party.type.toLowerCase(),
        party.id,
        `${party.name} ₹${p.amount}`,
      );
    });
    return { ok: true };
  }

  @Get('payments')
  @Perm('paisa', 'cash')
  payments(@Me() ctx: Ctx) {
    return this.db.payment.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  private async drawer(ctx: Ctx, day: string) {
    const gte = startOfDay(day);
    const range = { gte, lt: new Date(gte.getTime() + 86_400_000) };
    const pays = await this.db.payment.groupBy({
      by: ['direction', 'method'],
      where: { tenantId: ctx.tenantId, createdAt: range },
      _sum: { amount: true },
    });
    const exp = await this.db.expense.aggregate({
      where: {
        tenantId: ctx.tenantId,
        deletedAt: null,
        method: 'CASH',
        spentAt: range,
      },
      _sum: { amount: true },
    });
    const get = (d: string) =>
      Number(
        pays.find((p) => p.direction === d && p.method === 'CASH')?._sum
          .amount ?? 0,
      );
    const cashIn = get('IN');
    const cashOut = get('OUT');
    const expense = Number(exp._sum.amount ?? 0);
    return {
      date: day,
      cashIn,
      cashOut,
      expense,
      expected: r2(cashIn - cashOut - expense),
      byMethod: pays.map((p) => ({
        direction: p.direction,
        method: p.method,
        amount: Number(p._sum.amount ?? 0),
      })),
      closed: await this.db.cashClose.findUnique({
        where: { tenantId_date: { tenantId: ctx.tenantId, date: day } },
      }),
    };
  }

  @Get('cash')
  @Perm('cash')
  cash(@Me() ctx: Ctx, @Query('date') date?: string) {
    return this.drawer(
      ctx,
      parse(
        z
          .string()
          .regex(/^\d{4}-\d\d-\d\d$/)
          .default(
            new Date(Date.now() + 19_800_000).toISOString().slice(0, 10),
          ),
        date,
      ),
    );
  }

  @Post('cash/close')
  @Perm('cash')
  async close(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ counted: zs.money, reason: zs.opt }), body);
    const d = await this.drawer(
      ctx,
      new Date(Date.now() + 19_800_000).toISOString().slice(0, 10),
    );
    const diff = r2(b.counted - d.expected);
    if (diff !== 0 && !b.reason)
      throw new BadRequestException(`₹${diff} ka farq hai, wajah likhein`);
    const data = {
      expected: d.expected,
      counted: b.counted,
      reason: b.reason,
      userId: ctx.userId,
    };
    await this.db.cashClose.upsert({
      where: { tenantId_date: { tenantId: ctx.tenantId, date: d.date } },
      create: { tenantId: ctx.tenantId, date: d.date, ...data },
      update: data,
    });
    await audit(this.db, ctx, 'CASH_CLOSE', 'cash', undefined, `farq ₹${diff}`);
    return { diff };
  }
}

@Controller('emi')
export class EmiController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  @Get()
  @Perm('emi')
  async list(@Me() ctx: Ctx) {
    const plans = await this.db.emiPlan.findMany({
      where: { tenantId: ctx.tenantId },
      include: { installments: { orderBy: { no: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const parties = await this.db.party.findMany({
      where: { id: { in: plans.map((p) => p.partyId) } },
      select: { id: true, name: true, phone: true },
    });
    return plans.map((p) => ({
      ...p,
      party: parties.find((x) => x.id === p.partyId),
    }));
  }

  @Post('installments/:id/pay')
  @Perm('emi')
  async pay(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ method: zs.method }), body);
    await this.db.$transaction(async (tx) => {
      const inst = await owned(
        tx,
        'emiInstallment',
        ctx.tenantId,
        parse(zs.id, id),
      );
      const claim = await tx.emiInstallment.updateMany({
        where: { id, status: { not: 'PAID' } },
        data: { status: 'PAID', paid: inst.amount, paidAt: new Date() },
      });
      if (!claim.count)
        throw new BadRequestException('Ye kist pehle hi jama hai');
      const plan = await tx.emiPlan.findUniqueOrThrow({
        where: { id: inst.planId },
      });
      if (plan.status === 'CANCELLED')
        throw new BadRequestException('Ye EMI cancel ho chuki hai');
      await this.sales.receive(tx, ctx, {
        partyId: plan.partyId,
        amount: Number(inst.amount),
        method: b.method,
        saleId: plan.saleId ?? undefined,
        note: `EMI kist ${inst.no}`,
      });
      if (
        !(await tx.emiInstallment.count({
          where: { planId: plan.id, status: { not: 'PAID' } },
        }))
      ) {
        await tx.emiPlan.update({
          where: { id: plan.id },
          data: { status: 'CLOSED' },
        });
      }
      await audit(
        tx,
        ctx,
        'EMI_PAY',
        'emi',
        plan.id,
        `kist ${inst.no} ₹${Number(inst.amount)}`,
      );
    });
    return { ok: true };
  }
}
