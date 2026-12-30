import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { CommsService, type CommsSettings } from '../comms/comms.service';
import { notify } from '../common/audit';
import { Db } from '../common/db';
import { addDays, startOfDay, today, addMonths } from '../common/util';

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

  async run() {
    if (this.running) return;
    this.running = true;
    try {
      const day = today();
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
      // three days of grace after the paid period ends
      const expired = await this.db.tenant.updateMany({
        where: {
          subStatus: { in: ['TRIAL', 'ACTIVE'] },
          periodEnd: { lt: addDays(new Date(), -3) },
        },
        data: { subStatus: 'EXPIRED' },
      });
      for (const t of await this.db.tenant.findMany({
        where: {
          active: true,
          periodEnd: { lte: addDays(new Date(), 7), gte: new Date() },
        },
        select: { id: true, periodEnd: true },
      })) {
        await notify(
          this.db,
          t.id,
          'Plan khatam hone wala hai',
          `${t.periodEnd.toISOString().slice(0, 10)} tak renew karein.`,
          {
            role: 'OWNER',
            key: `renew:${t.periodEnd.toISOString().slice(0, 10)}`,
          },
        );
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
      await this.lowStockMail(day);
      if (expired.count) this.log.log(`${expired.count} subscriptions expired`);
    } catch (e: any) {
      this.log.error(e.message);
    } finally {
      this.running = false;
    }
  }
}
