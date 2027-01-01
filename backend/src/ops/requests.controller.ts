import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { audit, notify } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Perm, Roles } from '../common/auth';
import { Db } from '../common/db';
import { nextNumber, owned, parse, zs } from '../common/util';

const STATUS = ['PENDING', 'APPROVED', 'REJECTED', 'PICKED', 'DONE'] as const;

/** Customer return / complaint and supplier claim requests, from the portal to the shop. */
@Controller('requests')
export class RequestsController {
  constructor(private readonly db: Db) {}

  private async withNames(ctx: Ctx, rows: any[]) {
    const [parties, drivers] = await Promise.all([
      this.db.party.findMany({
        where: { id: { in: rows.map((r) => r.partyId) } },
        select: { id: true, name: true, phone: true, address: true },
      }),
      this.db.user.findMany({
        where: {
          tenantId: ctx.tenantId,
          role: { in: ['DRIVER', 'DELIVERY_BOY'] },
        },
        select: { id: true, name: true },
      }),
    ]);
    return rows.map((r) => ({
      ...r,
      party: parties.find((p) => p.id === r.partyId),
      driver: drivers.find((d) => d.id === r.driverId)?.name,
    }));
  }

  @Get()
  @Perm('requests')
  async list(@Me() ctx: Ctx) {
    return this.withNames(
      ctx,
      await this.db.serviceRequest.findMany({
        where: { tenantId: ctx.tenantId },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
    );
  }

  @Get('mine')
  @Roles('CUSTOMER', 'SUPPLIER')
  mine(@Me() ctx: Ctx) {
    return this.db.serviceRequest.findMany({
      where: { tenantId: ctx.tenantId, partyId: ctx.partyId! },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Post('mine')
  @Roles('CUSTOMER', 'SUPPLIER')
  async create(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        refId: zs.id.nullish(),
        message: z.string().trim().min(3).max(1000),
      }),
      body,
    );
    const type = ctx.role === 'CUSTOMER' ? 'RETURN' : 'CLAIM';
    if (!ctx.partyId) throw new BadRequestException('Khata juda nahi');
    if (b.refId) {
      const where = { id: b.refId, tenantId: ctx.tenantId };
      const found =
        type === 'RETURN'
          ? await this.db.sale.findFirst({
              where: { ...where, partyId: ctx.partyId },
            })
          : await this.db.purchase.findFirst({
              where: { ...where, supplierId: ctx.partyId },
            });
      if (!found) throw new NotFoundException('Bill / order nahi mila');
    }
    return this.db.$transaction(async (tx) => {
      const row = await tx.serviceRequest.create({
        data: {
          tenantId: ctx.tenantId,
          number: await nextNumber(tx, ctx.tenantId, 'REQ'),
          type,
          partyId: ctx.partyId!,
          refId: b.refId,
          message: b.message,
        },
      });
      await notify(
        tx,
        ctx.tenantId,
        type === 'RETURN' ? 'Return / shikayat' : 'Supplier claim',
        `${ctx.name}: ${b.message}`,
        { role: 'OWNER' },
      );
      return row;
    });
  }

  @Post(':id/decide')
  @Perm('requests')
  async decide(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        status: z.enum(STATUS),
        reply: zs.opt,
        driverId: zs.id.nullish(),
      }),
      body,
    );
    const row = await owned(
      this.db,
      'serviceRequest',
      ctx.tenantId,
      parse(zs.id, id),
    );
    if (b.driverId) await owned(this.db, 'user', ctx.tenantId, b.driverId);
    await this.db.serviceRequest.update({
      where: { id: row.id },
      data: {
        status: b.status,
        reply: b.reply ?? undefined,
        driverId: b.driverId ?? undefined,
      },
    });
    if (b.driverId)
      await notify(
        this.db,
        ctx.tenantId,
        'Return pickup',
        `${row.number} lana hai`,
        { userId: b.driverId },
      );
    await audit(
      this.db,
      ctx,
      'REQUEST',
      'request',
      row.id,
      `${row.number} ${b.status}`,
    );
    return { ok: true };
  }

  @Get('pickups')
  @Perm('tracking')
  async pickups(@Me() ctx: Ctx) {
    return this.withNames(
      ctx,
      await this.db.serviceRequest.findMany({
        where: {
          tenantId: ctx.tenantId,
          type: 'RETURN',
          driverId: ctx.userId,
          status: 'APPROVED',
        },
      }),
    );
  }

  @Post('pickups/:id')
  @Perm('tracking')
  @AlwaysWritable()
  async picked(@Me() ctx: Ctx, @Param('id') id: string) {
    const res = await this.db.serviceRequest.updateMany({
      where: {
        id: parse(zs.id, id),
        tenantId: ctx.tenantId,
        driverId: ctx.userId,
        status: 'APPROVED',
      },
      data: { status: 'PICKED' },
    });
    if (!res.count) throw new NotFoundException('Pickup nahi mila');
    return { ok: true };
  }
}
