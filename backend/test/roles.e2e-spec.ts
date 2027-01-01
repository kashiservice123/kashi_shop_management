import { Harness, ok, fails } from './harness';
import { AutomationService } from '../src/admin/automation.service';
import { addDays } from '../src/common/util';
import { sign } from '../src/ops/gateway';
import { dns } from '../src/admin/brands.controller';
import { CommsService } from '../src/comms/comms.service';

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

  describe('Godam keeper', () => {
    const setup = async (type = 'Medical Store') => {
      const { owner, id } = await h.shop(type);
      const sup = await ok(
        owner.post('/r/suppliers', { name: 'Cipla Agency' }),
      );
      const p = await ok(
        owner.post('/r/products', {
          name: 'Paracetamol',
          sku: 'PCM',
          sellingPrice: 20,
          costPrice: 12,
          tracking: 'BATCH',
        }),
      );
      const godam = await h.staff(owner, 'GODAM');
      return { owner, id, sup, p, godam: godam.api };
    };

    it('receives a PO in parts, with short and damaged pieces and a debit note', async () => {
      const { owner, sup, p, godam } = await setup();
      const po = await ok(
        owner.post('/inventory/purchases', {
          supplierId: sup.id,
          lines: [{ productId: p.id, qty: 100, cost: 10 }],
        }),
      );
      const g1 = await ok(
        godam.post('/godam/grn', {
          purchaseId: po.id,
          supplierBillNo: 'CP-77',
          vehicleNo: 'UP65 AB 1234',
          lines: [
            {
              productId: p.id,
              received: 60,
              damaged: 5,
              batchNo: 'B1',
              expiry: '2030-01-01',
            },
          ],
        }),
      );
      expect(g1).toMatchObject({
        status: 'APPROVED',
        total: 550,
        debitNote: 50,
      });
      let list = await ok<any[]>(owner.get('/inventory/purchases'));
      expect(list.find((x) => x.id === po.id)).toMatchObject({
        status: 'PART_RECEIVED',
        total: 550,
      });
      await ok(
        godam.post('/godam/grn', {
          purchaseId: po.id,
          lines: [
            {
              productId: p.id,
              received: 45,
              batchNo: 'B2',
              expiry: '2027-02-01',
            },
          ],
        }),
      );
      list = await ok<any[]>(owner.get('/inventory/purchases'));
      expect(list.find((x) => x.id === po.id)).toMatchObject({
        status: 'RECEIVED',
        total: 1000,
      });
      const stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(100);
      const dues = await ok<any[]>(owner.get('/money/dues?type=SUPPLIER'));
      expect(dues.find((d) => d.id === sup.id).balance).toBe(1000);
      await fails(
        godam.post('/godam/grn', {
          purchaseId: po.id,
          lines: [{ productId: p.id, received: 1 }],
        }),
        400,
        /pehle hi/,
      );
    });

    it('takes excess only with approval, rejects items not on the PO and warns on short expiry', async () => {
      const { owner, sup, p, godam } = await setup();
      const other = await ok(
        owner.post('/r/products', {
          name: 'Crocin',
          sku: 'CRC',
          sellingPrice: 30,
        }),
      );
      const po = await ok(
        owner.post('/inventory/purchases', {
          supplierId: sup.id,
          lines: [{ productId: p.id, qty: 10, cost: 10 }],
        }),
      );
      await fails(
        godam.post('/godam/grn', {
          purchaseId: po.id,
          lines: [{ productId: other.id, received: 5 }],
        }),
        400,
        /order mein nahi/,
      );
      const need = await fails(
        godam.post('/godam/grn', {
          purchaseId: po.id,
          lines: [{ productId: p.id, received: 12, batchNo: 'X' }],
        }),
        403,
      );
      expect(need.approval).toEqual({ type: 'GRN_EXCESS', amount: 2 });
      const a = await ok(
        godam.post('/approvals', {
          type: 'GRN_EXCESS',
          amount: 2,
          refId: po.id,
        }),
      );
      await ok(owner.post(`/approvals/${a.id}/decide`, { approve: true }));
      const soon = new Date(Date.now() + 30 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const g = await ok(
        godam.post('/godam/grn', {
          purchaseId: po.id,
          approvalId: a.id,
          lines: [
            { productId: p.id, received: 12, batchNo: 'X', expiry: soon },
          ],
        }),
      );
      expect(g.warnings[0]).toContain('expiry');
      expect(g.total).toBe(120);
    });

    it('holds stock until the owner approves when auto-approve is off, and takes goods without a PO', async () => {
      const { owner, sup, p, godam } = await setup();
      await ok(owner.patch('/account/rules', { grnAutoApprove: false }));
      const g = await ok(
        godam.post('/godam/grn', {
          supplierId: sup.id,
          lines: [{ productId: p.id, received: 20, cost: 11, batchNo: 'N1' }],
        }),
      );
      expect(g.status).toBe('SUBMITTED');
      let stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(0);
      await fails(godam.post(`/godam/grn/${g.id}/approve`), 403);
      await ok(owner.post(`/godam/grn/${g.id}/approve`));
      stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(20);
      const dues = await ok<any[]>(owner.get('/money/dues?type=SUPPLIER'));
      expect(dues.find((d) => d.id === sup.id).balance).toBe(220);
      await ok(owner.patch('/account/rules', { grnWithoutPo: false }));
      await fails(
        godam.post('/godam/grn', {
          supplierId: sup.id,
          lines: [{ productId: p.id, received: 1 }],
        }),
        400,
        /Bina purchase/,
      );
    });

    it('needs approval to change stock after a count, and records transfer shortage', async () => {
      const { owner, p, godam } = await setup();
      await ok(
        owner.post('/inventory/in', {
          productId: p.id,
          qty: 50,
          batchNo: 'B1',
        }),
      );
      const need = await fails(
        godam.post('/inventory/count', {
          productId: p.id,
          actual: 47,
          batchNo: 'B1',
        }),
        403,
      );
      expect(need.approval).toEqual({ type: 'STOCK_ADJUST', amount: 3 });
      const a = await ok(
        godam.post('/approvals', {
          type: 'STOCK_ADJUST',
          amount: 3,
          refId: p.id,
        }),
      );
      await ok(owner.post(`/approvals/${a.id}/decide`, { approve: true }));
      expect(
        (
          await ok(
            godam.post('/inventory/count', {
              productId: p.id,
              actual: 47,
              batchNo: 'B1',
              approvalId: a.id,
            }),
          )
        ).diff,
      ).toBe(-3);
      const g2 = await ok(
        owner.post('/r/warehouses', {
          name: 'Shop 2',
          type: 'General Warehouse',
        }),
      );
      const from = (await ok(owner.get('/r/warehouses?limit=10'))).items.find(
        (w: any) => w.isDefault,
      );
      const t = await ok(
        godam.post('/inventory/transfers', {
          fromId: from.id,
          toId: g2.id,
          lines: [{ productId: p.id, qty: 10 }],
        }),
      );
      const r = await ok(
        godam.post(`/inventory/transfers/${t.id}/receive`, {
          lines: [{ productId: p.id, received: 8 }],
        }),
      );
      expect(r.shortage).toEqual([
        { productId: p.id, name: 'Paracetamol', short: 2 },
      ]);
      const there = await ok<any[]>(
        owner.get(`/inventory?warehouseId=${g2.id}`),
      );
      expect(there.find((x) => x.id === p.id).quantity).toBe(8);
    });

    it('gives the packer a rack-ordered pick list', async () => {
      const { owner, p } = await setup('Kirana Store');
      await ok(owner.patch(`/r/products/${p.id}`, { rack: 'B-2' }));
      const q = await ok(
        owner.post('/r/products', {
          name: 'Sugar',
          sku: 'SG',
          sellingPrice: 40,
          rack: 'A-1',
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 10 }));
      await ok(owner.post('/inventory/in', { productId: q.id, qty: 10 }));
      await ok(
        owner.post('/sales', {
          lines: [
            { productId: p.id, qty: 2 },
            { productId: q.id, qty: 3 },
          ],
          delivery: { address: 'Sigra' },
        }),
      );
      await ok(
        owner.post('/sales', {
          lines: [{ productId: q.id, qty: 1 }],
          delivery: { address: 'Sigra' },
        }),
      );
      const pick = await ok<any[]>(owner.get('/godam/picklist'));
      expect(pick.map((x) => [x.name, x.qty, x.rack])).toEqual([
        ['Sugar', 4, 'A-1'],
        ['Paracetamol', 2, 'B-2'],
      ]);
      expect(pick[0].orders.length).toBe(2);
    });
  });

  describe('Driver (trip)', () => {
    const setup = async () => {
      const { owner, id } = await h.shop('Cement Dealer');
      const p = await ok(
        owner.post('/r/products', {
          name: 'Cement bag',
          sku: 'CEM',
          sellingPrice: 400,
          weightKg: 50,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 500 }));
      const c1 = await ok(
        owner.post('/r/customers', { name: 'Builder A', phone: '9222222221' }),
      );
      const c2 = await ok(
        owner.post('/r/customers', { name: 'Builder B', phone: '9222222222' }),
      );
      const driver = await h.staff(owner, 'DRIVER');
      const truck = await ok(
        owner.post('/r/vehicles', {
          number: 'UP65 T 1',
          capacityKg: 8000,
          insuranceUntil: '2030-01-01',
          pucUntil: '2030-01-01',
        }),
      );
      const order = async (partyId: string, qty: number) => {
        const sale = await ok(
          owner.post('/sales', {
            partyId,
            lines: [{ productId: p.id, qty }],
            method: 'CREDIT',
            delivery: { address: 'Site' },
          }),
        );
        const d = (await ok<any[]>(owner.get('/delivery'))).find(
          (x) => x.saleId === sale.id,
        );
        await ok(
          owner.post(`/delivery/${d.id}/status`, {
            status: 'PACKED',
            weightKg: qty * 50,
          }),
        );
        return { sale, d };
      };
      return { owner, id, p, c1, c2, driver, truck, order };
    };

    it('runs a trip: plan, scan load, e-way check, deliver, partial, return and settle', async () => {
      const { owner, p, c1, c2, driver, truck, order } = await setup();
      const a = await order(c1.id, 110); // ₹44,000
      const b = await order(c2.id, 20); // ₹8,000
      // too heavy for a small vehicle
      const small = await ok(
        owner.post('/r/vehicles', { number: 'UP65 S 2', capacityKg: 1000 }),
      );
      await fails(
        owner.post('/trips', {
          driverId: driver.id,
          vehicleId: small.id,
          deliveryIds: [a.d.id, b.d.id],
        }),
        400,
        /kg tak/,
      );
      const trip = await ok(
        owner.post('/trips', {
          driverId: driver.id,
          vehicleId: truck.id,
          deliveryIds: [a.d.id, b.d.id],
        }),
      );
      expect(trip).toMatchObject({
        status: 'PLANNED',
        value: 52000,
        weightKg: 6500,
      });
      expect(trip.warnings[0]).toContain('e-way');
      await fails(
        driver.api.post(`/trips/${trip.id}/start`, { startKm: 100 }),
        400,
        /scan/,
      );
      await fails(
        driver.api.post(`/trips/${trip.id}/load`, { code: 'DLV-9999' }),
        400,
        /is trip ka nahi/,
      );
      await ok(driver.api.post(`/trips/${trip.id}/load`, { code: a.d.number }));
      const last = await ok(
        driver.api.post(`/trips/${trip.id}/load`, { code: b.d.number }),
      );
      expect(last.left).toBe(0);
      await fails(
        driver.api.post(`/trips/${trip.id}/start`, { startKm: 100 }),
        400,
        /e-way/,
      );
      await ok(
        driver.api.post(`/trips/${trip.id}/start`, {
          startKm: 100,
          ewayBill: 'EWB123',
        }),
      );
      const view = await ok(driver.api.get(`/trips/${trip.id}`));
      expect(
        view.stops.every(
          (s: any) => s.status === 'ON_WAY' && s.otp === undefined,
        ),
      ).toBe(true);
      // stop 1: paid in cash; stop 2: took 15 of 20 bags, paid the rest by UPI
      await ok(
        driver.api.post(`/delivery/${a.d.id}/status`, {
          status: 'DELIVERED',
          otp: a.d.otp,
          cash: 44000,
        }),
      );
      await fails(
        driver.api.post(`/trips/${trip.id}/return`, { endKm: 150 }),
        400,
        /status bharein/,
      );
      const part = await ok(
        driver.api.post(`/delivery/${b.d.id}/outcome`, {
          result: 'PARTIAL',
          otp: b.d.otp,
          reason: 'Kuch bag geele',
          returned: [{ lineId: b.sale.lines[0].id, qty: 5 }],
          method: 'UPI',
        }),
      );
      expect(part).toMatchObject({ returnedValue: 2000, cash: 6000 });
      const back = await ok(
        driver.api.post(`/trips/${trip.id}/return`, {
          endKm: 160,
          fuel: 500,
          expenses: [{ label: 'Toll', amount: 100 }],
        }),
      );
      expect(back).toMatchObject({
        collected: 44000,
        spent: 600,
        expected: 43400,
        km: 60,
      });
      // the office counts ₹43,300: ₹100 short goes on the driver's khata
      await fails(
        driver.api.post(`/trips/${trip.id}/settle`, { counted: 43400 }),
        403,
      );
      const st = await ok(
        owner.post(`/trips/${trip.id}/settle`, { counted: 43300 }),
      );
      expect(st).toMatchObject({ diff: -100, status: 'SETTLED' });
      const k = await ok(owner.get(`/delivery/khata/${driver.id}`));
      expect(k.balance).toBe(100);
      // the 5 wet bags come back: 4 good, 1 damaged -> trip closes
      const ret = (await ok<any[]>(owner.get('/godam/returns'))).find(
        (r) => r.id === b.d.id,
      );
      expect(ret.lines[0]).toMatchObject({ qty: 5, price: 400 });
      await ok(
        owner.post(`/godam/returns/${b.d.id}`, {
          lines: [{ productId: p.id, good: 4, damaged: 1 }],
        }),
      );
      expect((await ok(owner.get(`/trips/${trip.id}`))).status).toBe('CLOSED');
      const stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(500 - 130 + 4);
      const dues = await ok<any[]>(owner.get('/money/dues'));
      expect(dues.find((d) => d.id === c2.id).balance).toBe(0);
    });

    it('blocks expired papers and an unsettled driver, and handles refusal and not-home', async () => {
      const { owner, c1, c2, driver, truck, order } = await setup();
      const old = await ok(
        owner.post('/r/vehicles', {
          number: 'UP65 O 3',
          insuranceUntil: '2020-01-01',
        }),
      );
      const a = await order(c1.id, 2);
      await fails(
        owner.post('/trips', {
          driverId: driver.id,
          vehicleId: old.id,
          deliveryIds: [a.d.id],
        }),
        400,
        /insurance/,
      );
      const t1 = await ok(
        owner.post('/trips', {
          driverId: driver.id,
          vehicleId: truck.id,
          deliveryIds: [a.d.id],
        }),
      );
      await ok(driver.api.post(`/trips/${t1.id}/load`, { code: a.d.number }));
      await ok(driver.api.post(`/trips/${t1.id}/start`, { startKm: 10 }));
      // not home once: retry; refused: photo needed, then goods come back
      const nh = await ok(
        driver.api.post(`/delivery/${a.d.id}/outcome`, {
          result: 'NOT_HOME',
          reason: 'Ghar band',
        }),
      );
      expect(nh.retry).toBe(true);
      await fails(
        driver.api.post(`/delivery/${a.d.id}/outcome`, {
          result: 'REJECTED',
          reason: 'Nahi chahiye',
        }),
        400,
        /photo/,
      );
      await ok(
        driver.api.post(`/delivery/${a.d.id}/outcome`, {
          result: 'REJECTED',
          reason: 'Nahi chahiye',
          proof: 'photo-1.jpg',
        }),
      );
      expect((await ok(owner.get(`/sales/${a.sale.id}`))).returned).toBe(800);
      await ok(driver.api.post(`/trips/${t1.id}/return`, { endKm: 20 }));
      // a second trip cannot start while the first is not settled
      const b = await order(c2.id, 1);
      const t2 = await ok(
        owner.post('/trips', {
          driverId: driver.id,
          vehicleId: truck.id,
          deliveryIds: [b.d.id],
        }),
      );
      expect(t2.warnings.join()).toContain('hisaab baaki');
      await ok(driver.api.post(`/trips/${t2.id}/load`, { code: b.d.number }));
      await fails(
        driver.api.post(`/trips/${t2.id}/start`, { startKm: 20 }),
        400,
        /hisaab/,
      );
      await ok(owner.post(`/trips/${t1.id}/settle`, { counted: 0 }));
      await ok(driver.api.post(`/trips/${t2.id}/start`, { startKm: 20 }));
      // another driver never sees this trip
      const other = await h.staff(owner, 'DRIVER');
      await fails(other.api.get(`/trips/${t2.id}`), 404);
      expect((await ok<any[]>(other.api.get('/trips'))).length).toBe(0);
    });
  });

  describe('Delivery boy', () => {
    const setup = async () => {
      const { owner, id } = await h.shop('Dairy Milk Center');
      const milk = await ok(
        owner.post('/r/products', {
          name: 'Doodh 1L',
          sku: 'MLK',
          sellingPrice: 60,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: milk.id, qty: 1000 }));
      const boy = await h.staff(owner, 'DELIVERY_BOY');
      const c = await ok(
        owner.post('/r/customers', { name: 'Verma ji', phone: '9333333331' }),
      );
      return { owner, id, milk, boy, c };
    };

    it('accepts or declines, respects max open orders and the cash-in-hand limit', async () => {
      const { owner, milk, boy, c } = await setup();
      await ok(
        owner.patch('/account/rules', {
          requireAccept: true,
          maxOpenOrders: 2,
          codLimit: 100,
        }),
      );
      const mk = () =>
        ok(
          owner.post('/sales', {
            partyId: c.id,
            lines: [{ productId: milk.id, qty: 2 }],
            method: 'CREDIT',
            delivery: { address: 'Gali 4', driverId: boy.id },
          }),
        );
      await mk();
      await mk();
      await fails(
        owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: milk.id, qty: 2 }],
          method: 'CREDIT',
          delivery: { address: 'Gali 4', driverId: boy.id },
        }),
        400,
        /max 2/,
      );
      const mine = await ok<any[]>(boy.api.get('/delivery'));
      expect(mine.length).toBe(2);
      const [d1, d2] = mine;
      await fails(
        boy.api.post(`/delivery/${d1.id}/status`, { status: 'ON_WAY' }),
        400,
        /accept/,
      );
      await ok(
        boy.api.post(`/delivery/${d2.id}/decline`, {
          reason: 'Cycle puncture',
        }),
      );
      await ok(boy.api.post(`/delivery/${d1.id}/accept`));
      await ok(boy.api.post(`/delivery/${d1.id}/status`, { status: 'ON_WAY' }));
      const otp = (await ok<any[]>(owner.get('/delivery'))).find(
        (x) => x.id === d1.id,
      ).otp;
      const done = await ok(
        boy.api.post(`/delivery/${d1.id}/status`, { status: 'DELIVERED', otp }),
      );
      expect(done.warning).toContain('jama');
      // carrying ₹120 > ₹100: no new orders until deposited
      const d3 = await ok(
        owner.post('/delivery', { address: 'Gali 5', partyId: c.id }),
      );
      await fails(
        owner.post(`/delivery/${d3.id}/status`, {
          status: 'ASSIGNED',
          driverId: boy.id,
        }),
        400,
        /jama/,
      );
      await fails(
        owner.post(`/delivery/${d3.id}/auto-assign`),
        400,
        /free nahi/,
      );
      await ok(
        owner.post('/delivery/settle', { userId: boy.id, counted: 120 }),
      );
      const auto = await ok(owner.post(`/delivery/${d3.id}/auto-assign`));
      expect(auto.driverId).toBe(boy.id);
      const route = await ok<any[]>(boy.api.get('/delivery/route'));
      expect(route.map((r) => r.id)).toContain(d3.id);
    });

    it('runs the milk round: list without paused homes, extra, skip, jars, prepaid, wastage and month bill', async () => {
      const { owner, milk, boy, c } = await setup();
      const c2 = await ok(
        owner.post('/r/customers', { name: 'Away', phone: '9333333332' }),
      );
      const s1 = await ok(
        owner.post('/routes/subscriptions', {
          partyId: c.id,
          productId: milk.id,
          qty: 2,
          deliveryBoyId: boy.id,
          prepaid: true,
          jarDeposit: 1,
        }),
      );
      await ok(
        owner.post('/routes/subscriptions', {
          partyId: c2.id,
          productId: milk.id,
          qty: 1,
          deliveryBoyId: boy.id,
          pauseFrom: '2000-01-01',
        }),
      );
      await ok(
        owner.post(`/routes/subscriptions/${s1.id}/recharge`, {
          amount: 300,
          method: 'UPI',
        }),
      );
      const list = await ok<any[]>(boy.api.get('/routes/today'));
      expect(list.length).toBe(1);
      const d = await ok(
        boy.api.post(`/routes/drops/${list[0].id}`, {
          status: 'DELIVERED',
          delivered: 3,
          emptiesGiven: 3,
          emptiesBack: 1,
        }),
      );
      expect(d.amount).toBe(180);
      expect(d.warnings.join()).toContain('jar');
      expect(d.warnings.join()).toContain('recharge');
      await fails(
        boy.api.post(`/routes/drops/${list[0].id}`, { status: 'SKIPPED' }),
        400,
        /ho chuka/,
      );
      await fails(boy.api.post('/routes/close', { taken: 5 }), 400, /wastage/);
      expect(
        (
          await ok(
            boy.api.post('/routes/close', {
              taken: 5,
              back: 1,
              reason: 'Ek packet phata',
            }),
          )
        ).wastage,
      ).toBe(1);
      const stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === milk.id).quantity).toBe(997);
      const month = new Date(Date.now() + 19_800_000).toISOString().slice(0, 7);
      await fails(boy.api.post('/routes/bill-month', { month }), 403);
      const bill = await ok(owner.post('/routes/bill-month', { month }));
      expect(bill.bills).toEqual([
        { partyId: c.id, number: expect.any(String), total: 180 },
      ]);
      // ₹300 advance - ₹180 bill = ₹120 advance left
      const dues = await ok<any[]>(owner.get('/money/dues'));
      expect(dues.find((x) => x.id === c.id).balance).toBe(-120);
      expect(
        (await ok(owner.get('/inventory'))).find((x: any) => x.id === milk.id)
          .quantity,
      ).toBe(997);
    });
  });

  describe('Customer', () => {
    it('follows one order by link: bill, OTP, UPI amount, complaint and a single rating', async () => {
      const { owner } = await h.shop('Kirana Store');
      await ok(owner.patch('/account/shop', { upiId: 'shop@upi' }));
      const p = await ok(
        owner.post('/r/products', {
          name: 'Dal',
          sku: 'DL',
          sellingPrice: 120,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 10 }));
      const c = await ok(
        owner.post('/r/customers', { name: 'Neha', phone: '9444444441' }),
      );
      const other = await ok(
        owner.post('/r/customers', { name: 'Other', phone: '9444444442' }),
      );
      await ok(
        owner.post('/sales', {
          partyId: other.id,
          lines: [{ productId: p.id, qty: 5 }],
          method: 'CREDIT',
        }),
      );
      const sale = await ok(
        owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 2 }],
          method: 'CREDIT',
          delivery: { address: 'Bhelupur' },
        }),
      );
      const d = (await ok<any[]>(owner.get('/delivery'))).find(
        (x) => x.saleId === sale.id,
      );
      const t = await ok(h.api().get(`/public/track/${d.trackToken}`));
      expect(t).toMatchObject({
        otp: d.otp,
        cashToCollect: 240,
        shop: { upiId: 'shop@upi' },
        bill: { total: 240 },
      });
      expect(t.bill.lines).toEqual([{ name: 'Dal', quantity: 2, total: 240 }]);
      // nothing about the khata or other customers
      expect(JSON.stringify(t)).not.toContain('Other');
      expect(t.bill.cost).toBeUndefined();
      await fails(h.api().get('/public/track/not-a-real-token'), 404);
      await ok(
        h
          .api(undefined, '10.5.5.5')
          .post(`/public/track/${d.trackToken}/complaint`, {
            message: 'Dal ka packet phata tha',
          }),
      );
      const reqs = await ok<any[]>(owner.get('/requests'));
      expect(reqs[0]).toMatchObject({ type: 'COMPLAINT', partyId: c.id });
      await fails(
        h.api().post(`/public/track/${d.trackToken}/review`, { rating: 5 }),
        404,
      );
      await ok(
        owner.post(`/delivery/${d.id}/status`, {
          status: 'DELIVERED',
          otp: d.otp,
          cash: 240,
        }),
      );
      expect(
        (await ok(h.api().get(`/public/track/${d.trackToken}`))).otp,
      ).toBeNull();
      await ok(
        h
          .api(undefined, '10.5.5.6')
          .post(`/public/track/${d.trackToken}/review`, { rating: 4 }),
      );
      await fails(
        h
          .api(undefined, '10.5.5.7')
          .post(`/public/track/${d.trackToken}/review`, { rating: 1 }),
        400,
        /pehle hi/,
      );
    });
  });

  describe('Security', () => {
    it("never lets one shop read or change another shop's new records", async () => {
      const a = await h.shop('Dairy Milk Center');
      const b = await h.shop('Kirana Store');
      const p = await ok(
        a.owner.post('/r/products', {
          name: 'Milk',
          sku: 'M',
          sellingPrice: 50,
        }),
      );
      await ok(a.owner.post('/inventory/in', { productId: p.id, qty: 100 }));
      const c = await ok(
        a.owner.post('/r/customers', { name: 'C', phone: '9555555551' }),
      );
      const sup = await ok(a.owner.post('/r/suppliers', { name: 'S' }));
      const boy = await h.staff(a.owner, 'DELIVERY_BOY');
      const cashierA = await h.staff(a.owner, 'CASHIER');
      const sale = await ok(
        a.owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 1 }],
          method: 'CREDIT',
          delivery: { address: 'X', driverId: boy.id },
        }),
      );
      const d = (await ok<any[]>(a.owner.get('/delivery')))[0];
      const appr = await ok(
        cashierA.api.post('/approvals', { type: 'DISCOUNT', amount: 50 }),
      );
      const held = await ok(
        a.owner.post('/shifts/held', { label: 'x', payload: {} }),
      );
      const po = await ok(
        a.owner.post('/inventory/purchases', {
          supplierId: sup.id,
          lines: [{ productId: p.id, qty: 1, cost: 1 }],
        }),
      );
      await ok(a.owner.patch('/account/rules', { grnAutoApprove: false }));
      const grn = await ok(
        a.owner.post('/godam/grn', {
          supplierId: sup.id,
          lines: [{ productId: p.id, received: 1, cost: 1 }],
        }),
      );
      const sub = await ok(
        a.owner.post('/routes/subscriptions', {
          partyId: c.id,
          productId: p.id,
          qty: 1,
          deliveryBoyId: boy.id,
        }),
      );
      const drop = (await ok<any[]>(a.owner.get('/routes/today')))[0];
      const trip = await ok(
        a.owner.post('/trips', { driverId: boy.id, deliveryIds: [d.id] }),
      );
      const B = b.owner;
      const no = [404, 400, 403];
      const blocked = async (r: any, what: string) => {
        const res = await r;
        if (!no.includes(res.status))
          throw new Error(`${what}: ${res.status} ${JSON.stringify(res.body)}`);
      };
      await blocked(
        B.post(`/approvals/${appr.id}/decide`, { approve: true }),
        'approval',
      );
      await blocked(
        B.post(`/sales/${sale.id}/cancel`, { reason: 'hack try' }),
        'cancel',
      );
      await blocked(B.post(`/sales/${sale.id}/print`), 'print');
      await blocked(B.post(`/godam/grn/${grn.id}/approve`), 'grn approve');
      await blocked(
        B.post('/godam/grn', {
          purchaseId: po.id,
          lines: [{ productId: p.id, received: 1 }],
        }),
        'grn on PO',
      );
      await blocked(B.post(`/inventory/purchases/${po.id}/send`), 'po send');
      await blocked(B.post(`/delivery/${d.id}/auto-assign`), 'auto assign');
      await blocked(B.post(`/delivery/${d.id}/deposit`), 'deposit');
      await blocked(
        B.post('/delivery/settle', { userId: boy.id, counted: 0 }),
        'settle',
      );
      await blocked(B.get(`/delivery/khata/${boy.id}`), 'khata');
      await blocked(B.get(`/trips/${trip.id}`), 'trip');
      await blocked(
        B.post(`/trips/${trip.id}/settle`, { counted: 0 }),
        'trip settle',
      );
      await blocked(
        B.post(`/routes/drops/${drop.id}`, { status: 'SKIPPED' }),
        'drop',
      );
      await blocked(
        B.post('/routes/subscriptions', {
          id: sub.id,
          partyId: c.id,
          productId: p.id,
          qty: 9,
        }),
        'sub edit',
      );
      await blocked(
        B.post(`/routes/subscriptions/${sub.id}/recharge`, { amount: 1 }),
        'recharge',
      );
      await blocked(
        B.post(`/godam/returns/${d.id}`, { lines: [] }),
        'return in',
      );
      // other shop's deleteMany-style endpoints change nothing
      await ok(B.del(`/shifts/held/${held.id}`));
      expect((await ok<any[]>(a.owner.get('/shifts/held'))).length).toBe(1);
      expect((await ok<any[]>(B.get('/approvals'))).length).toBe(0);
      expect((await ok<any[]>(B.get('/trips'))).length).toBe(0);
      expect((await ok<any[]>(B.get('/godam/grn'))).length).toBe(0);
      expect((await ok<any[]>(B.get('/routes/subscriptions'))).length).toBe(0);
      // one shop's cashier cannot spend another person's approval
      await ok(a.owner.post(`/approvals/${appr.id}/decide`, { approve: true }));
      const other = await h.staff(a.owner, 'CASHIER');
      await fails(
        other.api.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          discount: 50,
          approvalIds: [appr.id],
        }),
        400,
      );
    });

    it('keeps staff inside their role on the new screens', async () => {
      const { owner } = await h.shop('Kirana Store');
      const cashier = await h.staff(owner, 'CASHIER');
      const driver = await h.staff(owner, 'DRIVER');
      await fails(cashier.api.patch('/account/rules', { codLimit: 1 }), 403);
      await fails(cashier.api.get('/admin/security'), 403);
      await fails(
        cashier.api.post('/routes/bill-month', { month: '2027-01' }),
        403,
      );
      await fails(driver.api.get('/shifts'), 403);
      await fails(driver.api.post('/godam/grn', { lines: [] }), 403);
      await fails(
        driver.api.post('/trips', { driverId: driver.id, deliveryIds: [] }),
        403,
      );
      await fails(driver.api.get('/delivery/cash'), 403);
      // the delivery person never sees the customer's OTP
      const list = await ok<any[]>(driver.api.get('/delivery'));
      expect(list.every((x) => x.otp === undefined)).toBe(true);
      // malformed input is refused, not crashed
      await fails(owner.post('/approvals', { type: 'HACK', amount: -1 }), 400);
      await fails(owner.post('/shifts/close', { notes: { '3': 1 } }), 400);
      await fails(owner.get('/inventory/reorder?leadDays=1;drop table'), 400);
      await fails(
        owner.post('/approvals/not-a-uuid/decide', { approve: true }),
        400,
      );
    });
  });

  describe('Payments (gateway + webhook)', () => {
    it('pays a plan invoice online in test mode and switches the plan on by itself', async () => {
      const { owner, id } = await h.shop('Kirana Store');
      const admin = await h.superAdmin();
      const saved = await ok(
        admin.put('/admin/platform', {
          gateway: {
            provider: 'DUMMY',
            mode: 'TEST',
            webhookSecret: 'whsec-test-123',
          },
          smtp: { host: 'smtp.test', pass: 'mailpass' },
        }),
      );
      expect(saved.gateway).toMatchObject({
        provider: 'DUMMY',
        hasWebhookSecret: true,
      });
      expect(JSON.stringify(saved)).not.toContain('whsec-test-123');
      expect(JSON.stringify(saved)).not.toContain('mailpass');
      const inv = await ok(owner.post('/account/plan', { plan: 'Gold' }));
      const intent = await ok(owner.post(`/account/invoices/${inv.id}/pay`));
      expect(intent.url).toContain(`/pay/${intent.token}`);
      const page = await ok(h.api().get(`/public/pay/${intent.token}`));
      expect(page).toMatchObject({
        amount: 1499,
        status: 'CREATED',
        provider: 'DUMMY',
      });
      // a forged webhook is refused
      await fails(
        h
          .api()
          .post('/public/webhooks/dummy')
          .set('x-ksm-signature', 'bad')
          .send({ ref: `dummy_${intent.id}`, status: 'PAID' }),
        403,
      );
      await ok(
        h.api().post(`/public/pay/${intent.token}/dummy`, { result: 'PAID' }),
      );
      const me = await ok(owner.get('/auth/me'));
      expect(me.shop).toMatchObject({ plan: 'Gold', subStatus: 'ACTIVE' });
      // the same webhook again changes nothing
      const again = await ok(
        h.api().post(`/public/pay/${intent.token}/dummy`, { result: 'PAID' }),
      );
      expect(again.repeat).toBe(true);
      const invoices = await h.db.subscriptionInvoice.findMany({
        where: { tenantId: id },
      });
      expect(invoices[0].status).toBe('PAID');
      await h.db.siteSetting.deleteMany({ where: { id: 'platform' } });
    });

    it("takes a customer's bill online through the shop's own gateway into the khata", async () => {
      const { owner, id } = await h.shop('Kirana Store');
      const p = await ok(
        owner.post('/r/products', {
          name: 'Ghee',
          sku: 'GH',
          sellingPrice: 600,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 5 }));
      const c = await ok(
        owner.post('/r/customers', {
          name: 'Online wala',
          phone: '9666666661',
        }),
      );
      const sale = await ok(
        owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 1 }],
          method: 'CREDIT',
        }),
      );
      const g = await ok(
        owner.put('/comms/gateway', {
          provider: 'DUMMY',
          webhookSecret: 'shop-secret-1',
        }),
      );
      expect(g.webhookUrl).toContain(`/public/webhooks/dummy/${id}`);
      expect(g.hasWebhookSecret).toBe(true);
      const cashier = await h.staff(owner, 'CASHIER');
      await fails(
        cashier.api.put('/comms/gateway', { provider: 'RAZORPAY' }),
        403,
      );
      const link = await ok(owner.post('/payments/link', { saleId: sale.id }));
      expect(link.amount).toBe(600);
      // a signed webhook with the shop's secret, exactly as the gateway would send it
      const body = JSON.stringify({ ref: `dummy_${link.id}`, status: 'PAID' });
      await fails(
        h
          .api()
          .post(`/public/webhooks/dummy/${id}`, null)
          .set('Content-Type', 'application/json')
          .set('x-ksm-signature', sign(body, 'wrong'))
          .send(body),
        403,
      );
      await ok(
        h
          .api()
          .post(`/public/webhooks/dummy/${id}`, null)
          .set('Content-Type', 'application/json')
          .set('x-ksm-signature', sign(body, 'shop-secret-1'))
          .send(body),
      );
      expect((await ok(owner.get(`/sales/${sale.id}`))).status).toBe('PAID');
      const dues = await ok<any[]>(owner.get('/money/dues'));
      expect(dues.find((d) => d.id === c.id).balance).toBe(0);
      // another shop's webhook address cannot settle this payment
      const other = await h.shop('Kirana Store');
      await fails(
        h
          .api()
          .post(`/public/webhooks/dummy/${other.id}`, null)
          .set('Content-Type', 'application/json')
          .set('x-ksm-signature', sign(body, 'ksm-dummy-webhook-secret'))
          .send(body),
        404,
      );
    });
  });
  describe('White-label (brand + domain) and platform settings', () => {
    const records = new Map<string, string[]>();
    beforeAll(() => {
      jest
        .spyOn(dns, 'txt')
        .mockImplementation((name: string) =>
          Promise.resolve(records.get(name) ?? []),
        );
    });

    it('lets the super admin run a reseller brand on its own domain, and new shops sign up under it', async () => {
      const sa = await h.superAdmin();
      const d = `billing${h.run}.reseller.in`;
      const brand = await ok(
        sa.post('/admin/brands', {
          name: 'Reseller Billing',
          domain: `https://${d}/login`,
          theme: 'rose',
          color: '#e11d48',
          supportPhone: '9000000001',
        }),
      );
      expect(brand.domain).toBe(d);
      const list = await ok<any[]>(sa.get('/admin/brands'));
      const dnsRec = list.find((b) => b.id === brand.id).dns;
      expect(dnsRec.name).toBe(`_ksm-verify.${d}`);
      // not proven yet: the address still shows the platform's own look
      expect((await ok(h.api().get(`/public/brand?host=${d}`))).kind).toBe(
        'PLATFORM',
      );
      await fails(sa.post(`/admin/brands/${brand.id}/verify`), 400, /TXT/);
      records.set(dnsRec.name, [dnsRec.value]);
      await ok(sa.post(`/admin/brands/${brand.id}/verify`));
      const look = await ok(h.api().get(`/public/brand?host=${d}:443`));
      expect(look).toMatchObject({
        kind: 'BRAND',
        name: 'Reseller Billing',
        theme: 'rose',
        supportPhone: '9000000001',
      });
      // a shop that signs up on the brand's address belongs to the brand
      const email = `wl${h.run}@test.in`;
      await h
        .api()
        .post('/auth/register', {
          shopName: 'Brand wali dukaan',
          businessType: 'Kirana Store',
          ownerName: 'Owner',
          email,
          phone: `7${h.run}99`,
          password: 'password123',
          host: d,
        })
        .expect(201);
      const owner = h.api(await h.login(email));
      const me = await ok(owner.get('/auth/me'));
      expect(me.shop.brand.name).toBe('Reseller Billing');
      expect(me.shop.domainToken).toBeUndefined();
      expect(
        (await ok<any[]>(sa.get('/admin/brands'))).find(
          (b) => b.id === brand.id,
        ).shops,
      ).toBe(1);
      // the same address cannot be given to anyone else
      await fails(sa.post('/admin/brands', { name: 'Copy', domain: d }), 409);
      await fails(owner.put('/account/domain', { domain: d }), 409);
      // a brand with shops is not deleted by mistake
      await fails(sa.del(`/admin/brands/${brand.id}`), 400);
      await ok(sa.put(`/admin/shops/${me.shop.id}/brand`, { brandId: null }));
      await ok(sa.del(`/admin/brands/${brand.id}`));
      // shop staff cannot touch brands
      await fails(owner.post('/admin/brands', { name: 'X' }), 403);
    });

    it('lets an owner put the shop on their own domain after proving it with DNS', async () => {
      const { owner } = await h.shop();
      const d = `shop${h.run}.meradukaan.in`;
      const set = await ok(owner.put('/account/domain', { domain: d }));
      expect(set.verifiedAt).toBeNull();
      await fails(owner.post('/account/domain/verify'), 400);
      records.set(set.dns.name, ['unrelated', set.dns.value]);
      const done = await ok(owner.post('/account/domain/verify'));
      expect(done.verifiedAt).toBeTruthy();
      const look = await ok(h.api().get(`/public/brand?host=${d}`));
      expect(look.kind).toBe('SHOP');
      const cashier = await h.staff(owner, 'CASHIER');
      await fails(cashier.api.put('/account/domain', { domain: 'x.in' }), 403);
      await fails(
        owner.put('/account/domain', { domain: 'not a domain' }),
        400,
      );
    });

    it('keeps platform keys out of sight and uses the saved name and theme everywhere', async () => {
      const sa = await h.superAdmin();
      const saved = await ok(
        sa.put('/admin/platform', {
          smtp: { host: 'smtp.example.in', port: 587, user: 'u', pass: 'p4ss' },
          sms: {
            url: 'https://sms.example.in/send?to={phone}&m={message}',
            auth: 'Bearer abc',
          },
          branding: {
            name: 'Meri Billing',
            theme: 'amber',
            tagline: 'Sab ek jagah',
          },
        }),
      );
      expect(saved.smtp.pass).toBeUndefined();
      expect(saved.smtp.hasPass).toBe(true);
      expect(saved.sms.hasAuth).toBe(true);
      // saving again with empty secrets keeps the old ones
      const again = await ok(
        sa.put('/admin/platform', { smtp: { pass: '' }, sms: { auth: '' } }),
      );
      expect(again.smtp.hasPass).toBe(true);
      expect(again.sms.hasAuth).toBe(true);
      const row = await h.db.siteSetting.findUnique({
        where: { id: 'platform' },
      });
      expect(JSON.stringify(row!.data)).not.toContain('p4ss');
      const look = await ok(h.api().get('/public/brand'));
      expect(look).toMatchObject({
        kind: 'PLATFORM',
        name: 'Meri Billing',
        theme: 'amber',
      });
      const { owner } = await h.shop();
      await fails(owner.get('/admin/platform'), 403);
      await h.db.siteSetting.deleteMany({ where: { id: 'platform' } });
    });
  });
  describe('Master lists (dynamic dropdowns)', () => {
    it('starts a shop with lists for its trade and remembers anything new typed into a form', async () => {
      const { owner } = await h.shop('Medical Store');
      const all = await ok<any>(owner.get('/r/masters?limit=500'));
      const rows: any[] = all.items ?? all;
      const kinds = new Set(rows.map((m) => m.kind));
      for (const k of [
        'CATEGORY',
        'UNIT',
        'EXPENSE',
        'RETURN_REASON',
        'CANCEL_REASON',
        'REJECT_REASON',
      ])
        expect(kinds.has(k)).toBe(true);
      expect(
        rows.some((m) => m.kind === 'CATEGORY' && m.name === 'Syrup'),
      ).toBe(true);
      expect(rows.some((m) => m.kind === 'UNIT' && m.name === 'strip')).toBe(
        true,
      );
      await ok(
        owner.post('/r/products', {
          name: 'Dolo 650',
          sku: 'DOLO',
          sellingPrice: 30,
          category: 'Bukhar ki dawai',
          unit: 'strip',
          attributes: { brand: 'Micro Labs' },
        }),
      );
      const after = await ok<any>(owner.get('/r/masters?limit=500'));
      const list: any[] = after.items ?? after;
      expect(
        list.filter(
          (m) => m.kind === 'CATEGORY' && m.name === 'Bukhar ki dawai',
        ),
      ).toHaveLength(1);
      expect(
        list.filter((m) => m.kind === 'UNIT' && m.name === 'strip'),
      ).toHaveLength(1);
      expect(
        list.some((m) => m.kind === 'BRAND' && m.name === 'Micro Labs'),
      ).toBe(true);
      await fails(
        owner.post('/r/masters', { kind: 'UNIT', name: 'STRIP' }),
        409,
      );
      await ok(
        owner.post('/r/masters', { kind: 'VEHICLE_TYPE', name: 'Cargo van' }),
      );
    });
  });
  describe('Dashboard numbers', () => {
    it("adds up today's bills, profit, top items and categories, leaving out cancelled bills", async () => {
      const { owner } = await h.shop();
      const a = await ok(
        owner.post('/r/products', {
          name: 'Chai patti',
          sku: 'CP',
          sellingPrice: 100,
          costPrice: 60,
          category: 'Chai',
        }),
      );
      const b = await ok(
        owner.post('/r/products', {
          name: 'Cheeni',
          sku: 'CH',
          sellingPrice: 50,
          costPrice: 40,
          category: 'Kirana',
        }),
      );
      for (const p of [a, b])
        await ok(owner.post('/inventory/in', { productId: p.id, qty: 50 }));
      await ok(
        owner.post('/sales', {
          lines: [
            { productId: a.id, qty: 2 },
            { productId: b.id, qty: 1 },
          ],
        }),
      );
      await ok(owner.post('/sales', { lines: [{ productId: a.id, qty: 1 }] }));
      const gone = await ok(
        owner.post('/sales', { lines: [{ productId: b.id, qty: 5 }] }),
      );
      await ok(
        owner.post(`/sales/${gone.id}/cancel`, { reason: 'galat bill' }),
      );
      const d = await ok(owner.get('/reports/dashboard'));
      expect(d.today).toMatchObject({ sales: 350, bills: 2, profit: 130 });
      expect(d.trend).toHaveLength(14);
      expect(d.trend[13].sales).toBe(350);
      expect(d.top[0]).toEqual({ name: 'Chai patti', amount: 300 });
      expect(d.categories).toEqual(
        expect.arrayContaining([
          { name: 'Chai', amount: 300 },
          { name: 'Kirana', amount: 50 },
        ]),
      );
    });
  });
  describe('Billing extras from the flow document', () => {
    const setup = async (businessType = 'Kirana Store') => {
      const { owner, id } = await h.shop(businessType);
      const p = await ok(
        owner.post('/r/products', {
          name: 'Basmati 5kg',
          sku: 'BS5',
          sellingPrice: 500,
          costPrice: 400,
          taxRate: 5,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 100 }));
      const c = await ok(
        owner.post('/r/customers', {
          name: 'Loyal Grahak',
          phone: '9555500001',
        }),
      );
      return { owner, id, p, c };
    };

    it('takes one bill part in cash and part by UPI, and the drawer counts only the cash', async () => {
      const { owner, p } = await setup();
      const cashier = await h.staff(owner, 'CASHIER');
      await ok(cashier.api.post('/shifts/open', { openingCash: 1000 }));
      const sale = await ok(
        cashier.api.post('/sales', {
          lines: [{ productId: p.id, qty: 2 }],
          payments: [
            { method: 'CASH', amount: 400 },
            { method: 'UPI', amount: 650, reference: 'UTR123' },
          ],
        }),
      );
      expect(Number(sale.total)).toBe(1050);
      expect(sale.status).toBe('PAID');
      const cur = await ok(cashier.api.get('/shifts/current'));
      expect(cur.expected).toBe(1400);
      await fails(
        cashier.api.post('/sales', {
          lines: [{ productId: p.id, qty: 1 }],
          payments: [{ method: 'CASH', amount: 900 }],
        }),
        400,
        /zyada/,
      );
      // cancelling gives back each part the way it came
      await ok(
        owner.post(`/sales/${sale.id}/cancel`, { reason: 'galat bill' }),
      );
      const outs = await h.db.payment.findMany({
        where: { saleId: sale.id, direction: 'OUT' },
      });
      expect(outs.map((o) => [o.method, Number(o.amount)]).sort()).toEqual([
        ['CASH', 400],
        ['UPI', 650],
      ]);
    });

    it('gives loyalty points on a bill, lets the customer spend them, and takes them back on cancel', async () => {
      const { owner, p, c } = await setup();
      await ok(
        owner.patch('/account/rules', {
          loyaltyEarnPer: 100,
          loyaltyPointValue: 1,
        }),
      );
      const first = await ok(
        owner.post('/sales', {
          partyId: c.id,
          lines: [{ productId: p.id, qty: 2 }],
        }),
      );
      expect(first.pointsEarned).toBe(10);
      let party = await h.db.party.findUniqueOrThrow({ where: { id: c.id } });
      expect(party.points).toBe(10);
      await fails(
        owner.post('/sales', {
          partyId: c.id,
          redeemPoints: 50,
          lines: [{ productId: p.id, qty: 1 }],
        }),
        400,
        /10 points/,
      );
      const second = await ok(
        owner.post('/sales', {
          partyId: c.id,
          redeemPoints: 10,
          lines: [{ productId: p.id, qty: 1 }],
        }),
      );
      expect(Number(second.total)).toBe(515);
      party = await h.db.party.findUniqueOrThrow({ where: { id: c.id } });
      expect(party.points).toBe(5);
      await ok(
        owner.post(`/sales/${second.id}/cancel`, { reason: 'galat bill' }),
      );
      party = await h.db.party.findUniqueOrThrow({ where: { id: c.id } });
      expect(party.points).toBe(10);
    });

    it('charges no GST for a composition dealer', async () => {
      const { owner, p } = await setup();
      await ok(owner.patch('/account/rules', { gstScheme: 'COMPOSITION' }));
      const sale = await ok(
        owner.post('/sales', { lines: [{ productId: p.id, qty: 1 }] }),
      );
      expect(Number(sale.tax)).toBe(0);
      expect(Number(sale.total)).toBe(500);
    });

    it('makes a quotation, turns it into a bill once at the quoted price, and lets old ones expire', async () => {
      const { owner, p, c } = await setup();
      const q = await ok(
        owner.post('/quotes', {
          partyId: c.id,
          lines: [
            { productId: p.id, qty: 3 },
            { name: 'Packing', qty: 1, price: 20 },
          ],
        }),
      );
      expect(q.number).toMatch(/^QT-/);
      expect(Number(q.total)).toBe(1595);
      const stock = await ok<any[]>(owner.get('/inventory'));
      expect(stock.find((x) => x.id === p.id).quantity).toBe(100);
      await ok(owner.patch(`/r/products/${p.id}`, { sellingPrice: 550 }));
      const sale = await ok(
        owner.post(`/quotes/${q.id}/convert`, { method: 'CASH' }),
      );
      expect(Number(sale.total)).toBe(1595);
      await fails(
        owner.post(`/quotes/${q.id}/convert`, { method: 'CASH' }),
        400,
        /pehle ban/,
      );
      const old = await ok(
        owner.post('/quotes', { lines: [{ productId: p.id, qty: 1 }] }),
      );
      await h.db.quote.update({
        where: { id: old.id },
        data: { validTill: addDays(new Date(), -1) },
      });
      const list = await ok<any[]>(owner.get('/quotes'));
      expect(list.find((x) => x.id === old.id).status).toBe('EXPIRED');
      expect(list.find((x) => x.id === q.id)).toMatchObject({
        status: 'CONVERTED',
        saleId: sale.id,
      });
    });
  });
  describe('Udhaar OTP, branch bill series, data delete, plain errors', () => {
    it('asks the customer for an OTP before udhaar when the shop wants it', async () => {
      const { owner } = await h.shop();
      const p = await ok(
        owner.post('/r/products', {
          name: 'Dal 1kg',
          sku: 'DAL',
          sellingPrice: 120,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 20 }));
      const c = await ok(
        owner.post('/r/customers', {
          name: 'Otp Grahak',
          phone: '9444400001',
          creditLimit: 5000,
        }),
      );
      await ok(owner.patch('/account/rules', { creditOtp: true }));
      const comms = h.app.get(CommsService);
      const texts: string[] = [];
      const ch = jest
        .spyOn(comms, 'channels')
        .mockResolvedValue([{ channel: 'SMS', to: '9444400001' }]);
      const send = jest.spyOn(comms, 'send').mockImplementation((_t, m) => {
        texts.push(m.text);
        return Promise.resolve({ ok: true, error: undefined });
      });
      try {
        const bill = {
          partyId: c.id,
          method: 'CREDIT',
          lines: [{ productId: p.id, qty: 2 }],
        };
        const r = await owner.post('/sales', bill);
        expect(r.status).toBe(400);
        expect(r.body.needsOtp).toBe(true);
        const sent = await ok(
          owner.post('/sales/credit-otp', { partyId: c.id, amount: 240 }),
        );
        expect(sent.to).toBe('xxxxxx0001');
        const code = texts[0].match(/OTP (\d{4})/)![1];
        await fails(
          owner.post('/sales', {
            ...bill,
            creditOtp: code === '1111' ? '2222' : '1111',
          }),
          400,
          /galat/,
        );
        const sale = await ok(
          owner.post('/sales', { ...bill, creditOtp: code }),
        );
        expect(sale.status).toBe('OPEN');
        // the same code cannot be used twice
        await fails(
          owner.post('/sales', { ...bill, creditOtp: code }),
          400,
          /purana|Naya/,
        );
        // cash bills need no OTP
        await ok(
          owner.post('/sales', {
            partyId: c.id,
            lines: [{ productId: p.id, qty: 1 }],
          }),
        );
      } finally {
        ch.mockRestore();
        send.mockRestore();
      }
    });

    it('numbers bills per branch when a branch has its own series', async () => {
      const { owner } = await h.shop('Kirana Store', 'Gold');
      const br = await ok(
        owner.post('/r/branches', { name: 'Lanka branch', billPrefix: 'lk1' }),
      );
      expect(br.billPrefix).toBe('LK1');
      const w = await ok(
        owner.post('/r/warehouses', {
          name: 'Lanka counter',
          type: 'SHOP',
          branchId: br.id,
        }),
      );
      const p = await ok(
        owner.post('/r/products', {
          name: 'Sabun',
          sku: 'SB',
          sellingPrice: 40,
        }),
      );
      await ok(
        owner.post('/inventory/in', {
          productId: p.id,
          qty: 10,
          warehouseId: w.id,
        }),
      );
      const a = await ok(
        owner.post('/sales', {
          warehouseId: w.id,
          lines: [{ productId: p.id, qty: 1 }],
        }),
      );
      const b = await ok(
        owner.post('/sales', {
          warehouseId: w.id,
          lines: [{ productId: p.id, qty: 1 }],
        }),
      );
      expect(a.number).toBe('LK1-1001');
      expect(b.number).toBe('LK1-1002');
      await fails(
        owner.post('/r/branches', { name: 'X', billPrefix: 'bad prefix!' }),
        400,
        /A-Z/,
      );
    });

    it('deletes a shop and all its data 30 days after the owner asks, and not before', async () => {
      const { owner, id } = await h.shop();
      const p = await ok(
        owner.post('/r/products', {
          name: 'Item',
          sku: 'IT',
          sellingPrice: 10,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: p.id, qty: 5 }));
      await ok(owner.post('/sales', { lines: [{ productId: p.id, qty: 1 }] }));
      await fails(
        owner.post('/account/delete-request', { confirm: 'galat naam' }),
        400,
        /naam/,
      );
      const me = await ok(owner.get('/auth/me'));
      const r = await ok(
        owner.post('/account/delete-request', { confirm: me.shop.name }),
      );
      expect(new Date(r.deleteOn).getTime()).toBeGreaterThan(
        Date.now() + 29 * 86_400_000,
      );
      const auto = h.app.get(AutomationService);
      await auto.purgeDeleted();
      expect(await h.db.tenant.findUnique({ where: { id } })).not.toBeNull();
      await ok(owner.del('/account/delete-request'));
      await ok(
        owner.post('/account/delete-request', { confirm: me.shop.name }),
      );
      await h.db.tenant.update({
        where: { id },
        data: { deleteRequestedAt: addDays(new Date(), -31) },
      });
      expect(await auto.purgeDeleted()).toBe(1);
      expect(await h.db.tenant.findUnique({ where: { id } })).toBeNull();
      expect(await h.db.sale.count({ where: { tenantId: id } })).toBe(0);
      expect(await h.db.loginLog.count({ where: { tenantId: id } })).toBe(0);
    });

    it('explains form mistakes in plain words', async () => {
      const { owner } = await h.shop();
      await fails(
        owner.post('/r/products', { sku: 'X' }),
        400,
        /^Naam: bharna zaroori hai/,
      );
      await fails(
        owner.post('/r/customers', { name: 'A', email: 'nahi' }),
        400,
        /Email: sahi email likhein/,
      );
      await ok(owner.post('/r/products', { name: 'A', sku: 'DUP' }));
      await fails(
        owner.post('/r/products', { name: 'B', sku: 'DUP' }),
        409,
        /SKU \/ code pehle se/,
      );
    });
  });
  describe('Partial saves keep what was not sent', () => {
    it('changing one field of the gateway, a brand or the website leaves the rest as saved', async () => {
      const { owner } = await h.shop();
      await ok(
        owner.put('/comms/gateway', {
          provider: 'RAZORPAY',
          mode: 'LIVE',
          keyId: 'rzp_1',
        }),
      );
      const g = await ok(owner.put('/comms/gateway', { keyId: 'rzp_2' }));
      expect(g).toMatchObject({
        provider: 'RAZORPAY',
        mode: 'LIVE',
        keyId: 'rzp_2',
      });
      const sa = await h.superAdmin();
      const b = await ok(
        sa.post('/admin/brands', {
          name: 'Keep Brand',
          theme: 'slate',
          color: '#123456',
          active: false,
        }),
      );
      const b2 = await ok(
        sa.patch(`/admin/brands/${b.id}`, { name: 'Keep Brand 2' }),
      );
      expect(b2).toMatchObject({
        name: 'Keep Brand 2',
        theme: 'slate',
        color: '#123456',
        active: false,
      });
      await ok(sa.del(`/admin/brands/${b.id}`));
    });
  });
});
