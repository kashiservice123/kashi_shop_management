import { z } from 'zod';
import { MASTER_KINDS } from '../common/masters';
import { zs } from '../common/util';

export type Resource = {
  model: string;
  perm: string[];
  schema: z.ZodObject<any>;
  search: string[];
  filters?: string[];
  refs?: Record<string, string>; // field -> tenant model ('user' for staff)
  soft?: boolean;
  include?: object;
  sort?: string;
  limit?: 'branches' | 'warehouses';
  fixed?: Record<string, unknown>; // forced values and list filter
  noDelete?: boolean;
  noCreate?: boolean;
  bulk?: string[]; // fields that may be set on many records at once
  sums?: string[]; // money / quantity totals shown above the list
  remember?: Record<string, string>; // field (or attributes.x) -> master list it is added to
};

const o = z.object;
const { text, opt, money, date, id } = zs;
const ref = id.nullish();
const num = z.coerce.number().min(0);
const lat = z.coerce.number().min(-90).max(90).nullish();
const lng = z.coerce.number().min(-180).max(180).nullish();
const when = date.nullish();
const flag = z.preprocess(
  (v) => (v === 'false' ? false : v === 'true' ? true : v),
  z.boolean(),
);

const party = o({
  kind: z.enum(['RETAIL', 'WHOLESALE', 'AGENCY', 'BUSINESS']).optional(),
  name: text,
  phone: opt,
  // empty is fine; anything typed has to be a real-looking email
  email: z
    .union([z.literal(''), z.string().trim().toLowerCase().email().max(200)])
    .nullish()
    .transform((v) => v || null),
  address: opt,
  gstin: opt,
  route: opt,
  state: opt,
  lat,
  lng,
  creditLimit: money.optional(),
  openingBalance: z.coerce.number().optional(),
  notes: opt,
});

export const RESOURCES: Record<string, Resource> = {
  branches: {
    model: 'branch',
    perm: ['settings', 'warehouses'],
    soft: true,
    limit: 'branches',
    search: ['name', 'address'],
    schema: o({
      name: text,
      address: opt,
      phone: opt,
      lat,
      lng,
      isMain: flag.optional(),
      // each branch can number its own bills, e.g. SHP1-1001
      billPrefix: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9]{1,8}$/, 'sirf A-Z aur 0-9, 8 akshar tak')
        .nullish(),
    }),
  },
  warehouses: {
    bulk: ['type'],
    model: 'warehouse',
    perm: ['warehouses'],
    soft: true,
    limit: 'warehouses',
    search: ['name', 'type', 'address'],
    filters: ['type', 'branchId'],
    refs: { branchId: 'branch' },
    include: { branch: { select: { name: true } } },
    schema: o({
      name: text,
      type: text,
      branchId: ref,
      address: opt,
      lat,
      lng,
      temperature: z.coerce.number().nullish(),
      capacity: num.int().nullish(),
      isDefault: flag.optional(),
    }),
  },
  agents: {
    model: 'agent',
    perm: ['agents'],
    soft: true,
    search: ['name', 'phone', 'area'],
    filters: ['area'],
    bulk: ['area', 'commissionPct', 'active'],
    schema: o({
      name: text,
      phone: opt,
      area: opt,
      commissionPct: num.max(100).optional(),
      active: flag.optional(),
    }),
  },
  holidays: {
    model: 'holiday',
    perm: ['attendance', 'leaves'],
    soft: true,
    search: ['name', 'date'],
    sort: 'date',
    schema: o({
      date: z.string().regex(/^\d{4}-\d\d-\d\d$/),
      name: text,
    }),
  },
  products: {
    remember: {
      category: 'CATEGORY',
      unit: 'UNIT',
      'attributes.brand': 'BRAND',
    },
    bulk: ['category', 'condition', 'unit', 'taxRate', 'reorderAt', 'rack'],
    model: 'product',
    perm: ['products'],
    soft: true,
    search: ['name', 'sku', 'barcode', 'category', 'rack'],
    filters: ['category', 'tracking', 'condition'],
    include: {
      stocks: {
        select: {
          quantity: true,
          warehouseId: true,
          batchNo: true,
          expiry: true,
        },
      },
    },
    schema: o({
      name: text,
      sku: text,
      barcode: opt,
      category: text.optional(),
      unit: text.optional(),
      tracking: z
        .enum([
          'QUANTITY',
          'BATCH',
          'SERIAL',
          'VARIANT',
          'WEIGHT',
          'MEASURE',
          'SERVICE',
        ])
        .optional(),
      condition: z.enum(['NEW', 'USED', 'REFURBISHED']).optional(),
      hsn: opt,
      costPrice: money.optional(),
      sellingPrice: money.optional(),
      wholesalePrice: money.optional(),
      mrp: money.optional(),
      taxRate: num.max(100).optional(),
      reorderAt: money.optional(),
      warrantyMonths: num.int().max(600).optional(),
      guaranteeMonths: num.int().max(600).optional(),
      rack: opt,
      size: opt,
      color: opt,
      purity: opt,
      // fields that only some trades have (salt, schedule, brand, fabric...)
      attributes: z
        .record(z.string().max(40), z.string().max(300))
        .refine((v) => Object.keys(v).length <= 30, 'bahut zyada fields')
        .optional(),
      makingPercent: num.max(100).nullish(),
      notes: opt,
      // nobody but the owner sells below this
      minPrice: money.optional(),
      weightKg: num.max(100000).nullish(),
      // e.g. 1 case = 24 pcs; purchase and stock screens convert by themselves
      packSize: num.max(100000).nullish(),
      packUnit: z.string().trim().max(20).nullish(),
    }),
  },
  customers: {
    remember: { route: 'ROUTE' },
    bulk: ['kind', 'route', 'creditLimit'],
    sums: ['creditLimit', 'openingBalance'],
    model: 'party',
    perm: ['customers', 'pos'],
    soft: true,
    search: ['name', 'phone', 'address', 'gstin', 'route'],
    filters: ['kind', 'route'],
    fixed: { type: 'CUSTOMER' },
    schema: party,
  },
  suppliers: {
    bulk: ['kind'],
    sums: ['openingBalance'],
    model: 'party',
    perm: ['suppliers', 'purchase'],
    soft: true,
    search: ['name', 'phone', 'address', 'gstin'],
    filters: ['kind'],
    fixed: { type: 'SUPPLIER' },
    schema: party,
  },
  inquiries: {
    bulk: ['status', 'assigneeId'],
    sums: ['value'],
    model: 'inquiry',
    perm: ['inquiry'],
    soft: true,
    search: ['name', 'phone', 'message'],
    filters: ['status'],
    refs: { assigneeId: 'user' },
    schema: o({
      name: text,
      phone: opt,
      message: opt,
      status: z.enum(['NEW', 'TALKED', 'QUOTED', 'WON', 'LOST']).optional(),
      followUpAt: when,
      assigneeId: ref,
      value: money.optional(),
    }),
  },
  appointments: {
    bulk: ['status', 'staffId'],
    model: 'appointment',
    perm: ['appoint'],
    soft: true,
    search: ['name', 'phone', 'service'],
    filters: ['status'],
    sort: 'at',
    refs: { partyId: 'party', staffId: 'user' },
    schema: o({
      name: text,
      phone: opt,
      partyId: ref,
      at: date,
      staffId: ref,
      service: opt,
      status: z.enum(['BOOKED', 'ARRIVED', 'DONE', 'CANCELLED']).optional(),
    }),
  },
  schemes: {
    bulk: ['active'],
    model: 'scheme',
    perm: ['scheme'],
    soft: true,
    search: ['name'],
    refs: { productId: 'product' },
    schema: o({
      name: text,
      productId: id,
      buyQty: zs.qty,
      freeQty: zs.qty,
      active: flag.optional(),
      validTill: when,
    }),
  },
  expenses: {
    remember: { category: 'EXPENSE' },
    bulk: ['category', 'method'],
    sums: ['amount'],
    model: 'expense',
    perm: ['paisa', 'cash'],
    soft: true,
    search: ['label', 'category'],
    filters: ['category', 'method'],
    sort: 'spentAt',
    schema: o({
      label: text,
      category: text.optional(),
      amount: zs.qty,
      method: zs.method,
      spentAt: date.optional(),
    }),
  },
  rentals: {
    bulk: ['status'],
    sums: ['rate', 'deposit'],
    model: 'rental',
    perm: ['rent'],
    soft: true,
    search: ['item'],
    filters: ['status'],
    refs: { partyId: 'party' },
    schema: o({
      item: text,
      partyId: ref,
      rate: money.optional(),
      deposit: money.optional(),
      fromDate: date.optional(),
      dueDate: when,
      returnedAt: when,
      status: z.enum(['OUT', 'RETURNED']).optional(),
    }),
  },
  assets: {
    sums: ['amcAmount'],
    model: 'asset',
    perm: ['assets'],
    soft: true,
    search: ['name', 'serial'],
    refs: { partyId: 'party' },
    schema: o({
      name: text,
      partyId: ref,
      serial: opt,
      warrantyUntil: when,
      amcUntil: when,
      nextServiceAt: when,
      amcAmount: money.optional(),
    }),
  },
  empties: {
    sums: ['given', 'received'],
    model: 'empty',
    perm: ['empties'],
    soft: true,
    search: ['item'],
    refs: { partyId: 'party' },
    schema: o({
      partyId: id,
      item: text,
      given: num.int().optional(),
      received: num.int().optional(),
    }),
  },
  prescriptions: {
    model: 'prescription',
    perm: ['rx'],
    soft: true,
    search: ['patient', 'doctor', 'phone'],
    sort: 'date',
    schema: o({
      patient: text,
      doctor: opt,
      phone: opt,
      notes: opt,
      date: date.optional(),
    }),
  },
  tickets: {
    bulk: ['priority'],
    model: 'ticket',
    perm: ['issues'],
    soft: true,
    search: ['subject', 'message'],
    filters: ['status', 'priority'],
    schema: o({
      subject: text,
      message: z.string().trim().min(1).max(2000),
      priority: z.enum(['LOW', 'NORMAL', 'HIGH']).optional(),
    }),
  },
  logs: {
    model: 'auditLog',
    perm: ['log'],
    search: ['userName', 'action', 'entity', 'summary'],
    filters: ['action', 'entity'],
    noCreate: true,
    noDelete: true,
    schema: o({}),
  },
  vehicles: {
    model: 'vehicle',
    perm: ['vehicles', 'delivery'],
    soft: true,
    search: ['number', 'name'],
    filters: ['status'],
    bulk: ['status'],
    refs: { driverId: 'user' },
    schema: o({
      number: text,
      name: opt,
      driverId: ref,
      status: z.enum(['ACTIVE', 'REPAIR', 'OFF']).optional(),
      insuranceUntil: when,
      serviceAt: when,
      pucUntil: when,
      capacityKg: num.max(100000).nullish(),
    }),
  },
  masters: {
    model: 'master',
    perm: ['masters', 'settings'],
    soft: true,
    search: ['name'],
    filters: ['kind'],
    bulk: ['active'],
    sort: 'name',
    schema: o({
      kind: z.enum(MASTER_KINDS),
      name: text,
      active: flag.optional(),
    }),
  },
};
