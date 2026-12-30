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
import { audit, notify } from '../common/audit';
import { type Ctx, Me, Perm } from '../common/auth';
import { Db, Tx } from '../common/db';
import { addMonths, nextNumber, owned, parse, r2, zs } from '../common/util';
import { SalesService, saleSchema } from './sales.service';
import { defaultWarehouse, takeStock } from './stock.service';

export const JOB_STATUS = [
  'RECEIVED',
  'DIAGNOSING',
  'AWAITING_APPROVAL',
  'AWAITING_PARTS',
  'IN_PROGRESS',
  'READY',
  'DELIVERED',
  'CANCELLED',
] as const;

const step = (ctx: Ctx, job: any, status: string, note?: string | null) => [
  ...(job.history as any[]),
  { status, note, at: new Date().toISOString(), by: ctx.name },
];

@Controller('jobs')
export class JobsController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  private async load(tx: Tx, ctx: Ctx, id: string) {
    const job = await owned(tx, 'job', ctx.tenantId, parse(zs.id, id));
    if (
      ctx.role === 'TECHNICIAN' &&
      job.technicianId &&
      job.technicianId !== ctx.userId
    )
      throw new BadRequestException('Ye job kisi aur technician ka hai');
    if (['DELIVERED', 'CANCELLED'].includes(job.status))
      throw new BadRequestException('Ye job band ho chuka hai');
    return job;
  }

  @Get()
  @Perm('jobs')
  async list(@Me() ctx: Ctx, @Query('q') q?: string) {
    const rows = await this.db.job.findMany({
      where: {
        tenantId: ctx.tenantId,
        deletedAt: null,
        ...(ctx.role === 'TECHNICIAN'
          ? { OR: [{ technicianId: ctx.userId }, { technicianId: null }] }
          : {}),
        ...(q
          ? {
              AND: [
                {
                  OR: ['number', 'item', 'serial', 'customerName', 'phone'].map(
                    (f) => ({
                      [f]: {
                        contains: String(q),
                        mode: 'insensitive' as const,
                      },
                    }),
                  ),
                },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const techs = await this.db.user.findMany({
      where: { tenantId: ctx.tenantId },
      select: { id: true, name: true },
    });
    return rows.map((r) => ({
      ...r,
      technician: techs.find((t) => t.id === r.technicianId)?.name,
      late:
        !!r.promisedAt &&
        r.promisedAt < new Date() &&
        !['READY', 'DELIVERED', 'CANCELLED'].includes(r.status),
    }));
  }

  @Get('technicians')
  @Perm('jobs', 'appoint')
  technicians(@Me() ctx: Ctx) {
    return this.db.user.findMany({
      where: {
        tenantId: ctx.tenantId,
        role: { in: ['TECHNICIAN', 'OWNER', 'MANAGER'] },
        active: true,
        deletedAt: null,
      },
      select: { id: true, name: true, role: true },
    });
  }

  @Post()
  @Perm('jobs')
  create(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        partyId: zs.id.nullish(),
        customerName: zs.text,
        phone: zs.opt,
        item: zs.text,
        serial: zs.opt,
        problem: z.string().trim().min(1).max(1000),
        estimate: zs.money.default(0),
        technicianId: zs.id.nullish(),
        promisedAt: zs.date.nullish(),
        underWarranty: z.boolean().optional(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      if (b.partyId) await owned(tx, 'party', ctx.tenantId, b.partyId);
      if (b.technicianId) await owned(tx, 'user', ctx.tenantId, b.technicianId);
      // warranty is detected from the serial number of something this shop sold
      let underWarranty = b.underWarranty ?? false;
      if (b.serial && b.underWarranty === undefined) {
        underWarranty = !!(await tx.serialUnit.findFirst({
          where: {
            tenantId: ctx.tenantId,
            serial: b.serial,
            warrantyUntil: { gte: new Date() },
          },
        }));
      }
      const job = await tx.job.create({
        data: {
          ...b,
          underWarranty,
          tenantId: ctx.tenantId,
          number: await nextNumber(tx, ctx.tenantId, 'JOB'),
          history: step(ctx, { history: [] }, 'RECEIVED'),
        },
      });
      if (b.technicianId)
        await notify(
          tx,
          ctx.tenantId,
          'Naya repair job',
          `${job.number}: ${job.item}`,
          { userId: b.technicianId },
        );
      await audit(
        tx,
        ctx,
        'CREATE',
        'job',
        job.id,
        `${job.number} ${job.item}`,
      );
      return job;
    });
  }

  @Post(':id/status')
  @Perm('jobs')
  status(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        status: z.enum(JOB_STATUS),
        note: zs.opt,
        approved: z.boolean().optional(),
        technicianId: zs.id.nullish(),
        estimate: zs.money.optional(),
        labourCharge: zs.money.optional(),
        promisedAt: zs.date.nullish(),
      }),
      body,
    );
    if (b.status === 'DELIVERED')
      throw new BadRequestException(
        'Dene ke liye "Bill banao aur do" use karein',
      );
    return this.db.$transaction(async (tx) => {
      const job = await this.load(tx, ctx, id);
      if (b.technicianId) await owned(tx, 'user', ctx.tenantId, b.technicianId);
      const labour = b.labourCharge ?? Number(job.labourCharge);
      const total = job.underWarranty ? 0 : r2(labour + Number(job.partsTotal));
      return tx.job.update({
        where: { id: job.id },
        data: {
          status: b.status,
          approved: b.approved,
          technicianId: b.technicianId ?? undefined,
          estimate: b.estimate,
          labourCharge: labour,
          total,
          promisedAt: b.promisedAt ?? undefined,
          history: step(ctx, job, b.status, b.note),
        },
      });
    });
  }

  @Post(':id/parts')
  @Perm('jobs')
  addPart(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        productId: zs.id,
        qty: zs.qty,
        price: zs.money.optional(),
        warehouseId: zs.id.nullish(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const job = await this.load(tx, ctx, id);
      const p = await owned(tx, 'product', ctx.tenantId, b.productId);
      if (p.tracking === 'SERIAL')
        throw new BadRequestException('Serial wala saman bill se bechein');
      if (p.tracking !== 'SERVICE') {
        const w = await defaultWarehouse(tx, ctx.tenantId, b.warehouseId);
        await takeStock(
          tx,
          ctx,
          { productId: p.id, warehouseId: w.id, type: 'REPAIR', refId: job.id },
          b.qty,
          { label: p.name },
        );
      }
      const price = b.price ?? Number(p.sellingPrice);
      const parts = [
        ...(job.parts as any[]),
        {
          productId: p.id,
          name: p.name,
          qty: b.qty,
          price,
          cost: Number(p.costPrice),
          taxRate: Number(p.taxRate),
        },
      ];
      const partsTotal = r2(parts.reduce((t, x) => t + x.qty * x.price, 0));
      const total = job.underWarranty
        ? 0
        : r2(Number(job.labourCharge) + partsTotal);
      return tx.job.update({
        where: { id: job.id },
        data: { parts, partsTotal, total },
      });
    });
  }

  /** Hand the item back: makes the service bill (parts + labour) and takes payment. */
  @Post(':id/deliver')
  @Perm('jobs')
  deliver(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        paid: zs.money.optional(),
        method: zs.method,
        warrantyMonths: z.coerce.number().int().min(0).max(60).default(0),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const job = await this.load(tx, ctx, id);
      let sale: any = null;
      if (Number(job.total) > 0) {
        const lines = [
          ...(job.parts as any[]).map((p) => ({
            name: `Part: ${p.name}`,
            qty: p.qty,
            price: p.price,
            taxRate: p.taxRate,
          })),
          ...(Number(job.labourCharge) > 0
            ? [
                {
                  name: `Repair majdoori (${job.number})`,
                  qty: 1,
                  price: Number(job.labourCharge),
                  taxRate: 0,
                },
              ]
            : []),
        ];
        sale = await this.sales.createIn(
          tx,
          ctx,
          saleSchema.parse({
            partyId: job.partyId,
            channel: 'SERVICE',
            lines,
            paid: b.paid,
            method: b.method,
          }),
        );
        // parts left stock when fitted, so carry their cost onto the service bill for profit reports
        const cost = r2(
          (job.parts as any[]).reduce((t, p) => t + p.qty * (p.cost ?? 0), 0),
        );
        await tx.sale.update({ where: { id: sale.id }, data: { cost } });
      }
      await tx.job.update({
        where: { id: job.id },
        data: {
          status: 'DELIVERED',
          deliveredAt: new Date(),
          paid: sale?.paid ?? 0,
          warrantyUntil: b.warrantyMonths
            ? addMonths(new Date(), b.warrantyMonths)
            : null,
          history: step(ctx, job, 'DELIVERED', sale?.number),
        },
      });
      return { ok: true, sale };
    });
  }
}
