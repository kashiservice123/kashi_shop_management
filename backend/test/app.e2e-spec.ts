import { createServer, type AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaClient } from '@prisma/client';
import { Db } from '../src/common/db';
import { detachAll } from '../src/common/tenant-db';
import { OwnDbController } from '../src/admin/own-db.controller';
import * as passwords from '../src/common/password';
import { configure } from '../src/setup';

process.env.AUTOMATION = 'off';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-the-check';

describe('KSM API', () => {
  let app: NestExpressApplication;
  let db: Db;
  const run = Date.now().toString().slice(-8);
  let n = 0;

  const api = (token?: string) => {
    const call = (
      method: 'get' | 'post' | 'patch' | 'put' | 'delete',
      url: string,
      body?: object,
    ) => {
      const r = request(app.getHttpServer())[method](`/api/v1${url}`);
      if (token) r.set('Authorization', `Bearer ${token}`);
      return body ? r.send(body) : r;
    };
    return {
      get: (u: string) => call('get', u),
      post: (u: string, b: object = {}) => call('post', u, b),
      patch: (u: string, b: object) => call('patch', u, b),
      put: (u: string, b: object) => call('put', u, b),
      del: (u: string) => call('delete', u),
    };
  };
  const login = async (who: string, password = 'password123') =>
    (await api().post('/auth/login', { login: who, password }).expect(201)).body
      .token as string;
  const shop = async (businessType = 'Mobile Shop') => {
    const email = `o${run}${++n}@test.in`;
    await api()
      .post('/auth/register', {
        shopName: `Shop ${n}`,
        businessType,
        ownerName: 'Owner',
        email,
        phone: `9${run}${n}`,
        password: 'password123',
      })
      .expect(201);
    return login(email);
  };
  const ok = async <T = any>(p: request.Test): Promise<T> => {
    const r = await p;
    if (r.status >= 300)
      throw new Error(
        `${(r as any).req?.method} ${(r as any).req?.path} -> ${r.status} ${JSON.stringify(r.body)}`,
      );
    return r.body as T;
  };

  beforeAll(async () => {
    // tests write rubbish data: never let them reach the real (Supabase) database in .env
    const host = new URL(process.env.DATABASE_URL ?? 'postgresql://unset')
      .hostname;
    if (!['localhost', '127.0.0.1'].includes(host))
      throw new Error(
        'Test sirf local database par: DATABASE_URL aur DIRECT_URL set karein',
      );
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication<NestExpressApplication>();
    configure(app);
    await app.init();
    db = app.get(Db);
    for (const p of [
      { name: 'Free', price: 0, branches: 1, staff: 2, warehouses: 1 },
      { name: 'Silver', price: 799, branches: 3, staff: 15, warehouses: 3 },
    ]) {
      await db.plan.upsert({ where: { name: p.name }, create: p, update: {} });
    }
  });
  afterAll(() => app.close());

  it('keeps every table closed to the Supabase public API', async () => {
    const open = await db.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`;
    expect(open).toEqual([]);
  });

  it('rejects anonymous and wrong-password requests', async () => {
    await api().get('/r/products').expect(401);
    await api()
      .post('/auth/login', { login: 'nobody@test.in', password: 'password123' })
      .expect(401);
  });

  it('never lets one shop see or touch another shop', async () => {
    const a = api(await shop());
    const b = api(await shop('Kirana Store'));
    const p = await ok(
      a.post('/r/products', { name: 'Secret', sku: 'S1', sellingPrice: 10 }),
    );
    expect((await ok(b.get('/r/products'))).total).toBe(0);
    await b.get(`/r/products/${p.id}`).expect(404);
    await b.patch(`/r/products/${p.id}`, { name: 'x' }).expect(404);
    expect(
      await ok(b.post('/r/products/bulk-delete', { ids: [p.id] })),
    ).toEqual({ deleted: 0 });
    await b
      .post('/sales', { lines: [{ productId: p.id, qty: 1 }] })
      .expect(404);
  });

  it('searches, edits, bulk deletes and restores records', async () => {
    const a = api(await shop());
    const x = await ok(
      a.post('/r/products', {
        name: 'Red Cable',
        sku: 'C1',
        sellingPrice: 50,
        costPrice: 20,
      }),
    );
    const y = await ok(
      a.post('/r/products', {
        name: 'Blue Cable',
        sku: 'C2',
        sellingPrice: 60,
      }),
    );
    expect((await ok(a.get('/r/products?q=red'))).total).toBe(1);
    const edited = await ok(
      a.patch(`/r/products/${x.id}`, { sellingPrice: 55 }),
    );
    expect(edited).toMatchObject({
      sellingPrice: 55,
      costPrice: 20,
      name: 'Red Cable',
    });
    await a.post('/r/products', { name: 'Dup', sku: 'C1' }).expect(409);
    expect(
      await ok(a.post('/r/products/bulk-delete', { ids: [x.id, y.id] })),
    ).toEqual({ deleted: 2 });
    expect((await ok(a.get('/r/products?deleted=true'))).total).toBe(2);
    await ok(a.post('/r/products/restore', { ids: [x.id] }));
    expect((await ok(a.get('/r/products'))).total).toBe(1);
    const imported = await ok(
      a.post('/r/customers/import', { rows: [{ name: 'A' }, { name: '' }] }),
    );
    expect(imported).toMatchObject({ created: 1, failed: 1 });
  });

  it('keeps stock, khata, returns and cancellation consistent', async () => {
    const a = api(await shop('Kirana Store'));
    const p = await ok(
      a.post('/r/products', {
        name: 'Atta',
        sku: 'A1',
        sellingPrice: 100,
        costPrice: 80,
        taxRate: 5,
      }),
    );
    const c = await ok(
      a.post('/r/customers', { name: 'Ramesh', creditLimit: 5000 }),
    );
    await ok(a.post('/inventory/in', { productId: p.id, qty: 10 }));
    const stock = async () => (await ok(a.get('/inventory')))[0].quantity;
    const due = async () => (await ok(a.get(`/money/khata/${c.id}`))).balance;

    await a
      .post('/sales', { lines: [{ productId: p.id, qty: 11 }] })
      .expect(400);
    await a
      .post('/sales', {
        method: 'CREDIT',
        lines: [{ productId: p.id, qty: 1 }],
      })
      .expect(400);
    const sale = await ok(
      a.post('/sales', {
        partyId: c.id,
        method: 'CREDIT',
        lines: [{ productId: p.id, qty: 4 }],
      }),
    );
    expect(sale).toMatchObject({ total: 420, paid: 0, status: 'OPEN' });
    expect(await stock()).toBe(6);
    expect(await due()).toBe(420);

    await ok(a.post('/money/payments', { partyId: c.id, amount: 200 }));
    expect(await due()).toBe(220);
    await ok(
      a.post(`/sales/${sale.id}/return`, {
        refundMode: 'KHATA',
        lines: [{ lineId: sale.lines[0].id, qty: 1 }],
      }),
    );
    expect(await due()).toBe(115);
    expect(await stock()).toBe(7);
    await a
      .post(`/sales/${sale.id}/return`, {
        lines: [{ lineId: sale.lines[0].id, qty: 4 }],
      })
      .expect(400);

    const next = await ok(
      a.post('/sales', {
        partyId: c.id,
        method: 'CREDIT',
        lines: [{ productId: p.id, qty: 1 }],
      }),
    );
    await ok(a.post(`/sales/${sale.id}/cancel`, { reason: 'galat bill' }));
    // the 200 paid into the khata stays with the customer and settles the newer bill
    expect(await due()).toBe(-95);
    expect((await ok(a.get(`/sales/${next.id}`))).status).toBe('PAID');
    expect(await stock()).toBe(9);
    await a
      .post(`/sales/${sale.id}/cancel`, { reason: 'galat bill' })
      .expect(400);
  });

  it('cannot sell the last piece twice at the same moment', async () => {
    const a = api(await shop('Kirana Store'));
    const p = await ok(
      a.post('/r/products', { name: 'Last', sku: 'L1', sellingPrice: 10 }),
    );
    await ok(a.post('/inventory/in', { productId: p.id, qty: 1 }));
    const results = await Promise.all(
      [1, 2].map(() =>
        a.post('/sales', { lines: [{ productId: p.id, qty: 1 }] }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect((await ok(a.get('/inventory')))[0].quantity).toBe(0);
  });

  it('sells the earliest batch first and never an expired one', async () => {
    const a = api(await shop('Medical Store'));
    const p = await ok(
      a.post('/r/products', {
        name: 'PCM',
        sku: 'M1',
        sellingPrice: 28,
        tracking: 'BATCH',
      }),
    );
    const day = (d: number) =>
      new Date(Date.now() + d * 86_400_000).toISOString();
    await ok(
      a.post('/inventory/in', {
        productId: p.id,
        qty: 5,
        batchNo: 'OLD',
        expiry: day(-30),
      }),
    );
    await ok(
      a.post('/inventory/in', {
        productId: p.id,
        qty: 5,
        batchNo: 'LATE',
        expiry: day(300),
      }),
    );
    await ok(
      a.post('/inventory/in', {
        productId: p.id,
        qty: 5,
        batchNo: 'SOON',
        expiry: day(40),
      }),
    );
    const sale = await ok(
      a.post('/sales', { lines: [{ productId: p.id, qty: 6 }] }),
    );
    expect(sale.lines[0].batchNo).toBe('SOON, LATE');
    await a
      .post('/sales', { lines: [{ productId: p.id, qty: 5 }] })
      .expect(400);
    expect(await ok(a.get('/inventory/expiry'))).toHaveLength(1);
  });

  it('runs serial numbers, EMI, repair jobs and OTP delivery end to end', async () => {
    const a = api(await shop('Mobile Shop'));
    const phone = await ok(
      a.post('/r/products', {
        name: 'Phone',
        sku: 'P1',
        sellingPrice: 12000,
        costPrice: 10000,
        tracking: 'SERIAL',
        warrantyMonths: 12,
      }),
    );
    const c = await ok(
      a.post('/r/customers', { name: 'Sita', phone: '9000000001' }),
    );
    await a
      .post('/inventory/in', { productId: phone.id, qty: 2, serials: ['X1'] })
      .expect(400);
    await ok(
      a.post('/inventory/in', {
        productId: phone.id,
        qty: 2,
        serials: [`X1-${run}`, `X2-${run}`],
      }),
    );
    await ok(
      a.post('/sales', {
        partyId: c.id,
        lines: [{ productId: phone.id, qty: 1, serial: `X1-${run}` }],
        emi: { months: 3, downPayment: 3000, interestRate: 12 },
      }),
    );
    const [plan] = await ok(a.get('/emi'));
    expect(plan).toMatchObject({
      principal: 9000,
      totalPayable: 9270,
      months: 3,
    });
    await ok(
      a.post(`/emi/installments/${plan.installments[0].id}/pay`, {
        method: 'UPI',
      }),
    );
    await a
      .post(`/emi/installments/${plan.installments[0].id}/pay`, {})
      .expect(400);
    expect((await ok(a.get(`/money/khata/${c.id}`))).balance).toBe(6180);

    const job = await ok(
      a.post('/jobs', {
        customerName: 'Sita',
        partyId: c.id,
        item: 'Phone',
        serial: `X1-${run}`,
        problem: 'Screen',
      }),
    );
    expect(job.underWarranty).toBe(true);
    const paidJob = await ok(
      a.post('/jobs', { customerName: 'Ram', item: 'TV', problem: 'No power' }),
    );
    const part = await ok(
      a.post('/r/products', {
        name: 'Board',
        sku: 'B1',
        sellingPrice: 700,
        costPrice: 400,
      }),
    );
    await ok(a.post('/inventory/in', { productId: part.id, qty: 1 }));
    await ok(
      a.post(`/jobs/${paidJob.id}/parts`, { productId: part.id, qty: 1 }),
    );
    await ok(
      a.post(`/jobs/${paidJob.id}/status`, {
        status: 'READY',
        labourCharge: 300,
      }),
    );
    const out = await ok(
      a.post(`/jobs/${paidJob.id}/deliver`, { method: 'CASH' }),
    );
    expect(out.sale).toMatchObject({ total: 1000, status: 'PAID' });

    await ok(
      a.patch('/account/shop', {
        lat: 25.3176,
        lng: 82.9739,
        deliveryRadiusKm: 5,
      }),
    );
    await a
      .post('/delivery', { address: 'Delhi', lat: 28.6, lng: 77.2 })
      .expect(400);
    const driverMail = `d${run}@test.in`;
    const driver = await ok(
      a.post('/staff', {
        name: 'Raju',
        email: driverMail,
        password: 'password123',
        role: 'DRIVER',
      }),
    );
    const d = await ok(
      a.post('/delivery', {
        partyId: c.id,
        address: 'Lanka',
        lat: 25.28,
        lng: 82.99,
        driverId: driver.id,
        cash: 500,
      }),
    );
    const drv = api(await login(driverMail));
    const trips = await ok(drv.get('/delivery'));
    expect(trips).toHaveLength(1);
    expect(trips[0].otp).toBeUndefined();
    await drv.get('/r/products').expect(403);
    await ok(drv.post(`/delivery/${d.id}/status`, { status: 'ON_WAY' }));
    expect(
      await ok(drv.post('/delivery/ping', { lat: 25.2801, lng: 82.99 })),
    ).toEqual({ near: 1 });
    await drv
      .post(`/delivery/${d.id}/status`, { status: 'DELIVERED', otp: '0000' })
      .expect(400);
    await ok(
      drv.post(`/delivery/${d.id}/status`, { status: 'DELIVERED', otp: d.otp }),
    );
    const track = await ok(api().get(`/public/track/${d.trackToken}`));
    expect(track).toMatchObject({ status: 'DELIVERED', otp: null });
  });

  it('enforces dynamic roles and plan limits', async () => {
    const owner = api(await shop('Kirana Store'));
    const mail = `c${run}@test.in`;
    await ok(
      owner.post('/staff', {
        name: 'Pooja',
        email: mail,
        password: 'password123',
        role: 'CASHIER',
      }),
    );
    const cashier = api(await login(mail));
    await cashier.get('/reports/profit').expect(403);
    await cashier.get('/staff').expect(403);
    await ok(
      owner.put('/staff/roles', {
        role: 'CASHIER',
        modules: ['pos', 'reports'],
      }),
    );
    await ok(cashier.get('/reports/profit'));
    await cashier.post('/account/plan', { plan: 'Free' }).expect(403);
    await cashier.get('/admin/stats').expect(403);
    await owner
      .post('/staff', {
        name: 'Bad',
        email: `z${run}@test.in`,
        password: 'password123',
        role: 'SUPERADMIN',
      })
      .expect(403);
    // Silver plan allows 3 warehouses; registration made one
    await ok(
      owner.post('/r/warehouses', { name: 'G2', type: 'General Warehouse' }),
    );
    await ok(owner.post('/r/warehouses', { name: 'G3', type: 'Cold Storage' }));
    await owner
      .post('/r/warehouses', { name: 'G4', type: 'Cold Storage' })
      .expect(403);
  });

  it('gives customers only their own portal and lets the super admin activate plans', async () => {
    const owner = api(await shop('Kirana Store'));
    const c = await ok(owner.post('/r/customers', { name: 'Hotel' }));
    const mail = `u${run}@test.in`;
    await ok(
      owner.post('/staff', {
        name: 'Hotel',
        email: mail,
        password: 'password123',
        role: 'CUSTOMER',
        partyId: c.id,
      }),
    );
    const cust = api(await login(mail));
    const p = await ok(
      owner.post('/r/products', { name: 'Rice', sku: 'R1', sellingPrice: 60 }),
    );
    await ok(owner.post('/inventory/in', { productId: p.id, qty: 20 }));
    await ok(
      cust.post('/portal/order', {
        address: 'Assi',
        lines: [{ productId: p.id, qty: 2 }],
      }),
    );
    expect((await ok(cust.get('/portal'))).balance).toBe(120);
    await cust.get('/r/customers').expect(403);
    await cust.get('/sales').expect(403);

    const invoice = await ok(
      owner.post('/account/plan', { plan: 'Silver', yearly: true }),
    );
    expect(invoice.amount).toBe(7990);
    await db.user.create({
      data: {
        email: `s${run}@test.in`,
        name: 'SA',
        role: 'SUPERADMIN',
        passwordHash: await passwords.hash('password123'),
      },
    });
    const admin = api(await login(`s${run}@test.in`));
    await ok(admin.post(`/admin/invoices/${invoice.id}/paid`));
    expect((await ok(owner.get('/auth/me'))).shop.subStatus).toBe('ACTIVE');
    await admin.get('/r/products').expect(403);
    await ok(admin.get('/admin/stats'));
    await ok(owner.get('/reports/dashboard'));
    await ok(owner.get('/reports/gst'));
  });

  it('slows down password guessing per account, even with faked proxy headers', async () => {
    const guess = (login: string, ip: string) =>
      api()
        .post('/auth/login', { login, password: 'wrong-password' })
        .set('X-Forwarded-For', ip);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++)
      statuses.push(
        (await guess(`victim${run}@test.in`, `10.0.0.${i}`)).status,
      );
    expect(statuses.slice(0, 10).every((x) => x === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    // somebody else is not locked out
    expect((await guess(`other${run}@test.in`, '10.0.0.1')).status).toBe(401);
  });

  it('gives totals, bulk status changes and filters on any list', async () => {
    const a = api(await shop('Kirana Store'));
    const other = api(await shop('Kirana Store'));
    const x = await ok(a.post('/r/inquiries', { name: 'A', value: 100 }));
    const y = await ok(a.post('/r/inquiries', { name: 'B', value: 50 }));
    expect(
      await ok(
        a.post('/r/inquiries/bulk-update', {
          ids: [x.id, y.id],
          data: { status: 'WON' },
        }),
      ),
    ).toEqual({ updated: 2 });
    expect(
      await ok(
        other.post('/r/inquiries/bulk-update', {
          ids: [x.id],
          data: { status: 'LOST' },
        }),
      ),
    ).toEqual({ updated: 0 });
    await a
      .post('/r/inquiries/bulk-update', { ids: [x.id], data: { name: 'hack' } })
      .expect(400);
    await a
      .post('/r/inquiries/bulk-update', {
        ids: [x.id],
        data: { status: 'NONSENSE' },
      })
      .expect(400);
    const s = await ok(a.get('/r/inquiries/summary'));
    expect(s).toMatchObject({
      total: 2,
      deleted: 0,
      sums: { value: 150 },
      groups: { status: [{ value: 'WON', count: 2 }] },
    });
    expect(
      (await ok(a.get('/r/inquiries?status=WON&sort=name&dir=asc'))).items.map(
        (i: any) => i.name,
      ),
    ).toEqual(['A', 'B']);
  });

  it('carries a return request from the customer to the driver', async () => {
    const owner = api(await shop('Kirana Store'));
    const c = await ok(owner.post('/r/customers', { name: 'Hotel' }));
    await ok(
      owner.post('/staff', {
        name: 'Hotel',
        email: `rq${run}@test.in`,
        password: 'password123',
        role: 'CUSTOMER',
        partyId: c.id,
      }),
    );
    const driver = await ok(
      owner.post('/staff', {
        name: 'Dev',
        email: `dv${run}@test.in`,
        password: 'password123',
        role: 'DRIVER',
      }),
    );
    const cust = api(await login(`rq${run}@test.in`));
    const req = await ok(
      cust.post('/requests/mine', { message: 'Packet phata hua' }),
    );
    await cust.get('/requests').expect(403);
    await ok(
      owner.post(`/requests/${req.id}/decide`, {
        status: 'APPROVED',
        driverId: driver.id,
        reply: 'Kal aayenge',
      }),
    );
    const drv = api(await login(`dv${run}@test.in`));
    expect(await ok(drv.get('/requests/pickups'))).toHaveLength(1);
    await ok(drv.post(`/requests/pickups/${req.id}`));
    expect((await ok(cust.get('/requests/mine')))[0]).toMatchObject({
      status: 'PICKED',
      reply: 'Kal aayenge',
    });
    await ok(
      drv.post('/delivery/vehicle-expense', {
        work: 'Petrol',
        amount: 200,
        km: 1200,
      }),
    );
    expect(
      (await ok(drv.get('/delivery/vehicle-expense'))).expenses,
    ).toHaveLength(1);
  });

  it('keeps platform roles out of shops and limits what support can do', async () => {
    const owner = api(await shop('Kirana Store'));
    await owner
      .put('/staff/roles', { role: 'SUPPORT', modules: [] })
      .expect(400);
    await owner
      .post('/staff', {
        name: 'x',
        email: `sp${run}@test.in`,
        password: 'password123',
        role: 'SUPPORT',
      })
      .expect(403);
    await owner.get('/admin/setup').expect(403);
    await db.user.create({
      data: {
        email: `sa2${run}@test.in`,
        name: 'SA',
        role: 'SUPERADMIN',
        passwordHash: await passwords.hash('password123'),
      },
    });
    const admin = api(await login(`sa2${run}@test.in`));
    await ok(
      admin.post('/admin/support', {
        name: 'Neha',
        email: `ne${run}@test.in`,
        password: 'password123',
      }),
    );
    const support = api(await login(`ne${run}@test.in`));
    await ok(support.get('/admin/tickets'));
    await ok(support.get('/admin/setup'));
    await support.get('/admin/invoices').expect(403);
    await support.get('/admin/stats').expect(403);
    await support.get('/r/products').expect(403);

    await ok(
      admin.put('/admin/site', {
        announcement: 'Sale',
        extraTypes: ['Kite Shop'],
      }),
    );
    await ok(admin.put('/admin/site', { phone: '9', about: null }));
    expect(await ok(api().get('/public/site'))).toMatchObject({
      announcement: 'Sale',
      phone: '9',
      extraTypes: ['Kite Shop'],
    });
    const me = await ok(owner.get('/auth/me'));
    await ok(
      admin.post(`/admin/shops/${me.shop.id}/password`, {
        password: 'newpassword1',
      }),
    );
    await owner.get('/auth/me').expect(401);
    await db.siteSetting.deleteMany({});
  });

  it('turns an expired shop read-only', async () => {
    const token = await shop('Kirana Store');
    const owner = api(token);
    const me = await ok(owner.get('/auth/me'));
    await db.tenant.update({
      where: { id: me.shop.id },
      data: { subStatus: 'EXPIRED' },
    });
    await ok(owner.get('/r/products'));
    await owner.post('/r/products', { name: 'x', sku: 'x' }).expect(403);
    // the Free plan needs no payment, and opens only what Free includes
    await ok(owner.post('/account/plan', { plan: 'Free' }));
    const free = await ok(owner.get('/auth/me'));
    expect(free.shop).toMatchObject({ plan: 'Free', subStatus: 'ACTIVE' });
    expect(free.modules).toContain('pos');
    expect(free.modules).not.toContain('emi');
    expect(free.locked).toContain('delivery');
    await owner.get('/reports/gst').expect(403);
    await owner.get('/emi').expect(403);
    // an add-on opens its own screens on top of the plan
    await db.tenant.update({
      where: { id: me.shop.id },
      data: { addons: ['gps'] },
    });
    expect((await ok(owner.get('/auth/me'))).modules).toContain('delivery');
  });

  it('pays agent commission only up to what is owed', async () => {
    const owner = api(await shop('Kirana Store'));
    const item = await ok(
      owner.post('/r/products', { name: 'Atta', sku: 'A1', sellingPrice: 200 }),
    );
    await ok(owner.post('/inventory/in', { productId: item.id, qty: 10 }));
    const agent = await ok(
      owner.post('/r/agents', { name: 'Gopal', commissionPct: 5 }),
    );
    await ok(
      owner.post('/sales', {
        agentId: agent.id,
        lines: [{ productId: item.id, qty: 5 }],
      }),
    );
    expect((await ok(owner.get('/agents/summary')))[0]).toMatchObject({
      sales: 1000,
      earned: 50,
      balance: 50,
    });
    await owner.post(`/agents/${agent.id}/pay`, { amount: 60 }).expect(400);
    await ok(owner.post(`/agents/${agent.id}/pay`, { amount: 50 }));

    const phone = `8${run}1`;
    await ok(
      owner.post('/staff', {
        name: 'Gopal',
        phone,
        password: 'password123',
        role: 'AGENT',
        agentId: agent.id,
      }),
    );
    const mine = api(await login(phone));
    expect(await ok(mine.get('/agents/mine'))).toMatchObject({ balance: 0 });
    await mine.get('/agents/summary').expect(403);
    await mine.get('/team/me').expect(403);
    // another shop can neither read nor use this agent
    const other = api(await shop('Kirana Store'));
    await other.get(`/agents/${agent.id}`).expect(404);
    await other
      .post('/sales', {
        agentId: agent.id,
        lines: [{ name: 'x', qty: 1, price: 10 }],
      })
      .expect(404);
  });

  it('runs check-in, leave, advance and performance for staff', async () => {
    const owner = api(await shop('Kirana Store'));
    const phone = `7${run}1`;
    const clerk = await ok(
      owner.post('/staff', {
        name: 'Ravi',
        phone,
        password: 'password123',
        role: 'CASHIER',
        salary: 3000,
      }),
    );
    const ravi = api(await login(phone));
    await ok(ravi.post('/team/checkin', { lat: 25.3, lng: 83 }));
    await ravi.post('/team/checkin').expect(400);
    await ok(ravi.post('/team/checkout'));
    const month = new Date().toISOString().slice(0, 7);
    const leave = await ok(
      ravi.post('/team/leave', {
        fromDate: '2020-01-01',
        toDate: '2020-01-02',
        type: 'UNPAID',
      }),
    );
    await ravi
      .post(`/team/leaves/${leave.id}/decide`, { status: 'APPROVED' })
      .expect(403);
    await ok(
      owner.post(`/team/leaves/${leave.id}/decide`, { status: 'APPROVED' }),
    );
    const marks = await ok(owner.get('/staff/attendance?month=2020-01'));
    expect(marks.map((m: any) => m.status)).toEqual(['ABSENT', 'ABSENT']);

    await ok(
      owner.post('/staff/salary/advance', {
        userId: clerk.id,
        month,
        amount: 500,
      }),
    );
    const slip = (await ok(owner.get(`/staff/salary?month=${month}`)))[0];
    expect(slip).toMatchObject({ advance: 500, payable: slip.earned - 500 });

    await ok(
      ravi.post('/sales', { lines: [{ name: 'Seva', qty: 1, price: 150 }] }),
    );
    const perf = await ok(owner.get('/team/performance'));
    expect(perf.find((p: any) => p.id === clerk.id)).toMatchObject({
      bills: 1,
      sales: 150,
      present: 1,
    });
    await ok(owner.post('/team/reviews', { userId: clerk.id, rating: 4 }));
    await ravi.get('/team/performance').expect(403);
    expect((await ok(ravi.get('/team/me'))).reviews).toHaveLength(1);
  });

  it('asks for a prescription and splits out IGST', async () => {
    const owner = api(await shop('Medical Store'));
    const item = await ok(
      owner.post('/r/products', {
        name: 'Alprax',
        sku: 'AX',
        sellingPrice: 100,
        taxRate: 12,
        hsn: '3004',
        attributes: { rxRequired: 'Haan', salt: 'Alprazolam' },
      }),
    );
    await ok(owner.post('/inventory/in', { productId: item.id, qty: 5 }));
    await ok(owner.patch('/account/shop', { state: 'Uttar Pradesh' }));
    const buyer = await ok(
      owner.post('/r/customers', { name: 'Patna Medico', state: 'Bihar' }),
    );
    const bill = { partyId: buyer.id, lines: [{ productId: item.id, qty: 1 }] };
    await owner.post('/sales', bill).expect(400);
    await ok(
      owner.post('/sales', {
        ...bill,
        rx: { patient: 'Sita', doctor: 'Dr Rai' },
      }),
    );
    const gst = await ok(owner.get('/reports/gst'));
    expect(gst).toMatchObject({ igst: 12, cgst: 0, b2c: 100 });
    expect(gst.hsn[0]).toMatchObject({ hsn: '3004', taxable: 100 });
    // the printed bill shows the same split, with HSN and the buyer's state
    const sale = (await ok(owner.get('/sales?limit=1'))).items[0];
    const printed = await ok(owner.get(`/sales/${sale.id}`));
    expect(printed.gst).toMatchObject({
      interState: true,
      taxable: 100,
      tax: 12,
    });
    expect(printed.gst.rows[0]).toMatchObject({ rate: 12, igst: 12, cgst: 0 });
    expect(Object.values(printed.gst.hsn)).toEqual(['3004']);
    expect(printed.gst.buyer).toMatchObject({ state: 'Bihar' });
  });

  it('starts every trade with its own lists, and Other with everything open', async () => {
    for (const [type, category, unit] of [
      ['Automobile Spare Parts', 'Brake', 'set'],
      ['Sports Shop', 'Cricket', 'pcs'],
      ['Bartan / Utensils Shop', 'Cooker', 'set'],
      ['Gents Wear Shop', 'Kurta', 'jodi'],
      ['Churan & Namkeen Shop', 'Churan', 'packet'],
    ]) {
      const owner = api(await shop(type));
      const cats = await ok(owner.get('/r/masters?kind=CATEGORY&limit=100'));
      const units = await ok(owner.get('/r/masters?kind=UNIT&limit=100'));
      const names = (x: any) => (x.items ?? x).map((m: any) => m.name);
      expect(names(cats)).toContain(category);
      expect(names(units)).toContain(unit);
    }
    // a trade outside the list keeps its own name and gets every module to set up itself
    const other = api(await shop('Meri Apni Dukaan'));
    const me = await ok(other.get('/auth/me'));
    const kirana = await ok(api(await shop('Kirana Store')).get('/auth/me'));
    expect(me.modules.length).toBeGreaterThan(kirana.modules.length);
    expect(me.modules).toEqual(
      expect.arrayContaining(['rent', 'jobs', 'kitchen']),
    );
  });

  it('keeps mail secrets hidden and resets a password once', async () => {
    // a tiny mail server that keeps what it receives
    const mails: string[] = [];
    const smtp = createServer((c) => {
      let data = false;
      let body = '';
      c.write('220 test\r\n');
      c.on('data', (chunk) => {
        for (const line of chunk.toString().split(/\r\n/)) {
          if (data) {
            if (line === '.') {
              data = false;
              mails.push(body);
              c.write('250 ok\r\n');
            } else body += `${line}\n`;
          } else if (/^DATA/i.test(line)) {
            data = true;
            body = '';
            c.write('354 go\r\n');
          } else if (/^QUIT/i.test(line)) c.end('221 bye\r\n');
          else if (line) c.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
    const port = (smtp.address() as AddressInfo).port;

    const email = `mail${run}@test.in`;
    await api()
      .post('/auth/register', {
        shopName: 'Mail Shop',
        businessType: 'Kirana Store',
        ownerName: 'Meena',
        email,
        phone: `6${run}1`,
        password: 'password123',
      })
      .expect(201);
    const token = await login(email);
    const owner = api(token);

    // a shop may not point the server at our own network
    await ok(
      owner.put('/comms/settings', {
        smtp: { host: '127.0.0.1', port: 25, user: 'u', pass: 'topsecret' },
      }),
    );
    const blocked = await ok(
      owner.post('/comms/test', { channel: 'EMAIL', to: 'a@b.in' }),
    );
    expect(blocked.ok).toBe(false);
    const view = await ok(owner.get('/comms/settings'));
    expect(view.smtp.hasPass).toBe(true);
    const me = await ok(owner.get('/auth/me'));
    expect(JSON.stringify([view, me])).not.toContain('topsecret');
    expect(me.shop.comms).toBeUndefined();

    process.env.ALLOW_PRIVATE_NETWORK = 'true';
    await ok(
      owner.put('/comms/settings', {
        smtp: { host: '127.0.0.1', port, from: 'shop@test.in' },
      }),
    );
    await ok(api().post('/auth/forgot', { login: email }));
    await ok(api().post('/auth/forgot', { login: 'nobody@test.in' }));
    for (let i = 0; i < 100 && !mails.length; i++)
      await new Promise((r) => setTimeout(r, 100));
    delete process.env.ALLOW_PRIVATE_NETWORK;
    smtp.close();
    expect(mails).toHaveLength(1);
    // undo the quoted-printable wrapping of the mail body
    const text = mails[0].replace(/=\n/g, '').replace(/=3D/g, '=');
    const reset = /reset\?token=([\w-]+)/.exec(text)![1];
    await ok(
      api().post('/auth/reset', { token: reset, password: 'brandnew123' }),
    );
    await api()
      .post('/auth/reset', { token: reset, password: 'another1234' })
      .expect(400);
    await owner.get('/auth/me').expect(401);
    await login(email, 'brandnew123');
  });

  it('moves a shop to its own database and back, without losing a bill', async () => {
    // a second local database plays the shop's own server
    const ownName = `ksm_own_${run}`;
    await db.$executeRawUnsafe(`CREATE DATABASE "${ownName}"`);
    const platformUrl = new URL(process.env.DATABASE_URL!);
    const ownUrl = new URL(platformUrl.toString());
    ownUrl.pathname = `/${ownName}`;
    const own = new PrismaClient({
      datasources: { db: { url: ownUrl.toString() } },
    });
    const plain = new PrismaClient(); // the platform database, without routing
    let tenantId = '';
    try {
      const ownerToken = await shop('Kirana Store');
      const owner = api(ownerToken);
      const me = await ok(owner.get('/auth/me'));
      tenantId = me.user?.tenantId ?? me.shop?.id;
      const item = await ok(
        owner.post('/r/products', {
          name: 'Atta',
          sku: 'AT',
          sellingPrice: 50,
        }),
      );
      await ok(owner.post('/inventory/in', { productId: item.id, qty: 20 }));
      await ok(
        owner.post('/sales', { lines: [{ productId: item.id, qty: 2 }] }),
      );

      // the owner asks; the super admin sets it up
      expect(
        await ok(
          owner.post('/account/own-db', { note: 'Apna server chahiye' }),
        ),
      ).toMatchObject({ status: 'REQUESTED' });
      await db.user.create({
        data: {
          email: `od${run}@test.in`,
          name: 'SA',
          role: 'SUPERADMIN',
          passwordHash: await passwords.hash('password123'),
        },
      });
      const admin = api(await login(`od${run}@test.in`));
      await admin
        .put(`/admin/own-db/${tenantId}`, { url: process.env.DATABASE_URL })
        .expect(400);
      await ok(
        admin.put(`/admin/own-db/${tenantId}`, { url: ownUrl.toString() }),
      );
      await admin.post(`/admin/own-db/${tenantId}/move`).expect(400); // steps in order
      expect(
        await ok(admin.post(`/admin/own-db/${tenantId}/test`)),
      ).toMatchObject({ ok: true, hasTables: false });
      await ok(admin.post(`/admin/own-db/${tenantId}/migrate`));
      const moved = await ok(admin.post(`/admin/own-db/${tenantId}/move`));
      expect(moved).toMatchObject({ status: 'ACTIVE' });
      expect(moved.url).toBeUndefined();
      expect(await plain.sale.count({ where: { tenantId } })).toBe(0);
      expect(await own.sale.count({ where: { tenantId } })).toBe(1);

      // the shop works as before; new bills go to its own database only
      await ok(
        owner.post('/sales', { lines: [{ productId: item.id, qty: 3 }] }),
      );
      expect((await ok(owner.get('/sales'))).items).toHaveLength(2);
      expect(await own.sale.count({ where: { tenantId } })).toBe(2);
      expect(await plain.sale.count({ where: { tenantId } })).toBe(0);
      const stock = await own.stock.aggregate({
        where: { tenantId },
        _sum: { quantity: true },
      });
      expect(Number(stock._sum.quantity)).toBe(15);

      // after a restart the shop is connected to its database again before any request
      await detachAll();
      await app.get(OwnDbController).onModuleInit();
      expect((await ok(owner.get('/sales'))).items).toHaveLength(2);

      // logins stay on the platform, so new staff can sign in and work
      const mail = `odc${run}@test.in`;
      await ok(
        owner.post('/staff', {
          name: 'Ravi',
          email: mail,
          password: 'password123',
          role: 'CASHIER',
        }),
      );
      expect(await plain.user.count({ where: { email: mail } })).toBe(1);
      const cashier = api(await login(mail));
      await ok(
        cashier.post('/sales', { lines: [{ productId: item.id, qty: 1 }] }),
      );
      expect(await own.sale.count({ where: { tenantId } })).toBe(3);

      // plan changes made on the platform reach the shop's copy of its row
      await db.tenant.update({
        where: { id: tenantId },
        data: { phone: '9000000001' },
      });
      await new Promise((r) => setTimeout(r, 300));
      expect(
        (await own.tenant.findUnique({ where: { id: tenantId } }))?.phone,
      ).toBe('9000000001');
      // the super admin's lists count the shop's bills and products in its own database
      const listed = (await ok(admin.get('/admin/shops'))).find(
        (r: any) => r.id === tenantId,
      );
      expect(listed._count).toMatchObject({ rSale: 3, rProduct: 1, users: 2 });
      const used = (await ok(admin.get('/admin/usage'))).find(
        (r: any) => r.id === tenantId,
      );
      expect(used.bills30).toBe(3);
      expect(used.lastBill).toBeTruthy();
      // a shop on another database never shows up in this one's lists
      expect(
        (await ok(admin.get('/admin/own-db'))).find(
          (r: any) => r.tenantId === tenantId,
        ),
      ).toMatchObject({ status: 'ACTIVE', hasUrl: true });

      // back to the platform, with everything made meanwhile
      expect(
        await ok(admin.post(`/admin/own-db/${tenantId}/return`)),
      ).toMatchObject({ status: 'RETURNED' });
      expect(await plain.sale.count({ where: { tenantId } })).toBe(3);
      expect((await ok(owner.get('/sales'))).items).toHaveLength(3);
      await ok(
        owner.post('/sales', { lines: [{ productId: item.id, qty: 1 }] }),
      );
      expect(await plain.sale.count({ where: { tenantId } })).toBe(4);
      expect(await own.sale.count({ where: { tenantId } })).toBe(3);
    } finally {
      // a failed run must not leave a shop pointing at a database that is about to go
      if (tenantId) await plain.tenantDb.deleteMany({ where: { tenantId } });
      await own.$disconnect();
      await plain.$disconnect();
      await db.$executeRawUnsafe(
        `DROP DATABASE IF EXISTS "${ownName}" WITH (FORCE)`,
      );
    }
  });
});
