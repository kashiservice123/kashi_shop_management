import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { audit, notify } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Perm } from '../common/auth';
import { Db } from '../common/db';
import {
  addDays,
  owned,
  parse,
  r2,
  startOfDay,
  today,
  zs,
} from '../common/util';

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const OUTSIDE = ['CUSTOMER', 'SUPPLIER', 'AGENT'];
const where = {
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
};
const hours = (a: Date | null, b: Date | null) =>
  a && b ? r2((b.getTime() - a.getTime()) / 3_600_000) : 0;

const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(`${from}T12:00:00Z`); ; d = addDays(d, 1)) {
    const s = d.toISOString().slice(0, 10);
    if (s > to || out.length > 90) return out;
    out.push(s);
  }
};

/** Daily work of the staff: check in and out, leave, performance and reviews. */
@Controller('team')
export class TeamController {
  constructor(private readonly db: Db) {}

  private staff(ctx: Ctx) {
    if (!ctx.tenantId || OUTSIDE.includes(ctx.role))
      throw new ForbiddenException('Ye sirf staff ke liye hai');
    return ctx.tenantId;
  }

  /** Who can be picked as "served by" on a bill. */
  @Get('names')
  @Perm('pos', 'performance')
  names(@Me() ctx: Ctx) {
    return this.db.user.findMany({
      where: {
        tenantId: ctx.tenantId,
        deletedAt: null,
        active: true,
        role: { notIn: OUTSIDE },
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  @Get('me')
  async me(@Me() ctx: Ctx) {
    const tenantId = this.staff(ctx);
    const mine = { tenantId, userId: ctx.userId };
    const [attendance, leaves, slips, holidays, reviews] = await Promise.all([
      this.db.attendance.findMany({
        where: mine,
        orderBy: { date: 'desc' },
        take: 90,
      }),
      this.db.leave.findMany({
        where: mine,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.db.salarySlip.findMany({
        where: mine,
        orderBy: { month: 'desc' },
        take: 24,
      }),
      this.db.holiday.findMany({
        where: { tenantId, deletedAt: null, date: { gte: today() } },
        orderBy: { date: 'asc' },
        take: 20,
      }),
      this.db.review.findMany({
        where: mine,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    return {
      today: attendance.find((a) => a.date === today()) ?? null,
      attendance: attendance.map((a) => ({
        ...a,
        hours: hours(a.checkIn, a.checkOut),
      })),
      leaves,
      slips,
      holidays,
      reviews,
    };
  }

  @Post('checkin')
  @AlwaysWritable()
  async checkIn(@Me() ctx: Ctx, @Body() body: unknown) {
    const tenantId = this.staff(ctx);
    const b = parse(z.object(where), body);
    const key = { userId_date: { userId: ctx.userId, date: today() } };
    const has = await this.db.attendance.findUnique({ where: key });
    if (has?.checkIn)
      throw new BadRequestException('Aaj ka check-in ho chuka hai');
    const data = {
      status: 'PRESENT',
      checkIn: new Date(),
      inLat: b.lat,
      inLng: b.lng,
    };
    return this.db.attendance.upsert({
      where: key,
      create: { ...data, tenantId, userId: ctx.userId, date: today() },
      update: data,
    });
  }

  @Post('checkout')
  @AlwaysWritable()
  async checkOut(@Me() ctx: Ctx) {
    this.staff(ctx);
    const res = await this.db.attendance.updateMany({
      where: {
        userId: ctx.userId,
        date: today(),
        checkIn: { not: null },
        checkOut: null,
      },
      data: { checkOut: new Date() },
    });
    if (!res.count)
      throw new BadRequestException('Pehle check-in karein (ya ho chuka hai)');
    return { ok: true };
  }

  @Post('leave')
  async askLeave(@Me() ctx: Ctx, @Body() body: unknown) {
    const tenantId = this.staff(ctx);
    const b = parse(
      z.object({
        fromDate: day,
        toDate: day,
        type: z.enum(['PAID', 'SICK', 'UNPAID']).default('PAID'),
        reason: zs.opt,
      }),
      body,
    );
    if (b.toDate < b.fromDate)
      throw new BadRequestException('Aakhri din pehle din se baad ka ho');
    if (days(b.fromDate, b.toDate).length > 90)
      throw new BadRequestException('Ek baar mein 90 din tak');
    const row = await this.db.leave.create({
      data: { ...b, tenantId, userId: ctx.userId },
    });
    await notify(
      this.db,
      tenantId,
      'Chhutti ki arzi',
      `${ctx.name}: ${b.fromDate} se ${b.toDate}`,
      { role: 'OWNER' },
    );
    return row;
  }

  @Get('leaves')
  @Perm('leaves', 'attendance')
  async leaves(@Me() ctx: Ctx) {
    const [rows, users] = await Promise.all([
      this.db.leave.findMany({
        where: { tenantId: ctx.tenantId },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      this.db.user.findMany({
        where: { tenantId: ctx.tenantId },
        select: { id: true, name: true, role: true },
      }),
    ]);
    return rows.map((r) => ({
      ...r,
      staff: users.find((u) => u.id === r.userId),
      days: days(r.fromDate, r.toDate).length,
    }));
  }

  /** Approving a leave marks those days on the attendance register. */
  @Post('leaves/:id/decide')
  @Perm('leaves', 'attendance')
  async decide(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      z.object({ status: z.enum(['APPROVED', 'REJECTED']), reply: zs.opt }),
      body,
    );
    const row = await owned(this.db, 'leave', ctx.tenantId, parse(zs.id, id));
    if (row.userId === ctx.userId && ctx.role !== 'OWNER')
      throw new ForbiddenException('Apni chhutti khud manzoor nahi kar sakte');
    await this.db.$transaction(async (tx) => {
      const claim = await tx.leave.updateMany({
        where: { id: row.id, status: 'PENDING' },
        data: { status: b.status, reply: b.reply },
      });
      if (!claim.count)
        throw new BadRequestException('Is arzi par faisla ho chuka hai');
      if (b.status !== 'APPROVED') return;
      // unpaid leave counts as absent, so salary is cut for it
      const status = row.type === 'UNPAID' ? 'ABSENT' : 'LEAVE';
      for (const date of days(row.fromDate, row.toDate))
        await tx.attendance.upsert({
          where: { userId_date: { userId: row.userId, date } },
          create: {
            tenantId: ctx.tenantId,
            userId: row.userId,
            date,
            status,
          },
          update: { status },
        });
    });
    await notify(
      this.db,
      ctx.tenantId,
      `Chhutti ${b.status === 'APPROVED' ? 'manzoor' : 'mana'}`,
      `${row.fromDate} se ${row.toDate}`,
      { userId: row.userId },
    );
    await audit(this.db, ctx, 'LEAVE', 'leave', row.id, b.status);
    return { ok: true };
  }

  /** Who handled how many customers, bills, repairs and deliveries. */
  @Get('performance')
  @Perm('performance')
  async performance(
    @Me() ctx: Ctx,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const t = ctx.tenantId;
    const end = parse(day.default(today()), to);
    const start = parse(day.default(`${end.slice(0, 8)}01`), from);
    const between = { gte: startOfDay(start), lt: addDays(startOfDay(end), 1) };
    const [users, sales, jobs, deliveries, marks, reviews] = await Promise.all([
      this.db.user.findMany({
        where: {
          tenantId: t,
          deletedAt: null,
          role: { notIn: OUTSIDE },
        },
        select: { id: true, name: true, role: true },
      }),
      this.db.sale.findMany({
        where: {
          tenantId: t,
          createdAt: between,
          status: { not: 'CANCELLED' },
        },
        select: {
          servedById: true,
          userId: true,
          partyId: true,
          total: true,
          returned: true,
        },
      }),
      this.db.job.findMany({
        where: { tenantId: t, deletedAt: null, deliveredAt: between },
        select: { technicianId: true },
      }),
      this.db.delivery.findMany({
        where: { tenantId: t, status: 'DELIVERED', deliveredAt: between },
        select: { driverId: true },
      }),
      this.db.attendance.findMany({
        where: { tenantId: t, date: { gte: start, lte: end } },
      }),
      this.db.review.findMany({ where: { tenantId: t, createdAt: between } }),
    ]);
    return users.map((u) => {
      const mine = sales.filter((s) => (s.servedById ?? s.userId) === u.id);
      const att = marks.filter((a) => a.userId === u.id);
      const stars = reviews.filter((r) => r.userId === u.id);
      return {
        ...u,
        bills: mine.length,
        sales: r2(
          mine.reduce((a, s) => a + Number(s.total) - Number(s.returned), 0),
        ),
        customers: new Set(mine.map((s) => s.partyId).filter(Boolean)).size,
        walkIns: mine.filter((s) => !s.partyId).length,
        repairs: jobs.filter((j) => j.technicianId === u.id).length,
        deliveries: deliveries.filter((d) => d.driverId === u.id).length,
        present: att.reduce(
          (a, m) =>
            a +
            (['PRESENT', 'LATE'].includes(m.status)
              ? 1
              : m.status === 'HALF'
                ? 0.5
                : 0),
          0,
        ),
        hours: r2(att.reduce((a, m) => a + hours(m.checkIn, m.checkOut), 0)),
        reviews: stars.length,
        rating: stars.length
          ? r2(stars.reduce((a, r) => a + r.rating, 0) / stars.length)
          : null,
      };
    });
  }

  /** Every bill and product one employee handled. */
  @Get(':id/activity')
  @Perm('performance')
  async activity(@Me() ctx: Ctx, @Param('id') id: string) {
    const user = await owned(this.db, 'user', ctx.tenantId, parse(zs.id, id));
    const [sales, reviews] = await Promise.all([
      this.db.sale.findMany({
        where: {
          tenantId: ctx.tenantId,
          OR: [{ servedById: user.id }, { servedById: null, userId: user.id }],
        },
        include: {
          party: { select: { name: true, phone: true } },
          lines: { select: { name: true, quantity: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.db.review.findMany({
        where: { tenantId: ctx.tenantId, userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    return { name: user.name, sales, reviews };
  }

  @Post('reviews')
  @Perm('performance')
  async review(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        userId: zs.id,
        rating: z.coerce.number().int().min(1).max(5),
        comment: zs.opt,
      }),
      body,
    );
    if (b.userId === ctx.userId)
      throw new BadRequestException('Apna review khud nahi likh sakte');
    await owned(this.db, 'user', ctx.tenantId, b.userId);
    return this.db.review.create({
      data: {
        ...b,
        tenantId: ctx.tenantId,
        kind: 'MANAGER',
        byName: ctx.name,
      },
    });
  }
}
