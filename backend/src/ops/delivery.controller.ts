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
import { distanceKm, owned, parse, r2, today, zs } from '../common/util';
import { shopSettings } from '../common/settings';
import { SalesService } from './sales.service';

/** Tells the customer the order left, with the OTP and the tracking link. */
export async function sendOtp(
  db: Db,
  comms: CommsService,
  tenantId: string,
  d: {
    partyId: string | null;
    number: string;
    otp: string;
    trackToken: string;
  },
) {
  try {
    if (!d.partyId || !(await comms.settings(tenantId)).autoOtp) return;
    const party = await owned(db, 'party', tenantId, d.partyId);
    const web = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(
      ',',
    )[0];
    await comms.notifyPerson(
      tenantId,
      party,
      `Delivery ${d.number} raaste mein`,
      `Aapka saman nikal chuka hai. Milne par OTP ${d.otp} batayein. Track: ${web}/track/${d.trackToken}`,
    );
  } catch {
    // logged by the sender
  }
}

/** Staff who carry goods and cash to customers. */
export const CARRIERS = ['DRIVER', 'DELIVERY_BOY'];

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
    const driver = CARRIERS.includes(ctx.role);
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
            .filter(
              (r) =>
                !['DELIVERED', 'CANCELLED', 'FAILED'].includes(r.status) &&
                r.saleId,
            )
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
        where: { tenantId: ctx.tenantId, role: { in: CARRIERS } },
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
        role: { in: CARRIERS },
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
    if (CARRIERS.includes(ctx.role) && d.driverId !== ctx.userId)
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
        weightKg: z.coerce.number().min(0).max(100000).optional(),
        /** UPI only to the shop's own QR; cheque with its number */
        method: z.enum(['CASH', 'UPI', 'CHEQUE']).default('CASH'),
        reference: zs.opt,
      }),
      body,
    );
    if (b.method === 'CHEQUE' && b.status === 'DELIVERED' && !b.reference)
      throw new BadRequestException('Cheque number likhein');
    const d = await this.load(ctx, id);
    if (['DELIVERED', 'CANCELLED'].includes(d.status))
      throw new BadRequestException('Ye delivery band ho chuki');
    if (
      CARRIERS.includes(ctx.role) &&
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
          cashMethod:
            b.status === 'DELIVERED' && cash > 0 ? b.method : undefined,
          ...(b.status === 'PACKED'
            ? { packedAt: new Date(), weightKg: b.weightKg }
            : {}),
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
      // cash in a delivery person's hand is owed to the shop until deposited
      const carrier = b.driverId ?? d.driverId;
      if (
        b.status === 'DELIVERED' &&
        cash > 0 &&
        carrier &&
        b.method === 'CASH'
      )
        await tx.staffLedger.create({
          data: {
            tenantId: ctx.tenantId,
            userId: carrier,
            amount: cash,
            reason: `COD ${d.number}`,
            refId: d.id,
            byName: ctx.name,
          },
        });
      if (b.status === 'DELIVERED' && cash > 0 && d.partyId)
        await this.sales.receive(tx, ctx, {
          partyId: d.partyId,
          amount: cash,
          method: b.method,
          reference: b.reference,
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
    const warning =
      b.status === 'DELIVERED' ? await this.cashAlert(ctx, d.driverId) : null;
    return { ok: true, warning };
  }

  /** Past the shop's cash-in-hand limit the carrier should deposit before the next stop. */
  private async cashAlert(ctx: Ctx, userId: string | null) {
    if (!userId) return null;
    const rules = await shopSettings(this.db, ctx.tenantId);
    const held = await this.db.delivery.aggregate({
      where: {
        tenantId: ctx.tenantId,
        driverId: userId,
        status: 'DELIVERED',
        cashDeposited: false,
        cashMethod: 'CASH',
      },
      _sum: { cashCollected: true },
    });
    const inHand = r2(Number(held._sum.cashCollected ?? 0));
    if (inHand <= rules.codLimit) return null;
    await notify(
      this.db,
      ctx.tenantId,
      'Cash limit paar',
      `Delivery wale ke paas ₹${inHand} cash (limit ₹${rules.codLimit})`,
      { role: 'OWNER', key: `codlimit:${userId}:${today()}` },
    );
    return `Aapke paas ₹${inHand} cash hai (limit ₹${rules.codLimit}). Pehle jama karein.`;
  }

  /**
   * Not everything went as planned: customer took part of the order, refused it, or was not home.
   * Whatever comes back waits for the godown to count it; the bill is reduced at once.
   */
  @Post(':id/outcome')
  @Perm('delivery', 'tracking')
  @AlwaysWritable()
  async outcome(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({
        result: z.enum(['PARTIAL', 'REJECTED', 'NOT_HOME']),
        returned: z
          .array(z.object({ lineId: zs.id, qty: zs.qty }))
          .max(200)
          .default([]),
        reason: z.string().trim().min(3, 'wajah likhein').max(300),
        proof: z.string().trim().max(500).nullish(),
        otp: z.string().max(8).optional(),
        cash: zs.money.optional(),
        method: z.enum(['CASH', 'UPI', 'CHEQUE']).default('CASH'),
        reference: zs.opt,
      }),
      body,
    );
    const d = await this.load(ctx, id);
    if (!['ASSIGNED', 'ON_WAY', 'NEAR', 'PACKED'].includes(d.status))
      throw new BadRequestException(`Delivery ${d.status} hai`);
    const log = (status: string) => [
      ...(d.history as any[]),
      { status, note: b.reason, at: new Date().toISOString(), by: ctx.name },
    ];
    if (b.result === 'NOT_HOME') {
      const attempts = d.attempts + 1;
      if (attempts < 2) {
        await this.db.delivery.update({
          where: { id: d.id },
          data: { attempts, status: 'ASSIGNED', history: log('NOT_HOME') },
        });
        return { ok: true, attempts, retry: true };
      }
    }
    if (b.result === 'REJECTED' && !b.proof)
      throw new BadRequestException('Mana karne par photo / saboot zaroori');
    if (b.result === 'PARTIAL' && b.otp !== d.otp)
      throw new BadRequestException('OTP galat hai. Customer se poochhein.');
    const lines = d.saleId
      ? await this.db.saleLine.findMany({ where: { saleId: d.saleId } })
      : [];
    const back =
      b.result === 'PARTIAL'
        ? b.returned.map((r) => {
            const l = lines.find((x) => x.id === r.lineId);
            if (!l) throw new BadRequestException('Item is order mein nahi');
            return { l, qty: r.qty };
          })
        : lines
            .map((l) => ({
              l,
              qty: Number(l.quantity) - Number(l.returnedQty),
            }))
            .filter((x) => x.qty > 0);
    if (b.result === 'PARTIAL' && !back.length)
      throw new BadRequestException('Kya wapas aaya, chunein');
    let returnedValue = 0;
    if (d.saleId && back.length) {
      const sale = await this.db.sale.findUniqueOrThrow({
        where: { id: d.saleId },
      });
      const res = await this.sales.giveBack(
        ctx,
        d.saleId,
        {
          lines: back.map((x) => ({
            lineId: x.l.id,
            qty: x.qty,
            damaged: true,
          })),
          refundMode: sale.partyId ? 'KHATA' : 'CASH',
          reason: `Delivery ${d.number}: ${b.reason}`,
        },
        { system: true },
      );
      returnedValue = Number(res.amount);
    }
    const cash =
      b.result === 'PARTIAL'
        ? (b.cash ?? Math.max(0, r2(Number(d.cashToCollect) - returnedValue)))
        : 0;
    const returnLines = back.map((x) => ({
      productId: x.l.productId,
      name: x.l.name,
      qty: x.qty,
      batchNo: x.l.batchNo?.split(', ')[0] ?? '',
      price: r2(Number(x.l.total) / Number(x.l.quantity)),
    }));
    await this.db.$transaction(async (tx) => {
      await tx.delivery.update({
        where: { id: d.id },
        data: {
          status: b.result === 'PARTIAL' ? 'DELIVERED' : 'FAILED',
          attempts: d.attempts + (b.result === 'NOT_HOME' ? 1 : 0),
          proof: b.proof,
          cashCollected: cash,
          cashMethod: cash > 0 ? b.method : null,
          deliveredAt: b.result === 'PARTIAL' ? new Date() : null,
          returnStatus: returnLines.some((r) => r.productId)
            ? 'PENDING'
            : 'NONE',
          returnLines: returnLines.filter((r) => r.productId),
          history: log(b.result),
        },
      });
      if (cash > 0 && d.partyId)
        await this.sales.receive(tx, ctx, {
          partyId: d.partyId,
          amount: cash,
          method: b.method,
          reference: b.reference,
          saleId: d.saleId ?? undefined,
          note: `Delivery ${d.number}`,
        });
      if (cash > 0 && d.driverId && b.method === 'CASH')
        await tx.staffLedger.create({
          data: {
            tenantId: ctx.tenantId,
            userId: d.driverId,
            amount: cash,
            reason: `COD ${d.number}`,
            refId: d.id,
            byName: ctx.name,
          },
        });
      await notify(
        tx,
        ctx.tenantId,
        b.result === 'PARTIAL' ? 'Aadhi delivery' : 'Delivery wapas',
        `${d.number}: ${b.reason}`,
        { role: 'OWNER' },
      );
    });
    return { ok: true, returnedValue, cash };
  }

  private sendOtp(tenantId: string, d: any) {
    return sendOtp(this.db, this.comms, tenantId, d);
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
          ...(CARRIERS.includes(ctx.role)
            ? { label: { endsWith: ctx.name } }
            : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    ]);
    return { vehicles, expenses };
  }

  /** The delivery boy hands one order's COD in at the counter; a shortfall stays on their khata. */
  @Post(':id/deposit')
  @Perm('cash')
  async deposit(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(z.object({ amount: zs.money.optional() }), body);
    const d = await this.load(ctx, id);
    if (d.status !== 'DELIVERED')
      throw new BadRequestException('Pehle delivery poori ho');
    const amount = b.amount ?? Number(d.cashCollected);
    await this.db.$transaction(async (tx) => {
      const claim = await tx.delivery.updateMany({
        where: { id: d.id, cashDeposited: false },
        data: { cashDeposited: true },
      });
      if (!claim.count) throw new BadRequestException('Ye cash jama ho chuka');
      if (d.driverId && amount > 0)
        await tx.staffLedger.create({
          data: {
            tenantId: ctx.tenantId,
            userId: d.driverId,
            amount: -amount,
            reason: `Jama ${d.number}`,
            refId: d.id,
            byName: ctx.name,
            shiftId: await this.shiftOf(tx, ctx),
          },
        });
      await audit(
        tx,
        ctx,
        'CASH_DEPOSIT',
        'delivery',
        d.id,
        `${d.number} ₹${r2(amount)} (liya tha ₹${r2(Number(d.cashCollected))})`,
      );
    });
    const short = r2(Number(d.cashCollected) - amount);
    if (short > 0 && d.driverId)
      await notify(
        this.db,
        ctx.tenantId,
        'COD kam jama',
        `${d.number}: ₹${short} kam, khate mein likha`,
        { role: 'OWNER' },
      );
    return { ok: true, short };
  }

  private async shiftOf(tx: any, ctx: Ctx) {
    const s = await tx.shift.findFirst({
      where: { tenantId: ctx.tenantId, userId: ctx.userId, status: 'OPEN' },
      select: { id: true },
    });
    return (s?.id as string | undefined) ?? null;
  }

  /** What each delivery person holds: undeposited COD and their khata balance. */
  @Get('cash')
  @Perm('cash', 'delivery')
  async cashInHand(@Me() ctx: Ctx) {
    const [pending, ledger, people] = await Promise.all([
      this.db.delivery.findMany({
        where: {
          tenantId: ctx.tenantId,
          status: 'DELIVERED',
          cashDeposited: false,
          cashCollected: { gt: 0 },
        },
        select: {
          id: true,
          number: true,
          driverId: true,
          cashCollected: true,
          deliveredAt: true,
        },
      }),
      this.db.staffLedger.groupBy({
        by: ['userId'],
        where: { tenantId: ctx.tenantId },
        _sum: { amount: true },
      }),
      this.db.user.findMany({
        where: {
          tenantId: ctx.tenantId,
          role: { in: CARRIERS },
          deletedAt: null,
        },
        select: { id: true, name: true, role: true, phone: true },
      }),
    ]);
    return people.map((p) => ({
      ...p,
      orders: pending.filter((d) => d.driverId === p.id),
      inHand: r2(
        pending
          .filter((d) => d.driverId === p.id)
          .reduce((t, d) => t + Number(d.cashCollected), 0),
      ),
      khata: r2(
        Number(ledger.find((l) => l.userId === p.id)?._sum.amount ?? 0),
      ),
    }));
  }

  /** End of day: all of one person's COD in one go, counted at the counter. */
  @Post('settle')
  @Perm('cash')
  async settle(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({ userId: zs.id, counted: zs.money, note: zs.opt }),
      body,
    );
    const person = await owned(this.db, 'user', ctx.tenantId, b.userId);
    return this.db.$transaction(async (tx) => {
      const open = await tx.delivery.findMany({
        where: {
          tenantId: ctx.tenantId,
          driverId: person.id,
          status: 'DELIVERED',
          cashDeposited: false,
        },
      });
      const expected = r2(
        open.reduce((t, d) => t + Number(d.cashCollected), 0),
      );
      await tx.delivery.updateMany({
        where: { id: { in: open.map((d) => d.id) } },
        data: { cashDeposited: true },
      });
      if (b.counted > 0)
        await tx.staffLedger.create({
          data: {
            tenantId: ctx.tenantId,
            userId: person.id,
            amount: -b.counted,
            reason: `Din ka hisaab (${open.length} order)${b.note ? `: ${b.note}` : ''}`,
            byName: ctx.name,
            shiftId: await this.shiftOf(tx, ctx),
          },
        });
      const short = r2(expected - b.counted);
      if (short !== 0)
        await notify(
          tx,
          ctx.tenantId,
          short > 0 ? 'COD kam jama' : 'COD zyada jama',
          `${person.name}: hona ₹${expected}, mila ₹${b.counted}`,
          { role: 'OWNER' },
        );
      await audit(
        tx,
        ctx,
        'CASH_DEPOSIT',
        'staff',
        person.id,
        `${person.name}: ₹${b.counted} / ₹${expected}`,
      );
      return { expected, counted: b.counted, short, orders: open.length };
    });
  }

  /** A delivery person's khata: COD taken, deposited, shortfalls. */
  @Get('khata/:userId')
  @Perm('cash', 'delivery', 'tracking')
  async khata(@Me() ctx: Ctx, @Param('userId') userId: string) {
    const id = parse(zs.id, userId);
    if (CARRIERS.includes(ctx.role) && id !== ctx.userId)
      throw new NotFoundException('Khata nahi mila');
    await owned(this.db, 'user', ctx.tenantId, id);
    const [rows, sum] = await Promise.all([
      this.db.staffLedger.findMany({
        where: { tenantId: ctx.tenantId, userId: id },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.db.staffLedger.aggregate({
        where: { tenantId: ctx.tenantId, userId: id },
        _sum: { amount: true },
      }),
    ]);
    return { balance: r2(Number(sum._sum.amount ?? 0)), rows };
  }
}
