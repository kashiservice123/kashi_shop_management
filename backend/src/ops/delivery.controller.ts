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
import { AlwaysWritable, type Ctx, Me, Perm } from '../common/auth';
import { CommsService } from '../comms/comms.service';
import { Db } from '../common/db';
import { distanceKm, owned, parse, r2, zs } from '../common/util';
import { SalesService } from './sales.service';

export const DELIVERY_STATUS = [
  'CREATED',
  'PACKED',
  'ASSIGNED',
  'ON_WAY',
  'NEAR',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
] as const;
const coords = {
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
};

@Controller('delivery')
export class DeliveryController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
    private readonly comms: CommsService,
  ) {}

  /** Drivers only see their own trips, and never the customer's OTP. */
  @Get()
  @Perm('delivery', 'tracking', 'pack')
  async list(@Me() ctx: Ctx) {
    const driver = ctx.role === 'DRIVER';
    const rows = await this.db.delivery.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(driver ? { driverId: ctx.userId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const lines = await this.db.saleLine.findMany({
      where: {
        tenantId: ctx.tenantId,
        saleId: {
          in: rows
            .filter((r) => r.status === 'CREATED' && r.saleId)
            .map((r) => r.saleId!),
        },
      },
      select: {
        id: true,
        saleId: true,
        name: true,
        quantity: true,
        freeQty: true,
      },
    });
    const [parties, drivers] = await Promise.all([
      this.db.party.findMany({
        where: { id: { in: rows.map((r) => r.partyId!).filter(Boolean) } },
        select: { id: true, name: true, phone: true },
      }),
      this.db.user.findMany({
        where: { tenantId: ctx.tenantId, role: 'DRIVER' },
        select: { id: true, name: true },
      }),
    ]);
    return rows.map(({ otp, ...r }) => ({
      ...r,
      ...(driver ? {} : { otp }),
      party: parties.find((p) => p.id === r.partyId),
      driver: drivers.find((d) => d.id === r.driverId)?.name,
      items: lines.filter((l) => l.saleId === r.saleId),
    }));
  }

  @Get('drivers')
  @Perm('delivery')
  async drivers(@Me() ctx: Ctx) {
    const tenant = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    const drivers = await this.db.user.findMany({
      where: {
        tenantId: ctx.tenantId,
        role: 'DRIVER',
        active: true,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        phone: true,
        lastLat: true,
        lastLng: true,
        lastSeenAt: true,
      },
    });
    return {
      shop: {
        name: tenant.name,
        lat: tenant.lat,
        lng: tenant.lng,
        radiusKm: tenant.deliveryRadiusKm,
      },
      drivers: drivers.map((d) => ({
        ...d,
        km:
          tenant.lat != null && d.lastLat != null
            ? distanceKm(tenant.lat, tenant.lng!, d.lastLat, d.lastLng!)
            : null,
      })),
    };
  }

  @Post()
  @Perm('delivery')
  create(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        saleId: zs.id.nullish(),
        partyId: zs.id.nullish(),
        address: zs.text,
        lat: coords.lat.nullish(),
        lng: coords.lng.nullish(),
        driverId: zs.id.nullish(),
        cash: zs.money.default(0),
        force: z.boolean().optional(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      if (b.saleId) await owned(tx, 'sale', ctx.tenantId, b.saleId);
      if (b.partyId) await owned(tx, 'party', ctx.tenantId, b.partyId);
      return this.sales.createDelivery(tx, ctx, {
        ...b,
        saleId: b.saleId ?? undefined,
        partyId: b.partyId ?? undefined,
      });
    });
  }

  private async load(ctx: Ctx, id: string) {
    const d = await owned(this.db, 'delivery', ctx.tenantId, parse(zs.id, id));
    if (ctx.role === 'DRIVER' && d.driverId !== ctx.userId)
      throw new NotFoundException('Delivery nahi mili');
    return d;
  }

  @Post(':id/status')
  @Perm('delivery', 'tracking', 'pack')
  @AlwaysWritable()
  async status(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        status: z.enum(DELIVERY_STATUS),
        driverId: zs.id.nullish(),
        otp: z.string().max(8).optional(),
        cash: zs.money.optional(),
        note: zs.opt,
      }),
      body,
    );
    const d = await this.load(ctx, id);
    if (['DELIVERED', 'CANCELLED'].includes(d.status))
      throw new BadRequestException('Ye delivery band ho chuki');
    if (
      ctx.role === 'DRIVER' &&
      !['ON_WAY', 'NEAR', 'DELIVERED', 'FAILED'].includes(b.status)
    )
      throw new BadRequestException('Driver ye status nahi laga sakta');
    if (b.driverId) await owned(this.db, 'user', ctx.tenantId, b.driverId);
    if (b.status === 'DELIVERED' && b.otp !== d.otp)
      throw new BadRequestException('OTP galat hai. Customer se poochhein.');
    const cash =
      b.status === 'DELIVERED' ? (b.cash ?? Number(d.cashToCollect)) : 0;
    await this.db.$transaction(async (tx) => {
      const claim = await tx.delivery.updateMany({
        where: { id: d.id, status: d.status },
        data: {
          status: b.status,
          driverId: b.driverId ?? undefined,
          cashCollected: cash,
          deliveredAt: b.status === 'DELIVERED' ? new Date() : null,
          history: [
            ...(d.history as any[]),
            {
              status: b.status,
              note: b.note,
              at: new Date().toISOString(),
              by: ctx.name,
            },
          ],
        },
      });
      if (!claim.count)
        throw new BadRequestException('Status abhi badla hai, dobara dekhein');
      if (b.driverId)
        await notify(
          tx,
          ctx.tenantId,
          'Nayi delivery',
          `${d.number}: ${d.address}`,
          { userId: b.driverId },
        );
      if (b.status === 'DELIVERED' && cash > 0 && d.partyId)
        await this.sales.receive(tx, ctx, {
          partyId: d.partyId,
          amount: cash,
          method: 'CASH',
          saleId: d.saleId ?? undefined,
          note: `Delivery ${d.number}`,
        });
      if (b.status === 'FAILED')
        await notify(
          tx,
          ctx.tenantId,
          'Delivery nahi hui',
          `${d.number}: ${b.note ?? ''}`,
          { role: 'MANAGER' },
        );
    });
    if (b.status === 'ON_WAY' && d.partyId) void this.sendOtp(ctx.tenantId, d);
    return { ok: true };
  }

  private async sendOtp(tenantId: string, d: any) {
    try {
      if (!(await this.comms.settings(tenantId)).autoOtp) return;
      const party = await owned(this.db, 'party', tenantId, d.partyId);
      const web = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(
        ',',
      )[0];
      await this.comms.notifyPerson(
        tenantId,
        party,
        `Delivery ${d.number} raaste mein`,
        `Aapka saman nikal chuka hai. Milne par OTP ${d.otp} batayein. Track: ${web}/track/${d.trackToken}`,
      );
    } catch {
      // logged by the sender
    }
  }

  /** The driver's phone reports its position; nearby trips are marked automatically. */
  @Post('ping')
  @Perm('tracking')
  @AlwaysWritable()
  async ping(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object(coords), body);
    await this.db.user.update({
      where: { id: ctx.userId },
      data: { lastLat: b.lat, lastLng: b.lng, lastSeenAt: new Date() },
    });
    const trips = await this.db.delivery.findMany({
      where: {
        tenantId: ctx.tenantId,
        driverId: ctx.userId,
        status: 'ON_WAY',
        lat: { not: null },
      },
    });
    let near = 0;
    for (const t of trips) {
      if (distanceKm(b.lat, b.lng, t.lat!, t.lng!) > 0.5) continue;
      await this.db.delivery.update({
        where: { id: t.id },
        data: {
          status: 'NEAR',
          history: [
            ...(t.history as any[]),
            { status: 'NEAR', at: new Date().toISOString(), by: 'GPS' },
          ],
        },
      });
      near++;
    }
    return { near };
  }

  @Post('sos')
  @Perm('tracking')
  @AlwaysWritable()
  async sos(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ message: zs.text }), body);
    await notify(this.db, ctx.tenantId, `SOS: ${ctx.name}`, b.message, {
      role: 'OWNER',
    });
    await audit(this.db, ctx, 'SOS', 'delivery', undefined, b.message);
    return { ok: true };
  }

  /** Fuel, repair and other vehicle spending, logged by the driver. */
  @Post('vehicle-expense')
  @Perm('tracking', 'vehicles')
  @AlwaysWritable()
  async vehicleExpense(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        work: zs.text,
        km: z.coerce.number().min(0).max(10_000_000).optional(),
        amount: zs.qty,
        vehicleId: zs.id.nullish(),
      }),
      body,
    );
    const v = b.vehicleId
      ? await owned(this.db, 'vehicle', ctx.tenantId, b.vehicleId)
      : null;
    const label = [v?.number, b.work, b.km ? `${b.km} km` : null, ctx.name]
      .filter(Boolean)
      .join(' · ');
    await this.db.expense.create({
      data: {
        tenantId: ctx.tenantId,
        label,
        category: 'Vehicle',
        amount: b.amount,
      },
    });
    return { ok: true };
  }

  @Get('vehicle-expense')
  @Perm('tracking', 'vehicles')
  async vehicleExpenses(@Me() ctx: Ctx) {
    const [vehicles, expenses] = await Promise.all([
      this.db.vehicle.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null },
        select: { id: true, number: true },
      }),
      this.db.expense.findMany({
        where: {
          tenantId: ctx.tenantId,
          category: 'Vehicle',
          deletedAt: null,
          ...(ctx.role === 'DRIVER' ? { label: { endsWith: ctx.name } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    ]);
    return { vehicles, expenses };
  }

  @Post(':id/deposit')
  @Perm('cash')
  async deposit(@Me() ctx: Ctx, @Param('id') id: string) {
    const d = await this.load(ctx, id);
    await this.db.delivery.update({
      where: { id: d.id },
      data: { cashDeposited: true },
    });
    await audit(
      this.db,
      ctx,
      'CASH_DEPOSIT',
      'delivery',
      d.id,
      `${d.number} ₹${r2(Number(d.cashCollected))}`,
    );
    return { ok: true };
  }
}
