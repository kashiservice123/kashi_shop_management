import { AsyncLocalStorage } from 'node:async_hooks';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * A shop can run on its own database (Pro plan). The platform database always keeps the
 * shop's row, its logins and everything about plans and billing; the shop's own database
 * keeps all of its business data (bills, stock, khata...). Code keeps using the one `Db`
 * service: each model call goes to the right database on its own.
 *
 * How the right database is chosen, in order:
 *  1. platform models always use the platform database;
 *  2. inside a request (or `runAsTenant`) the signed-in shop decides;
 *  3. outside one, a call that names a single `tenantId` in its where/data uses that shop.
 * Anything else (global scans by automation) uses the platform database, and automation
 * runs those scans again inside each own-database shop.
 */

/** Models that always live in the platform database. */
export const PLATFORM_MODELS = new Set([
  'tenant',
  'user',
  'plan',
  'addon',
  'lead',
  'siteSetting',
  'resetToken',
  'brand',
  'platformAudit',
  'loginLog',
  'paymentIntent',
  'subscription',
  'subscriptionInvoice',
  'ticket',
  'tenantDb',
]);

/** Shop data models, parents before children (safe order to copy). */
export function shopModels(): string[] {
  const models = Prisma.dmmf.datamodel.models;
  const edges = new Map<string, string[]>();
  for (const m of models)
    edges.set(
      m.name,
      m.fields
        .filter((f) => f.relationFromFields?.length && f.type !== m.name)
        .map((f) => f.type),
    );
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (n: string) => {
    if (seen.has(n)) return;
    seen.add(n);
    for (const d of edges.get(n) ?? []) visit(d);
    order.push(n);
  };
  models.forEach((m) => visit(m.name));
  return order
    .map((n) => n.charAt(0).toLowerCase() + n.slice(1))
    .filter(
      (n) =>
        !PLATFORM_MODELS.has(n) &&
        models
          .find((m) => m.name.toLowerCase() === n.toLowerCase())!
          .fields.some((f) => f.name === 'tenantId'),
    );
}

type Scope = { tenantId: string | null };
export const tenantScope = new AsyncLocalStorage<Scope>();

/** Runs `fn` as if a user of this shop made the request. */
export const runAsTenant = <T>(tenantId: string, fn: () => Promise<T>) =>
  tenantScope.run({ tenantId }, fn);

/** Sets the shop of the current request; the request's scope is opened by middleware. */
export function setRequestTenant(tenantId: string | null) {
  const s = tenantScope.getStore();
  if (s) s.tenantId = tenantId;
}

const log = new Logger('TenantDb');
const clients = new Map<string, PrismaClient>();
/** Shops whose data is being moved: writes are refused until it finishes. */
export const movingTenants = new Set<string>();
/** Own-database shops whose database did not answer: nothing may fall back to the platform. */
export const downTenants = new Set<string>();
const downError = () =>
  new ServiceUnavailableException(
    'Dukaan ka apna database abhi jawab nahi de raha. Thodi der baad koshish karein.',
  );

export function newClient(url: string) {
  return new PrismaClient({
    datasources: { db: { url } },
    transactionOptions: { maxWait: 10_000, timeout: 30_000 },
  });
}

export const ownDbTenants = () => [...clients.keys()];
export const ownClient = (tenantId: string) => clients.get(tenantId);

export async function attachOwnDb(tenantId: string, url: string) {
  const old = clients.get(tenantId);
  const c = newClient(url);
  await c.$connect();
  clients.set(tenantId, c);
  downTenants.delete(tenantId);
  if (old) await old.$disconnect().catch(() => {});
  log.log(`Shop ${tenantId} now uses its own database`);
}

export async function detachOwnDb(tenantId: string) {
  const c = clients.get(tenantId);
  clients.delete(tenantId);
  if (c) await c.$disconnect().catch(() => {});
}

export async function detachAll() {
  for (const id of [...clients.keys()]) await detachOwnDb(id);
}

/** The single shop a call names, if any (where.tenantId, data.tenantId or data[i].tenantId). */
function namedTenant(args: any): string | undefined {
  if (!args || typeof args !== 'object') return;
  const ids = new Set<string>();
  const take = (v: unknown) => {
    if (typeof v === 'string') ids.add(v);
  };
  take(args.where?.tenantId);
  const data = args.data ?? args.create;
  if (Array.isArray(data)) data.forEach((d) => take(d?.tenantId));
  else take(data?.tenantId);
  return ids.size === 1 ? [...ids][0] : undefined;
}

const ROUTED_ROOT = new Set([
  '$transaction',
  '$queryRaw',
  '$executeRaw',
  '$queryRawUnsafe',
  '$executeRawUnsafe',
]);

/** Keeps the shop's copy of its own Tenant row (needed by foreign keys) up to date. */
export async function copyTenantRow(platform: PrismaClient, tenantId: string) {
  const own = clients.get(tenantId);
  if (!own) return;
  const row = await platform.tenant.findUnique({ where: { id: tenantId } });
  if (!row) return;
  const data = { ...row, brandId: null } as any;
  await own.tenant.upsert({
    where: { id: tenantId },
    create: data,
    update: data,
  });
}

/**
 * Wraps the platform client. Shop data goes to the shop's own database when it has one;
 * inside a transaction on a shop database, platform models still go to the platform.
 */
export function routed<T extends PrismaClient>(platform: T): T {
  const wrapTx = (tx: any) =>
    new Proxy(tx, {
      get(target, prop: string | symbol) {
        if (typeof prop === 'string' && PLATFORM_MODELS.has(prop))
          return self[prop] as unknown;
        return Reflect.get(target, prop);
      },
    });

  const pick = (prop: string, args?: any) => {
    const scoped = tenantScope.getStore()?.tenantId;
    const id = scoped ?? (args === undefined ? undefined : namedTenant(args));
    if (id && downTenants.has(id)) throw downError();
    return id ? clients.get(id) : undefined;
  };

  // tenant row changes made on the platform are copied to the shop's database
  const mirrorTenant = (result: any, args: any) => {
    const ids = new Set<string>();
    if (result?.id) ids.add(result.id);
    if (typeof args?.where?.id === 'string') ids.add(args.where.id);
    for (const id of ids)
      if (clients.has(id))
        void copyTenantRow(platform, id).catch((e) =>
          log.error(`Could not copy shop row ${id}: ${e.message}`),
        );
    // updateMany on many shops: copy all own-database shops (there are few)
    if (!ids.size)
      for (const id of clients.keys())
        void copyTenantRow(platform, id).catch(() => {});
  };

  const delegates = new Map<string, any>();
  // Prisma methods must run with the real client as `this`, never this proxy
  const raw = (prop: string | symbol) => {
    const v = Reflect.get(platform, prop);
    return typeof v === 'function' ? v.bind(platform) : v;
  };
  const self: any = new Proxy(platform, {
    get(target, prop: string | symbol) {
      if (typeof prop !== 'string') return raw(prop);
      if (!clients.size && !downTenants.size) return raw(prop);

      if (prop === 'tenant') {
        return new Proxy((target as any).tenant, {
          get(d, op: string | symbol) {
            const fn = d[op];
            if (typeof fn !== 'function') return fn;
            if (
              typeof op !== 'string' ||
              !/^(update|upsert|updateMany)$/.test(op)
            )
              return fn.bind(d);
            return async (args: any) => {
              const result = await fn.call(d, args);
              mirrorTenant(result, args);
              return result;
            };
          },
        });
      }
      if (PLATFORM_MODELS.has(prop)) return raw(prop);

      if (ROUTED_ROOT.has(prop)) {
        const own = pick(prop);
        if (!own) return raw(prop);
        if (prop === '$transaction')
          return (arg: any, opts?: any) =>
            typeof arg === 'function'
              ? own.$transaction((tx) => arg(wrapTx(tx)), opts)
              : own.$transaction(arg, opts);
        return (own as any)[prop].bind(own);
      }

      const base = raw(prop);
      if (!base || typeof base !== 'object' || prop.startsWith('$'))
        return base;
      // a model delegate: choose the database per call
      let d = delegates.get(prop);
      if (!d) {
        d = new Proxy(base, {
          get(del, op: string | symbol) {
            const fn = del[op];
            if (typeof op !== 'string' || typeof fn !== 'function') return fn;
            return (args?: any) => {
              const own = pick(prop, args ?? {});
              return own ? (own as any)[prop][op](args) : fn.call(del, args);
            };
          },
        });
        delegates.set(prop, d);
      }
      return d;
    },
  });
  return self as T;
}

const jsonFields = (m: string) =>
  Prisma.dmmf.datamodel.models
    .find((x) => x.name.toLowerCase() === m.toLowerCase())!
    .fields.filter((f) => f.type === 'Json')
    .map((f) => f.name);

/** Rows of one shop in one database, per model. */
export async function countRows(c: PrismaClient, tenantId: string) {
  const out: Record<string, number> = {};
  for (const m of shopModels())
    out[m] = await (c as any)[m].count({ where: { tenantId } });
  return out;
}

/** Copies one shop's data from one database to another, parents first, in batches. */
export async function copyShopData(
  from: PrismaClient,
  to: PrismaClient,
  tenantId: string,
  batch = 500,
) {
  for (const m of shopModels()) {
    let cursor: string | undefined;
    for (;;) {
      const rows = await (from as any)[m].findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
        take: batch,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (!rows.length) break;
      const json = jsonFields(m);
      // a null JSON value has to be written as a database NULL
      for (const r of rows)
        for (const f of json) if (r[f] === null) r[f] = Prisma.DbNull;
      await (to as any)[m].createMany({ data: rows, skipDuplicates: true });
      cursor = rows[rows.length - 1].id;
      if (rows.length < batch) break;
    }
  }
}

/** Removes one shop's data from a database, children first. */
export async function deleteShopData(c: PrismaClient, tenantId: string) {
  const models = shopModels().reverse();
  await c.$transaction(
    async (tx) => {
      for (const m of models)
        await (tx as any)[m].deleteMany({ where: { tenantId } });
    },
    { timeout: 120_000 },
  );
}
