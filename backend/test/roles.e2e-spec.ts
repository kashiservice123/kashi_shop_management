import { Harness, ok, fails } from './harness';
import { AutomationService } from '../src/admin/automation.service';
import { addDays } from '../src/common/util';

/** Role-by-role business flows from the KSM flow document. */
describe('KSM role flows', () => {
  const h = new Harness();
  beforeAll(() => h.start());
  afterAll(() => h.app.close());

  describe('Super Admin', () => {
    it('locks an account for 15 minutes after 5 wrong passwords and logs it', async () => {
      const { email, id } = await h.shop();
      for (let i = 0; i < 5; i++)
        await fails(
          h
            .api(undefined, `10.9.${i}.1`)
            .post('/auth/login', { login: email, password: 'bad-pass' }),
          401,
        );
      // even the right password waits now
      await fails(
        h
          .api(undefined, '10.9.9.9')
          .post('/auth/login', { login: email, password: 'password123' }),
        401,
        /minute baad/,
      );
      const admin = await h.superAdmin();
      const sec = await ok(admin.get('/admin/security'));
      expect(sec.locked.some((u: any) => u.email === email)).toBe(true);
      expect(
        sec.failed.filter((f: any) => f.login === email).length,
      ).toBeGreaterThanOrEqual(6);
      const user = sec.locked.find((u: any) => u.email === email);
      await ok(admin.post(`/admin/users/${user.id}/unlock`));
      const token = await h.login(email);
      const notes = await ok(h.api(token).get('/account/notifications'));
      expect(JSON.stringify(notes)).toContain('Account lock');
      expect(id).toBeTruthy();
    });

    it('moves a lapsed plan to 7 days of grace, then read-only, with reminders', async () => {
      const { owner, id } = await h.shop();
      const auto = h.app.get(AutomationService);
      // 3 days left: one reminder
      await h.db.tenant.update({
        where: { id },
        data: { subStatus: 'ACTIVE', periodEnd: addDays(new Date(), 2.5) },
      });
      await auto.run();
      await auto.run();
      const notes = await ok<any>(owner.get('/account/notifications'));
      const list = JSON.stringify(notes);
      expect(list.match(/Plan khatam hone wala/g)?.length).toBe(1);
      // lapsed yesterday: grace, still writable
      await h.db.tenant.update({
        where: { id },
        data: { periodEnd: addDays(new Date(), -1) },
      });
      await auto.run();
      expect((await ok(owner.get('/auth/me'))).shop.subStatus).toBe('GRACE');
      await ok(owner.post('/r/products', { name: 'Grace item', sku: 'G1' }));
      // 8 days after the end: read-only
      await h.db.tenant.update({
        where: { id },
        data: { periodEnd: addDays(new Date(), -8) },
      });
      await auto.run();
      expect((await ok(owner.get('/auth/me'))).shop.subStatus).toBe('EXPIRED');
      await fails(owner.post('/r/products', { name: 'x', sku: 'x2' }), 403);
      await ok(owner.get('/r/products'));
      const log = await ok(owner.get('/r/logs?limit=50'));
      expect(JSON.stringify(log)).toContain('GRACE -> EXPIRED');
    });

    it('shows usage with an at-risk tag and audits status changes', async () => {
      const { id } = await h.shop();
      await h.db.tenant.update({
        where: { id },
        data: { createdAt: addDays(new Date(), -20) },
      });
      const admin = await h.superAdmin();
      const shops = await ok<any[]>(admin.get('/admin/shops'));
      expect(shops.find((s) => s.id === id)?.comms).toBeUndefined();
      const usage = await ok<any[]>(admin.get('/admin/usage'));
      const mine = usage.find((u) => u.id === id);
      expect(mine.tags).toContain('AT_RISK');
      expect(mine.bills30).toBe(0);
      await ok(admin.patch(`/admin/shops/${id}`, { subStatus: 'GRACE' }));
      const logs = await h.db.auditLog.findMany({
        where: { tenantId: id, action: 'PLAN_STATUS' },
      });
      expect(logs[0].summary).toContain('subStatus: TRIAL -> GRACE');
    });

    it("sees a shop's data only while the owner allows it, and the owner is told", async () => {
      const { owner, id } = await h.shop();
      const admin = await h.superAdmin();
      await fails(admin.get(`/admin/shops/${id}/peek`), 403, /support access/);
      // staff cannot grant it, only the owner
      const cashier = await h.staff(owner, 'CASHIER');
      await fails(
        cashier.api.post('/account/support-access', { hours: 24 }),
        403,
      );
      await ok(owner.post('/account/support-access', { hours: 24 }));
      const peek = await ok(admin.get(`/admin/shops/${id}/peek`));
      expect(peek.counts.users).toBe(2);
      const notes = JSON.stringify(
        await ok(owner.get('/account/notifications')),
      );
      expect(notes).toContain('Support ne dekha');
      await ok(owner.post('/account/support-access', { hours: 0 }));
      await fails(admin.get(`/admin/shops/${id}/peek`), 403);
      // a shop never gets to the admin console
      await fails(owner.get('/admin/usage'), 403);
    });

    it('marks duplicate leads by mobile', async () => {
      const phone = `77${h.run}1`;
      await ok(
        h.api(undefined, '10.1.1.1').post('/public/lead', { name: 'A', phone }),
      );
      await ok(
        h.api(undefined, '10.1.1.2').post('/public/lead', { name: 'B', phone }),
      );
      const admin = await h.superAdmin();
      const leads = await ok<any[]>(admin.get('/admin/leads'));
      expect(
        leads.filter((l) => l.phone === phone).every((l) => l.duplicate),
      ).toBe(true);
    });
  });
});
