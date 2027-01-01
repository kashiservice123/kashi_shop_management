import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Logger,
  NotFoundException,
  OnModuleInit,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { platformAudit } from '../common/audit';
import { type Ctx, Me, Roles } from '../common/auth';
import { Db } from '../common/db';
import {
  attachOwnDb,
  copyShopData,
  countRows,
  deleteShopData,
  detachOwnDb,
  downTenants,
  movingTenants,
  newClient,
  ownClient,
} from '../common/tenant-db';
import { parse, zs } from '../common/util';
import { open, seal } from '../comms/secret';

const run = promisify(execFile);

const pgUrl = z
  .string()
  .trim()
  .max(1000)
  .regex(
    /^postgres(ql)?:\/\/[^\s]+$/,
    'PostgreSQL ka URL likhein, jaise postgresql://user:password@host:5432/dbname',
  );

/** Host, port and database name: enough to tell two databases apart. */
function where(url: string) {
  const u = new URL(url);
  return `${u.hostname.toLowerCase()}:${u.port || '5432'}/${u.pathname.slice(1).split('?')[0]}`;
}

const sameCounts = (a: Record<string, number>, b: Record<string, number>) =>
  Object.keys(a).every((k) => a[k] === b[k]);

/**
 * A shop on its own database, step by step. The owner asks; the super admin saves the
 * database address, tests it, creates the tables, moves the data and switches the shop
 * over, and can bring it back to the platform the same way. The platform database
 * always keeps the shop's row, logins and plan.
 */
@Controller()
export class OwnDbController implements OnModuleInit {
  private readonly log = new Logger('OwnDb');
  constructor(private readonly db: Db) {}

  /** At start, shops already on their own database are connected before any request. */
  async onModuleInit() {
    const active = await this.db.tenantDb.findMany({
      where: { status: 'ACTIVE', url: { not: null } },
    });
    for (const t of active) {
      try {
        const url = open(t.url!);
        // a new version may bring new tables or columns: apply them before the shop is used
        if (process.env.OWN_DB_MIGRATE !== 'off') await this.deploy(url);
        await attachOwnDb(t.tenantId, url);
      } catch (e: any) {
        // the guard refuses this shop's requests until its database answers again
        downTenants.add(t.tenantId);
        this.log.error(
          `Shop ${t.tenantId}: own database not reachable: ${e.message}`,
        );
      }
    }
  }

  private view(row: any) {
    if (!row) return null;
    const { url, ...rest } = row;
    return { ...rest, hasUrl: !!url, where: url ? where(open(url)) : null };
  }

  // ---------- shop owner ----------

  @Get('account/own-db')
  @Roles('OWNER')
  async mine(@Me() ctx: Ctx) {
    return this.view(
      await this.db.tenantDb.findUnique({ where: { tenantId: ctx.tenantId } }),
    );
  }

  @Post('account/own-db')
  @Roles('OWNER')
  async ask(@Me() ctx: Ctx, @Body() body: unknown) {
    const b = parse(
      z.object({
        note: z.string().trim().max(500).optional(),
        url: pgUrl.optional(),
      }),
      body,
    );
    const row = await this.db.tenantDb.findUnique({
      where: { tenantId: ctx.tenantId },
    });
    if (
      row &&
      !['REQUESTED', 'SAVED', 'RETURNED', 'FAILED'].includes(row.status)
    )
      throw new ConflictException('Aapki arzi par kaam chal raha hai');
    const data = {
      status: b.url ? 'SAVED' : 'REQUESTED',
      note: b.note ?? null,
      lastError: null,
      ...(b.url ? { url: seal(b.url) } : {}),
    };
    return this.view(
      await this.db.tenantDb.upsert({
        where: { tenantId: ctx.tenantId },
        create: { tenantId: ctx.tenantId, ...data },
        update: data,
      }),
    );
  }

  // ---------- super admin ----------

  @Get('admin/own-db')
  @Roles('SUPERADMIN', 'SUPPORT')
  async list() {
    const rows = await this.db.tenantDb.findMany({
      orderBy: { updatedAt: 'desc' },
    });
    const shops = await this.db.tenant.findMany({
      where: { id: { in: rows.map((r) => r.tenantId) } },
      select: { id: true, name: true, phone: true, plan: true },
    });
    const byId = new Map(shops.map((s) => [s.id, s]));
    return rows.map((r) => ({ ...this.view(r), shop: byId.get(r.tenantId) }));
  }

  private async row(tenantId: string) {
    const row = await this.db.tenantDb.findUnique({
      where: { tenantId: parse(zs.id, tenantId) },
    });
    if (!row) throw new NotFoundException('Is dukaan ki arzi nahi mili');
    return row;
  }

  private url(row: { url: string | null }) {
    if (!row.url)
      throw new BadRequestException('Pehle database ka URL save karein');
    const url = open(row.url);
    const platform = process.env.DATABASE_URL;
    if (platform && where(platform) === where(url))
      throw new BadRequestException(
        'Ye platform ka hi database hai. Dukaan ke liye alag database dein.',
      );
    return url;
  }

  /** The same migrations as the platform, so both databases always match the code. */
  private async deploy(url: string) {
    await run(
      process.execPath,
      [
        require.resolve('prisma/build/index.js'),
        'migrate',
        'deploy',
        '--schema',
        join(__dirname, '../../prisma/schema.prisma'),
      ],
      {
        env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
        timeout: 180_000,
      },
    );
  }

  private fail(tenantId: string, e: any, step: string) {
    const msg = `${step}: ${String(e?.message ?? e)
      .split('\n')
      .slice(-3)
      .join(' ')
      .slice(0, 400)}`;
    this.log.error(`Shop ${tenantId} ${msg}`);
    return this.db.tenantDb.update({
      where: { tenantId },
      data: { lastError: msg },
    });
  }

  @Put('admin/own-db/:tenantId')
  @Roles('SUPERADMIN')
  async save(
    @Me() ctx: Ctx,
    @Param('tenantId') id: string,
    @Body() body: unknown,
  ) {
    const b = parse(
      z.object({ url: pgUrl, note: z.string().trim().max(500).optional() }),
      body,
    );
    const tenantId = parse(zs.id, id);
    const shop = await this.db.tenant.findUnique({ where: { id: tenantId } });
    if (!shop) throw new NotFoundException('Dukaan nahi mili');
    const row = await this.db.tenantDb.findUnique({ where: { tenantId } });
    if (row && ['MOVING', 'ACTIVE', 'RETURNING'].includes(row.status))
      throw new ConflictException(
        'Dukaan apne database par chal rahi hai. Pehle wapas platform par layein.',
      );
    this.url({ url: seal(b.url) });
    const data = {
      url: seal(b.url),
      status: 'SAVED',
      lastError: null,
      ...(b.note ? { note: b.note } : {}),
    };
    const saved = await this.db.tenantDb.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });
    await platformAudit(
      this.db,
      ctx,
      'OWN_DB_SAVE',
      'Tenant',
      tenantId,
      where(b.url),
    );
    return this.view(saved);
  }

  @Post('admin/own-db/:tenantId/test')
  @Roles('SUPERADMIN')
  async test(@Param('tenantId') id: string) {
    const row = await this.row(id);
    const url = this.url(row);
    const c = newClient(url);
    try {
      const [info] = await c.$queryRaw<{ db: string; v: string }[]>`
        SELECT current_database() AS db, version() AS v`;
      const [tables] = await c.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = '_prisma_migrations'`;
      const status = ['SAVED', 'FAILED', 'REQUESTED', 'RETURNED'].includes(
        row.status,
      )
        ? 'CONNECTED'
        : row.status;
      await this.db.tenantDb.update({
        where: { tenantId: row.tenantId },
        data: { status, lastError: null },
      });
      return {
        ok: true,
        database: info.db,
        version: info.v.split(' ').slice(0, 2).join(' '),
        hasTables: Number(tables.n) > 0,
      };
    } catch (e: any) {
      await this.fail(row.tenantId, e, 'Connect nahi hua');
      throw new BadRequestException(
        'Database se connect nahi hua. URL, password aur firewall jaanchein.',
      );
    } finally {
      await c.$disconnect().catch(() => {});
    }
  }

  @Post('admin/own-db/:tenantId/migrate')
  @Roles('SUPERADMIN')
  async migrate(@Me() ctx: Ctx, @Param('tenantId') id: string) {
    const row = await this.row(id);
    if (!['CONNECTED', 'MIGRATED', 'RETURNED'].includes(row.status))
      throw new BadRequestException('Pehle "Connection jaanchein" chalayein');
    const url = this.url(row);
    try {
      await this.deploy(url);
    } catch (e: any) {
      await this.fail(row.tenantId, e.stderr || e, 'Tables nahi bane');
      throw new BadRequestException(
        'Tables nahi ban paaye. Database user ko tables banane ki ijazat chahiye.',
      );
    }
    await this.db.tenantDb.update({
      where: { tenantId: row.tenantId },
      data: {
        status: row.status === 'RETURNED' ? 'RETURNED' : 'MIGRATED',
        lastError: null,
      },
    });
    await platformAudit(this.db, ctx, 'OWN_DB_MIGRATE', 'Tenant', row.tenantId);
    return { ok: true };
  }

  /** Copies the shop's data to its database, checks every table and switches the shop over. */
  @Post('admin/own-db/:tenantId/move')
  @Roles('SUPERADMIN')
  async move(@Me() ctx: Ctx, @Param('tenantId') id: string) {
    const row = await this.row(id);
    if (!['MIGRATED', 'RETURNED'].includes(row.status))
      throw new BadRequestException('Pehle "Tables banayein" chalayein');
    const url = this.url(row);
    const tenantId = row.tenantId;
    const dest = newClient(url);
    movingTenants.add(tenantId);
    await this.db.tenantDb.update({
      where: { tenantId },
      data: { status: 'MOVING' },
    });
    try {
      // bills that were being saved when the move started get a moment to finish
      await new Promise((r) => setTimeout(r, 1500));
      const shop = await this.db.tenant.findUniqueOrThrow({
        where: { id: tenantId },
      });
      // a second try starts clean: leftovers of this shop in its database are removed
      await deleteShopData(dest, tenantId);
      const tenantRow = { ...shop, brandId: null } as any;
      await dest.tenant.upsert({
        where: { id: tenantId },
        create: tenantRow,
        update: tenantRow,
      });
      await copyShopData(this.db, dest, tenantId);
      const before = await countRows(this.db, tenantId);
      const after = await countRows(dest, tenantId);
      if (!sameCounts(before, after))
        throw new Error(
          `Ginti nahi mili: ${Object.keys(before)
            .filter((k) => before[k] !== after[k])
            .map((k) => `${k} ${before[k]}/${after[k]}`)
            .join(', ')}`,
        );
      await attachOwnDb(tenantId, url);
      // the shop's data now lives in its own database only
      await deleteShopData(this.db, tenantId).catch((e) =>
        this.log.error(
          `Shop ${tenantId}: old platform copy not removed: ${e.message}`,
        ),
      );
      const saved = await this.db.tenantDb.update({
        where: { tenantId },
        data: {
          status: 'ACTIVE',
          activatedAt: new Date(),
          counts: after,
          lastError: null,
        },
      });
      await platformAudit(this.db, ctx, 'OWN_DB_ACTIVE', 'Tenant', tenantId);
      return this.view(saved);
    } catch (e: any) {
      await detachOwnDb(tenantId).catch(() => {});
      await this.db.tenantDb.update({
        where: { tenantId },
        data: { status: row.status },
      });
      await this.fail(tenantId, e, 'Data shift nahi hua');
      throw new BadRequestException(
        'Data shift nahi hua. Dukaan platform par hi chal rahi hai, kuch nahi badla.',
      );
    } finally {
      movingTenants.delete(tenantId);
      await dest.$disconnect().catch(() => {});
    }
  }

  /** Brings the shop back to the platform database. Its own database is left as it is. */
  @Post('admin/own-db/:tenantId/return')
  @Roles('SUPERADMIN')
  async back(@Me() ctx: Ctx, @Param('tenantId') id: string) {
    const row = await this.row(id);
    if (row.status !== 'ACTIVE')
      throw new BadRequestException('Dukaan apne database par nahi chal rahi');
    const tenantId = row.tenantId;
    const own = ownClient(tenantId) ?? newClient(this.url(row));
    const platform = this.db as any;
    movingTenants.add(tenantId);
    await this.db.tenantDb.update({
      where: { tenantId },
      data: { status: 'RETURNING' },
    });
    try {
      await new Promise((r) => setTimeout(r, 1500));
      await detachOwnDb(tenantId);
      await deleteShopData(platform, tenantId);
      await copyShopData(own, platform, tenantId);
      const before = await countRows(own, tenantId);
      const after = await countRows(platform, tenantId);
      if (!sameCounts(before, after)) throw new Error('Ginti nahi mili');
      const saved = await this.db.tenantDb.update({
        where: { tenantId },
        data: { status: 'RETURNED', counts: after, lastError: null },
      });
      await platformAudit(this.db, ctx, 'OWN_DB_RETURN', 'Tenant', tenantId);
      return this.view(saved);
    } catch (e: any) {
      // nothing is lost: the shop carries on in its own database
      await deleteShopData(platform, tenantId).catch(() => {});
      await attachOwnDb(tenantId, this.url(row)).catch(() => {});
      await this.db.tenantDb.update({
        where: { tenantId },
        data: { status: 'ACTIVE' },
      });
      await this.fail(tenantId, e, 'Wapas nahi aaya');
      throw new BadRequestException(
        'Data wapas nahi aa paaya. Dukaan apne database par hi chal rahi hai.',
      );
    } finally {
      movingTenants.delete(tenantId);
      await own.$disconnect().catch(() => {});
    }
  }
}
