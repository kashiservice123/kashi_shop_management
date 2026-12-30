import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../common/audit';
import { type Ctx, Me, Perm, Roles } from '../common/auth';
import { Db, type Tx } from '../common/db';
import { owned, parse, r2, zs } from '../common/util';

/** Commission on a bill, reduced in proportion to what came back. */
const earnedOn = (s: { commission: any; total: any; returned: any }) =>
  r2(
    Number(s.commission) *
      (Number(s.total) > 0 ? 1 - Number(s.returned) / Number(s.total) : 1),
  );

async function ledger(db: Tx, tenantId: string, agentId?: string) {
  const [sales, paid] = await Promise.all([
    db.sale.findMany({
      where: {
        tenantId,
        agentId: agentId ?? { not: null },
        status: { not: 'CANCELLED' },
      },
      include: { party: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    db.expense.findMany({
      where: {
        tenantId,
        deletedAt: null,
        agentId: agentId ?? { not: null },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  const totals = (id: string) => {
    const mine = sales.filter((s) => s.agentId === id);
    const earned = r2(mine.reduce((a, s) => a + earnedOn(s), 0));
    const given = r2(
      paid
        .filter((p) => p.agentId === id)
        .reduce((a, p) => a + Number(p.amount), 0),
    );
    return {
      bills: mine.length,
      customers: new Set(mine.map((s) => s.partyId).filter(Boolean)).size,
      sales: r2(
        mine.reduce((a, s) => a + Number(s.total) - Number(s.returned), 0),
      ),
      earned,
      paid: given,
      balance: r2(earned - given),
    };
  };
  return { sales, paid, totals };
}

@Controller('agents')
export class AgentsController {
  constructor(private readonly db: Db) {}

  /** Names only, for the billing screen. */
  @Get('list')
  @Perm('pos', 'agents', 'staff')
  list(@Me() ctx: Ctx) {
    return this.db.agent.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null, active: true },
      select: { id: true, name: true, commissionPct: true },
      orderBy: { name: 'asc' },
    });
  }

  @Get('summary')
  @Perm('agents')
  async summary(@Me() ctx: Ctx) {
    const agents = await this.db.agent.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    const book = await ledger(this.db, ctx.tenantId);
    return agents.map((a) => ({ ...a, ...book.totals(a.id) }));
  }

  private async statement(tenantId: string, id: string) {
    const agent = await owned(this.db, 'agent', tenantId, id);
    const book = await ledger(this.db, tenantId, agent.id);
    return {
      agent,
      ...book.totals(agent.id),
      entries: book.sales.slice(0, 500).map((s) => ({
        id: s.id,
        number: s.number,
        createdAt: s.createdAt,
        customer: s.party?.name ?? 'Walk-in',
        total: s.total,
        commission: earnedOn(s),
      })),
      payments: book.paid,
    };
  }

  /** An agent's own login sees only this. */
  @Get('mine')
  @Roles('AGENT')
  async mine(@Me() ctx: Ctx) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id: ctx.userId },
    });
    if (!user.agentId)
      throw new BadRequestException('Ye login kisi agent se juda nahi');
    return this.statement(ctx.tenantId, user.agentId);
  }

  @Get(':id')
  @Perm('agents')
  one(@Me() ctx: Ctx, @Param('id') id: string) {
    return this.statement(ctx.tenantId, parse(zs.id, id));
  }

  @Post(':id/pay')
  @Perm('agents')
  async pay(@Me() ctx: Ctx, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(z.object({ amount: zs.qty, method: zs.method }), body);
    return this.db.$transaction(async (tx) => {
      const agent = await owned(tx, 'agent', ctx.tenantId, parse(zs.id, id));
      // lock the agent row so two payments cannot both pass the balance check
      await tx.agent.update({
        where: { id: agent.id },
        data: { name: agent.name },
      });
      const { balance } = (await ledger(tx, ctx.tenantId, agent.id)).totals(
        agent.id,
      );
      if (b.amount > balance)
        throw new BadRequestException(`Sirf ₹${balance} dena baki hai`);
      await tx.expense.create({
        data: {
          tenantId: ctx.tenantId,
          agentId: agent.id,
          label: `Commission ${agent.name}`,
          category: 'Commission',
          amount: b.amount,
          method: b.method,
        },
      });
      await audit(tx, ctx, 'COMMISSION', 'agent', agent.id, `₹${b.amount}`);
      return { ok: true };
    });
  }
}
