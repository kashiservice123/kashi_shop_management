import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { audit, notify } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Perm } from '../common/auth';
import { CommsService } from '../comms/comms.service';
import { Db, Tx } from '../common/db';
import { shopSettings } from '../common/settings';
import { nextNumber, owned, parse, r2, startOfDay, zs } from '../common/util';
import { DECIDERS } from './approval.util';
import { CARRIERS, sendOtp } from './delivery.controller';
import { SalesService } from './sales.service';

const OPEN = ['PLANNED', 'LOADED', 'STARTED', 'RETURNED'];
const DONE = ['DELIVERED', 'FAILED', 'CANCELLED'];

/** Problems with a vehicle that stop it from going out. */
function vehicleProblems(v: any, weightKg: number) {
  const out: string[] = [];
  const today = startOfDay();
  if (v.status !== 'ACTIVE') out.push(`gaadi ${v.status} hai`);
  if (v.insuranceUntil && v.insuranceUntil < today)
    out.push('insurance khatam');
  if (v.pucUntil && v.pucUntil < today) out.push('PUC khatam');
  if (v.capacityKg && weightKg > v.capacityKg)
    out.push(`load ${weightKg} kg, gaadi ${v.capacityKg} kg tak`);
  return out;
}

/** Big orders by vehicle: plan, load by scan, start, stops, return, cash settlement. */
@Controller('trips')
export class TripsController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
    private readonly comms: CommsService,
  ) {}

  private async load(ctx: Ctx, id: string, tx: Tx = this.db) {
    const t = await owned(tx, 'trip', ctx.tenantId, parse(zs.id, id));
    if (CARRIERS.includes(ctx.role) && t.driverId !== ctx.userId)
      throw new NotFoundException('Trip nahi mili');
    return t;
  }

  private history(t: any, status: string, ctx: Ctx, note?: string) {
    return [
      ...(t.history as any[]),
      { status, note, by: ctx.name, at: new Date().toISOString() },
    ];
  }

  /** Has this driver a trip whose cash is not settled yet? */
  private unsettled(tx: Tx, tenantId: string, driverId: string, not?: string) {
    return tx.trip.findFirst({
      where: {
        tenantId,
        driverId,
        status: { in: ['STARTED', 'RETURNED'] },
        ...(not ? { id: { not } } : {}),
      },
    });
  }

  @Get()
  @Perm('delivery', 'tracking', 'vehicles')
  async list(@Me() ctx: Ctx) {
    const rows = await this.db.trip.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(CARRIERS.includes(ctx.role) ? { driverId: ctx.userId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const [drivers, vehicles] = await Promise.all([
      this.db.user.findMany({
        where: { id: { in: rows.map((r) => r.driverId) } },
        select: { id: true, name: true },
      }),
      this.db.vehicle.findMany({
        where: { tenantId: ctx.tenantId },
        select: { id: true, number: true },
      }),
    ]);
    return rows.map((r) => ({
      ...r,
      driver: drivers.find((d) => d.id === r.driverId)?.name,
      vehicle: vehicles.find((v) => v.id === r.vehicleId)?.number,
    }));
  }

  @Get(':id')
  @Perm('delivery', 'tracking', 'vehicles')
  async one(@Me() ctx: Ctx, @Param('id') id: string) {
    const t = await this.load(ctx, id);
    const stops = await this.db.delivery.findMany({
      where: { tenantId: ctx.tenantId, tripId: t.id },
      orderBy: { createdAt: 'asc' },
    });
    const parties = await this.db.party.findMany({
      where: { id: { in: stops.map((s) => s.partyId!).filter(Boolean) } },
      select: { id: true, name: true, phone: true },
    });
    const driver = CARRIERS.includes(ctx.role);
    return {
      ...t,
      stops: stops.map(({ otp, ...s }) => ({
        ...s,
        ...(driver ? {} : { otp }),
        party: parties.find((p) => p.id === s.partyId),
      })),
    };
  }

  /** The owner plans a trip: driver, vehicle, which orders. */
  @Post()
  @Perm('delivery')
  async plan(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        driverId: zs.id,
        vehicleId: zs.id.nullish(),
        deliveryIds: z.array(zs.id).min(1).max(100),
        ewayBill: z.string().trim().max(30).nullish(),
        notes: zs.opt,
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const t = ctx.tenantId;
      const driver = await owned(tx, 'user', t, b.driverId);
      if (!CARRIERS.includes(driver.role) || !driver.active)
        throw new BadRequestException('Driver chunein');
      const stops = await tx.delivery.findMany({
        where: { tenantId: t, id: { in: b.deliveryIds } },
      });
      if (stops.length !== b.deliveryIds.length)
        throw new BadRequestException('Kuch order nahi mile');
      for (const s of stops) {
        if (!['CREATED', 'PACKED', 'ASSIGNED'].includes(s.status))
          throw new BadRequestException(`${s.number} ${s.status} hai`);
        if (s.tripId) {
          const other = await tx.trip.findUnique({ where: { id: s.tripId } });
          if (other && OPEN.includes(other.status))
            throw new BadRequestException(
              `${s.number} pehle se trip ${other.number} mein hai`,
            );
        }
      }
      const weightKg = r2(stops.reduce((w, s) => w + (s.weightKg ?? 0), 0));
      const vehicle = b.vehicleId
        ? await owned(tx, 'vehicle', t, b.vehicleId)
        : null;
      const problems = vehicle ? vehicleProblems(vehicle, weightKg) : [];
      if (problems.length)
        throw new BadRequestException(
          `${vehicle.number}: ${problems.join(', ')}`,
        );
      const sales = await tx.sale.findMany({
        where: { id: { in: stops.map((s) => s.saleId!).filter(Boolean) } },
        select: { total: true },
      });
      const value = r2(sales.reduce((v, s) => v + Number(s.total), 0));
      const rules = await shopSettings(tx, t);
      const warnings: string[] = [];
      if (value > rules.ewayLimit && !b.ewayBill)
        warnings.push(
          `₹${value} ka maal: start se pehle e-way bill number chahiye`,
        );
      if (await this.unsettled(tx, t, driver.id))
        warnings.push(`${driver.name} ki pichhli trip ka hisaab baaki hai`);
      const trip = await tx.trip.create({
        data: {
          tenantId: t,
          number: await nextNumber(tx, t, 'TRP'),
          driverId: driver.id,
          vehicleId: vehicle?.id,
          ewayBill: b.ewayBill,
          value,
          weightKg,
          notes: b.notes,
          history: [
            { status: 'PLANNED', by: ctx.name, at: new Date().toISOString() },
          ],
        },
      });
      await tx.delivery.updateMany({
        where: { id: { in: stops.map((s) => s.id) } },
        data: {
          tripId: trip.id,
          driverId: driver.id,
          kind: 'TRIP',
          status: 'ASSIGNED',
          loadedAt: null,
        },
      });
      await notify(
        tx,
        t,
        'Nayi trip',
        `${trip.number}: ${stops.length} stop, ₹${value}`,
        { userId: driver.id },
      );
      await audit(tx, ctx, 'TRIP_PLAN', 'trip', trip.id, trip.number);
      return { ...trip, warnings };
    });
  }

  /** The driver scans each packet onto the vehicle. */
  @Post(':id/load')
  @Perm('tracking', 'delivery')
  @AlwaysWritable()
  async scan(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ code: z.string().trim().min(1).max(60) }), body);
    const t = await this.load(ctx, id);
    if (!['PLANNED', 'LOADED'].includes(t.status))
      throw new BadRequestException('Load sirf start se pehle');
    // the label carries the order number; an id works too
    const stop = await this.db.delivery.findFirst({
      where: {
        tenantId: ctx.tenantId,
        OR: [
          { number: b.code },
          ...(zs.id.safeParse(b.code).success ? [{ id: b.code }] : []),
        ],
      },
    });
    if (!stop || stop.tripId !== t.id)
      throw new BadRequestException('Ye packet is trip ka nahi hai');
    await this.db.delivery.update({
      where: { id: stop.id },
      data: { loadedAt: new Date() },
    });
    const left = await this.db.delivery.count({
      where: { tripId: t.id, loadedAt: null },
    });
    if (!left && t.status === 'PLANNED')
      await this.db.trip.update({
        where: { id: t.id },
        data: { status: 'LOADED', history: this.history(t, 'LOADED', ctx) },
      });
    return { number: stop.number, left };
  }

  /** Start only with everything loaded, papers valid, e-way bill if needed and old cash settled. */
  @Post(':id/start')
  @Perm('tracking', 'delivery')
  @AlwaysWritable()
  async start(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        startKm: z.coerce.number().min(0).max(1e8),
        ewayBill: z.string().trim().max(30).nullish(),
      }),
      body,
    );
    const stops = await this.db.$transaction(async (tx) => {
      const t = await this.load(ctx, id, tx);
      if (t.status !== 'LOADED')
        throw new BadRequestException(
          t.status === 'PLANNED'
            ? 'Pehle har packet scan karke gaadi mein rakhein'
            : `Trip ${t.status} hai`,
        );
      const rules = await shopSettings(tx, ctx.tenantId);
      const eway = b.ewayBill ?? t.ewayBill;
      if (Number(t.value) > rules.ewayLimit && !eway)
        throw new BadRequestException(
          `₹${Number(t.value)} ka maal: e-way bill number bharein`,
        );
      if (t.vehicleId) {
        const v = await tx.vehicle.findUniqueOrThrow({
          where: { id: t.vehicleId },
        });
        const problems = vehicleProblems(v, t.weightKg);
        if (problems.length)
          throw new BadRequestException(`Gaadi: ${problems.join(', ')}`);
      }
      if (
        rules.lockUnsettledDriver &&
        (await this.unsettled(tx, ctx.tenantId, t.driverId, t.id))
      )
        throw new BadRequestException(
          'Pichhli trip ka cash jama nahi hua. Pehle office mein hisaab karein.',
        );
      const claim = await tx.trip.updateMany({
        where: { id: t.id, status: 'LOADED' },
        data: {
          status: 'STARTED',
          startKm: b.startKm,
          ewayBill: eway,
          startedAt: new Date(),
          history: this.history(t, 'STARTED', ctx, `${b.startKm} km`),
        },
      });
      if (!claim.count) throw new BadRequestException('Trip shuru ho chuki');
      const rows = await tx.delivery.findMany({ where: { tripId: t.id } });
      for (const d of rows)
        await tx.delivery.update({
          where: { id: d.id },
          data: {
            status: 'ON_WAY',
            history: [
              ...(d.history as any[]),
              { status: 'ON_WAY', at: new Date().toISOString(), by: ctx.name },
            ],
          },
        });
      return rows;
    });
    for (const d of stops) void sendOtp(this.db, this.comms, ctx.tenantId, d);
    return { ok: true, stops: stops.length };
  }

  /** Back at the shop: end km, fuel and expenses; cash expected is worked out. */
  @Post(':id/return')
  @Perm('tracking', 'delivery')
  @AlwaysWritable()
  async back(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        endKm: z.coerce.number().min(0).max(1e8),
        fuel: zs.money.default(0),
        expenses: z
          .array(z.object({ label: zs.text, amount: zs.qty }))
          .max(30)
          .default([]),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const t = await this.load(ctx, id, tx);
      if (t.status !== 'STARTED')
        throw new BadRequestException('Trip chal nahi rahi');
      if (t.startKm != null && b.endKm < t.startKm)
        throw new BadRequestException('End km start se kam nahi ho sakta');
      const stops = await tx.delivery.findMany({ where: { tripId: t.id } });
      const open = stops.filter((s) => !DONE.includes(s.status));
      if (open.length)
        throw new BadRequestException(
          `${open.map((s) => s.number).join(', ')} ka status bharein (diya / nahi diya)`,
        );
      const spent = r2(b.fuel + b.expenses.reduce((s, e) => s + e.amount, 0));
      const collected = r2(
        stops
          .filter((s) => (s.cashMethod ?? 'CASH') === 'CASH')
          .reduce((c, s) => c + Number(s.cashCollected), 0),
      );
      const vehicle = t.vehicleId
        ? await tx.vehicle.findUnique({ where: { id: t.vehicleId } })
        : null;
      for (const e of [
        ...(b.fuel ? [{ label: 'Fuel', amount: b.fuel }] : []),
        ...b.expenses,
      ])
        await tx.expense.create({
          data: {
            tenantId: ctx.tenantId,
            label: [vehicle?.number, t.number, e.label, ctx.name]
              .filter(Boolean)
              .join(' · '),
            category: 'Vehicle',
            amount: e.amount,
          },
        });
      const km = t.startKm != null ? r2(b.endKm - t.startKm) : null;
      await tx.trip.update({
        where: { id: t.id },
        data: {
          status: 'RETURNED',
          endKm: b.endKm,
          fuel: b.fuel,
          expenses: spent,
          cashCollected: collected,
          cashExpected: r2(collected - spent),
          returnedAt: new Date(),
          history: this.history(
            t,
            'RETURNED',
            ctx,
            km != null ? `${km} km` : undefined,
          ),
        },
      });
      return { collected, spent, expected: r2(collected - spent), km };
    });
  }

  /** Office counts the driver's cash; a gap goes on the driver's khata. */
  @Post(':id/settle')
  @Perm('cash', 'delivery')
  async settle(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    if (CARRIERS.includes(ctx.role))
      throw new ForbiddenException('Hisaab office karta hai');
    const b = parse(z.object({ counted: zs.money, note: zs.opt }), body);
    return this.db.$transaction(async (tx) => {
      const t = await this.load(ctx, id, tx);
      if (t.status !== 'RETURNED')
        throw new BadRequestException('Trip wapas aane ke baad hisaab');
      const diff = r2(b.counted - Number(t.cashExpected));
      const pending = await tx.delivery.count({
        where: { tripId: t.id, returnStatus: 'PENDING' },
      });
      const shift = await tx.shift.findFirst({
        where: { tenantId: ctx.tenantId, userId: ctx.userId, status: 'OPEN' },
        select: { id: true },
      });
      await tx.delivery.updateMany({
        where: { tripId: t.id, status: 'DELIVERED' },
        data: { cashDeposited: true },
      });
      // the driver owed the COD; cash handed in and allowed expenses clear it, the rest stays owed
      const cleared = r2(b.counted + Number(t.expenses));
      if (cleared > 0)
        await tx.staffLedger.create({
          data: {
            tenantId: ctx.tenantId,
            userId: t.driverId,
            amount: -cleared,
            reason: `Trip ${t.number}: jama ₹${b.counted}, kharcha ₹${Number(t.expenses)}`,
            refId: t.id,
            byName: ctx.name,
            shiftId: shift?.id,
          },
        });
      await tx.trip.update({
        where: { id: t.id },
        data: {
          status: pending ? 'SETTLED' : 'CLOSED',
          cashDeposited: b.counted,
          cashDiff: diff,
          settledAt: new Date(),
          notes: b.note ?? t.notes,
          history: this.history(
            t,
            pending ? 'SETTLED' : 'CLOSED',
            ctx,
            `farq ₹${diff}`,
          ),
        },
      });
      if (diff !== 0)
        await notify(
          tx,
          ctx.tenantId,
          'Trip cash mein farq',
          `${t.number}: hona ₹${Number(t.cashExpected)}, mila ₹${b.counted}`,
          { role: 'OWNER' },
        );
      await audit(tx, ctx, 'TRIP_SETTLE', 'trip', t.id, `farq ₹${diff}`);
      return { diff, status: pending ? 'SETTLED' : 'CLOSED' };
    });
  }

  @Post(':id/cancel')
  @Perm('delivery')
  async cancel(@Me() ctx: Ctx, @Param('id') id: string) {
    if (!DECIDERS.includes(ctx.role))
      throw new ForbiddenException('Trip malik ya manager cancel kare');
    return this.db.$transaction(async (tx) => {
      const t = await this.load(ctx, id, tx);
      if (!['PLANNED', 'LOADED'].includes(t.status))
        throw new BadRequestException('Chalu trip cancel nahi hoti');
      await tx.trip.update({
        where: { id: t.id },
        data: {
          status: 'CANCELLED',
          history: this.history(t, 'CANCELLED', ctx),
        },
      });
      await tx.delivery.updateMany({
        where: { tripId: t.id },
        data: { tripId: null, status: 'CREATED', loadedAt: null },
      });
      return { ok: true };
    });
  }
}
