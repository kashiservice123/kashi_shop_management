import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { PLAN_MODULES } from '../common/plans';
import { audit, notify } from '../common/audit';
import { AlwaysWritable, type Ctx, Me, Perm, Roles } from '../common/auth';
import { Db } from '../common/db';
import { ALL_MODULES } from '../common/permissions';
import { nextNumber, parse, r2, zs, addDays, addMonths } from '../common/util';
import { readSettings, safeShop, settingsSchema } from '../common/settings';

@Controller('account')
export class AccountController {
  constructor(private readonly db: Db) {}

  @Get('shop')
  async shop(@Me() ctx: Ctx) {
    return safeShop(
      await this.db.tenant.findUnique({ where: { id: ctx.tenantId } }),
    );
  }

  /** Shop rules: role limits, shift, COD limit, return window... (owner only) */
  @Patch('rules')
  @Roles('OWNER')
  @AlwaysWritable()
  async rules(@Me() ctx: Ctx, @Body() body: unknown) {
    const t = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    const next = parse(settingsSchema, {
      ...readSettings(t.settings),
      ...(typeof body === 'object' && body ? body : {}),
    });
    await this.db.tenant.update({
      where: { id: ctx.tenantId },
      data: { settings: next },
    });
    await audit(this.db, ctx, 'SETTINGS', 'rules', ctx.tenantId, 'niyam badle');
    return next;
  }

  /** The owner lets KSM support look at this shop for a while, or takes it back. */
  @Post('support-access')
  @Roles('OWNER')
  @AlwaysWritable()
  async supportAccess(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({ hours: z.coerce.number().int().min(0).max(72).default(24) }),
      body,
    );
    const until = b.hours ? new Date(Date.now() + b.hours * 3600_000) : null;
    await this.db.tenant.update({
      where: { id: ctx.tenantId },
      data: { supportUntil: until },
    });
    await audit(
      this.db,
      ctx,
      b.hours ? 'SUPPORT_ALLOW' : 'SUPPORT_REVOKE',
      'shop',
      ctx.tenantId,
      b.hours ? `${b.hours} ghante ke liye` : 'band',
    );
    return { supportUntil: until };
  }

  /**
   * The owner asks for the shop and all its data to be deleted. Nothing goes at once:
   * after 30 days it is removed by itself, and until then the owner can take it back.
   */
  @Post('delete-request')
  @Roles('OWNER')
  @AlwaysWritable()
  async requestDelete(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ confirm: z.string().trim().max(200) }), body);
    const shop = await this.db.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    if (b.confirm.toLowerCase() !== shop.name.trim().toLowerCase())
      throw new BadRequestException(
        `Pakka karne ke liye dukaan ka naam "${shop.name}" hi likhein`,
      );
    const at = new Date();
    await this.db.tenant.update({
      where: { id: shop.id },
      data: { deleteRequestedAt: at },
    });
    await audit(this.db, ctx, 'DELETE_REQUEST', 'shop', shop.id, '30 din baad');
    await notify(
      this.db,
      shop.id,
      'Dukaan delete ki arzi',
      'Aapki dukaan aur saara data 30 din baad hat jayega. Tab tak Settings se arzi wapas le sakte hain.',
      { role: 'OWNER' },
    );
    return { deleteOn: addDays(at, 30) };
  }

  @Delete('delete-request')
  @Roles('OWNER')
  @AlwaysWritable()
  async cancelDelete(@Me() ctx: Ctx) {
    await this.db.tenant.update({
      where: { id: ctx.tenantId },
      data: { deleteRequestedAt: null },
    });
    await audit(this.db, ctx, 'DELETE_CANCEL', 'shop', ctx.tenantId);
    return { ok: true };
  }

  @Patch('shop')
  @Perm('settings')
  async save(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z
        .object({
          name: zs.text,
          businessType: zs.text,
          customType: zs.opt,
          phone: zs.opt,
          address: zs.opt,
          gstin: zs.opt,
          upiId: zs.opt,
          email: zs.opt,
          whatsapp: zs.opt,
          state: zs.opt,
          // a small picture kept with the shop, shown on bills
          logo: z
            .string()
            .max(300_000, 'logo chhota rakhein')
            .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
            .nullish(),
          legal: z
            .record(z.string().max(40), z.string().max(100))
            .refine((v) => Object.keys(v).length <= 10, 'bahut zyada fields'),
          lat: z.coerce.number().min(-90).max(90).nullable(),
          lng: z.coerce.number().min(-180).max(180).nullable(),
          deliveryRadiusKm: z.coerce.number().min(0).max(2000),
          modules: z.array(z.enum(ALL_MODULES as [string, ...string[]])),
        })
        .partial(),
      body,
    );
    if (b.modules)
      b.modules = [
        ...new Set([...b.modules, 'settings', 'myplan', 'staff', 'roles']),
      ];
    await audit(
      this.db,
      ctx,
      'SETTINGS',
      'shop',
      ctx.tenantId,
      Object.keys(b).join(', '),
    );
    return safeShop(
      await this.db.tenant.update({ where: { id: ctx.tenantId }, data: b }),
    );
  }

  @Get('notifications')
  notifications(@Me() ctx: Ctx) {
    return this.db.notification.findMany({
      where: {
        tenantId: ctx.tenantId,
        OR: [
          { userId: ctx.userId },
          { role: ctx.role },
          ...(['OWNER', 'MANAGER'].includes(ctx.role)
            ? [{ userId: null }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  @Post('notifications/read')
  @AlwaysWritable()
  async read(@Me() ctx: Ctx) {
    await this.db.notification.updateMany({
      where: {
        tenantId: ctx.tenantId,
        readAt: null,
        OR: [{ userId: ctx.userId }, { userId: null }],
      },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }

  @Get('plan')
  @Perm('myplan')
  async plan(@Me() ctx: Ctx) {
    const [shop, plans, addons, invoices, staff, branches, warehouses] =
      await Promise.all([
        this.db.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } }),
        this.db.plan.findMany({
          where: { active: true },
          orderBy: { sort: 'asc' },
        }),
        this.db.addon.findMany({
          where: { active: true },
          orderBy: { name: 'asc' },
        }),
        this.db.subscriptionInvoice.findMany({
          where: { tenantId: ctx.tenantId },
          orderBy: { createdAt: 'desc' },
        }),
        this.db.user.count({
          where: {
            tenantId: ctx.tenantId,
            deletedAt: null,
            role: { notIn: ['OWNER', 'CUSTOMER', 'SUPPLIER'] },
          },
        }),
        this.db.branch.count({
          where: { tenantId: ctx.tenantId, deletedAt: null },
        }),
        this.db.warehouse.count({
          where: { tenantId: ctx.tenantId, deletedAt: null },
        }),
      ]);
    return {
      shop,
      plans: plans.map((p) => ({ ...p, modules: PLAN_MODULES[p.name] ?? [] })),
      addons,
      invoices,
      usage: { staff, branches, warehouses },
      upi: process.env.PLATFORM_UPI_ID ?? null,
    };
  }

  /** Raises an invoice. The plan switches once payment is confirmed by the platform. */
  @Post('plan')
  @Roles('OWNER')
  @AlwaysWritable()
  async change(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        plan: zs.text,
        addons: z.array(z.string()).max(20).default([]),
        yearly: z.boolean().default(false),
        reference: zs.opt,
      }),
      body,
    );
    const plan = await this.db.plan.findFirst({
      where: { name: b.plan, active: true },
    });
    if (!plan) throw new BadRequestException('Plan nahi mila');
    const addons = await this.db.addon.findMany({
      where: { key: { in: b.addons }, active: true },
    });
    const monthly =
      Number(plan.price) +
      addons.filter((a) => !a.once).reduce((t, a) => t + Number(a.price), 0);
    const once = addons
      .filter((a) => a.once)
      .reduce((t, a) => t + Number(a.price), 0);
    const amount = r2((b.yearly ? monthly * 10 : monthly) + once); // yearly: 2 months free
    return this.db.$transaction(async (tx) => {
      // nothing to pay, so there is nothing to wait for
      if (!amount) {
        await tx.subscriptionInvoice.updateMany({
          where: { tenantId: ctx.tenantId, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
        await tx.tenant.update({
          where: { id: ctx.tenantId },
          data: {
            plan: plan.name,
            addons: [],
            yearly: false,
            subStatus: 'ACTIVE',
            periodEnd: addMonths(new Date(), 1200),
          },
        });
        await audit(
          tx,
          ctx,
          'PLAN_CHANGE',
          'subscription',
          ctx.tenantId,
          plan.name,
        );
        return { free: true };
      }
      await tx.subscriptionInvoice.updateMany({
        where: { tenantId: ctx.tenantId, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      const seq = await nextNumber(tx, ctx.tenantId, 'SUB');
      const invoice = await tx.subscriptionInvoice.create({
        data: {
          tenantId: ctx.tenantId,
          number: `${seq}-${ctx.tenantId.slice(0, 8)}`,
          plan: plan.name,
          addons: addons.map((a) => a.key),
          yearly: b.yearly,
          amount,
          reference: b.reference,
        },
      });
      await audit(
        tx,
        ctx,
        'PLAN_REQUEST',
        'subscription',
        invoice.id,
        `${plan.name} ₹${amount}`,
      );
      return invoice;
    });
  }

  @Post('invoices/:id/reference')
  @Roles('OWNER')
  @AlwaysWritable()
  async reference(
    @Me() ctx: Ctx,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(z.object({ reference: zs.text }), body);
    await this.db.subscriptionInvoice.updateMany({
      where: {
        id: parse(zs.id, id),
        tenantId: ctx.tenantId,
        status: 'PENDING',
      },
      data: { reference: b.reference },
    });
    return { ok: true };
  }
}
