export const MODULES: Record<string, string[]> = {
  Home: ['home'],
  Bikri: [
    'pos',
    'bills',
    'returns',
    'emi',
    'inquiry',
    'scheme',
    'kitchen',
    'requests',
    'agents',
  ],
  Stock: [
    'products',
    'stock',
    'warehouses',
    'purchase',
    'transfer',
    'count',
    'damage',
    'expiry',
    'rx',
    'rent',
    'empties',
    'production',
  ],
  Service: ['jobs', 'appoint', 'assets'],
  Delivery: ['pack', 'delivery', 'tracking', 'vehicles'],
  Paisa: ['customers', 'suppliers', 'paisa', 'cash', 'gst', 'reports'],
  Staff: ['staff', 'attendance', 'leaves', 'performance', 'salary', 'roles'],
  Dukaan: [
    'masters',
    'messages',
    'issues',
    'guide',
    'log',
    'myplan',
    'settings',
  ],
};
export const ALL_MODULES = Object.values(MODULES).flat();

const base: Record<string, string> = {
  MANAGER:
    'home pos bills returns emi inquiry scheme kitchen products stock warehouses purchase transfer count damage expiry delivery tracking jobs appoint assets customers suppliers paisa cash reports staff attendance leaves performance agents messages issues',
  CASHIER: 'pos bills returns emi customers cash kitchen issues requests guide',
  ACCOUNTANT:
    'home bills customers suppliers paisa cash gst reports salary purchase emi issues',
  GODAM:
    'products stock warehouses purchase transfer count damage expiry production pack issues',
  SALESMAN: 'pos bills inquiry scheme customers empties issues requests guide',
  TECHNICIAN: 'jobs appoint assets issues guide',
  RECEPTION: 'inquiry appoint jobs assets customers issues requests guide',
  DRIVER: 'tracking issues guide',
  DELIVERY_BOY: 'tracking issues guide',
  CUSTOMER: '',
  SUPPLIER: '',
  AGENT: '',
};
export const DEFAULT_ROLES: Record<string, string[]> = Object.fromEntries(
  Object.entries(base).map(([k, v]) => [k, v.split(' ').filter(Boolean)]),
);

/** Which optional modules each kind of business starts with. */
const COMMON =
  'home pos bills returns emi inquiry products stock warehouses purchase transfer count damage requests pack delivery tracking vehicles masters guide customers suppliers paisa cash gst reports staff attendance leaves performance salary roles agents messages issues log myplan settings'.split(
    ' ',
  );
export function modulesFor(businessType: string, group: string): string[] {
  const t = businessType.toLowerCase();
  const has = (re: RegExp) => re.test(t);
  const extra: string[] = [];
  if (
    has(
      /medical|pharma|surgical|veterinary|healthcare|pesticide|fertili|seed|dairy|milk|bakery|food|grocery|kirana|sweet|cake|ice cream|meat|chicken|fish|storage|cold|vegetable|fruit|churan|namkeen|egg|cosmetic/,
    )
  )
    extra.push('expiry');
  if (has(/medical|pharma|veterinary|optical/)) extra.push('rx');
  if (
    has(
      /mobile|laptop|computer|tv|electronic|appliance|garage|repair|service|showroom|battery|watch|machinery|tool|equipment|optical|bike|car|tractor|truck/,
    )
  )
    extra.push('jobs', 'appoint', 'assets');
  if (has(/restaurant|cafe|hotel|fast food|juice|tea/))
    extra.push('kitchen', 'production');
  if (has(/mill|bakery|sweet|cake|farm|dairy/)) extra.push('production');
  if (has(/furniture|machinery|equipment|rent|musical/)) extra.push('rent');
  if (has(/water|milk|beverage|gas|bottle|dairy/)) extra.push('empties');
  if (
    group === 'agency' ||
    has(/distribut|agency|wholesale|stockist|dealer|fmcg/)
  )
    extra.push('scheme', 'empties');
  if (group === 'custom') return ALL_MODULES;
  return [...new Set([...COMMON, ...extra])];
}
