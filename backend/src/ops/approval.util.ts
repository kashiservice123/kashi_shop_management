import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Ctx } from '../common/auth';
import type { Tx } from '../common/db';

export const APPROVAL_TYPES = [
  'DISCOUNT',
  'CREDIT',
  'CANCEL',
  'RETURN',
  'PRICE',
  'STOCK_ADJUST',
  'GRN_EXCESS',
] as const;
export type ApprovalType = (typeof APPROVAL_TYPES)[number];

/** Who may decide: the owner always, a manager for everything except cash-closed days. */
export const DECIDERS = ['OWNER', 'MANAGER'];

/** Thrown when a step needs an approval; the app shows a "Approval maango" button. */
export class NeedsApproval extends ForbiddenException {
  constructor(type: ApprovalType, message: string, amount = 0) {
    super({ message, approval: { type, amount } });
  }
}

/**
 * Uses up one approved request of this type made by this person.
 * `enough` decides whether the approved amount covers what is being done now.
 */
export async function useApproval(
  tx: Tx,
  ctx: Ctx,
  id: string | null | undefined,
  type: ApprovalType,
  enough: (a: {
    amount: number;
    refId: string | null;
    payload: any;
  }) => boolean,
) {
  if (!id) return false;
  const a = await tx.approval.findFirst({
    where: {
      id,
      tenantId: ctx.tenantId,
      type,
      status: 'APPROVED',
      requestedById: ctx.userId,
    },
  });
  if (!a) throw new BadRequestException('Approval nahi mila ya use ho chuka');
  if (!enough({ amount: Number(a.amount), refId: a.refId, payload: a.payload }))
    throw new BadRequestException('Approval is kaam ke liye kam hai');
  const claim = await tx.approval.updateMany({
    where: { id: a.id, status: 'APPROVED' },
    data: { status: 'USED', usedAt: new Date() },
  });
  if (!claim.count) throw new BadRequestException('Approval use ho chuka');
  return true;
}
