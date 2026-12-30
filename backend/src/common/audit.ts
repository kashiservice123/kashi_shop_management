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
