import { api, ApiError } from "./api";

type Need = { type: string; amount: number };

/** The approval a failed step is asking for, if that is why it failed. */
export const neededApproval = (e: unknown): Need | null => (e instanceof ApiError && e.data?.approval ? e.data.approval : null);

/**
 * Runs a step; when the shop's rules need a manager's yes, offers to send the request.
 * Approved requests of this person are sent along automatically on the next try.
 */
export async function withApproval<T>(step: (ids: string[]) => Promise<T>, extra: { refId?: string; payload?: Record<string, string | number> } = {}): Promise<T | "ASKED"> {
  const mine = await api<any[]>("/approvals?status=APPROVED").catch(() => []);
  try {
    return await step(mine.map((a) => a.id));
  } catch (e) {
    const need = neededApproval(e);
    if (!need) throw e;
    if (!confirm(`${(e as Error).message}\n\nManager / malik se approval maangein?`)) throw e;
    const note = prompt("Wajah (approval dene wale ko dikhegi)") ?? "";
    await api("/approvals", { type: need.type, amount: need.amount, refId: extra.refId, payload: extra.payload ?? {}, note: note || undefined });
    return "ASKED";
  }
}
