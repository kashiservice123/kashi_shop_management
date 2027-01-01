import './env';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { seedPlatform } from './bootstrap-seed';
import { Db } from './common/db';
import * as passwords from './common/password';
import { DEMO_DOMAIN, DEMO_PASSWORD } from './demo';
import { configure } from './setup';

/**
 * `npm run seed:demo` fills demo shops through the real API, so stock, khata and GST stay consistent.
 * `npm run seed:demo -- --remove` deletes every demo account and its data again.
 */
const email = (who: string) => `${who}${DEMO_DOMAIN}`;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const ymd = (d: Date) =>
  new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
const ahead = (days: number) => ymd(ago(-days));

let base = '';

async function call(
  token: string | null,
  method: string,
  path: string,
  body?: object,
): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Cookie: `ksm_token=${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 && attempt < 5) {
      await new Promise((r) => setTimeout(r, 15_000));
      continue;
    }
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new Error(`${method} ${path} -> ${res.status} ${data.message}`);
    return data;
  }
}

const login = async (who: string): Promise<string> =>
  (
    await call(null, 'POST', '/auth/login', {
      login: email(who),
      password: DEMO_PASSWORD,
    })
  ).token;

const client = (token: string) => ({
  get: (p: string) => call(token, 'GET', p),
  post: (p: string, b: object = {}) => call(token, 'POST', p, b),
  patch: (p: string, b: object) => call(token, 'PATCH', p, b),
});
type Client = ReturnType<typeof client>;

async function register(
  who: string,
  shopName: string,
  businessType: string,
  ownerName: string,
  phone: string,
) {
  await call(null, 'POST', '/auth/register', {
    shopName,
    businessType,
    ownerName,
    email: email(who),
    phone,
    password: DEMO_PASSWORD,
    plan: 'Gold',
    address: 'Lanka, Varanasi',
  });
  return client(await login(who));
}

async function remove(db: Db) {
  const owners = await db.user.findMany({
    where: { email: { endsWith: DEMO_DOMAIN } },
    select: { id: true, tenantId: true },
  });
  const tenantIds = [
    ...new Set(owners.map((u) => u.tenantId).filter((x): x is string => !!x)),
  ];
  await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  await db.user.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });
  await db.lead.deleteMany({ where: { notes: 'demo' } });
  console.log(`Demo data hata diya: ${tenantIds.length} dukaan.`);
}

type Item = [
  string,
  string,
  string,
  number,
  number,
  number,
  number,
  number,
  object?,
];
// name, sku, category, cost, price, gst %, stock, reorder at, extra
const GROCERY: Item[] = [
  [
    'Aashirvaad Atta 5kg',
    'ATTA5',
    'Aata & dal',
    220,
    260,
    5,
    80,
    20,
    { hsn: '1101', attributes: { brand: 'Aashirvaad', vegType: 'Veg' } },
  ],
  [
    'Basmati Chawal 1kg',
    'RICE1',
    'Aata & dal',
    90,
    120,
    5,
    120,
    25,
    { hsn: '1006', attributes: { brand: 'India Gate' } },
  ],
  ['Toor Dal 1kg', 'DAL1', 'Aata & dal', 130, 160, 5, 60, 15, { hsn: '0713' }],
  [
    'Sarson Tel 1L',
    'OIL1',
    'Tel & ghee',
    140,
    175,
    5,
    45,
    12,
    { hsn: '1514', attributes: { brand: 'Fortune' } },
  ],
  [
    'Amul Ghee 500ml',
    'GHEE5',
    'Tel & ghee',
    290,
    340,
    12,
    30,
    10,
    { hsn: '0405' },
  ],
  [
    'Parle-G Biscuit',
    'PG1',
    'Snacks',
    8,
    10,
    18,
    300,
    60,
    { hsn: '1905', attributes: { brand: 'Parle' } },
  ],
  [
    'Maggi 280g',
    'MAG1',
    'Snacks',
    48,
    60,
    18,
    7,
    24,
    { hsn: '1902', attributes: { brand: 'Nestle' } },
  ],
  ['Tata Salt 1kg', 'SALT1', 'Masala', 20, 28, 0, 5, 30, { hsn: '2501' }],
  [
    'Surf Excel 1kg',
    'SURF1',
    'Ghar ka saman',
    180,
    220,
    18,
    40,
    10,
    { hsn: '3402' },
  ],
  ['Dove Sabun', 'SOAP1', 'Cosmetics', 42, 55, 18, 90, 20, { hsn: '3401' }],
];

async function addProducts(owner: Client, items: Item[]) {
  const out: Record<string, any> = {};
  for (const [
    name,
    sku,
    category,
    cost,
    price,
    gst,
    stock,
    reorder,
    extra,
  ] of items) {
    const p = await owner.post('/r/products', {
      name,
      sku,
      category,
      costPrice: cost,
      sellingPrice: price,
      mrp: price,
      wholesalePrice: Math.round(price * 0.94),
      taxRate: gst,
      reorderAt: reorder,
      ...extra,
    });
    if (stock && !['SERIAL', 'BATCH', 'SERVICE'].includes(p.tracking))
      await owner.post('/inventory/in', { productId: p.id, qty: stock });
    out[sku] = p;
  }
  return out;
}

const CUSTOMERS = [
  [
    'Ramesh Gupta',
    '9812000001',
    'RETAIL',
    'Assi Ghat, Varanasi',
    25.2893,
    83.0065,
    5000,
  ],
  [
    'Sunita Devi',
    '9812000002',
    'RETAIL',
    'Lanka, Varanasi',
    25.2794,
    82.9995,
    3000,
  ],
  [
    'Hotel Ganges View',
    '9812000003',
    'BUSINESS',
    'Dashashwamedh, Varanasi',
    25.3076,
    83.0103,
    50000,
  ],
  [
    'Kashi Caterers',
    '9812000004',
    'WHOLESALE',
    'Sigra, Varanasi',
    25.3142,
    82.9882,
    75000,
  ],
  [
    'Imran Ali',
    '9812000005',
    'RETAIL',
    'Madanpura, Varanasi',
    25.3021,
    83.0045,
    4000,
  ],
  ['Priya Singh', '9812000006', 'RETAIL', 'BHU Campus', 25.2677, 82.9913, 6000],
  [
    'Patna Traders',
    '9812000007',
    'AGENCY',
    'Boring Road, Patna',
    25.6,
    85.13,
    90000,
  ],
  ['Vinod Yadav', '9812000008', 'RETAIL', 'Sarnath', 25.3762, 83.0227, 2000],
] as const;

async function mainShop(db: Db) {
  const owner = await register(
    'owner',
    'Kashi Super Bazaar',
    'Super Bazaar (sab kuch)',
    'Suresh Kashi',
    '9000000001',
  );
  const me = await owner.get('/auth/me');
  const tenantId: string = me.shop.id;
  await owner.patch('/account/shop', {
    address: 'B-12, Lanka Chauraha, Varanasi',
    gstin: '09ABCDE1234F1Z5',
    upiId: 'kashisuper@upi',
    email: email('owner'),
    whatsapp: '9000000001',
    state: 'Uttar Pradesh',
    lat: 25.282,
    lng: 83.0,
    deliveryRadiusKm: 15,
    legal: {
      drugLicence: 'UP-VNS-20-1234',
      fssai: '12724999000123',
      licence: 'VNS-TR-5521',
    },
  });
  for (const [kind, names] of Object.entries({
    CATEGORY: ['Aata & dal', 'Tel & ghee', 'Snacks', 'Dawai', 'Electronics'],
    UNIT: ['pcs', 'kg', 'box', 'litre'],
    EXPENSE: ['Rent', 'Bijli', 'Chai-pani', 'Transport'],
    ROUTE: ['Lanka route', 'Sigra route'],
  }))
    for (const name of names)
      // a new shop already starts with some of these lists
      await owner.post('/r/masters', { kind, name }).catch((e: Error) => {
        if (!/pehle se/.test(e.message)) throw e;
      });

  const branch = await owner.post('/r/branches', {
    name: 'Sigra Branch',
    address: 'Sigra, Varanasi',
    phone: '9000000090',
  });
  const godown = await owner.post('/r/warehouses', {
    name: 'Ramnagar Godown',
    type: 'General Warehouse',
    branchId: branch.id,
    address: 'Ramnagar',
    capacity: 500,
  });
  await owner.post('/r/warehouses', {
    name: 'Cold Store',
    type: 'Cold Storage',
    temperature: 4,
  });

  const p = await addProducts(owner, [
    ...GROCERY,
    [
      'Paracetamol 650',
      'PCM650',
      'Dawai',
      18,
      30,
      12,
      0,
      20,
      {
        tracking: 'BATCH',
        unit: 'strip',
        hsn: '3004',
        attributes: {
          salt: 'Paracetamol',
          manufacturer: 'Micro Labs',
          schedule: 'OTC',
          rxRequired: 'Nahi',
        },
      },
    ],
    [
      'Azithromycin 500',
      'AZ500',
      'Dawai',
      62,
      95,
      12,
      0,
      10,
      {
        tracking: 'BATCH',
        unit: 'strip',
        hsn: '3004',
        attributes: {
          salt: 'Azithromycin',
          manufacturer: 'Cipla',
          schedule: 'H1',
          rxRequired: 'Haan',
        },
      },
    ],
    [
      'Redmi Note Mobile',
      'MOB1',
      'Electronics',
      11500,
      13999,
      18,
      0,
      2,
      {
        tracking: 'SERIAL',
        warrantyMonths: 12,
        hsn: '8517',
        attributes: { brand: 'Xiaomi', model: 'Note 13', specs: '8/128' },
      },
    ],
    [
      'Mixer Grinder',
      'MIX1',
      'Electronics',
      2100,
      2799,
      18,
      12,
      3,
      { warrantyMonths: 24, hsn: '8509', attributes: { brand: 'Bajaj' } },
    ],
    [
      'Gas Chulha Repair',
      'SRV1',
      'Service',
      0,
      250,
      18,
      0,
      0,
      { tracking: 'SERVICE' },
    ],
    ['Water Jar 20L', 'JAR20', 'Beverage', 25, 40, 18, 100, 20],
  ]);
  await owner.post('/inventory/in', {
    productId: p.PCM650.id,
    qty: 100,
    batchNo: 'PC2401',
    expiry: ahead(400),
  });
  await owner.post('/inventory/in', {
    productId: p.PCM650.id,
    qty: 20,
    batchNo: 'PC2312',
    expiry: ahead(20),
  });
  await owner.post('/inventory/in', {
    productId: p.AZ500.id,
    qty: 40,
    batchNo: 'AZ771',
    expiry: ahead(300),
  });
  await owner.post('/inventory/in', {
    productId: p.MOB1.id,
    qty: 4,
    serials: [
      '356001000000011',
      '356001000000029',
      '356001000000037',
      '356001000000045',
    ],
  });

  const customers: any[] = [];
  for (const [name, phone, kind, address, lat, lng, creditLimit] of CUSTOMERS)
    customers.push(
      await owner.post('/r/customers', {
        name,
        phone,
        kind,
        address,
        lat,
        lng,
        creditLimit,
        email: `${name.split(' ')[0].toLowerCase()}${DEMO_DOMAIN}`,
        state: address.includes('Patna') ? 'Bihar' : 'Uttar Pradesh',
        gstin: kind === 'RETAIL' ? null : '09AAACK1234L1Z2',
        route: address.includes('Sigra') ? 'Sigra route' : 'Lanka route',
      }),
    );
  const suppliers: any[] = [];
  for (const [name, phone] of [
    ['Banaras Wholesale', '9813000001'],
    ['Purvanchal Pharma', '9813000002'],
    ['Digital Distributors', '9813000003'],
  ])
    suppliers.push(
      await owner.post('/r/suppliers', {
        name,
        phone,
        address: 'Visheshwarganj',
        gstin: '09AAACB5678M1Z9',
        openingBalance: 2500,
      }),
    );

  const agents = [
    await owner.post('/r/agents', {
      name: 'Gopal Agent',
      phone: '9814000001',
      area: 'Sigra',
      commissionPct: 3,
    }),
    await owner.post('/r/agents', {
      name: 'Meena Agent',
      phone: '9814000002',
      area: 'Lanka',
      commissionPct: 2,
    }),
  ];

  const staff: Record<string, any> = {};
  const roles: [string, string, string, number, object?][] = [
    ['manager', 'Anil Manager', 'MANAGER', 22000],
    ['cashier', 'Ravi Cashier', 'CASHIER', 14000],
    ['accountant', 'Neha Accountant', 'ACCOUNTANT', 18000],
    ['godam', 'Mohan Godam', 'GODAM', 13000],
    ['salesman', 'Kiran Salesman', 'SALESMAN', 12000],
    ['technician', 'Salim Technician', 'TECHNICIAN', 16000],
    ['reception', 'Pooja Reception', 'RECEPTION', 11000],
    ['driver', 'Raju Driver', 'DRIVER', 12000],
    ['deliveryboy', 'Sonu Delivery Boy', 'DELIVERY_BOY', 10000],
    [
      'customer',
      'Hotel Ganges View',
      'CUSTOMER',
      0,
      { partyId: customers[2].id },
    ],
    [
      'supplier',
      'Banaras Wholesale',
      'SUPPLIER',
      0,
      { partyId: suppliers[0].id },
    ],
    ['agent', 'Gopal Agent', 'AGENT', 0, { agentId: agents[0].id }],
  ];
  let phone = 9000000010;
  for (const [who, name, role, salary, extra] of roles)
    staff[who] = await owner.post('/staff', {
      name,
      role,
      salary,
      email: email(who),
      phone: String(phone++),
      password: DEMO_PASSWORD,
      ...extra,
    });

  // purchases: one received, one still on the way
  const po = await owner.post('/inventory/purchases', {
    supplierId: suppliers[0].id,
    lines: [
      { productId: p.ATTA5.id, qty: 50, cost: 215 },
      { productId: p.RICE1.id, qty: 40, cost: 88 },
    ],
  });
  await owner.post(`/inventory/purchases/${po.id}/receive`, {
    lines: [
      { productId: p.ATTA5.id, received: 50 },
      { productId: p.RICE1.id, received: 40, damaged: 2 },
    ],
  });
  await owner.post('/inventory/purchases', {
    supplierId: suppliers[0].id,
    expectedAt: ahead(3),
    lines: [
      { productId: p.MAG1.id, qty: 96, cost: 47 },
      { productId: p.SALT1.id, qty: 100, cost: 19 },
    ],
  });
  const main = (await owner.get('/r/warehouses?limit=50')).items.find(
    (w: any) => w.isDefault,
  );
  await owner.post('/inventory/transfers', {
    fromId: main.id,
    toId: godown.id,
    lines: [{ productId: p.OIL1.id, qty: 10 }],
  });
  await owner.post('/inventory/damage', {
    productId: p.PG1.id,
    qty: 5,
    reason: 'DAMAGE',
  });
  await owner.post('/r/schemes', {
    name: 'Parle 10 par 1 free',
    productId: p.PG1.id,
    buyQty: 10,
    freeQty: 1,
  });

  // sales across the last two weeks
  const counter = client(await login('cashier'));
  const sales: any[] = [];
  const sell = async (who: Client, days: number, body: object) => {
    const s = await who.post('/sales', body);
    sales.push(s);
    const when = ago(days);
    if (days) {
      await db.sale.update({ where: { id: s.id }, data: { createdAt: when } });
      await db.payment.updateMany({
        where: { saleId: s.id },
        data: { createdAt: when },
      });
    }
    return s;
  };
  const basket = [
    'ATTA5',
    'RICE1',
    'DAL1',
    'OIL1',
    'GHEE5',
    'PG1',
    'SURF1',
    'SOAP1',
  ];
  for (let i = 0; i < 18; i++)
    await sell(i % 3 ? counter : owner, 13 - (i % 14), {
      partyId: i % 2 ? customers[i % customers.length].id : null,
      method: ['CASH', 'UPI', 'CASH', 'CARD'][i % 4],
      discount: i % 5 ? 0 : 5,
      lines: [
        { productId: p[basket[i % 8]].id, qty: 1 + (i % 3) },
        { productId: p[basket[(i + 3) % 8]].id, qty: 2 },
      ],
    });
  await sell(owner, 0, {
    partyId: customers[2].id,
    method: 'CREDIT',
    dueDate: ahead(10),
    agentId: agents[0].id,
    servedById: staff.salesman.id,
    lines: [
      { productId: p.ATTA5.id, qty: 10 },
      { productId: p.RICE1.id, qty: 15 },
    ],
  });
  await sell(owner, 0, {
    partyId: customers[3].id,
    paid: 1000,
    agentId: agents[0].id,
    lines: [{ productId: p.OIL1.id, qty: 12 }],
  });
  await sell(owner, 2, {
    partyId: customers[6].id,
    method: 'CREDIT',
    agentId: agents[1].id,
    lines: [{ productId: p.GHEE5.id, qty: 6 }],
  });
  await sell(owner, 0, {
    partyId: customers[0].id,
    emi: { months: 6, downPayment: 4000, interestRate: 10 },
    lines: [{ productId: p.MOB1.id, qty: 1, serial: '356001000000011' }],
  });
  await sell(counter, 0, {
    partyId: customers[1].id,
    rx: { patient: 'Sunita Devi', doctor: 'Dr. R. Mishra' },
    lines: [
      { productId: p.AZ500.id, qty: 2 },
      { productId: p.PCM650.id, qty: 3 },
    ],
  });
  await sell(owner, 0, {
    channel: 'TABLE',
    tableNo: '4',
    lines: [
      { name: 'Chai', qty: 2, price: 15 },
      { name: 'Samosa', qty: 4, price: 12 },
    ],
  });
  const back = await sell(counter, 1, {
    partyId: customers[4].id,
    lines: [{ productId: p.SOAP1.id, qty: 4 }],
  });
  await owner.post(`/sales/${back.id}/return`, {
    lines: [{ lineId: back.lines[0].id, qty: 1 }],
    refundMode: 'CASH',
    reason: 'Packet khula tha',
  });
  // cancelled today: a bill from an earlier month can only be returned, not cancelled
  const wrong = await sell(counter, 0, {
    lines: [{ productId: p.SURF1.id, qty: 1 }],
  });
  await owner.post(`/sales/${wrong.id}/cancel`, { reason: 'Galat bill bana' });
  await owner.post('/money/payments', {
    partyId: customers[2].id,
    amount: 1500,
    method: 'UPI',
    reference: 'UPI-77812',
  });

  // deliveries at every stage
  const address = (i: number) => ({
    partyId: customers[i].id,
    address: CUSTOMERS[i][3],
    lat: CUSTOMERS[i][4],
    lng: CUSTOMERS[i][5],
  });
  await sell(owner, 0, {
    partyId: customers[5].id,
    method: 'CREDIT',
    delivery: {
      address: CUSTOMERS[5][3],
      lat: CUSTOMERS[5][4],
      lng: CUSTOMERS[5][5],
    },
    lines: [
      { productId: p.DAL1.id, qty: 4 },
      { productId: p.GHEE5.id, qty: 1 },
    ],
  });
  await owner.post('/delivery', {
    ...address(1),
    driverId: staff.driver.id,
    cash: 450,
  });
  const moving = await owner.post('/delivery', {
    ...address(0),
    driverId: staff.driver.id,
    cash: 200,
  });
  const done = await owner.post('/delivery', {
    ...address(2),
    driverId: staff.driver.id,
    cash: 350,
  });
  const driver = client(await login('driver'));
  await driver.post(`/delivery/${moving.id}/status`, { status: 'ON_WAY' });
  await driver.post('/delivery/ping', { lat: 25.285, lng: 83.003 });
  const otp = (await owner.get('/delivery')).find((d: any) => d.id === done.id);
  await driver.post(`/delivery/${done.id}/status`, {
    status: 'DELIVERED',
    otp: otp.otp,
    cash: 350,
  });
  await call(null, 'POST', `/public/track/${done.trackToken}/review`, {
    rating: 5,
    comment: 'Time par aaya',
  });
  await owner.post('/r/vehicles', {
    number: 'UP65 AB 1234',
    name: 'Tata Ace',
    driverId: staff.driver.id,
    insuranceUntil: ahead(90),
    serviceAt: ahead(20),
  });
  await owner.post('/r/vehicles', {
    number: 'UP65 CD 9876',
    name: 'Activa',
    status: 'REPAIR',
  });
  await driver.post('/delivery/vehicle-expense', {
    work: 'Petrol',
    amount: 600,
    km: 24510,
  });

  // repairs
  const tech = staff.technician.id;
  const job = (
    customerName: string,
    item: string,
    problem: string,
    estimate: number,
    days: number,
  ) =>
    owner.post('/jobs', {
      customerName,
      item,
      problem,
      estimate,
      technicianId: tech,
      phone: '9815000001',
      promisedAt: ahead(days),
    });
  await job('Ramesh Gupta', 'Mixer', 'Motor se awaaz', 400, 2);
  const j2 = await job('Sunita Devi', 'Mobile', 'Screen tooti', 2500, 1);
  await owner.post(`/jobs/${j2.id}/status`, {
    status: 'IN_PROGRESS',
    labourCharge: 300,
    approved: true,
  });
  await owner.post(`/jobs/${j2.id}/parts`, {
    productId: p.PG1.id,
    qty: 1,
    price: 50,
  });
  const j3 = await job('Imran Ali', 'Cooler', 'Pump kharab', 700, -1);
  await owner.post(`/jobs/${j3.id}/status`, { status: 'AWAITING_PARTS' });
  const j4 = await job('Priya Singh', 'Induction', 'Chalu nahi hota', 500, 0);
  await owner.post(`/jobs/${j4.id}/status`, {
    status: 'READY',
    labourCharge: 500,
  });
  const j5 = await job('Vinod Yadav', 'Iron', 'Garam nahi', 200, 0);
  await owner.post(`/jobs/${j5.id}/status`, {
    status: 'READY',
    labourCharge: 200,
  });
  await owner.post(`/jobs/${j5.id}/deliver`, {
    paid: 200,
    method: 'CASH',
    warrantyMonths: 3,
  });

  // the other everyday records
  for (const [name, status, value, message] of [
    ['Ajay', 'NEW', 15000, 'Shaadi ka saman'],
    ['Farah', 'TALKED', 8000, 'Mobile chahiye'],
    ['Deepak', 'WON', 22000, 'Thok aata'],
  ] as const)
    await owner.post('/r/inquiries', {
      name,
      phone: '9816000001',
      status,
      value,
      message,
      followUpAt: ahead(2),
    });
  await owner.post('/r/appointments', {
    name: 'Ramesh Gupta',
    phone: '9812000001',
    at: `${ahead(1)}T11:00:00+05:30`,
    staffId: tech,
    service: 'AC service',
  });
  await owner.post('/r/appointments', {
    name: 'Priya Singh',
    at: `${ahead(3)}T16:00:00+05:30`,
    service: 'Demo',
  });
  for (const [label, category, amount, days] of [
    ['Dukaan kiraya', 'Rent', 12000, 5],
    ['Bijli bill', 'Bijli', 3400, 3],
    ['Chai', 'Chai-pani', 180, 0],
    ['Tempo bhada', 'Transport', 900, 1],
  ] as const)
    await owner.post('/r/expenses', {
      label,
      category,
      amount,
      spentAt: ymd(ago(days)),
    });
  await owner.post('/r/rentals', {
    item: 'Kadhai set',
    partyId: customers[3].id,
    rate: 150,
    deposit: 1000,
    dueDate: ahead(4),
  });
  await owner.post('/r/assets', {
    name: 'Deep freezer',
    partyId: customers[2].id,
    serial: 'DF-991',
    warrantyUntil: ahead(200),
    amcUntil: ahead(100),
    amcAmount: 2400,
    nextServiceAt: ahead(2),
  });
  await owner.post('/r/empties', {
    partyId: customers[2].id,
    item: 'Water jar',
    given: 20,
    received: 14,
  });
  await owner.post('/r/tickets', {
    subject: 'Printer se bill kaise',
    message: 'Thermal printer jodna hai',
    priority: 'NORMAL',
  });

  // agent commission partly paid
  await owner.post(`/agents/${agents[0].id}/pay`, { amount: 50 });

  // attendance, holidays, leave, salary and reviews
  const marks = [
    'manager',
    'cashier',
    'accountant',
    'godam',
    'salesman',
    'technician',
    'reception',
    'driver',
  ].flatMap((who, i) =>
    Array.from({ length: 12 }, (_, d) => ({
      tenantId,
      userId: staff[who].id,
      date: ymd(ago(d + 1)),
      status:
        (d + i) % 9 === 0 ? 'ABSENT' : (d + i) % 7 === 0 ? 'HALF' : 'PRESENT',
      checkIn: new Date(`${ymd(ago(d + 1))}T09:30:00+05:30`),
      checkOut: new Date(`${ymd(ago(d + 1))}T19:00:00+05:30`),
    })),
  );
  await db.attendance.createMany({ data: marks, skipDuplicates: true });
  await owner.post('/r/holidays', {
    date: ahead(12),
    name: 'Dukaan ki saptahik chhutti',
  });
  await owner.post('/r/holidays', {
    date: '2027-01-26',
    name: 'Gantantra Diwas',
  });
  await counter.post('/team/checkin', { lat: 25.282, lng: 83.0 });
  await counter.post('/team/leave', {
    fromDate: ahead(6),
    toDate: ahead(7),
    type: 'PAID',
    reason: 'Ghar mein shaadi',
  });
  const sick = await driver.post('/team/leave', {
    fromDate: ahead(15),
    toDate: ahead(15),
    type: 'SICK',
    reason: 'Doctor ke paas',
  });
  await owner.post(`/team/leaves/${sick.id}/decide`, { status: 'APPROVED' });
  const month = ymd(new Date()).slice(0, 7);
  await owner.post('/staff/salary/advance', {
    userId: staff.cashier.id,
    month,
    amount: 2000,
  });
  await owner.post('/staff/salary/pay', {
    userId: staff.reception.id,
    month,
    amount: 11000,
    method: 'BANK',
  });
  for (const [who, rating, comment] of [
    ['cashier', 5, 'Hisaab ekdam saaf'],
    ['salesman', 4, 'Customer se achha vyavhaar'],
    ['technician', 4, 'Kaam time par'],
  ] as const)
    await owner.post('/team/reviews', {
      userId: staff[who].id,
      rating,
      comment,
    });

  // portal users
  const hotel = client(await login('customer'));
  await hotel.post('/requests/mine', {
    message: 'Ek chawal ka packet phata nikla',
  });
  await hotel.post('/portal/order', {
    address: CUSTOMERS[2][3],
    lines: [{ productId: p.ATTA5.id, qty: 5 }],
  });
  const vendor = client(await login('supplier'));
  await vendor.post('/requests/mine', {
    message: 'Pichhle mahine ka 2500 baki hai',
  });
  await owner.post('/account/plan', {
    plan: 'Gold',
    addons: ['gps', 'wa'],
    reference: 'UTR-DEMO-5521',
  });
  console.log('Kashi Super Bazaar ready');
}

async function otherShops() {
  const medical = await register(
    'medical',
    'Vishwanath Medical',
    'Medical Store',
    'Dr. Alok',
    '9000000002',
  );
  const med = await addProducts(medical, [
    [
      'Crocin Advance',
      'CRO',
      'Dawai',
      20,
      32,
      12,
      0,
      15,
      {
        tracking: 'BATCH',
        unit: 'strip',
        attributes: { salt: 'Paracetamol', rxRequired: 'Nahi' },
      },
    ],
    [
      'Alprax 0.5',
      'ALP',
      'Dawai',
      25,
      44,
      12,
      0,
      5,
      {
        tracking: 'BATCH',
        unit: 'strip',
        attributes: { salt: 'Alprazolam', schedule: 'H1', rxRequired: 'Haan' },
      },
    ],
    ['BP Machine', 'BPM', 'Equipment', 900, 1350, 18, 8, 2],
  ]);
  await medical.post('/inventory/in', {
    productId: med.CRO.id,
    qty: 200,
    batchNo: 'CR01',
    expiry: ahead(500),
  });
  await medical.post('/inventory/in', {
    productId: med.ALP.id,
    qty: 30,
    batchNo: 'AL09',
    expiry: ahead(25),
  });
  await medical.post('/sales', { lines: [{ productId: med.CRO.id, qty: 3 }] });

  const mobile = await register(
    'mobile',
    'Ganga Mobile Point',
    'Mobile Shop',
    'Faisal',
    '9000000003',
  );
  const mob = await addProducts(mobile, [
    [
      'Samsung M-series',
      'SAM',
      'Mobile',
      12500,
      14999,
      18,
      0,
      1,
      {
        tracking: 'SERIAL',
        warrantyMonths: 12,
        attributes: { brand: 'Samsung' },
      },
    ],
    ['Type-C Charger', 'CHG', 'Accessories', 180, 350, 18, 40, 10],
    ['Tempered Glass', 'TMP', 'Accessories', 20, 120, 18, 3, 25],
  ]);
  await mobile.post('/inventory/in', {
    productId: mob.SAM.id,
    qty: 2,
    serials: ['357700000000018', '357700000000026'],
  });
  await mobile.post('/sales', { lines: [{ productId: mob.CHG.id, qty: 2 }] });
  await mobile.post('/jobs', {
    customerName: 'Sonu',
    item: 'Phone',
    problem: 'Charging port',
    estimate: 350,
  });

  const godown = await register(
    'godown',
    'Purvanchal Cold Storage',
    'Cold Storage',
    'Rakesh',
    '9000000004',
  );
  const g = await addProducts(godown, [
    ['Aloo bori 50kg', 'ALOO', 'Sabzi', 700, 850, 0, 400, 50, { unit: 'bori' }],
    [
      'Pyaz bori 50kg',
      'PYAZ',
      'Sabzi',
      900,
      1100,
      0,
      250,
      40,
      { unit: 'bori' },
    ],
  ]);
  const party = await godown.post('/r/customers', {
    name: 'Mandi Traders',
    phone: '9817000001',
    kind: 'WHOLESALE',
  });
  await godown.post('/sales', {
    partyId: party.id,
    method: 'CREDIT',
    lines: [{ productId: g.ALOO.id, qty: 40 }],
  });
  console.log('Medical, Mobile aur Cold Storage ready');
}

async function run() {
  // this script calls the app directly; no scheduled jobs or messages while seeding
  process.env.AUTOMATION = 'off';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error'],
  });
  configure(app);
  await app.listen(0, '127.0.0.1');
  base = `${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/api/v1`;
  const db = app.get(Db);
  try {
    if (process.argv.includes('--remove')) return await remove(db);
    await seedPlatform(db);
    if (await db.user.findUnique({ where: { email: email('owner') } })) {
      console.log(
        'Demo data pehle se hai. Dobara banane ke liye pehle: npm run seed:demo -- --remove',
      );
      return;
    }
    const passwordHash = await passwords.hash(DEMO_PASSWORD);
    for (const [who, name, role] of [
      ['superadmin', 'Demo Super Admin', 'SUPERADMIN'],
      ['support', 'Demo Support', 'SUPPORT'],
    ])
      await db.user.upsert({
        where: { email: email(who) },
        create: { email: email(who), name, role, passwordHash },
        update: {},
      });
    await mainShop(db);
    await otherShops();
    for (const [name, business, status] of [
      ['Santosh', 'Hardware dukaan', 'NEW'],
      ['Kavita', 'Boutique', 'CALLED'],
      ['Manoj', 'FMCG agency', 'DEMO'],
    ])
      await db.lead.create({
        data: {
          name,
          business,
          status,
          phone: '9818000001',
          message: 'Demo chahiye',
          notes: 'demo',
        },
      });
    console.log(
      `\nDemo ready. Har login ka password: ${DEMO_PASSWORD}\nLogin: owner${DEMO_DOMAIN} (baaki login page par)`,
    );
  } finally {
    await app.close();
  }
}

void run().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
