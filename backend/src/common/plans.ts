import { ALL_MODULES } from './permissions';

export const PLAN_NAMES = ['Free', 'Silver', 'Gold'] as const;

const FREE =
  'home pos bills returns products stock customers cash masters staff roles guide issues log myplan settings';
const SILVER = `${FREE} emi inquiry suppliers purchase paisa gst reports warehouses transfer count damage expiry rx requests scheme kitchen production rent empties jobs appoint assets attendance leaves salary messages`;

export const PLAN_MODULES: Record<string, string[]> = {
  Free: FREE.split(' '),
  Silver: SILVER.split(' '),
  Gold: ALL_MODULES,
};

/** Extra modules an add-on unlocks on top of the plan. */
export const ADDON_MODULES: Record<string, string[]> = {
  svc: ['jobs', 'appoint', 'assets'],
  med: ['expiry', 'rx'],
  gps: ['delivery', 'tracking', 'vehicles', 'pack'],
  wa: ['messages'],
};

type Shop = {
  plan: string;
  subStatus: string;
  addons: string[];
  modules: string[];
};

/** What the shop may open: everything while on trial, then only what was paid for. */
export function planModules(shop: Shop) {
  if (shop.subStatus === 'TRIAL') return shop.modules;
  const allowed = new Set([
    ...(PLAN_MODULES[shop.plan] ?? ALL_MODULES),
    ...shop.addons.flatMap((a) => ADDON_MODULES[a] ?? []),
  ]);
  return shop.modules.filter((m) => allowed.has(m));
}

/** Whose branch / staff / godown limits apply. A trial is never tighter than Silver. */
export const limitPlan = (shop: { plan: string; subStatus: string }) =>
  shop.subStatus === 'TRIAL' && shop.plan === 'Free' ? 'Silver' : shop.plan;
