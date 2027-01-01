import { Prisma } from '@prisma/client';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { shopSettings } from '../common/settings';
import { CommsService, type CommsSettings } from '../comms/comms.service';
import { notify } from '../common/audit';
import { Db } from '../common/db';
import { detachOwnDb, ownDbTenants, runAsTenant } from '../common/tenant-db';
import { addDays, startOfDay, today, addMonths } from '../common/util';

export const GRACE_DAYS = 7;

/** The "auto mode": expiry, reminders and status flips happen without anyone pressing a button. */
@Injectable()
export class AutomationService implements OnApplicationBootstrap {
  private readonly log = new Logger('Automation');
  private running = false;
  constructor(
    private readonly db: Db,
    private readonly comms: CommsService,
  ) {}

  /** Once a day, shops that asked for it get the list of items running low. */
  private async lowStockMail(day: string) {
    const shops = await this.db.tenant.findMany({
      where: { active: true, subStatus: { not: 'EXPIRED' } },
      select: {
        id: true,
        name: true,
        comms: true,
        users: { where: { role: 'OWNER' }, select: { email: true } },
      },
    });
    for (const t of shops) {
      if (!(t.comms as CommsSettings).lowStockEmail || !t.users[0]?.email)
        continue;
      const products = await this.db.product.findMany({
        where: { tenantId: t.id, deletedAt: null, reorderAt: { gt: 0 } },
        include: { stocks: true },
      });
      const low = products
        .map((p) => ({
          ...p,
          have: p.stocks.reduce((a, s) => a + Number(s.quantity), 0),
        }))
        .filter((p) => p.have <= Number(p.reorderAt));
      if (!low.length) continue;
      const first = await notify(
        this.db,
        t.id,
        'Kam stock ki list bheji',
        `${low.length} item`,
        { role: 'OWNER', key: `lowmail:${day}` },
      );
      if (first.count)
        await this.comms.send(t.id, {
          channel: 'EMAIL',
          to: t.users[0].email,
          subject: `${t.name}: ${low.length} item kam hain`,
          text: low
            .map((p) => `${p.name}: ${p.have} ${p.unit} bacha`)
            .join('\n'),
        });
    }
  }

  onApplicationBootstrap() {
    if (process.env.AUTOMATION !== 'off') void this.run();
  }

  @Cron('0 5 * * * *')
  async hourly() {
    if (process.env.AUTOMATION !== 'off') await this.run();
  }

  /**
   * Shops whose owner asked for deletion 30+ days ago are removed with all their data.
   * Tables that do not cascade from the shop are cleared first.
   */
  async purgeDeleted() {
    const due = await this.db.tenant.findMany({
      where: { deleteRequestedAt: { lt: addDays(new Date(), -30) } },
      select: { id: true, name: true },
    });
    const loose = Prisma.dmmf.datamodel.models
      .filter(
        (m) =>
          m.name !== 'Tenant' &&
          m.fields.some((f) => f.name === 'tenantId') &&
          !m.fields.some((f) => f.type === 'Tenant'),
      )
      .map((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1));
    for (const t of due) {
      try {
        await this.db.$transaction(async (tx) => {
          for (const m of loose)
            await (tx as any)[m].deleteMany({ where: { tenantId: t.id } });
          await tx.tenant.delete({ where: { id: t.id } });
        });
        // a shop on its own database keeps that database: it is the owner's
        await detachOwnDb(t.id);
        this.log.log(`Deleted shop ${t.id} on the owner's request`);
      } catch (e: any) {
        this.log.error(`Could not delete shop ${t.id}: ${e.message}`);
      }
    }
    return due.length;
  }

  /** Reminders and clean-ups that look at shop data of every shop in one database. */
  private async dataScans(day: string) {
    // held bills past their time are dropped (nothing was taken from stock)
    for (const t of await this.db.heldBill.groupBy({
      by: ['tenantId'],
      _count: true,
    })) {
      const s = await shopSettings(this.db, t.tenantId);
      await this.db.heldBill.deleteMany({
        where: {
          tenantId: t.tenantId,
          createdAt: { lt: new Date(Date.now() - s.holdHours * 3600_000) },
        },
      });
    }

    await this.db.emiInstallment.updateMany({
      where: {
        status: 'DUE',
        dueDate: { lt: startOfDay() },
        plan: { status: 'ACTIVE' },
      },
      data: { status: 'OVERDUE' },
    });
    for (const i of await this.db.emiInstallment.findMany({
      where: { status: 'OVERDUE', plan: { status: 'ACTIVE' } },
      include: { plan: true },
      take: 1000,
    })) {
      await notify(
        this.db,
        i.tenantId,
        'EMI baki',
        `Kist ${i.no}: ₹${Number(i.amount)} ki tareekh nikal gayi`,
        { key: `emi:${i.id}` },
      );
    }

    for (const s of await this.db.stock.findMany({
      where: {
        quantity: { gt: 0 },
        expiry: { lte: addDays(new Date(), 30) },
      },
      include: { product: true },
      take: 2000,
    })) {
      await notify(
        this.db,
        s.tenantId,
        'Expiry paas',
        `${s.product.name} (${s.batchNo || 'batch'}) ${s.expiry!.toISOString().slice(0, 10)}`,
        { key: `exp:${s.id}` },
      );
    }

    for (const a of await this.db.asset.findMany({
      where: {
        deletedAt: null,
        nextServiceAt: { lte: addDays(new Date(), 3) },
      },
      take: 1000,
    })) {
      await notify(
        this.db,
        a.tenantId,
        'Service due',
        `${a.name} ki service karni hai`,
        { key: `svc:${a.id}:${a.nextServiceAt!.toISOString().slice(0, 10)}` },
      );
    }

    for (const j of await this.db.job.findMany({
      where: {
        deletedAt: null,
        promisedAt: { lt: new Date() },
        status: { notIn: ['READY', 'DELIVERED', 'CANCELLED'] },
      },
      take: 1000,
    })) {
      await notify(
        this.db,
        j.tenantId,
        'Repair late',
        `${j.number} ${j.item}`,
        { key: `job:${j.id}:${day}` },
      );
    }
    // a customer's complaint should get an answer within a day
    for (const r of await this.db.serviceRequest.findMany({
      where: {
        status: 'PENDING',
        createdAt: { lt: addDays(new Date(), -1) },
      },
      take: 1000,
    })) {
      await notify(
        this.db,
        r.tenantId,
        '24 ghante se jawab baaki',
        `${r.number}: ${r.message.slice(0, 80)}`,
        { role: 'OWNER', key: `req24:${r.id}` },
      );
    }
  }

  async run() {
    if (this.running) return;
    this.running = true;
    try {
      const day = today();
      await this.purgeDeleted();
      // a finished trial on the Free plan simply carries on, free
      await this.db.tenant.updateMany({
        where: {
          plan: 'Free',
          subStatus: 'TRIAL',
          periodEnd: { lt: new Date() },
        },
        data: {
          subStatus: 'ACTIVE',
          addons: [],
          periodEnd: addMonths(new Date(), 1200),
        },
      });
      // the period ended: 7 days of grace (everything works, with a banner), then read-only
      const grace = await this.db.tenant.findMany({
        where: {
          subStatus: { in: ['TRIAL', 'ACTIVE'] },
          periodEnd: { lt: new Date() },
        },
        select: { id: true, subStatus: true },
      });
      for (const t of grace) {
        await this.db.tenant.update({
          where: { id: t.id },
          data: { subStatus: 'GRACE' },
        });
        await this.db.auditLog.create({
          data: {
            tenantId: t.id,
            userName: 'KSM',
            action: 'PLAN_STATUS',
            entity: 'shop',
            entityId: t.id,
            summary: `${t.subStatus} -> GRACE`,
          },
        });
        await notify(
          this.db,
          t.id,
          'Plan ki tareekh nikal gayi',
          '7 din sab chalta rahega. Uske baad sirf dekh sakenge. "Mera plan" se renew karein.',
          { role: 'OWNER', key: `grace:${t.id}:${day}` },
        );
      }
      const readOnly = await this.db.tenant.findMany({
        where: {
          subStatus: 'GRACE',
          periodEnd: { lt: addDays(new Date(), -GRACE_DAYS) },
        },
        select: { id: true },
      });
      for (const t of readOnly) {
        await this.db.tenant.update({
          where: { id: t.id },
          data: { subStatus: 'EXPIRED' },
        });
        await this.db.auditLog.create({
          data: {
            tenantId: t.id,
            userName: 'KSM',
            action: 'PLAN_STATUS',
            entity: 'shop',
            entityId: t.id,
            summary: 'GRACE -> EXPIRED (read-only)',
          },
        });
      }
      const expired = { count: readOnly.length };
      // reminders 7, 3 and 1 day before the end
      for (const t of await this.db.tenant.findMany({
        where: {
          active: true,
          subStatus: { in: ['TRIAL', 'ACTIVE'] },
          periodEnd: { lte: addDays(new Date(), 7), gte: new Date() },
        },
        select: { id: true, periodEnd: true },
      })) {
        const left = Math.ceil(
          (t.periodEnd.getTime() - Date.now()) / 86_400_000,
        );
        const at = [7, 3, 1].find((d) => left <= d);
        if (!at) continue;
        await notify(
          this.db,
          t.id,
          'Plan khatam hone wala hai',
          `${left} din baaki: ${t.periodEnd.toISOString().slice(0, 10)} tak renew karein.`,
          {
            role: 'OWNER',
            key: `renew:${t.periodEnd.toISOString().slice(0, 10)}:${at}`,
          },
        );
      }
      // scans over shop data run on the platform and again in each shop's own database
      await this.dataScans(day);
      for (const tenantId of ownDbTenants())
        await runAsTenant(tenantId, () => this.dataScans(day)).catch((e) =>
          this.log.error(`Shop ${tenantId} (own database): ${e.message}`),
        );
      await this.lowStockMail(day);
      if (expired.count) this.log.log(`${expired.count} subscriptions expired`);
    } catch (e: any) {
      this.log.error(e.message);
    } finally {
      this.running = false;
    }
  }
}
