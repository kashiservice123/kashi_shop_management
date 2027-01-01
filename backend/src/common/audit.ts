import type { Ctx } from './auth';
import type { Tx } from './db';

export const audit = (
  db: Tx,
  ctx: Ctx,
  action: string,
  entity: string,
  entityId?: string,
  summary?: string,
) =>
  db.auditLog.create({
    data: {
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      userName: ctx.name,
      action,
      entity,
      entityId,
      summary,
    },
  });

/** For platform changes that belong to no shop (brands, platform settings). */
export const platformAudit = (
  db: Tx,
  ctx: Ctx,
  action: string,
  entity: string,
  entityId?: string,
  summary?: string,
) =>
  db.platformAudit.create({
    data: {
      userId: ctx.userId,
      userName: ctx.name,
      action,
      entity,
      entityId,
      summary: summary?.slice(0, 500),
    },
  });

export const notify = (
  db: Tx,
  tenantId: string,
  title: string,
  body: string,
  opts: { role?: string; userId?: string; key?: string } = {},
) =>
  db.notification.createMany({
    data: [
      {
        tenantId,
        title,
        body,
        role: opts.role,
        userId: opts.userId,
        key: opts.key,
      },
    ],
    skipDuplicates: true,
  });
