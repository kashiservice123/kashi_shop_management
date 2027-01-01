import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { audit, notify } from '../common/audit';
import { type Ctx, Me, Perm } from '../common/auth';
import { Db } from '../common/db';
import { shopSettings } from '../common/settings';
import { parse, r2, today, zs } from '../common/util';
import { DECIDERS } from './approval.util';

const NOTES = [2000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

/** A cashier's drawer: opening cash, bills on the counter, COD taken in, the counted close. */
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly db: Db) {}

  /** What the drawer should hold now: opening + cash taken - cash given back + COD deposited. */
  private async expected(shift: {
    id: string;
    userId: string;
    tenantId: string;
    openingCash: any;
    openedAt: Date;
    closedAt: Date | null;
  }) {
    const range = { gte: shift.openedAt, lte: shift.closedAt ?? new Date() };
    const [pays, deposits] = await Promise.all([
      this.db.payment.groupBy({
        by: ['direction', 'method'],
        where: {
          tenantId: shift.tenantId,
          userId: shift.userId,
          createdAt: range,
        },
        _sum: { amount: true },
      }),
      this.db.staffLedger.aggregate({
        where: { tenantId: shift.tenantId, shiftId: shift.id },
        _sum: { amount: true },
      }),
    ]);
    const sum = (d: string, m?: string) =>
      r2(
        pays
          .filter((p) => p.direction === d && (!m || p.method === m))
          .reduce((t, p) => t + Number(p._sum.amount ?? 0), 0),
      );
    const cashIn = sum('IN', 'CASH');
    const cashOut = sum('OUT', 'CASH');
    // deposits are written as money the delivery person no longer owes (negative)
    const cod = r2(-Number(deposits._sum.amount ?? 0));
    return {
      opening: Number(shift.openingCash),
      cashIn,
      cashOut,
      cod,
      upi: sum('IN', 'UPI'),
      card: sum('IN', 'CARD'),
      expected: r2(Number(shift.openingCash) + cashIn - cashOut + cod),
    };
  }

  private staff(ctx: Ctx) {
    if (!ctx.tenantId || ['CUSTOMER', 'SUPPLIER', 'AGENT'].includes(ctx.role))
      throw new ForbiddenException('Ye sirf staff ke liye hai');
  }

  @Get('current')
  async current(@Me() ctx: Ctx) {
    this.staff(ctx);
    const shift = await this.db.shift.findFirst({
      where: { tenantId: ctx.tenantId, userId: ctx.userId, status: 'OPEN' },
    });
    const rules = await shopSettings(this.db, ctx.tenantId);
    if (!shift) return { shift: null, required: rules.requireShift };
    return {
      shift,
      required: rules.requireShift,
      ...(await this.expected(shift)),
    };
  }

  @Post('open')
  @Perm('pos', 'cash')
  async open(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        openingCash: zs.money,
        counter: z.string().trim().min(1).max(40).default('Counter 1'),
        note: zs.opt,
      }),
      body,
    );
    const mine = await this.db.shift.findFirst({
      where: { tenantId: ctx.tenantId, userId: ctx.userId, status: 'OPEN' },
    });
    if (mine) throw new BadRequestException('Aapki shift pehle se khuli hai');
    const busy = await this.db.shift.findFirst({
      where: { tenantId: ctx.tenantId, counter: b.counter, status: 'OPEN' },
    });
    if (busy)
      throw new BadRequestException(
        `${b.counter} par ${busy.userName} ki shift khuli hai`,
      );
    // the drawer should start with what the last shift on this counter left in it
    const last = await this.db.shift.findFirst({
      where: { tenantId: ctx.tenantId, counter: b.counter, status: 'CLOSED' },
      orderBy: { closedAt: 'desc' },
    });
    if (last && r2(Number(last.counted)) !== r2(b.openingCash) && !b.note)
      throw new BadRequestException(
        `Pichhli shift ₹${Number(last.counted)} par band hui thi. Farq ki wajah likhein.`,
      );
    const shift = await this.db.shift.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        userName: ctx.name,
        counter: b.counter,
        openingCash: b.openingCash,
        openNote: b.note,
      },
    });
    // opening the drawer is also the day's check-in
    const rules = await shopSettings(this.db, ctx.tenantId);
    const now = new Date();
    let late = false;
    if (rules.shiftStart) {
      const start = new Date(`${today()}T${rules.shiftStart}:00+05:30`);
      late = now.getTime() > start.getTime() + 15 * 60_000;
    }
    const key = { userId_date: { userId: ctx.userId, date: today() } };
    const had = await this.db.attendance.findUnique({ where: key });
    if (!had?.checkIn)
      await this.db.attendance.upsert({
        where: key,
        create: {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          date: today(),
          status: late ? 'LATE' : 'PRESENT',
          checkIn: now,
        },
        update: { status: late ? 'LATE' : 'PRESENT', checkIn: now },
      });
    if (late)
      await notify(
        this.db,
        ctx.tenantId,
        'Der se shift',
        `${ctx.name} ne ${rules.shiftStart} ki jagah der se shift kholi`,
        { role: 'OWNER', key: `late:${ctx.userId}:${today()}` },
      );
    await audit(
      this.db,
      ctx,
      'SHIFT_OPEN',
      'shift',
      shift.id,
      `${b.counter} ₹${b.openingCash}`,
    );
    return { ...shift, late };
  }

  @Post('close')
  @Perm('pos', 'cash')
  async close(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        /** note-wise count: { "500": 30, "200": 12 } */
        notes: z
          .partialRecord(
            z.enum(NOTES.map(String) as [string, ...string[]]),
            z.coerce.number().int().min(0).max(100000),
          )
          .optional(),
        counted: zs.money.optional(),
        reason: zs.opt,
      }),
      body,
    );
    const shift = await this.db.shift.findFirst({
      where: { tenantId: ctx.tenantId, userId: ctx.userId, status: 'OPEN' },
    });
    if (!shift) throw new BadRequestException('Koi khuli shift nahi');
    const counted = b.notes
      ? r2(
          Object.entries(b.notes).reduce(
            (t, [n, c]) => t + Number(n) * (c ?? 0),
            0,
          ),
        )
      : b.counted;
    if (counted === undefined)
      throw new BadRequestException('Galle ka cash note-wise ginein');
    const closedAt = new Date();
    const e = await this.expected({ ...shift, closedAt });
    const diff = r2(counted - e.expected);
    const rules = await shopSettings(this.db, ctx.tenantId);
    if (Math.abs(diff) > rules.cashDiffNote && !b.reason)
      throw new BadRequestException(
        `₹${diff} ka farq hai. Wajah likhein (₹${rules.cashDiffNote} se zyada farq par zaroori).`,
      );
    const claim = await this.db.shift.updateMany({
      where: { id: shift.id, status: 'OPEN' },
      data: {
        status: 'CLOSED',
        closedAt,
        expected: e.expected,
        counted,
        diff,
        notes: b.notes ?? {},
        reason: b.reason,
      },
    });
    if (!claim.count) throw new BadRequestException('Shift band ho chuki');
    await notify(
      this.db,
      ctx.tenantId,
      'Shift band',
      `${ctx.name} (${shift.counter}): hona ₹${e.expected}, gina ₹${counted}, farq ₹${diff}${b.reason ? ` (${b.reason})` : ''}`,
      { role: 'OWNER' },
    );
    await audit(
      this.db,
      ctx,
      'SHIFT_CLOSE',
      'shift',
      shift.id,
      `farq ₹${diff}`,
    );
    return { ...e, counted, diff };
  }

  /** Day close review: every cashier's count against the system. */
  @Get()
  @Perm('cash', 'reports')
  async list(@Me() ctx: Ctx) {
    const rows = await this.db.shift.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(DECIDERS.includes(ctx.role) || ctx.role === 'ACCOUNTANT'
          ? {}
          : { userId: ctx.userId }),
      },
      orderBy: { openedAt: 'desc' },
      take: 200,
    });
    return Promise.all(
      rows.map(async (s) =>
        s.status === 'OPEN' ? { ...s, ...(await this.expected(s)) } : s,
      ),
    );
  }

  // ---- bills put on hold at the counter ----

  @Get('held')
  @Perm('pos')
  async held(@Me() ctx: Ctx) {
    const rules = await shopSettings(this.db, ctx.tenantId);
    return this.db.heldBill.findMany({
      where: {
        tenantId: ctx.tenantId,
        createdAt: { gte: new Date(Date.now() - rules.holdHours * 3600_000) },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  @Post('held')
  @Perm('pos')
  async hold(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        label: z.string().trim().min(1).max(80),
        payload: z
          .record(z.string().max(40), z.unknown())
          .refine((v) => JSON.stringify(v).length < 60_000, 'bill bahut bada'),
      }),
      body,
    );
    const count = await this.db.heldBill.count({
      where: { tenantId: ctx.tenantId },
    });
    if (count >= 50)
      throw new BadRequestException('50 se zyada bill hold nahi ho sakte');
    return this.db.heldBill.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        label: b.label,
        payload: b.payload as any,
      },
    });
  }

  @Delete('held/:id')
  @Perm('pos')
  async unhold(@Me() ctx: Ctx, @Param('id') id: string) {
    await this.db.heldBill.deleteMany({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId },
    });
    return { ok: true };
  }
}
