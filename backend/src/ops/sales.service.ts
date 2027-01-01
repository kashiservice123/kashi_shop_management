import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { z } from 'zod';
import { audit } from '../common/audit';
import type { Ctx } from '../common/auth';
import { Db, Tx } from '../common/db';
import {
  addMonths,
  distanceKm,
  nextNumber,
  otp,
  owned,
  parse,
  r2,
  r3,
  zs,
} from '../common/util';
import { allocate, balances, saleStatus } from './money.service';
import {
  addStock,
  defaultWarehouse,
  takeStock,
  warnLow,
} from './stock.service';
import { createHash, randomBytes } from 'node:crypto';
import { checkCanTake } from './carrier.util';
import { limitFor, shopSettings } from '../common/settings';
import { DECIDERS, NeedsApproval, useApproval } from './approval.util';

const lineSchema = z.object({
  productId: zs.id.optional(),
  name: z.string().trim().max(200).optional(),
  qty: zs.qty,
  price: zs.money.optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  serial: z.string().trim().max(100).optional(),
});

export const saleSchema = z.object({
  partyId: zs.id.nullish(),
  warehouseId: zs.id.nullish(),
  channel: z
    .enum(['COUNTER', 'ONLINE', 'ROUTE', 'TABLE', 'SERVICE'])
    .default('COUNTER'),
  lines: z.array(lineSchema).min(1).max(200),
  discount: z.coerce.number().min(0).max(100).default(0),
  paid: zs.money.optional(),
  method: zs.method,
  /** one bill paid several ways, e.g. part cash and part UPI */
  payments: z
    .array(
      z.object({
        method: z.enum(['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE']),
        amount: zs.money,
        reference: z.string().trim().max(100).nullish(),
      }),
    )
    .max(5)
    .optional(),
  /** the code the customer got on their phone, when the shop asks for it before udhaar */
  creditOtp: z.string().trim().max(10).optional(),
  /** loyalty points the customer spends on this bill */
  redeemPoints: z.coerce.number().int().min(0).max(1e7).default(0),
  notes: zs.opt,
  tableNo: zs.opt,
  servedById: zs.id.nullish(),
  agentId: zs.id.nullish(),
  rx: z.object({ patient: zs.text, doctor: zs.opt, phone: zs.opt }).optional(),
  dueDate: zs.date.nullish(),
  /** approvals given for a big discount, a lower price or udhaar on this bill */
  approvalIds: z.array(zs.id).max(5).default([]),
  emi: z
    .object({
      months: z.coerce.number().int().min(2).max(60),
      downPayment: zs.money.default(0),
      interestRate: z.coerce.number().min(0).max(60).default(0),
    })
    .optional(),
  delivery: z
    .object({
      address: zs.text,
      lat: z.coerce.number().min(-90).max(90).nullish(),
      lng: z.coerce.number().min(-180).max(180).nullish(),
      driverId: zs.id.nullish(),
      force: z.boolean().optional(),
    })
    .optional(),
});

@Injectable()
export class SalesService {
  constructor(private readonly db: Db) {}

  create(ctx: Ctx, body: unknown) {
    const input = parse(saleSchema, body);
    return this.db.$transaction((tx) => this.createIn(tx, ctx, input));
  }

  async createIn(tx: Tx, ctx: Ctx, input: z.output<typeof saleSchema>) {
    const t = ctx.tenantId;
    const party = input.partyId
      ? await owned(tx, 'party', t, input.partyId)
      : null;
    const needsStock = input.lines.some((l) => l.productId);
    const warehouse = needsStock
      ? await defaultWarehouse(tx, t, input.warehouseId)
      : null;
    const schemes = await tx.scheme.findMany({
      where: {
        tenantId: t,
        active: true,
        deletedAt: null,
        OR: [{ validTill: null }, { validTill: { gte: new Date() } }],
      },
    });
    const canSetPrice = DECIDERS.includes(ctx.role);
    const rules = await shopSettings(tx, t);
    const limit = limitFor(rules, ctx.role);
    // approvals are spent at most once each, whichever check needs them
    const spare = [...input.approvalIds];
    const approved = async (
      type: 'DISCOUNT' | 'CREDIT' | 'PRICE',
      enough: (a: { amount: number; payload: any }) => boolean,
    ) => {
      for (const id of spare) {
        const a = await tx.approval.findFirst({
          where: { id, tenantId: t, type, status: 'APPROVED' },
        });
        if (a && enough({ amount: Number(a.amount), payload: a.payload })) {
          await useApproval(tx, ctx, id, type, () => true);
          spare.splice(spare.indexOf(id), 1);
          return true;
        }
      }
      return false;
    };
    if (
      input.discount > limit.discountPct &&
      !(await approved('DISCOUNT', (a) => a.amount >= input.discount))
    )
      throw new NeedsApproval(
        'DISCOUNT',
        `Aap ${limit.discountPct}% tak discount de sakte hain. ${input.discount}% ke liye approval maangein.`,
        input.discount,
      );
    if (rules.requireShift && !canSetPrice) {
      const shift = await tx.shift.findFirst({
        where: { tenantId: t, userId: ctx.userId, status: 'OPEN' },
      });
      if (!shift)
        throw new BadRequestException(
          'Pehle shift kholein (Galla > Shift kholo), phir bill banayein',
        );
    }
    const openShift = await tx.shift.findFirst({
      where: { tenantId: t, userId: ctx.userId, status: 'OPEN' },
      select: { id: true },
    });
    const served = input.servedById
      ? await owned(tx, 'user', t, input.servedById)
      : null;
    const agent = input.agentId
      ? await owned(tx, 'agent', t, input.agentId)
      : null;

    // a branch with its own series numbers its bills separately (SHP1-1001, SHP2-1001 ...)
    const branch = warehouse?.branchId
      ? await tx.branch.findUnique({
          where: { id: warehouse.branchId },
          select: { billPrefix: true },
        })
      : null;
    const sale = await tx.sale.create({
      data: {
        tenantId: t,
        number: await nextNumber(tx, t, branch?.billPrefix || 'INV'),
        partyId: party?.id,
        userId: ctx.userId,
        servedById: served?.id ?? ctx.userId,
        agentId: agent?.id,
        warehouseId: warehouse?.id,
        channel: input.channel,
        notes: input.notes,
        tableNo: input.tableNo,
        dueDate: input.dueDate,
        shiftId: openShift?.id,
        kitchenStatus: input.channel === 'TABLE' ? 'NEW' : null,
      },
    });

    let subtotal = 0;
    let gross = 0;
    let cost = 0;
    const needRx: string[] = [];
    const lines: any[] = [];
    for (const l of input.lines) {
      const p = l.productId ? await owned(tx, 'product', t, l.productId) : null;
      if (p?.deletedAt)
        throw new BadRequestException(`${p.name} hata diya gaya hai`);
      if (!p && (!l.name || l.price === undefined))
        throw new BadRequestException('Custom item ka naam aur daam likhein');
      if (p?.attributes?.rxRequired === 'Haan') needRx.push(p!.name);
      const wholesale =
        party &&
        ['WHOLESALE', 'AGENCY'].includes(party.kind) &&
        Number(p?.wholesalePrice) > 0;
      const list = p
        ? Number(wholesale ? p.wholesalePrice : p.sellingPrice)
        : l.price!;
      const price = l.price ?? list;
      if (
        p &&
        Number(p.minPrice) > 0 &&
        price < Number(p.minPrice) &&
        ctx.role !== 'OWNER'
      )
        throw new ForbiddenException(
          `${p.name}: kam se kam ₹${Number(p.minPrice)} mein hi bik sakta hai`,
        );
      if (
        p &&
        !canSetPrice &&
        price < list &&
        !(await approved(
          'PRICE',
          (a) => a.payload?.productId === p.id && price >= a.amount,
        ))
      )
        throw new NeedsApproval(
          'PRICE',
          `${p.name}: daam kam karne ke liye approval chahiye`,
          price,
        );
      // a composition dealer may not charge GST on the bill
      const rate =
        rules.gstScheme === 'COMPOSITION'
          ? 0
          : (l.taxRate ?? Number(p?.taxRate ?? 0));
      const scheme = schemes.find((s) => s.productId === p?.id);
      const freeQty = scheme
        ? Math.floor(l.qty / Number(scheme.buyQty)) * Number(scheme.freeQty)
        : 0;
      const net = r2(price * l.qty);
      subtotal = r2(subtotal + net);
      const taxable = r2(net * (1 - input.discount / 100));
      gross = r2(gross + (taxable * rate) / 100);
      const unitCost = Number(p?.costPrice ?? 0);
      cost = r2(cost + unitCost * (l.qty + freeQty));

      let batchNo: string | null = null;
      let warrantyUntil: Date | null = null;
      if (p && p.tracking !== 'SERVICE') {
        const used = await takeStock(
          tx,
          ctx,
          {
            productId: p.id,
            warehouseId: warehouse!.id,
            type: 'SALE',
            refId: sale.id,
          },
          r3(l.qty + freeQty),
          { label: p.name },
        );
        batchNo =
          used
            .map((u) => u.batchNo)
            .filter(Boolean)
            .join(', ') || null;
      }
      if (p?.tracking === 'SERIAL') {
        if (!l.serial || l.qty !== 1)
          throw new BadRequestException(
            `${p.name}: har piece ka serial / IMEI alag line mein dein`,
          );
        const res = await tx.serialUnit.updateMany({
          where: {
            tenantId: t,
            productId: p.id,
            serial: l.serial,
            status: 'IN_STOCK',
          },
          data: {
            status: 'SOLD',
            saleId: sale.id,
            soldAt: new Date(),
            warrantyUntil: p.warrantyMonths
              ? addMonths(new Date(), p.warrantyMonths)
              : null,
          },
        });
        if (!res.count)
          throw new BadRequestException(`Serial ${l.serial} stock mein nahi`);
      }
      if (p?.warrantyMonths || p?.guaranteeMonths)
        warrantyUntil = addMonths(
          new Date(),
          Math.max(p.warrantyMonths, p.guaranteeMonths),
        );
      lines.push({
        tenantId: t,
        saleId: sale.id,
        productId: p?.id,
        name: p?.name ?? l.name,
        unit: p?.unit,
        quantity: l.qty,
        freeQty,
        unitPrice: price,
        taxRate: rate,
        cost: unitCost,
        total: r2(taxable + (taxable * rate) / 100),
        batchNo,
        serial: l.serial,
        warrantyUntil,
      });
    }
    await tx.saleLine.createMany({ data: lines });
    // prescription medicines go out only with the patient recorded
    if (needRx.length && !input.rx)
      throw new BadRequestException(
        `Parcha zaroori hai: ${needRx.join(', ')}. Mareez aur doctor ka naam bharein.`,
      );
    if (input.rx)
      await tx.prescription.create({
        data: {
          tenantId: t,
          patient: input.rx.patient,
          doctor: input.rx.doctor,
          phone: input.rx.phone,
          saleId: sale.id,
          notes: lines.map((l) => `${l.name} x ${l.quantity}`).join(', '),
        },
      });

    let discount = r2((subtotal * input.discount) / 100);
    // loyalty points spent come off the bill like a discount
    let pointsUsed = 0;
    if (input.redeemPoints > 0) {
      if (!party)
        throw new BadRequestException('Points ke liye customer chunein');
      if (input.redeemPoints > party.points)
        throw new BadRequestException(
          `${party.name} ke paas sirf ${party.points} points hain`,
        );
      const worth = rules.loyaltyPointValue;
      const room = Math.max(0, subtotal - discount + gross);
      pointsUsed = Math.min(input.redeemPoints, Math.floor(room / worth));
      discount = r2(discount + pointsUsed * worth);
    }
    const total = Math.max(0, Math.round(subtotal - discount + gross));
    const split = input.payments?.filter((x) => x.amount > 0) ?? [];
    const splitSum = r2(split.reduce((a, x) => a + x.amount, 0));
    if (split.length && splitSum > total)
      throw new BadRequestException(
        `Payment ₹${splitSum} bill ₹${total} se zyada hai`,
      );
    const paidNow = input.emi
      ? input.emi.downPayment
      : split.length
        ? splitSum
        : (input.paid ?? (input.method === 'CREDIT' ? 0 : total));
    const paid =
      input.method === 'CREDIT' && !input.emi && !split.length
        ? 0
        : r2(Math.min(paidNow, total));
    const due = r2(total - paid);
    if (due > 0) {
      if (!party)
        throw new BadRequestException('Udhaar ya EMI ke liye customer chunein');
      const creditLimit = Number(party.creditLimit);
      let over = false;
      if (!input.emi && creditLimit > 0 && !canSetPrice) {
        const now =
          (await balances(tx, t, 'CUSTOMER', [party.id])).get(party.id) ?? 0;
        // the new sale row is still zero, so `now` is the balance before this bill
        over = now + due > creditLimit;
      }
      const allowed = limit.credit && !over;
      if (!allowed && ctx.role === 'CUSTOMER')
        throw new ForbiddenException(
          `Aapki udhaar limit ₹${creditLimit} paar ho rahi hai. Dukaan se baat karein.`,
        );
      // the customer agrees to the udhaar with a code sent to their own phone
      if (rules.creditOtp && ctx.role !== 'CUSTOMER' && !input.emi) {
        if (!party.phone) {
          if (!canSetPrice)
            throw new BadRequestException(
              'Is customer ka mobile nahi hai, OTP nahi ja sakta. Malik / manager hi udhaar de sakte hain.',
            );
        } else await checkCreditOtp(tx, t, party.id, due, input.creditOtp);
      }
      if (!allowed && !(await approved('CREDIT', (a) => a.amount >= due)))
        throw new NeedsApproval(
          'CREDIT',
          over
            ? `Udhaar limit ₹${creditLimit} paar ho jayegi. ₹${due} udhaar ke liye approval maangein.`
            : `Aap udhaar nahi de sakte. ₹${due} udhaar ke liye approval maangein.`,
          due,
        );
    }
    await tx.sale.update({
      where: { id: sale.id },
      data: {
        subtotal,
        discount,
        tax: gross,
        total,
        cost,
        paid,
        // on goods value after discount, before tax
        commission: agent
          ? r2(((subtotal - discount) * Number(agent.commissionPct)) / 100)
          : 0,
        status: saleStatus(total, 0, paid),
      },
    });
    if (split.length) {
      for (const x of split)
        await tx.payment.create({
          data: {
            tenantId: t,
            partyId: party?.id,
            saleId: sale.id,
            amount: x.amount,
            method: x.method,
            reference: x.reference ?? null,
            userId: ctx.userId,
          },
        });
    } else if (paid > 0) {
      const method = input.method === 'CREDIT' ? 'CASH' : input.method;
      await tx.payment.create({
        data: {
          tenantId: t,
          partyId: party?.id,
          saleId: sale.id,
          amount: paid,
          method,
          userId: ctx.userId,
        },
      });
    }
    // loyalty: points spent leave the customer, points earned on this bill arrive
    const pointsEarned =
      party && rules.loyaltyEarnPer > 0 && ctx.role !== 'CUSTOMER'
        ? Math.floor(total / rules.loyaltyEarnPer)
        : 0;
    if (party && (pointsUsed || pointsEarned)) {
      await tx.party.update({
        where: { id: party.id },
        data: { points: { increment: pointsEarned - pointsUsed } },
      });
      await tx.sale.update({
        where: { id: sale.id },
        data: { pointsUsed, pointsEarned },
      });
    }

    if (input.emi && due > 0) {
      const { months, interestRate } = input.emi;
      const totalPayable = r2(due * (1 + (interestRate / 100) * (months / 12)));
      const monthly = r2(totalPayable / months);
      await tx.emiPlan.create({
        data: {
          tenantId: t,
          saleId: sale.id,
          partyId: party!.id,
          principal: due,
          downPayment: paid,
          interestRate,
          months,
          monthly,
          totalPayable,
          installments: {
            create: Array.from({ length: months }, (_, i) => ({
              tenantId: t,
              no: i + 1,
              dueDate: addMonths(new Date(), i + 1),
              amount:
                i === months - 1
                  ? r2(totalPayable - monthly * (months - 1))
                  : monthly,
            })),
          },
        },
      });
    }

    if (input.delivery)
      await this.createDelivery(tx, ctx, {
        saleId: sale.id,
        partyId: party?.id,
        cash: input.emi ? 0 : due,
        ...input.delivery,
      });

    await warnLow(tx, t, lines.map((l) => l.productId).filter(Boolean));
    await audit(tx, ctx, 'SALE', 'sale', sale.id, `${sale.number} ₹${total}`);
    return tx.sale.findUniqueOrThrow({
      where: { id: sale.id },
      include: { lines: true, party: true },
    });
  }

  async createDelivery(
    tx: Tx,
    ctx: Ctx,
    d: {
      saleId?: string;
      partyId?: string;
      cash: number;
      address: string;
      lat?: number | null;
      lng?: number | null;
      driverId?: string | null;
      force?: boolean;
    },
  ) {
    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: ctx.tenantId },
    });
    if (d.driverId) await checkCanTake(tx, ctx.tenantId, d.driverId);
    if (
      !d.force &&
      tenant.lat != null &&
      tenant.lng != null &&
      d.lat != null &&
      d.lng != null
    ) {
      const km = distanceKm(tenant.lat, tenant.lng, d.lat, d.lng);
      if (km > tenant.deliveryRadiusKm)
        throw new BadRequestException(
          `Ye pata ${km} km door hai, delivery radius ${tenant.deliveryRadiusKm} km hai`,
        );
    }
    // load weight for trip planning, from the products' own weight
    let weightKg: number | null = null;
    if (d.saleId) {
      const lines = await tx.saleLine.findMany({
        where: { saleId: d.saleId, productId: { not: null } },
        select: { productId: true, quantity: true, freeQty: true },
      });
      const kg = await tx.product.findMany({
        where: { id: { in: lines.map((l) => l.productId!) } },
        select: { id: true, weightKg: true },
      });
      const total = lines.reduce(
        (w, l) =>
          w +
          (kg.find((p) => p.id === l.productId)?.weightKg ?? 0) *
            (Number(l.quantity) + Number(l.freeQty)),
        0,
      );
      weightKg = total > 0 ? r2(total) : null;
    }
    return tx.delivery.create({
      data: {
        tenantId: ctx.tenantId,
        weightKg,
        number: await nextNumber(tx, ctx.tenantId, 'DLV'),
        saleId: d.saleId,
        partyId: d.partyId,
        driverId: d.driverId,
        address: d.address,
        lat: d.lat,
        lng: d.lng,
        cashToCollect: d.cash,
        otp: otp(),
        trackToken: randomBytes(18).toString('base64url'),
        status: d.driverId ? 'ASSIGNED' : 'CREATED',
        history: [
          { status: 'CREATED', at: new Date().toISOString(), by: ctx.name },
        ],
      },
    });
  }

  cancel(ctx: Ctx, id: string, reason?: string) {
    return this.db.$transaction(async (tx) => {
      const sale = await owned(tx, 'sale', ctx.tenantId, id);
      const ist = (d: Date) =>
        new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);
      // a bill in a month whose GST may already be filed is undone with a return (credit note)
      if (ist(sale.createdAt).slice(0, 7) !== ist(new Date()).slice(0, 7))
        throw new BadRequestException(
          'Pichhle mahine ka bill cancel nahi hota. Return karke credit note banayein.',
        );
      if (ctx.role !== 'OWNER') {
        const closed = await tx.cashClose.findUnique({
          where: {
            tenantId_date: {
              tenantId: ctx.tenantId,
              date: ist(sale.createdAt),
            },
          },
        });
        if (closed)
          throw new ForbiddenException(
            'Is din ka galla band ho chuka. Ye bill sirf malik cancel kar sakta hai.',
          );
      }
      const claim = await tx.sale.updateMany({
        where: { id, status: { not: 'CANCELLED' } },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancelReason: reason,
        },
      });
      if (!claim.count)
        throw new BadRequestException('Bill pehle hi cancel hai');
      const lines = await tx.saleLine.findMany({ where: { saleId: id } });
      for (const l of lines)
        await this.restock(
          tx,
          ctx,
          sale,
          l,
          r3(Number(l.quantity) - Number(l.returnedQty) + Number(l.freeQty)),
          'CANCEL',
        );
      // whatever the customer paid on this bill, minus refunds already given, goes back
      const pays = await tx.payment.findMany({
        where: { tenantId: ctx.tenantId, saleId: id },
      });
      // refunded the same way it came in (cash back from the drawer only for the cash part)
      const byMethod = new Map<string, number>();
      for (const p of pays)
        byMethod.set(
          p.method,
          r2(
            (byMethod.get(p.method) ?? 0) +
              (p.direction === 'IN' ? 1 : -1) * Number(p.amount),
          ),
        );
      let net = 0;
      for (const [method, amount] of byMethod) {
        if (amount <= 0) continue;
        net = r2(net + amount);
        await tx.payment.create({
          data: {
            tenantId: ctx.tenantId,
            partyId: sale.partyId,
            saleId: id,
            direction: 'OUT',
            amount,
            method,
            note: 'Bill cancel',
            userId: ctx.userId,
          },
        });
      }
      if (sale.partyId && (sale.pointsUsed || sale.pointsEarned)) {
        const party = await tx.party.findUniqueOrThrow({
          where: { id: sale.partyId },
        });
        await tx.party.update({
          where: { id: sale.partyId },
          data: {
            points: Math.max(
              0,
              party.points + sale.pointsUsed - sale.pointsEarned,
            ),
          },
        });
      }
      // khata money that had been set against this bill now settles the customer's other bills
      const freed = r2(Number(sale.paid) - net);
      if (freed > 0 && sale.partyId)
        await allocate(tx, ctx.tenantId, sale.partyId, freed);
      await tx.emiPlan.updateMany({
        where: { tenantId: ctx.tenantId, saleId: id },
        data: { status: 'CANCELLED' },
      });
      await tx.delivery.updateMany({
        where: {
          tenantId: ctx.tenantId,
          saleId: id,
          status: { not: 'DELIVERED' },
        },
        data: { status: 'CANCELLED' },
      });
      await audit(
        tx,
        ctx,
        'CANCEL',
        'sale',
        id,
        `${sale.number} ${reason ?? ''}`,
      );
      return { ok: true, refund: net };
    });
  }

  private async restock(
    tx: Tx,
    ctx: Ctx,
    sale: any,
    line: any,
    qty: number,
    type: string,
  ) {
    if (!line.productId || qty <= 0) return;
    const p = await tx.product.findUnique({ where: { id: line.productId } });
    if (!p || p.tracking === 'SERVICE') return;
    const batchNo = line.batchNo?.split(', ')[0] ?? '';
    await addStock(
      tx,
      ctx,
      {
        productId: p.id,
        warehouseId: sale.warehouseId,
        batchNo,
        type,
        refId: sale.id,
      },
      qty,
    );
    if (line.serial)
      await tx.serialUnit.updateMany({
        where: { tenantId: ctx.tenantId, serial: line.serial, saleId: sale.id },
        data: {
          status: 'IN_STOCK',
          saleId: null,
          soldAt: null,
          warrantyUntil: null,
        },
      });
  }

  /** `system` is for goods a delivery brought back: no counter limits apply. */
  giveBack(
    ctx: Ctx,
    saleId: string,
    body: unknown,
    opts: { system?: boolean } = {},
  ) {
    const input = parse(
      z.object({
        lines: z
          .array(
            z.object({
              lineId: zs.id,
              qty: zs.qty,
              damaged: z.boolean().optional(),
            }),
          )
          .min(1),
        refundMode: z.enum(['CASH', 'UPI', 'KHATA']).default('CASH'),
        reason: zs.opt,
        reference: zs.opt,
        approvalId: zs.id.nullish(),
      }),
      body,
    );
    if (input.refundMode === 'UPI' && !input.reference)
      throw new BadRequestException(
        'UPI refund ka reference / UTR number likhein',
      );
    return this.db.$transaction(async (tx) => {
      const sale = await owned(tx, 'sale', ctx.tenantId, saleId);
      if (sale.status === 'CANCELLED')
        throw new BadRequestException('Cancel bill par return nahi hota');
      if (input.refundMode === 'KHATA' && !sale.partyId)
        throw new BadRequestException(
          'Khata ke liye customer wala bill chahiye',
        );
      let amount = 0;
      const done: any[] = [];
      for (const r of input.lines) {
        const line = await tx.saleLine.findFirst({
          where: { id: r.lineId, saleId },
        });
        if (!line) throw new BadRequestException('Item is bill mein nahi');
        const claim = await tx.saleLine.updateMany({
          where: {
            id: line.id,
            returnedQty: { lte: r3(Number(line.quantity) - r.qty) },
          },
          data: { returnedQty: { increment: r.qty } },
        });
        if (!claim.count)
          throw new BadRequestException(
            `${line.name}: itna wapas nahi ho sakta`,
          );
        amount = r2(
          amount + (Number(line.total) / Number(line.quantity)) * r.qty,
        );
        if (!r.damaged)
          await this.restock(tx, ctx, sale, line, r.qty, 'RETURN');
        done.push({ ...r, name: line.name });
      }
      // big returns and returns after the window need a manager's yes
      const rules = await shopSettings(tx, ctx.tenantId);
      const limit = limitFor(rules, ctx.role);
      const age = (Date.now() - sale.createdAt.getTime()) / 86_400_000;
      const late = rules.returnWindowDays > 0 && age > rules.returnWindowDays;
      if (
        !opts.system &&
        (late || amount > limit.returnMax) &&
        !DECIDERS.includes(ctx.role) &&
        !(await useApproval(
          tx,
          ctx,
          input.approvalId,
          'RETURN',
          (a) => a.refId === saleId && a.amount >= amount,
        ))
      )
        throw new NeedsApproval(
          'RETURN',
          late
            ? `Return ${rules.returnWindowDays} din ke andar hi. Approval maangein.`
            : `Aap ₹${limit.returnMax} tak return le sakte hain. ₹${amount} ke liye approval maangein.`,
          amount,
        );
      const returned = r2(Number(sale.returned) + amount);
      let paid = Number(sale.paid);
      // never hand back cash that was not received
      const refund =
        input.refundMode === 'KHATA'
          ? 0
          : r2(
              Math.max(
                0,
                Math.min(amount, paid - (Number(sale.total) - returned)),
              ),
            );
      if (refund > 0) {
        paid = r2(paid - refund);
        await tx.payment.create({
          data: {
            tenantId: ctx.tenantId,
            partyId: sale.partyId,
            saleId,
            direction: 'OUT',
            amount: refund,
            method: input.refundMode,
            reference: input.reference,
            note: 'Return',
            userId: ctx.userId,
          },
        });
      }
      await tx.sale.update({
        where: { id: saleId },
        data: {
          returned,
          paid,
          status: saleStatus(Number(sale.total), returned, paid),
        },
      });
      const row = await tx.saleReturn.create({
        data: {
          tenantId: ctx.tenantId,
          saleId,
          amount,
          refundMode: input.refundMode,
          reason: input.reason,
          lines: done,
          userId: ctx.userId,
        },
      });
      await audit(
        tx,
        ctx,
        'RETURN',
        'sale',
        saleId,
        `${sale.number} ₹${amount}`,
      );
      return { ...row, refund };
    });
  }

  /** Money received from a customer (khata, bill or EMI). */
  async receive(
    tx: Tx,
    ctx: Ctx,
    p: {
      partyId: string;
      amount: number;
      method: string;
      reference?: string | null;
      saleId?: string;
      note?: string;
    },
  ) {
    await tx.payment.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        partyId: p.partyId,
        saleId: p.saleId,
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        note: p.note,
      },
    });
    await allocate(tx, ctx.tenantId, p.partyId, p.amount, p.saleId);
  }
}

export const otpHash = (tenantId: string, partyId: string, code: string) =>
  createHash('sha256').update(`${tenantId}:${partyId}:${code}`).digest('hex');

/** Checks the customer's udhaar code: right code, not old, amount covered; used only once. */
async function checkCreditOtp(
  tx: Tx,
  tenantId: string,
  partyId: string,
  due: number,
  code?: string,
) {
  const need = `₹${due} udhaar ke liye customer ke mobile par OTP bhejein aur unse poochh kar bharein.`;
  if (!code) throw new NeedsOtp(need);
  const row = await tx.creditOtp.findFirst({
    where: { tenantId, partyId, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) throw new NeedsOtp('OTP purana ho gaya. Naya OTP bhejein.');
  if (row.tries >= 5) throw new NeedsOtp('5 baar galat OTP. Naya OTP bhejein.');
  if (row.codeHash !== otpHash(tenantId, partyId, code)) {
    await tx.creditOtp.update({
      where: { id: row.id },
      data: { tries: { increment: 1 } },
    });
    throw new NeedsOtp('OTP galat hai');
  }
  if (Number(row.amount) < due)
    throw new NeedsOtp(
      `OTP ₹${Number(row.amount)} ke liye bheja tha; bill ₹${due} udhaar ka hai. Naya OTP bhejein.`,
    );
  await tx.creditOtp.update({
    where: { id: row.id },
    data: { usedAt: new Date() },
  });
}

/** 400 with `needsOtp`, so the counter screen can ask for the code. */
export class NeedsOtp extends BadRequestException {
  constructor(message: string) {
    super({ message, needsOtp: true });
  }
}
