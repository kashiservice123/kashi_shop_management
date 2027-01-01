import { BadRequestException } from '@nestjs/common';
import type { Tx } from '../common/db';
import { shopSettings } from '../common/settings';
import { r2 } from '../common/util';

export const CARRIER_ROLES = ['DRIVER', 'DELIVERY_BOY'];
const OPEN = ['ASSIGNED', 'ON_WAY', 'NEAR'];

/** How loaded one delivery person is right now. */
export async function load(tx: Tx, tenantId: string, userId: string) {
  const [open, cash] = await Promise.all([
    tx.delivery.count({
      where: {
        tenantId,
        driverId: userId,
        status: { in: OPEN },
        kind: 'LOCAL',
      },
    }),
    tx.delivery.aggregate({
      where: {
        tenantId,
        driverId: userId,
        status: 'DELIVERED',
        cashDeposited: false,
        cashMethod: 'CASH',
      },
      _sum: { cashCollected: true },
    }),
  ]);
  return { open, cash: r2(Number(cash._sum.cashCollected ?? 0)) };
}

/** Local orders go only to someone under the open-order limit who is not carrying too much cash. */
export async function checkCanTake(tx: Tx, tenantId: string, userId: string) {
  const user = await tx.user.findFirst({ where: { id: userId, tenantId } });
  if (!user || !user.active || user.deletedAt)
    throw new BadRequestException('Delivery wala nahi mila');
  if (!CARRIER_ROLES.includes(user.role)) return;
  const rules = await shopSettings(tx, tenantId);
  const l = await load(tx, tenantId, userId);
  if (l.open >= rules.maxOpenOrders)
    throw new BadRequestException(
      `${user.name} ke paas pehle se ${l.open} order hain (max ${rules.maxOpenOrders})`,
    );
  if (l.cash > rules.codLimit)
    throw new BadRequestException(
      `${user.name} ke paas ₹${l.cash} cash hai. Pehle counter par jama karwayein.`,
    );
}
