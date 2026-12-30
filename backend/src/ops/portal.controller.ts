import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { notify } from '../common/audit';
import { type Ctx, Me, Roles } from '../common/auth';
import { Db } from '../common/db';
import { parse, zs } from '../common/util';
import { balances } from './money.service';
import { SalesService, saleSchema } from './sales.service';

/** Customer and supplier self-service: each sees only their own records. */
@Controller('portal')
export class PortalController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  private party(ctx: Ctx) {
    if (!ctx.partyId)
      throw new ForbiddenException('Ye login kisi khate se juda nahi');
    return ctx.partyId;
  }

  @Get()
  @Roles('CUSTOMER', 'SUPPLIER')
  async summary(@Me() ctx: Ctx) {
    const id = this.party(ctx);
    const type = ctx.role as 'CUSTOMER' | 'SUPPLIER';
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
      select: { name: true, phone: true, upiId: true, address: true },
    });
    const balance =
      (await balances(this.db, ctx.tenantId, type, [id])).get(id) ?? 0;
    const payments = await this.db.payment.findMany({
      where: { tenantId: ctx.tenantId, partyId: id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    if (type === 'SUPPLIER') {
      const orders = await this.db.purchase.findMany({
        where: { tenantId: ctx.tenantId, supplierId: id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      return { shop, balance, payments, orders };
    }
    const [bills, deliveries, jobs, products] = await Promise.all([
      this.db.sale.findMany({
        where: { tenantId: ctx.tenantId, partyId: id },
        include: { lines: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.db.delivery.findMany({
        where: { tenantId: ctx.tenantId, partyId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.db.job.findMany({
        where: { tenantId: ctx.tenantId, partyId: id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.db.product.findMany({
        where: {
          tenantId: ctx.tenantId,
          deletedAt: null,
          sellingPrice: { gt: 0 },
          tracking: {
            in: ['QUANTITY', 'BATCH', 'WEIGHT', 'MEASURE', 'VARIANT'],
          },
        },
        select: {
          id: true,
          name: true,
          unit: true,
          sellingPrice: true,
          category: true,
        },
        orderBy: { name: 'asc' },
        take: 500,
      }),
    ]);
    return { shop, balance, payments, bills, deliveries, jobs, products };
  }

  /** A customer order becomes a credit bill at list price, with delivery. */
  @Post('order')
  @Roles('CUSTOMER')
  async order(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        lines: z
          .array(z.object({ productId: zs.id, qty: zs.qty }))
          .min(1)
          .max(100),
        address: zs.text,
      }),
      body,
    );
    const partyId = this.party(ctx);
    return this.db.$transaction(async (tx) => {
      const sale = await this.sales.createIn(
        tx,
        ctx,
        saleSchema.parse({
          partyId,
          channel: 'ONLINE',
          method: 'CREDIT',
          lines: b.lines,
          delivery: { address: b.address },
        }),
      );
      await notify(
        tx,
        ctx.tenantId,
        'Online order',
        `${ctx.name}: ${sale.number} ₹${Number(sale.total)}`,
        { role: 'OWNER' },
      );
      return { number: sale.number, total: sale.total };
    });
  }

  @Post('dispatch')
  @Roles('SUPPLIER')
  async dispatch(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ purchaseId: zs.id, note: zs.text }), body);
    const po = await this.db.purchase.findFirst({
      where: {
        id: b.purchaseId,
        tenantId: ctx.tenantId,
        supplierId: this.party(ctx),
        status: 'ORDERED',
      },
    });
    if (!po) throw new BadRequestException('Order nahi mila');
    await this.db.purchase.update({
      where: { id: po.id },
      data: { notes: `Supplier: ${b.note}` },
    });
    await notify(
      this.db,
      ctx.tenantId,
      'Supplier ka jawab',
      `${po.number}: ${b.note}`,
      { role: 'OWNER' },
    );
    return { ok: true };
  }
}
