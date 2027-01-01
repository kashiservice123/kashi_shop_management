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
import { type Ctx, Me } from '../common/auth';
import { Db } from '../common/db';
import { parse, r2, zs } from '../common/util';
import { SalesService } from './sales.service';
import { APPROVAL_TYPES, DECIDERS } from './approval.util';

const OUTSIDE = ['CUSTOMER', 'SUPPLIER', 'AGENT'];

@Controller('approvals')
export class ApprovalsController {
  constructor(
    private readonly db: Db,
    private readonly sales: SalesService,
  ) {}

  private staff(ctx: Ctx) {
    if (!ctx.tenantId || OUTSIDE.includes(ctx.role))
      throw new ForbiddenException('Ye sirf staff ke liye hai');
  }

  /** Deciders see everything; others see their own requests. */
  @Get()
  list(@Me() ctx: Ctx, @Query('status') status?: string) {
    this.staff(ctx);
    return this.db.approval.findMany({
      where: {
        tenantId: ctx.tenantId,
        ...(DECIDERS.includes(ctx.role) ? {} : { requestedById: ctx.userId }),
        ...(status ? { status: parse(z.string().max(20), status) } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  @Post()
  async ask(@Me() ctx: Ctx, @Body() body: unknown) {
    this.staff(ctx);
    const b = parse(
      z.object({
        type: z.enum(APPROVAL_TYPES),
        amount: zs.money.default(0),
        refId: z.string().max(60).nullish(),
        note: zs.opt,
        payload: z
          .record(
            z.string().max(40),
            z.union([z.string().max(200), z.number(), z.boolean(), z.null()]),
          )
          .default({}),
      }),
      body,
    );
    const label: Record<string, string> = {
      DISCOUNT: `${b.amount}% discount`,
      CREDIT: `₹${b.amount} udhaar`,
      CANCEL: 'bill cancel',
      RETURN: `₹${b.amount} return`,
      PRICE: `daam ₹${b.amount}`,
      STOCK_ADJUST: `stock farq ${b.amount}`,
      GRN_EXCESS: `zyada maal ${b.amount}`,
    };
    const summary = `${ctx.name}: ${label[b.type]}${b.note ? ` (${b.note})` : ''}`;
    const row = await this.db.approval.create({
      data: {
        tenantId: ctx.tenantId,
        type: b.type,
        amount: b.amount,
        refId: b.refId,
        payload: b.payload,
        reason: b.note,
        summary,
        requestedById: ctx.userId,
        requestedBy: ctx.name,
        // the owner approving their own request would be pointless
        ...(DECIDERS.includes(ctx.role)
          ? {
              status: 'APPROVED',
              decidedById: ctx.userId,
              decidedBy: ctx.name,
              decidedAt: new Date(),
            }
          : {}),
      },
    });
    if (row.status === 'PENDING')
      for (const role of DECIDERS)
        await notify(this.db, ctx.tenantId, 'Approval chahiye', summary, {
          role,
        });
    return row;
  }

  @Post(':id/decide')
  async decide(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    if (!DECIDERS.includes(ctx.role))
      throw new ForbiddenException('Approval sirf malik ya manager de sakte');
    const b = parse(z.object({ approve: z.boolean(), reason: zs.opt }), body);
    const a = await this.db.approval.findFirst({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId },
    });
    if (!a) throw new BadRequestException('Approval nahi mila');
    if (a.requestedById === ctx.userId && ctx.role !== 'OWNER')
      throw new ForbiddenException('Apni arzi khud approve nahi kar sakte');
    if (!b.approve && !b.reason)
      throw new BadRequestException('Mana karne ki wajah likhein');
    const claim = await this.db.approval.updateMany({
      where: { id: a.id, status: 'PENDING' },
      data: {
        status: b.approve ? 'APPROVED' : 'REJECTED',
        decidedById: ctx.userId,
        decidedBy: ctx.name,
        decidedAt: new Date(),
        reason: b.reason ?? a.reason,
      },
    });
    if (!claim.count) throw new BadRequestException('Iska faisla ho chuka');
    // a cancel is done the moment it is approved
    let result: unknown = null;
    if (b.approve && a.type === 'CANCEL' && a.refId) {
      result = await this.sales.cancel(
        ctx,
        a.refId,
        `${a.reason ?? ''} (arzi: ${a.requestedBy})`.trim(),
      );
      await this.db.approval.update({
        where: { id: a.id },
        data: { status: 'USED', usedAt: new Date() },
      });
    }
    if (a.requestedById)
      await notify(
        this.db,
        ctx.tenantId,
        b.approve ? 'Approval mil gaya' : 'Approval nahi mila',
        `${a.summary}${b.reason ? `: ${b.reason}` : ''}`,
        { userId: a.requestedById },
      );
    await audit(
      this.db,
      ctx,
      b.approve ? 'APPROVE' : 'REJECT',
      'approval',
      a.id,
      `${a.summary} ₹${r2(Number(a.amount))}`,
    );
    return { ok: true, result };
  }
}
