import { BadRequestException } from '@nestjs/common';
import { notify } from '../common/audit';
import type { Tx } from '../common/db';
import { addMonths } from '../common/util';

/** A plan invoice is paid: the plan and add-ons switch on and the period starts or extends. */
export async function activateInvoice(
  tx: Tx,
  id: string,
  by: string,
  reference?: string,
) {
  const claim = await tx.subscriptionInvoice.updateMany({
    where: { id, status: 'PENDING' },
    data: {
      status: 'PAID',
      paidAt: new Date(),
      ...(reference ? { reference } : {}),
    },
  });
  if (!claim.count) throw new BadRequestException('Invoice pending nahi hai');
  const inv = await tx.subscriptionInvoice.findUniqueOrThrow({ where: { id } });
  const shop = await tx.tenant.findUniqueOrThrow({
    where: { id: inv.tenantId },
  });
  const from =
    shop.periodEnd > new Date() && shop.subStatus === 'ACTIVE'
      ? shop.periodEnd
      : new Date();
  await tx.tenant.update({
    where: { id: shop.id },
    data: {
      plan: inv.plan,
      addons: inv.addons,
      yearly: inv.yearly,
      subStatus: 'ACTIVE',
      periodEnd: addMonths(from, inv.yearly ? 12 : 1),
    },
  });
  await tx.auditLog.create({
    data: {
      tenantId: shop.id,
      userName: by,
      action: 'PLAN_STATUS',
      entity: 'shop',
      entityId: shop.id,
      summary: `${shop.subStatus} -> ACTIVE (${inv.number} paid)`,
    },
  });
  await notify(tx, shop.id, 'Payment mil gaya', `${inv.plan} plan chalu hai.`, {
    role: 'OWNER',
  });
  return inv;
}
