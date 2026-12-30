import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { PLAN_NAMES } from '../common/plans';
import { audit, notify } from '../common/audit';
import {
  AlwaysWritable,
  type Ctx,
  Me,
  Public,
  signToken,
} from '../common/auth';
import { Db } from '../common/db';
import * as passwords from '../common/password';
import { modulesFor } from '../common/permissions';
import { addDays, parse, zs } from '../common/util';
import { findBusinessType } from '../catalog/business-types';

const password = z.string().min(8, 'password kam se kam 8 akshar').max(100);
const register = z.object({
  shopName: zs.text,
  businessType: zs.text,
  ownerName: zs.text,
  email: z.string().trim().toLowerCase().email(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?\d{10,13}$/, 'sahi mobile number likhein'),
  password,
  plan: z.enum(PLAN_NAMES).default('Silver'),
  address: zs.opt,
});

function setCookie(res: Response, token: string) {
  res.cookie('ksm_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure:
      process.env.NODE_ENV === 'production' &&
      process.env.COOKIE_SECURE !== 'false',
    maxAge: 7 * 86_400_000,
    path: '/',
  });
}

@Controller('auth')
export class AuthController {
  constructor(private readonly db: Db) {}

  @Public()
  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  async register(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(register, body);
    if (
      await this.db.user.findFirst({
        where: { OR: [{ email: b.email }, { phone: b.phone }] },
      })
    )
      throw new ConflictException('Is email / mobile se account pehle se hai');
    // a type outside the list is kept as the owner's own custom business
    const known = findBusinessType(b.businessType);
    const group = known?.id ?? 'custom';
    const passwordHash = await passwords.hash(b.password);
    const user = await this.db.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: b.shopName,
          businessType: b.businessType,
          businessGroup: group,
          customType: known ? null : b.businessType,
          phone: b.phone,
          address: b.address,
          plan: b.plan,
          subStatus: 'TRIAL',
          periodEnd: addDays(new Date(), 14),
          modules: modulesFor(b.businessType, group),
        },
      });
      const branch = await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: 'Main',
          isMain: true,
          address: b.address,
        },
      });
      await tx.warehouse.create({
        data: {
          tenantId: tenant.id,
          branchId: branch.id,
          name: group === 'warehouse' ? 'Main Godown' : 'Dukaan stock',
          type:
            group === 'warehouse' ? b.businessType : 'Retail Stock Warehouse',
          isDefault: true,
        },
      });
      await notify(
        tx,
        tenant.id,
        'Swagat hai',
        '14 din ka free trial shuru. Pehle product jodein, phir bill banayein.',
        { role: 'OWNER' },
      );
      return tx.user.create({
        data: {
          tenantId: tenant.id,
          name: b.ownerName,
          email: b.email,
          phone: b.phone,
          passwordHash,
          role: 'OWNER',
        },
      });
    });
    setCookie(res, signToken(user.id, user.tokenVersion));
    return { ok: true, role: user.role };
  }

  @Public()
  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(
      z.object({
        login: z.string().trim().toLowerCase().min(3).max(200),
        password: z.string().min(1).max(100),
      }),
      body,
    );
    const user = await this.db.user.findFirst({
      where: { OR: [{ email: b.login }, { phone: b.login }], deletedAt: null },
    });
    // hash even when the user is missing so response time does not reveal which accounts exist
    const ok = await passwords
      .verify(user?.passwordHash ?? 'AAAA.AAAA', b.password)
      .catch(() => false);
    if (!user || !ok || !user.active)
      throw new UnauthorizedException('Login ya password galat hai');
    await this.db.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    const token = signToken(user.id, user.tokenVersion);
    setCookie(res, token);
    return { ok: true, role: user.role, token };
  }

  @Public()
  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('ksm_token', { path: '/' });
    return { ok: true };
  }

  @Get('me')
  async me(@Me() ctx: Ctx) {
    const shop = ctx.tenantId
      ? await this.db.tenant.findUnique({ where: { id: ctx.tenantId } })
      : null;
    return {
      user: {
        id: ctx.userId,
        name: ctx.name,
        role: ctx.role,
        partyId: ctx.partyId,
      },
      modules: ctx.modules,
      // shown with a lock to the owner, so they know what a bigger plan adds
      locked:
        shop && ctx.role === 'OWNER'
          ? shop.modules.filter((m) => !ctx.modules.includes(m))
          : [],
      shop,
    };
  }

  @Post('password')
  @AlwaysWritable()
  async change(
    @Me() ctx: Ctx,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(z.object({ current: z.string(), next: password }), body);
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: ctx.userId },
    });
    if (!(await passwords.verify(user.passwordHash, b.current)))
      throw new BadRequestException('Purana password galat hai');
    const updated = await this.db.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await passwords.hash(b.next),
        tokenVersion: { increment: 1 },
      },
    });
    setCookie(res, signToken(updated.id, updated.tokenVersion));
    if (ctx.tenantId) await audit(this.db, ctx, 'PASSWORD', 'staff', user.id);
    return { ok: true };
  }
}
