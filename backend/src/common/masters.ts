import type { Tx } from './db';

/**
 * Every shop-level dropdown comes from the shop's own master list. A new shop starts with
 * sensible lists for its trade, and anything typed once (a new category, unit or brand) is
 * remembered so it shows up next time. Fixed lists the software's own logic depends on
 * (payment mode, stock tracking, roles) stay in code.
 */
export const MASTER_KINDS = [
  'CATEGORY',
  'UNIT',
  'BRAND',
  'EXPENSE',
  'ROUTE',
  'RETURN_REASON',
  'CANCEL_REASON',
  'DAMAGE_REASON',
  'REJECT_REASON',
  'VEHICLE_TYPE',
] as const;
export type MasterKind = (typeof MASTER_KINDS)[number];

const CATEGORIES: [RegExp, string[]][] = [
  [
    /auto|spare|tyre|bike|car|motor|garage/,
    [
      'Engine part',
      'Brake',
      'Light & horn',
      'Tyre & tube',
      'Oil & lubricant',
      'Battery',
      'Accessories',
    ],
  ],
  [
    /sport|gym|fitness/,
    ['Cricket', 'Football', 'Badminton', 'Gym & fitness', 'Shoes', 'Jersey'],
  ],
  [
    /vegetable|sabzi|fruit/,
    ['Sabzi', 'Fal', 'Hari sabzi', 'Pyaz & aloo', 'Masala sabzi'],
  ],
  [
    /churan|namkeen|snack/,
    ['Churan', 'Namkeen', 'Goli / toffee', 'Achar', 'Papad'],
  ],
  [
    /fancy|gift|toy|novelty/,
    [
      'Gift',
      'Khilona',
      'Jewellery (artificial)',
      'Stationery',
      'Decoration',
      'Bag & purse',
    ],
  ],
  [
    /ladies|\bwomen|lingerie/,
    ['Kurti', 'Suit', 'Saree', 'Leggings', 'Night wear', 'Dupatta'],
  ],
  [
    /\bgents\b|\bmen'?s\b/,
    ['Shirt', 'T-shirt', 'Jeans', 'Trouser', 'Kurta', 'Inner wear'],
  ],
  [
    /book|stationery/,
    ['Copy', 'Pen & pencil', 'Kitab', 'Art & craft', 'Office saman'],
  ],
  [
    /mixed|multi/,
    ['Kirana', 'Cosmetic', 'Stationery', 'Bartan', 'Khilona', 'Cold drink'],
  ],
  [
    /medical|pharma|chemist|drug/,
    [
      'Tablet',
      'Syrup',
      'Injection',
      'Ointment',
      'Surgical',
      'OTC',
      'Baby care',
    ],
  ],
  [
    /kirana|grocery|general|super|mart|departmental|provision/,
    [
      'Aata & dal',
      'Chawal',
      'Tel & ghee',
      'Masala',
      'Snacks',
      'Sabun & safai',
      'Pooja saman',
    ],
  ],
  [
    /mobile|laptop|computer|electronic|appliance|tv/,
    [
      'Mobile',
      'Accessories',
      'Charger & cable',
      'Earphone',
      'Laptop',
      'Repair part',
    ],
  ],
  [
    /electrical|light|bijli/,
    ['Wire', 'Switch & socket', 'LED / bulb', 'Fan', 'MCB', 'Fitting'],
  ],
  [
    /garment|saree|cloth|boutique|readymade|kapda|lingerie|footwear/,
    ['Saree', 'Suit', 'Shirt', 'Jeans', 'Kids wear', 'Footwear'],
  ],
  [
    /cosmetic|beauty|parlour/,
    ['Skin care', 'Hair care', 'Makeup', 'Perfume', 'Nail'],
  ],
  [
    /furniture|wood|sofa|chair|timber|plywood/,
    ['Sofa', 'Bed', 'Table', 'Chair', 'Almirah', 'Plywood'],
  ],
  [
    /hardware|cement|steel|construction|tile|marble|sanitary|plumb|paint|building/,
    ['Cement', 'Sariya', 'Pipe & fitting', 'Tiles', 'Paint', 'Tools'],
  ],
  [
    /utensil|bartan|kitchen|crockery/,
    ['Steel bartan', 'Cooker', 'Non-stick', 'Glass & crockery', 'Gas chulha'],
  ],
  [/dairy|milk|doodh/, ['Doodh', 'Dahi', 'Paneer', 'Ghee', 'Butter']],
  [/water|jar/, ['20L jar', 'Bottle', 'Dispenser']],
  [/wine|beer|liquor|bar/, ['Beer', 'Whisky', 'Rum', 'Wine', 'Soda & mixer']],
  [
    /fast food|restaurant|cafe|tea|hotel|dhaba|bakery|sweet/,
    ['Nashta', 'Khana', 'Drinks', 'Mithai', 'Bakery'],
  ],
  [/chicken|meat|egg|fish/, ['Chicken', 'Mutton', 'Fish', 'Anda']],
  [/flower|garden|nursery/, ['Phool', 'Paudha', 'Gamla', 'Khad', 'Bouquet']],
  [
    /pooja|puja/,
    ['Agarbatti', 'Murti', 'Pooja thali', 'Kapoor & ghee', 'Chunri'],
  ],
  [
    /scrap|kabadi/,
    ['Loha', 'Plastic', 'Kagaz / gatta', 'Tamba / peetal', 'E-waste'],
  ],
  [/pan|paan|tobacco/, ['Paan', 'Supari', 'Cold drink', 'Namkeen']],
];

const UNITS: [RegExp, string[]][] = [
  [/auto|spare|tyre|bike|motor/, ['pcs', 'set', 'litre', 'jodi']],
  [/sport/, ['pcs', 'set', 'jodi', 'box']],
  [/churan|namkeen/, ['packet', 'kg', 'gram', 'jar', 'pcs']],
  [/ladies|gents|fancy|gift|toy/, ['pcs', 'set', 'jodi', 'dozen']],
  [/bartan|utensil/, ['pcs', 'set', 'kg', 'dozen']],
  [/furniture|wood|plywood|timber/, ['pcs', 'set', 'sq ft', 'feet']],
  [/electrical|wire/, ['pcs', 'metre', 'coil', 'box']],
  [/medical|pharma|chemist/, ['strip', 'bottle', 'tube', 'box', 'pcs']],
  [/cloth|saree|garment|kapda/, ['pcs', 'metre', 'set', 'jodi']],
  [
    /hardware|cement|steel|construction|tile|marble/,
    ['bag', 'kg', 'ton', 'sq ft', 'pcs', 'feet'],
  ],
  [
    /dairy|milk|water|jar|oil|wine|beer/,
    ['litre', 'ml', 'jar', 'bottle', 'packet'],
  ],
  [
    /chicken|meat|fish|vegetable|fruit|grain|sweet|scrap|kabadi/,
    ['kg', 'gram', 'pcs', 'dozen'],
  ],
];

export function defaultMasters(
  businessType: string,
): Record<MasterKind, string[]> {
  const t = businessType.toLowerCase();
  const pick = (list: [RegExp, string[]][], fallback: string[]) =>
    list.find(([re]) => re.test(t))?.[1] ?? fallback;
  return {
    CATEGORY: pick(CATEGORIES, ['Saman', 'Seva', 'Accessories']),
    UNIT: pick(UNITS, ['pcs', 'kg', 'box', 'packet', 'dozen', 'litre']),
    BRAND: [],
    EXPENSE: [
      'Kiraya',
      'Bijli',
      'Salary',
      'Chai-pani',
      'Transport',
      'Petrol / diesel',
      'Repair',
    ],
    ROUTE: [],
    RETURN_REASON: [
      'Kharab nikla',
      'Galat saman',
      'Size / model badalna',
      'Expiry',
      'Grahak ko pasand nahi',
    ],
    CANCEL_REASON: [
      'Galat bill bana',
      'Grahak ne mana kiya',
      'Daam galat',
      'Dobara bill bana',
    ],
    DAMAGE_REASON: ['Toota / futa', 'Expiry', 'Geela / kharab', 'Chori / gum'],
    REJECT_REASON: [
      'Ghar par koi nahi',
      'Grahak ne mana kiya',
      'Pata galat',
      'Paisa nahi diya',
    ],
    VEHICLE_TYPE: ['Bike', 'E-rickshaw', 'Tempo / Ace', 'Truck', 'Cycle'],
  };
}

/** A new shop's starting lists. */
export async function seedMasters(
  tx: Tx,
  tenantId: string,
  businessType: string,
) {
  const data = Object.entries(defaultMasters(businessType)).flatMap(
    ([kind, names]) => names.map((name) => ({ tenantId, kind, name })),
  );
  if (data.length) await tx.master.createMany({ data });
}

/** Adds values typed into a form to the shop's lists, once each (case ignored). */
export async function rememberMasters(
  tx: Tx,
  tenantId: string,
  pairs: [string, unknown][],
) {
  for (const [kind, raw] of pairs) {
    const name = typeof raw === 'string' ? raw.trim().slice(0, 200) : '';
    if (!name) continue;
    const found = await tx.master.findFirst({
      where: {
        tenantId,
        kind,
        name: { equals: name, mode: 'insensitive' },
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!found) await tx.master.create({ data: { tenantId, kind, name } });
  }
}
