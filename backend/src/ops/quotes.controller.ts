import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../common/audit';
import { type Ctx, Me, Perm } from '../common/auth';
import { Db } from '../common/db';
import { shopSettings } from '../common/settings';
import { addDays, nextNumber, owned, parse, r2, zs } from '../common/util';
import { SalesService } from './sales.service';

const quoteSchema = z.object({
  partyId: zs.id.nullish(),
  name: zs.opt,
  phone: z.string().trim().max(20).nullish(),
  lines: z
    .array(
      z.object({
        productId: zs.id.optional(),
        name: z.string().trim().max(200).optional(),
        qty: zs.qty,
        price: zs.money.optional(),
        taxRate: z.coerce.number().min(0).max(100).optional(),
      }),
    )
    .min(1)
    .max(200),
  discount: z.coerce.number().min(0).max(100).default(0),
  validDays: z.coerce.number().int().min(1).max(90).default(7),
  notes: zs.opt,
});

/**
 * Quotation / estimate: the customer sees prices first; nothing leaves stock until it is
 * turned into a bill, which goes through all the usual checks (stock, limits, approvals).
 */
@Controller('quotes')
@Perm('pos', 'bills')
export class QuotesController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  @Get()
  async list(@Me() ctx: Ctx) {
    // quotes past their date are shown as expired without anyone doing anything
    await this.db.quote.updateMany({
      where: {
        tenantId: ctx.tenantId,
        status: 'OPEN',
        validTill: { lt: new Date() },
      },
      data: { status: 'EXPIRED' },
    });
    return this.db.quote.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  @Get(':id')
  one(@Me() ctx: Ctx, @Param('id') id: string) {
    return owned(this.db, 'quote', ctx.tenantId, parse(zs.id, id));
  }

  @Post()
  async create(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(quoteSchema, body);
    const t = ctx.tenantId;
    const rules = await shopSettings(this.db, t);
    const party = b.partyId
      ? await owned(this.db, 'party', t, b.partyId)
      : null;
    let subtotal = 0;
    let tax = 0;
    const lines: Record<string, string | number | null>[] = [];
    for (const l of b.lines) {
      const p = l.productId
        ? await owned(this.db, 'product', t, l.productId)
        : null;
      if (!p && !l.name)
        throw new BadRequestException('Item ka naam ya product chunein');
      const price = l.price ?? Number(p?.sellingPrice ?? 0);
      const rate =
        rules.gstScheme === 'COMPOSITION'
          ? 0
          : (l.taxRate ?? Number(p?.taxRate ?? 0));
      const net = r2(price * l.qty);
      subtotal = r2(subtotal + net);
      tax = r2(tax + (net * (1 - b.discount / 100) * rate) / 100);
      lines.push({
        productId: p?.id ?? null,
        name: p?.name ?? l.name!,
        qty: l.qty,
        price,
        taxRate: rate,
        total: net,
      });
    }
    const discount = r2((subtotal * b.discount) / 100);
    const total = Math.round(subtotal - discount + tax);
    const row = await this.db.$transaction(async (tx) =>
      tx.quote.create({
        data: {
          tenantId: t,
          number: await nextNumber(tx, t, 'QT'),
          partyId: party?.id,
          name: b.name ?? party?.name,
          phone: b.phone ?? party?.phone,
          lines,
          discount,
          tax,
          total,
          validTill: addDays(new Date(), b.validDays),
          notes: b.notes,
          userId: ctx.userId,
        },
      }),
    );
    await audit(
      this.db,
      ctx,
      'CREATE',
      'quote',
      row.id,
      `${row.number} ₹${total}`,
    );
    return row;
  }

  /** The customer agreed: the quote becomes a normal bill at the quoted prices. */
  @Post(':id/convert')
  async convert(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const q = await owned(this.db, 'quote', ctx.tenantId, parse(zs.id, id));
    if (q.status !== 'OPEN')
      throw new BadRequestException(
        q.status === 'CONVERTED'
          ? 'Is quotation ka bill pehle ban chuka'
          : 'Quotation ki tareekh nikal gayi, nayi banayein',
      );
    const extra = parse(
      z.object({
        method: zs.method,
        paid: zs.money.optional(),
        approvalIds: z.array(zs.id).max(5).default([]),
      }),
      body ?? {},
    );
    const lines = q.lines as any[];
    const subtotal = lines.reduce((a, l) => a + Number(l.total), 0);
    const sale = await this.db.$transaction(async (tx) => {
      // claimed first, so two taps never make two bills
      const claim = await tx.quote.updateMany({
        where: { id: q.id, status: 'OPEN' },
        data: { status: 'CONVERTED' },
      });
      if (!claim.count)
        throw new BadRequestException('Is quotation ka bill pehle ban chuka');
      const s = await this.sales.createIn(tx, ctx, {
        partyId: q.partyId,
        channel: 'COUNTER',
        lines: lines.map((l) => ({
          productId: l.productId ?? undefined,
          name: l.productId ? undefined : l.name,
          qty: Number(l.qty),
          price: Number(l.price),
          taxRate: Number(l.taxRate),
        })),
        discount: subtotal ? r2((Number(q.discount) / subtotal) * 100) : 0,
        method: extra.method,
        paid: extra.paid,
        approvalIds: extra.approvalIds,
        redeemPoints: 0,
        notes: `Quotation ${q.number}`,
      } as any);
      await tx.quote.update({ where: { id: q.id }, data: { saleId: s.id } });
      return s;
    });
    await audit(
      this.db,
      ctx,
      'CONVERT',
      'quote',
      q.id,
      `${q.number} → ${sale.number}`,
    );
    return sale;
  }
}
