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

  describe('Admin (owner)', () => {
    const setup = async () => {
      const { owner, id } = await h.shop('Kirana Store');
      const p = await ok(
        owner.post('/r/products', {
          name: 'Atta 10kg',
          sku: 'AT10',
          sellingPrice: 500,
          costPrice: 400,
          minPrice: 450,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 100 }));
      const c = await ok(
        owner.post('/r/customers', {
          name: 'Ramesh',
          phone: '9000000001',
          creditLimit: 1000,
        }),
      );
      const cashier = await h.staff(owner, 'CASHIER');
      const manager = await h.staff(owner, 'MANAGER');
      return { owner, id, p, c, cashier: cashier.api, manager: manager.api };
    };

    it('lets a cashier give 5% alone and more only with an approval, used once', async () => {
      const { owner, p, cashier } = await setup();
      await ok(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 5,
        }),
      );
      const need = await fails(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 10,
        }),
        403,
        /approval/,
      );
      expect(need.approval).toEqual({ type: 'DISCOUNT', amount: 10 });
      const a = await ok(
        cashier.post('/approvals', {
          type: 'DISCOUNT',
          amount: 10,
          note: 'purana grahak',
        }),
      );
      expect(a.status).toBe('PENDING');
      // cannot use a pending one, nor approve it yourself
      await fails(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 10,
          approvalIds: [a.id],
        }),
        403,
      );
      await fails(
        cashier.post(`/approvals/${a.id}/decide`, { approve: true }),
        403,
      );
      await fails(
        owner.post(`/approvals/${a.id}/decide`, { approve: false }),
        400,
        /wajah/,
      );
      await ok(owner.post(`/approvals/${a.id}/decide`, { approve: true }));
      const sale = await ok(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 10,
          approvalIds: [a.id],
        }),
      );
      expect(sale.total).toBe(450);
      await fails(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 10,
          approvalIds: [a.id],
        }),
        403,
        /approval/,
      );
      const notes = JSON.stringify(
        await ok(cashier.get('/account/notifications')),
      );
      expect(notes).toContain('Approval mil gaya');
    });

    it('keeps udhaar within role and customer limits', async () => {
      const { owner, p, c, cashier, manager } = await setup();
      await fails(
        cashier.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 1 }],
          method: 'CREDIT',
        }),
        403,
        /udhaar/,
      );
      const a = await ok(
        cashier.post('/approvals', { type: 'CREDIT', amount: 500 }),
      );
      await ok(manager.post(`/approvals/${a.id}/decide`, { approve: true }));
      await ok(
        cashier.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 1 }],
          method: 'CREDIT',
          approvalIds: [a.id],
        }),
      );
      // manager may give udhaar, the owner past the limit too
      await ok(
        manager.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 1 }],
          method: 'CREDIT',
        }),
      );
      await ok(
        owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 2 }],
          method: 'CREDIT',
        }),
      );
      const dues = await ok<any[]>(owner.get('/money/dues'));
      expect(dues.find((d) => d.id === c.id)).toMatchObject({
        balance: 2000,
        overLimit: true,
        dueDays: 0,
      });
    });

    it('never sells below the minimum price and needs approval to lower the price', async () => {
      const { owner, p, cashier, manager } = await setup();
      await fails(
        manager.post('/sales', {
          lines: [{ productId: p.id, qty: 1, price: 400 }],
        }),
        403,
        /kam se kam/,
      );
      await ok(
        owner.post('/sales', {
          lines: [{ productId: p.id, qty: 1, price: 400 }],
        }),
      );
      const need = await fails(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1, price: 480 }],
        }),
        403,
      );
      expect(need.approval.type).toBe('PRICE');
      const a = await ok(
        cashier.post('/approvals', {
          type: 'PRICE',
          amount: 480,
          payload: { productId: p.id },
        }),
      );
      await ok(owner.post(`/approvals/${a.id}/decide`, { approve: true }));
      const sale = await ok(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1, price: 480 }],
          approvalIds: [a.id],
        }),
      );
      expect(sale.total).toBe(480);
    });

    it('turns a cashier cancel into a request that cancels when approved', async () => {
      const { owner, p, cashier } = await setup();
      const sale = await ok(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 2 }] }),
      );
      await fails(cashier.post(`/sales/${sale.id}/cancel`, {}), 400, /wajah/);
      const req = await ok(
        cashier.post(`/sales/${sale.id}/cancel`, { reason: 'galat item' }),
      );
      expect(req.pending).toBe(true);
      expect((await ok(owner.get(`/sales/${sale.id}`))).status).toBe('PAID');
      const list = await ok<any[]>(owner.get('/approvals?status=PENDING'));
      expect(list.some((x) => x.id === req.approvalId)).toBe(true);
      await ok(
        owner.post(`/approvals/${req.approvalId}/decide`, { approve: true }),
      );
      const after = await ok(owner.get(`/sales/${sale.id}`));
      expect(after).toMatchObject({
        status: 'CANCELLED',
        cancelReason: expect.stringContaining('galat item'),
      });
      const stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(100);
    });

    it('needs approval for big or late returns and a UTR for UPI refunds', async () => {
      const { owner, p, cashier } = await setup();
      await ok(owner.patch('/account/rules', { returnWindowDays: 7 }));
      const sale = await ok(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 3 }] }),
      );
      const line = sale.lines[0].id;
      await ok(
        cashier.post(`/sales/${sale.id}/return`, {
          lines: [{ lineId: line, qty: 1 }],
        }),
      );
      await fails(
        cashier.post(`/sales/${sale.id}/return`, {
          lines: [{ lineId: line, qty: 1 }],
          refundMode: 'UPI',
        }),
        400,
        /UTR/,
      );
      await h.db.sale.update({
        where: { id: sale.id },
        data: { createdAt: addDays(new Date(), -9) },
      });
      const need = await fails(
        cashier.post(`/sales/${sale.id}/return`, {
          lines: [{ lineId: line, qty: 1 }],
        }),
        403,
        /7 din/,
      );
      expect(need.approval.type).toBe('RETURN');
      const a = await ok(
        cashier.post('/approvals', {
          type: 'RETURN',
          amount: 500,
          refId: sale.id,
        }),
      );
      await ok(owner.post(`/approvals/${a.id}/decide`, { approve: true }));
      await ok(
        cashier.post(`/sales/${sale.id}/return`, {
          lines: [{ lineId: line, qty: 1 }],
          approvalId: a.id,
        }),
      );
      // last month's bill is undone by a return, not a cancel
      await h.db.sale.update({
        where: { id: sale.id },
        data: { createdAt: addDays(new Date(), -40) },
      });
      await fails(
        owner.post(`/sales/${sale.id}/cancel`, { reason: 'purana' }),
        400,
        /credit note/,
      );
    });

    it('suggests what to reorder from the last 30 days of sales', async () => {
      const { owner, p } = await setup();
      const sup = await ok(
        owner.post('/r/suppliers', { name: 'Aashirvaad Agency' }),
      );
      await ok(
        owner.post('/inventory/purchases', {
          supplierId: sup.id,
          lines: [{ productId: p.id, qty: 1, cost: 390 }],
        }),
      );
      await ok(owner.patch(`/r/products/${p.id}`, { reorderAt: 20 }));
      await ok(owner.post('/sales', { lines: [{ productId: p.id, qty: 90 }] }));
      const list = await ok<any[]>(owner.get('/inventory/reorder?leadDays=10'));
      const row = list.find((r) => r.productId === p.id);
      // 90 sold in 30 days = 3/day; 3 x 10 + 20 safety - 10 in stock = 40
      expect(row).toMatchObject({
        have: 10,
        daily: 3,
        suggested: 40,
        supplier: 'Aashirvaad Agency',
        cost: 390,
      });
    });

    it('hides purchase price and profit from the counter, and shows the owner a setup checklist', async () => {
      const { owner, p, cashier } = await setup();
      const sale = await ok(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 1 }] }),
      );
      expect(sale.cost).toBeUndefined();
      expect(sale.lines[0].cost).toBeUndefined();
      const inv = await ok<any[]>(cashier.get('/inventory'));
      expect(inv[0].costPrice).toBeUndefined();
      expect(inv[0].costValue).toBeUndefined();
      const mine = await ok<any[]>(owner.get('/inventory'));
      expect(mine.find((x) => x.id === p.id)).toMatchObject({
        costPrice: 400,
        costValue: 39600,
      });
      const dash = await ok(owner.get('/reports/dashboard'));
      expect(dash.setup.score).toBeGreaterThan(0);
      expect(
        dash.setup.steps.find((s: any) => s.label === 'Pehla bill').done,
      ).toBe(true);
      expect((await ok(owner.get('/auth/me'))).modules).toContain('approvals');
      expect((await ok(cashier.get('/auth/me'))).modules).not.toContain(
        'approvals',
      );
    });

    it('prints DUPLICATE on a second print and saves shop rules only for the owner', async () => {
      const { owner, p, cashier, manager } = await setup();
      const sale = await ok(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 1 }] }),
      );
      expect((await ok(cashier.post(`/sales/${sale.id}/print`))).copy).toBe(
        'ORIGINAL',
      );
      expect((await ok(cashier.post(`/sales/${sale.id}/print`))).copy).toBe(
        'DUPLICATE',
      );
      await fails(manager.patch('/account/rules', { codLimit: 5 }), 403);
      await fails(owner.patch('/account/rules', { codLimit: -5 }), 400);
      const r = await ok(
        owner.patch('/account/rules', {
          limits: { CASHIER: { discountPct: 12, returnMax: 0, credit: true } },
        }),
      );
      expect(r.limits.CASHIER.discountPct).toBe(12);
      await ok(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 12,
        }),
      );
    });
  });

  describe('Staff / Cashier', () => {
    const setup = async () => {
      const { owner, id } = await h.shop('Kirana Store');
      const p = await ok(
        owner.post('/r/products', {
          name: 'Chai patti',
          sku: 'CP1',
          sellingPrice: 100,
          costPrice: 80,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 100 }));
      const cashier = await h.staff(owner, 'CASHIER');
      return { owner, id, p, cashier: cashier.api, cashierId: cashier.id };
    };

    it('needs an open shift when the owner says so, and marks late arrival', async () => {
      const { owner, p, cashier } = await setup();
      await ok(
        owner.patch('/account/rules', {
          requireShift: true,
          shiftStart: '00:00',
        }),
      );
      await fails(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 1 }] }),
        400,
        /shift kholein/,
      );
      const s = await ok(cashier.post('/shifts/open', { openingCash: 1000 }));
      // 00:00 start: anything after 00:15 IST is late
      const ist = new Date(Date.now() + 19_800_000);
      if (ist.getUTCHours() > 0 || ist.getUTCMinutes() > 15)
        expect(s.late).toBe(true);
      await fails(
        cashier.post('/shifts/open', { openingCash: 1000 }),
        400,
        /pehle se/,
      );
      // one counter, one cashier
      const other = await h.staff(owner, 'CASHIER');
      await fails(
        other.api.post('/shifts/open', { openingCash: 0 }),
        400,
        /khuli hai/,
      );
      await ok(
        other.api.post('/shifts/open', {
          openingCash: 0,
          counter: 'Counter 2',
        }),
      );
      const sale = await ok(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 2 }] }),
      );
      expect(sale.shiftId).toBe(s.id);
    });

    it('closes a shift against opening + cash sales - refunds, with a reason for a gap', async () => {
      const { owner, p, cashier } = await setup();
      await ok(cashier.post('/shifts/open', { openingCash: 500 }));
      const a = await ok(
        cashier.post('/sales', { lines: [{ productId: p.id, qty: 3 }] }),
      );
      await ok(
        cashier.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          method: 'UPI',
        }),
      );
      await ok(
        cashier.post(`/sales/${a.id}/return`, {
          lines: [{ lineId: a.lines[0].id, qty: 1 }],
        }),
      );
      const cur = await ok(cashier.get('/shifts/current'));
      expect(cur).toMatchObject({
        opening: 500,
        cashIn: 300,
        cashOut: 100,
        upi: 100,
        expected: 700,
      });
      await fails(
        cashier.post('/shifts/close', { notes: { '500': 1, '100': 1 } }),
        400,
        /wajah/i,
      );
      const closed = await ok(
        cashier.post('/shifts/close', { notes: { '500': 1, '100': 2 } }),
      );
      expect(closed).toMatchObject({ counted: 700, diff: 0 });
      // the next shift on the counter starts from 700 or says why not
      await fails(cashier.post('/shifts/open', { openingCash: 0 }), 400, /700/);
      await ok(
        cashier.post('/shifts/open', {
          openingCash: 0,
          note: 'owner ne cash le liya',
        }),
      );
      const list = await ok<any[]>(owner.get('/shifts'));
      expect(list.length).toBe(2);
    });

    it('holds a bill without touching stock and lets any cashier pick it up', async () => {
      const { owner, p, cashier } = await setup();
      const held = await ok(
        cashier.post('/shifts/held', {
          label: 'Sharma ji',
          payload: { cart: [{ productId: p.id, qty: 5 }] },
        }),
      );
      const stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(100);
      const list = await ok<any[]>(owner.get('/shifts/held'));
      expect(list.map((x) => x.id)).toContain(held.id);
      await ok(owner.del(`/shifts/held/${held.id}`));
      expect((await ok<any[]>(cashier.get('/shifts/held'))).length).toBe(0);
    });

    it("takes a delivery boy's COD at the counter and puts a shortfall on their khata", async () => {
      const { owner, p, cashier } = await setup();
      const boy = await h.staff(owner, 'DRIVER');
      const c = await ok(
        owner.post('/r/customers', { name: 'Gupta', phone: '9111111111' }),
      );
      const shift = await ok(cashier.post('/shifts/open', { openingCash: 0 }));
      expect(shift.id).toBeTruthy();
      const sale = await ok(
        owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 5 }],
          method: 'CREDIT',
          delivery: { address: 'Lanka', driverId: boy.id },
        }),
      );
      const d = (await ok<any[]>(owner.get('/delivery'))).find(
        (x) => x.saleId === sale.id,
      );
      await ok(boy.api.post(`/delivery/${d.id}/status`, { status: 'ON_WAY' }));
      await ok(
        boy.api.post(`/delivery/${d.id}/status`, {
          status: 'DELIVERED',
          otp: d.otp,
        }),
      );
      let hand = (await ok<any[]>(cashier.get('/delivery/cash'))).find(
        (x) => x.id === boy.id,
      );
      expect(hand).toMatchObject({ inHand: 500, khata: 500 });
      const dep = await ok(
        cashier.post(`/delivery/${d.id}/deposit`, { amount: 450 }),
      );
      expect(dep.short).toBe(50);
      hand = (await ok<any[]>(cashier.get('/delivery/cash'))).find(
        (x) => x.id === boy.id,
      );
      expect(hand).toMatchObject({ inHand: 0, khata: 50 });
      expect((await ok(cashier.get('/shifts/current'))).cod).toBe(450);
      await fails(
        cashier.post(`/delivery/${d.id}/deposit`, {}),
        400,
        /jama ho chuka/,
      );
      const k = await ok(boy.api.get(`/delivery/khata/${boy.id}`));
      expect(k.balance).toBe(50);
      await fails(
        boy.api.get(
          `/delivery/khata/${(await ok(owner.get('/auth/me'))).user.id}`,
        ),
        404,
      );
    });
  });
});
