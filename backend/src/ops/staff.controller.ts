import type { Prisma } from '@prisma/client';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { limitPlan, planModules } from '../common/plans';
import * as passwords from '../common/password';
import { audit } from '../common/audit';
import { type Ctx, Me, Perm, PLATFORM_ROLES, Roles } from '../common/auth';
import { Db } from '../common/db';
import { ALL_MODULES, DEFAULT_ROLES, MODULES } from '../common/permissions';
import { owned, parse, today, zs } from '../common/util';

const phone = z
  .string()
  .trim()
  .regex(/^\+?\d{10,13}$/, 'sahi mobile number likhein');
const roleKey = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{2,30}$/, 'role naam A-Z mein likhein');
const userSchema = z.object({
  name: zs.text,
  email: z.string().trim().toLowerCase().email().nullish(),
  phone: phone.nullish(),
  password: z.string().min(8, 'password kam se kam 8 akshar').max(100),
  role: roleKey,
  salary: zs.money.default(0),
  partyId: zs.id.nullish(),
  agentId: zs.id.nullish(),
});
const SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  salary: true,
  active: true,
  partyId: true,
  agentId: true,
  lastLoginAt: true,
  createdAt: true,
};

@Controller('staff')
export class StaffController {
  constructor(private readonly db: Db) {}

  private async checkRole(
    ctx: Ctx,
    role: string,
    partyId?: string | null,
    agentId?: string | null,
  ) {
    if (PLATFORM_ROLES.includes(role))
      throw new ForbiddenException('Ye role nahi de sakte');
    if (role === 'OWNER' && ctx.role !== 'OWNER')
      throw new ForbiddenException('Owner sirf owner bana sakta hai');
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    if (role !== 'OWNER' && !DEFAULT_ROLES[role] && !(t.roles as any)[role])
      throw new BadRequestException('Ye role bana hua nahi hai');
    if (role === 'AGENT') {
      if (!agentId) throw new BadRequestException('Kaunsa agent hai, chunein');
      await owned(this.db, 'agent', ctx.tenantId, agentId);
    }
    if (role === 'CUSTOMER' || role === 'SUPPLIER') {
      if (!partyId)
        throw new BadRequestException(
          'Kis customer / supplier ka login hai, chunein',
        );
      const party = await owned(this.db, 'party', ctx.tenantId, partyId);
      if (party.type !== role)
        throw new BadRequestException('Galat party chuni');
    }
    return t;
  }

  @Get()
  @Perm('staff', 'salary', 'attendance')
  list(@Me() ctx: Ctx) {
    return this.db.user.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null },
      select: SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  @Post()
  @Perm('staff')
  async add(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(userSchema, body);
    if (!b.email && !b.phone)
      throw new BadRequestException('Email ya mobile dein');
    const tenant = await this.checkRole(ctx, b.role, b.partyId, b.agentId);
    if (!['CUSTOMER', 'SUPPLIER', 'AGENT'].includes(b.role)) {
      const plan = await this.db.plan.findUnique({
        where: { name: limitPlan(tenant) },
      });
      const used = await this.db.user.count({
        where: {
          tenantId: ctx.tenantId,
          deletedAt: null,
          role: { notIn: ['CUSTOMER', 'SUPPLIER', 'AGENT', 'OWNER'] },
        },
      });
      if (plan && used >= plan.staff)
        throw new ForbiddenException(
          `${tenant.plan} plan mein ${plan.staff} staff tak. Plan badhayein.`,
        );
    }
    const { password, ...data } = b;
    const user = await this.db.user.create({
      data: {
        ...data,
        tenantId: ctx.tenantId,
        passwordHash: await passwords.hash(password),
      },
      select: SELECT,
    });
    await audit(
      this.db,
      ctx,
      'CREATE',
      'staff',
      user.id,
      `${user.name} (${user.role})`,
    );
    return user;
  }

  @Patch(':id')
  @Perm('staff')
  async edit(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(
      userSchema.partial().extend({
        active: z.boolean().optional(),
        salary: zs.money.optional(),
      }),
      body,
    );
    const user = await owned(this.db, 'user', ctx.tenantId, parse(zs.id, id));
    if (user.role === 'OWNER' && ctx.role !== 'OWNER')
      throw new ForbiddenException('Owner ko sirf owner badal sakta hai');
    if (
      id === ctx.userId &&
      (b.active === false || (b.role && b.role !== user.role))
    )
      throw new BadRequestException(
        'Apna role ya status khud nahi badal sakte',
      );
    if (b.role)
      await this.checkRole(
        ctx,
        b.role,
        b.partyId ?? user.partyId,
        b.agentId ?? user.agentId,
      );
    else if (b.agentId) await owned(this.db, 'agent', ctx.tenantId, b.agentId);
    if (b.partyId) await owned(this.db, 'party', ctx.tenantId, b.partyId);
    const { password, ...data } = b;
    const secretsChanged = password || b.role || b.active === false;
    return this.db.user.update({
      where: { id },
      data: {
        ...data,
        ...(password && { passwordHash: await passwords.hash(password) }),
        ...(secretsChanged && { tokenVersion: { increment: 1 } }),
      },
      select: SELECT,
    });
  }

  private async drop(ctx: Ctx, ids: string[]) {
    if (ids.includes(ctx.userId))
      throw new BadRequestException('Apna hi account nahi mita sakte');
    // contact details are released so the number can be used again
    const res = await this.db.user.updateMany({
      where: {
        id: { in: ids },
        tenantId: ctx.tenantId,
        role: { not: 'OWNER' },
      },
      data: {
        deletedAt: new Date(),
        active: false,
        email: null,
        phone: null,
        tokenVersion: { increment: 1 },
      },
    });
    await audit(
      this.db,
      ctx,
      'DELETE',
      'staff',
      undefined,
      `${res.count} staff`,
    );
    return { deleted: res.count };
  }

  @Delete(':id')
  @Perm('staff')
  remove(@Me() ctx: Ctx, @Param('id') id: string) {
    return this.drop(ctx, [parse(zs.id, id)]);
  }

  @Post('bulk-delete')
  @Perm('staff')
  removeMany(@Me() ctx: Ctx, @Body() body: unknown) {
    return this.drop(
      ctx,
      parse(z.object({ ids: z.array(zs.id).min(1).max(200) }), body).ids,
    );
  }

  @Get('roles')
  @Perm('roles', 'staff')
  async roles(@Me() ctx: Ctx) {
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    return {
      groups: MODULES,
      enabled: planModules(t),
      roles: { ...DEFAULT_ROLES, ...(t.roles as object) },
      defaults: Object.keys(DEFAULT_ROLES),
    };
  }

  /** Create a custom role or change what an existing role can open. */
  @Put('roles')
  @Perm('roles')
  async saveRole(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        role: roleKey,
        modules: z.array(z.enum(ALL_MODULES as [string, ...string[]])).max(100),
      }),
      body,
    );
    if (['OWNER', ...PLATFORM_ROLES].includes(b.role))
      throw new BadRequestException('Ye role badla nahi ja sakta');
    if (ctx.role !== 'OWNER' && b.modules.some((m) => !ctx.modules.includes(m)))
      throw new ForbiddenException(
        'Jo permission aapke paas nahi wo de nahi sakte',
      );
    if (['CUSTOMER', 'SUPPLIER', 'AGENT'].includes(b.role) && b.modules.length)
      throw new BadRequestException(
        'Portal role mein dukaan ke module nahi jud sakte',
      );
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    await this.db.tenant.update({
      where: { id: t.id },
      data: { roles: { ...(t.roles as object), [b.role]: b.modules } },
    });
    await audit(this.db, ctx, 'ROLE', 'role', undefined, b.role);
    return { ok: true };
  }

  @Delete('roles/:role')
  @Roles('OWNER')
  async dropRole(@Me() ctx: Ctx, @Param('role') role: string) {
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    if (
      !DEFAULT_ROLES[role] &&
      (await this.db.user.count({
        where: { tenantId: t.id, role, deletedAt: null },
      }))
    )
      throw new BadRequestException(
        'Is role par staff hai, pehle unka role badlein',
      );
    const roles = { ...(t.roles as Prisma.JsonObject) };
    delete roles[role];
    await this.db.tenant.update({
      where: { id: t.id },
      data: { roles },
    });
    return { ok: true };
  }

  @Get('attendance')
  @Perm('attendance', 'salary')
  attendance(@Me() ctx: Ctx, @Query('month') month?: string) {
    const m = parse(
      z
        .string()
        .regex(/^\d{4}-\d\d$/)
        .default(today().slice(0, 7)),
      month,
    );
    return this.db.attendance.findMany({
      where: { tenantId: ctx.tenantId, date: { startsWith: m } },
    });
  }

  @Post('attendance')
  @Perm('attendance')
  async mark(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        userId: zs.id,
        date: z
          .string()
          .regex(/^\d{4}-\d\d-\d\d$/)
          .default(today()),
        status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'HALF', 'LEAVE']),
      }),
      body,
    );
    if (b.date > today())
      throw new BadRequestException('Aage ki tareekh ki haazri nahi lagti');
    await owned(this.db, 'user', ctx.tenantId, b.userId);
    return this.db.attendance.upsert({
      where: { userId_date: { userId: b.userId, date: b.date } },
      create: { ...b, tenantId: ctx.tenantId },
      update: { status: b.status },
    });
  }

  /** Salary = monthly pay less unpaid absences, less any advance. */
  @Get('salary')
  @Perm('salary')
  async salary(@Me() ctx: Ctx, @Query('month') month?: string) {
    const m = parse(
      z
        .string()
        .regex(/^\d{4}-\d\d$/)
        .default(today().slice(0, 7)),
      month,
    );
    const [users, marks, slips] = await Promise.all([
      this.db.user.findMany({
        where: { tenantId: ctx.tenantId, deletedAt: null, salary: { gt: 0 } },
        select: SELECT,
      }),
      this.db.attendance.findMany({
        where: { tenantId: ctx.tenantId, date: { startsWith: m } },
      }),
      this.db.salarySlip.findMany({
        where: { tenantId: ctx.tenantId, month: m },
      }),
    ]);
    const [y, mm] = m.split('-').map(Number);
    const days = new Date(y, mm, 0).getDate();
    return users.map((u) => {
      const mine = marks.filter((a) => a.userId === u.id);
      const cut =
        mine.filter((a) => a.status === 'ABSENT').length +
        mine.filter((a) => a.status === 'HALF').length / 2;
      const slip = slips.find((s) => s.userId === u.id);
      const earned = Math.round(Number(u.salary) * (1 - cut / days));
      const advance = Number(slip?.advance ?? 0);
      return {
        userId: u.id,
        name: u.name,
        role: u.role,
        salary: u.salary,
        absent: cut,
        earned,
        advance,
        payable: Math.max(0, earned - advance),
        paidAt: slip?.paidAt ?? null,
        paid: slip?.amount ?? null,
      };
    });
  }

  @Post('salary/pay')
  @Perm('salary')
  async paySalary(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        userId: zs.id,
        month: z.string().regex(/^\d{4}-\d\d$/),
        amount: zs.qty,
        method: zs.method,
      }),
      body,
    );
    const user = await owned(this.db, 'user', ctx.tenantId, b.userId);
    return this.db.$transaction(async (tx) => {
      const key = { userId_month: { userId: b.userId, month: b.month } };
      const slip = await tx.salarySlip.findUnique({ where: key });
      if (slip?.paidAt)
        throw new BadRequestException('Is mahine ki salary ho chuki hai');
      await tx.salarySlip.upsert({
        where: key,
        create: {
          tenantId: ctx.tenantId,
          userId: b.userId,
          month: b.month,
          amount: b.amount,
          paidAt: new Date(),
        },
        update: { amount: b.amount, paidAt: new Date() },
      });
      await tx.expense.create({
        data: {
          tenantId: ctx.tenantId,
          label: `Salary ${user.name} ${b.month}`,
          category: 'Salary',
          amount: b.amount,
          method: b.method,
          spentAt: new Date(),
        },
      });
      await audit(
        tx,
        ctx,
        'SALARY',
        'staff',
        user.id,
        `${b.month} ₹${b.amount}`,
      );
      return { ok: true };
    });
  }

  @Post('salary/advance')
  @Perm('salary')
  async advance(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        userId: zs.id,
        month: z.string().regex(/^\d{4}-\d\d$/),
        amount: zs.qty,
        method: zs.method,
      }),
      body,
    );
    const user = await owned(this.db, 'user', ctx.tenantId, b.userId);
    return this.db.$transaction(async (tx) => {
      const slip = await tx.salarySlip.upsert({
        where: { userId_month: { userId: b.userId, month: b.month } },
        create: {
          tenantId: ctx.tenantId,
          userId: b.userId,
          month: b.month,
          advance: b.amount,
        },
        update: { advance: { increment: b.amount } },
      });
      if (slip.paidAt)
        throw new BadRequestException('Is mahine ki salary ho chuki hai');
      await tx.expense.create({
        data: {
          tenantId: ctx.tenantId,
          label: `Advance ${user.name} ${b.month}`,
          category: 'Salary',
          amount: b.amount,
          method: b.method,
        },
      });
      await audit(tx, ctx, 'ADVANCE', 'staff', user.id, `₹${b.amount}`);
      return { ok: true };
    });
  }
}
