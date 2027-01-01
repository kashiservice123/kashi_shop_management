import {
  BadRequestException,
  ConflictException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { limitPlan } from '../common/plans';
import { audit } from '../common/audit';
import { rememberMasters } from '../common/masters';
import { type Ctx, Me } from '../common/auth';
import { Db } from '../common/db';
import { owned, parse, zs, parsePatch } from '../common/util';
import { RESOURCES, Resource } from './registry';

const listQuery = z.object({
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(1000).default(25),
  sort: z.string().regex(/^\w+$/).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
  deleted: z.enum(['true', 'false']).optional(),
});
const ids = z.object({ ids: z.array(zs.id).min(1).max(500) });

/** One CRUD API for every entry in the registry. Every query is scoped to the caller's tenant. */
@Controller('r/:resource')
export class ResourceController {
  constructor(private readonly db: Db) {}

  private get(name: string, ctx: Ctx): { r: Resource; m: any } {
    const r = Object.hasOwn(RESOURCES, name) ? RESOURCES[name] : undefined;
    if (!r) throw new NotFoundException('Aisa koi record type nahi');
    if (!ctx.tenantId || !r.perm.some((p) => ctx.modules.includes(p)))
      throw new ForbiddenException('Is module ki permission nahi hai');
    return { r, m: (this.db as any)[r.model] };
  }

  private where(r: Resource, ctx: Ctx, query: Record<string, any>) {
    const q = parse(listQuery, query);
    const where: any = { tenantId: ctx.tenantId, ...r.fixed };
    if (r.soft) where.deletedAt = q.deleted === 'true' ? { not: null } : null;
    if (q.q)
      where.OR = r.search.map((f) => ({
        [f]: { contains: q.q, mode: 'insensitive' },
      }));
    for (const f of r.filters ?? [])
      if (typeof query[f] === 'string' && query[f]) where[f] = query[f];
    const allowed = [...r.search, ...Object.keys(r.schema.shape), 'createdAt'];
    const sort =
      q.sort && allowed.includes(q.sort) ? q.sort : (r.sort ?? 'createdAt');
    return { q, where, orderBy: [{ [sort]: q.dir }, { id: 'asc' }] };
  }

  @Get()
  async list(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Query() query: Record<string, any>,
  ) {
    const { r, m } = this.get(name, ctx);
    const { q, where, orderBy } = this.where(r, ctx, query);
    const [items, total] = await Promise.all([
      m.findMany({
        where,
        orderBy,
        include: r.include,
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      m.count({ where }),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  }

  /** Totals for the cards above a list: all records, the bin, one count per filter value, and sums. */
  @Get('summary')
  async summary(@Me() ctx: Ctx, @Param('resource') name: string) {
    const { r, m } = this.get(name, ctx);
    const all = { tenantId: ctx.tenantId, ...r.fixed };
    const live = r.soft ? { ...all, deletedAt: null } : all;
    const total = await m.count({ where: live });
    const deleted = r.soft
      ? await m.count({ where: { ...all, deletedAt: { not: null } } })
      : 0;
    const groups: Record<string, { value: string; count: number }[]> = {};
    for (const f of (r.filters ?? []).filter((x) => !x.endsWith('Id'))) {
      const rows = await m.groupBy({
        by: [f],
        where: live,
        _count: { _all: true },
      });
      groups[f] = rows
        .map((x: any) => ({ value: String(x[f] ?? ''), count: x._count._all }))
        .filter((x: any) => x.value);
    }
    const sums: Record<string, number> = {};
    if (r.sums) {
      const agg = await m.aggregate({
        where: live,
        _sum: Object.fromEntries(r.sums.map((f) => [f, true])),
      });
      for (const f of r.sums) sums[f] = Number(agg._sum[f] ?? 0);
    }
    return { total, deleted, groups, sums, bulk: r.bulk ?? [] };
  }

  @Post('bulk-update')
  async bulkUpdate(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Body() body: unknown,
  ) {
    const { r, m } = this.get(name, ctx);
    const b = parse(
      ids.extend({ data: z.record(z.string(), z.unknown()) }),
      body,
    );
    const keys = Object.keys(b.data);
    if (!keys.length || keys.some((k) => !(r.bulk ?? []).includes(k)))
      throw new BadRequestException('Ye cheez ek saath nahi badal sakti');
    const parsed: any = parse(r.schema.partial(), b.data);
    const data = Object.fromEntries(keys.map((k) => [k, parsed[k]]));
    await this.checkRefs(r, ctx, data);
    const res = await m.updateMany({
      where: { id: { in: b.ids }, tenantId: ctx.tenantId, ...r.fixed },
      data,
    });
    await audit(
      this.db,
      ctx,
      'BULK_UPDATE',
      name,
      undefined,
      `${res.count} records: ${keys.join(', ')}`,
    );
    return { updated: res.count };
  }

  @Get(':id')
  async one(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Param('id') id: string,
  ) {
    const { r, m } = this.get(name, ctx);
    const row = await m.findFirst({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId, ...r.fixed },
      include: r.include,
    });
    if (!row) throw new NotFoundException('Record nahi mila');
    return row;
  }

  private async checkRefs(r: Resource, ctx: Ctx, data: Record<string, any>) {
    for (const [field, model] of Object.entries(r.refs ?? {})) {
      if (data[field]) await owned(this.db, model, ctx.tenantId, data[field]);
    }
  }

  private async create(r: Resource, m: any, ctx: Ctx, body: unknown) {
    if (r.noCreate) throw new BadRequestException('Ye record khud banta hai');
    const data: any = {
      ...parse(r.schema, body),
      ...r.fixed,
      tenantId: ctx.tenantId,
    };
    await this.checkRefs(r, ctx, data);
    if (r.limit) {
      const tenant = await this.db.tenant.findUniqueOrThrow({
        where: { id: ctx.tenantId },
      });
      const plan = await this.db.plan.findUnique({
        where: { name: limitPlan(tenant) },
      });
      const extra =
        r.limit === 'branches' && tenant.addons.includes('br') ? 1 : 0;
      const used = await m.count({
        where: { tenantId: ctx.tenantId, deletedAt: null },
      });
      if (plan && used >= plan[r.limit] + extra)
        throw new ForbiddenException(
          `${tenant.plan} plan mein itne hi ${r.limit} hain. Plan badhayein.`,
        );
    }
    if (r.model === 'ticket') data.userId = ctx.userId;
    if (
      r.model === 'master' &&
      (await this.db.master.findFirst({
        where: {
          tenantId: ctx.tenantId,
          kind: data.kind,
          name: { equals: data.name, mode: 'insensitive' },
          deletedAt: null,
        },
      }))
    )
      throw new ConflictException('Ye naam is list mein pehle se hai');
    const row = await m.create({ data });
    await this.remember(r, ctx, data);
    return row;
  }

  /** Values typed into the form join the shop's dropdown lists for next time. */
  private remember(r: Resource, ctx: Ctx, data: Record<string, any>) {
    if (!r.remember) return;
    const pairs = Object.entries(r.remember).map(
      ([field, kind]) =>
        [
          kind,
          field.startsWith('attributes.')
            ? data.attributes?.[field.slice(11)]
            : data[field],
        ] as [string, unknown],
    );
    return rememberMasters(this.db, ctx.tenantId, pairs);
  }

  @Post()
  async add(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Body() body: unknown,
  ) {
    const { r, m } = this.get(name, ctx);
    const row = await this.create(r, m, ctx, body);
    await audit(
      this.db,
      ctx,
      'CREATE',
      name,
      row.id,
      row.name ?? row.label ?? row.item ?? row.subject,
    );
    return row;
  }

  @Post('import')
  async import(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Body() body: unknown,
  ) {
    const { r, m } = this.get(name, ctx);
    const { rows } = parse(
      z.object({
        rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
      }),
      body,
    );
    let created = 0;
    const errors: string[] = [];
    for (const [i, row] of rows.entries()) {
      try {
        await this.create(
          r,
          m,
          ctx,
          Object.fromEntries(Object.entries(row).filter(([, v]) => v !== '')),
        );
        created++;
      } catch (e: any) {
        errors.push(
          `Line ${i + 2}: ${e.code === 'P2002' ? 'pehle se hai' : e.message}`,
        );
      }
    }
    await audit(this.db, ctx, 'IMPORT', name, undefined, `${created} records`);
    return { created, failed: errors.length, errors: errors.slice(0, 20) };
  }

  @Patch(':id')
  async edit(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    const { r, m } = this.get(name, ctx);
    if (r.noCreate) throw new BadRequestException('Ise badla nahi ja sakta');
    const parsed: any = parsePatch(r.schema, body);
    // only fields the caller actually sent, so schema defaults never overwrite stored values
    const data = Object.fromEntries(
      Object.entries(parsed).filter(([k]) => body && k in body),
    );
    await this.checkRefs(r, ctx, data);
    const res = await m.updateMany({
      where: { id: parse(zs.id, id), tenantId: ctx.tenantId, ...r.fixed },
      data,
    });
    if (!res.count) throw new NotFoundException('Record nahi mila');
    await this.remember(r, ctx, data);
    await audit(this.db, ctx, 'UPDATE', name, id, Object.keys(data).join(', '));
    return m.findUnique({ where: { id }, include: r.include });
  }

  private async remove(ctx: Ctx, name: string, list: string[]) {
    const { r, m } = this.get(name, ctx);
    if (r.noDelete)
      throw new BadRequestException('Ye record mitaya nahi ja sakta');
    const where = { id: { in: list }, tenantId: ctx.tenantId, ...r.fixed };
    const res = r.soft
      ? await m.updateMany({
          where: { ...where, deletedAt: null },
          data: { deletedAt: new Date() },
        })
      : await m.deleteMany({ where });
    await audit(
      this.db,
      ctx,
      'DELETE',
      name,
      list.length === 1 ? list[0] : undefined,
      `${res.count} records`,
    );
    return { deleted: res.count };
  }

  @Delete(':id')
  destroy(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Param('id') id: string,
  ) {
    return this.remove(ctx, name, [parse(zs.id, id)]);
  }

  @Post('bulk-delete')
  bulkDelete(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Body() body: unknown,
  ) {
    return this.remove(ctx, name, parse(ids, body).ids);
  }

  @Post('restore')
  async restore(
    @Me() ctx: Ctx,
    @Param('resource') name: string,
    @Body() body: unknown,
  ) {
    const { r, m } = this.get(name, ctx);
    if (!r.soft) throw new BadRequestException('Restore nahi ho sakta');
    const res = await m.updateMany({
      where: {
        id: { in: parse(ids, body).ids },
        tenantId: ctx.tenantId,
        ...r.fixed,
      },
      data: { deletedAt: null },
    });
    await audit(
      this.db,
      ctx,
      'RESTORE',
      name,
      undefined,
      `${res.count} records`,
    );
    return { restored: res.count };
  }
}

@Module({ controllers: [ResourceController] })
export class ResourcesModule {}
