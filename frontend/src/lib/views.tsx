import { MessageCircle } from "lucide-react";
import type { ResourceView } from "@/components/ResourcePage";
import { Action, Field, Tag } from "@/components/ui";
import { api, date, dateTime, inr, waLink } from "./api";

const f = (name: string, label: string, type: Field["type"] = "text", extra: Partial<Field> = {}): Field => ({ name, label, type, half: true, ...extra });
const money = (key: string, label: string) => ({ key, label, num: true, render: (r: any) => inr(r[key]) });
const day = (key: string, label: string) => ({ key, label, render: (r: any) => date(r[key]) });
const tag = (key: string, label: string) => ({ key, label, render: (r: any) => <Tag>{String(r[key])}</Tag> });

export const WAREHOUSE_TYPES = [
  "General Warehouse", "Retail Stock Warehouse", "Wholesale Warehouse", "Distribution Warehouse", "Central Warehouse", "Regional Warehouse", "Cold Storage", "Frozen Storage", "Food Storage",
  "Grain Warehouse", "Agricultural Warehouse", "Medical Warehouse", "Pharmaceutical Warehouse", "Chemical Warehouse", "Industrial Warehouse", "Garment Warehouse", "Electronics Warehouse",
  "Automobile Parts Warehouse", "E-commerce Fulfilment Warehouse", "Raw Material Warehouse", "Finished Goods Warehouse", "Transit Warehouse", "Bonded Warehouse", "Construction Material Warehouse",
  "Packaging Material Warehouse", "Furniture Warehouse", "Multi-purpose Warehouse",
];

const partyFields: Field[] = [
  f("name", "Naam", "text", { required: true }), f("phone", "Mobile", "tel"), f("email", "Email", "email"), f("gstin", "GSTIN"),
  f("kind", "Kaisa", "select", { options: ["RETAIL", "WHOLESALE", "AGENCY", "BUSINESS"], def: "RETAIL" }), f("route", "Route / area", "suggest", { from: "/r/masters?kind=ROUTE&limit=500" }),
  f("creditLimit", "Udhaar limit ₹", "number"), f("openingBalance", "Purana baki ₹", "number"), f("state", "State (GST ke liye)"), f("address", "Pata", "textarea", { half: false }),
  f("lat", "Latitude", "number"), f("lng", "Longitude", "number"),
];
const partyView = (resource: string, title: string, one: string): ResourceView => ({
  resource, title, one, fields: partyFields, sums: { creditLimit: { label: "Kul udhaar limit", money: true }, openingBalance: { label: "Purana baki", money: true } },
  columns: [{ key: "name", label: "Naam" }, { key: "phone", label: "Mobile" }, { key: "route", label: "Route" }, money("creditLimit", "Limit"), tag("kind", "Type")],
  rowActions: (r) =>
    r.phone && (
      <a className="icon-btn" aria-label="WhatsApp" target="_blank" rel="noreferrer" href={waLink(r.phone, `Namaste ${r.name} ji,`)}>
        <MessageCircle size={16} />
      </a>
    ),
});

/** Product form changes with the trade: medical asks for batch, mobile for serial, jewellery for purity. */
/** The shop's own dropdown lists; anything typed once into a form is added here by itself. */
const MASTER_KINDS = [
  { value: "CATEGORY", label: "Category" }, { value: "UNIT", label: "Unit" }, { value: "BRAND", label: "Brand / company" },
  { value: "EXPENSE", label: "Kharcha ki kism" }, { value: "ROUTE", label: "Route / area" }, { value: "RETURN_REASON", label: "Return ki wajah" },
  { value: "CANCEL_REASON", label: "Bill cancel ki wajah" }, { value: "DAMAGE_REASON", label: "Kharab maal ki wajah" },
  { value: "REJECT_REASON", label: "Delivery na hone ki wajah" }, { value: "VEHICLE_TYPE", label: "Gaadi ki kism" },
];

export function productFields(businessType: string): Field[] {
  const t = businessType.toLowerCase();
  const tracking = /medical|pharma|pesticide|fertili|seed|food|dairy|bakery/.test(t) ? "BATCH" : /mobile|laptop|computer|tv|appliance|showroom/.test(t) ? "SERIAL" : /garment|saree|boutique|readymade|footwear|lingerie|clothing/.test(t) ? "VARIANT" : /jewel|vegetable|fruit|meat|chicken|fish|grain|mandi|sweet/.test(t) ? "WEIGHT" : /tiles|marble|plywood|timber|glass|cloth|steel/.test(t) ? "MEASURE" : /repair|service|garage/.test(t) ? "SERVICE" : "QUANTITY";
  const extra: Field[] = [];
  if (tracking === "VARIANT") extra.push(f("size", "Size"), f("color", "Colour"));
  if (/jewel/.test(t)) extra.push(f("purity", "Shuddhata (22K...)"), f("makingPercent", "Making %", "number"));
  return [
    f("name", "Item ka naam", "text", { required: true }), f("sku", "SKU / code", "text", { required: true }), f("barcode", "Barcode"), f("category", "Category", "suggest", { from: "/r/masters?kind=CATEGORY&limit=500" }),
    f("unit", "Unit (pcs, kg, box...)", "suggest", { def: "pcs", from: "/r/masters?kind=UNIT&limit=500" }), f("tracking", "Stock kaise ginein", "select", { def: tracking, options: ["QUANTITY", "BATCH", "SERIAL", "VARIANT", "WEIGHT", "MEASURE", "SERVICE"] }),
    f("condition", "Naya / purana", "select", { def: "NEW", options: ["NEW", "USED", "REFURBISHED"] }), ...extra,
    f("costPrice", "Kharid daam ₹", "number"), f("sellingPrice", "Bikri daam ₹", "number"), f("wholesalePrice", "Thok daam ₹", "number"), f("mrp", "MRP ₹", "number"), f("minPrice", "Kam se kam daam ₹", "number"), f("weightKg", "Vajan (kg, gaadi load ke liye)", "number"),
    f("packUnit", "Bada pack (case, peti, bora)", "suggest", { from: "/r/masters?kind=UNIT&limit=500" }), f("packSize", "1 pack mein kitne", "number"),
    f("taxRate", "GST %", "number"), f("hsn", "HSN"), f("reorderAt", "Kam stock alert", "number"), f("rack", "Rack"),
    f("warrantyMonths", "Warranty (mahine)", "number"), f("guaranteeMonths", "Guarantee (mahine)", "number"),
  ];
}

/** Fields only some trades need; kept inside the product's `attributes`. */
const TRADES: [RegExp, Field[]][] = [
  [/medical|pharma|surgical|veterinary|healthcare/, [f("attr_salt", "Salt / composition"), f("attr_manufacturer", "Company"), f("attr_schedule", "Schedule", "select", { options: ["OTC", "H", "H1", "X"] }), f("attr_rxRequired", "Parcha zaroori?", "select", { options: ["Nahi", "Haan"] }), f("attr_form", "Roop (tablet, syrup...)"), f("attr_storage", "Kaise rakhein")]],
  [/fertili|pesticide|seed|agricultur|feed/, [f("attr_technical", "Technical naam"), f("attr_manufacturer", "Company"), f("attr_crop", "Kis fasal ke liye"), f("attr_licence", "Licence / lot no.")]],
  [/mobile|laptop|computer|tv\b|electronic|appliance|electrical/, [f("attr_brand", "Brand", "suggest", { from: "/r/masters?kind=BRAND&limit=500" }), f("attr_model", "Model"), f("attr_specs", "RAM / storage / watt")]],
  [/garment|saree|boutique|readymade|footwear|lingerie|clothing/, [f("attr_brand", "Brand", "suggest", { from: "/r/masters?kind=BRAND&limit=500" }), f("attr_fabric", "Kapda / material"), f("attr_design", "Design"), f("attr_gender", "Kiske liye", "select", { options: ["Men", "Women", "Kids", "Unisex"] })]],
  [/jewel/, [f("attr_huid", "Hallmark (HUID)"), f("attr_grossWeight", "Gross weight (g)"), f("attr_stoneWeight", "Stone weight (g)")]],
  [/automobile|bike|car\b|car |tyre|battery|tractor|truck|garage|lubricant/, [f("attr_brand", "Brand", "suggest", { from: "/r/masters?kind=BRAND&limit=500" }), f("attr_partNo", "Part number"), f("attr_vehicle", "Kis gaadi mein lagega")]],
  [/kirana|grocery|food|bakery|sweet|dairy|milk|cake|restaurant|cafe|hotel|ice cream|juice|tea|meat|chicken|fish|super|mart/, [f("attr_brand", "Brand", "suggest", { from: "/r/masters?kind=BRAND&limit=500" }), f("attr_vegType", "Veg / non-veg", "select", { options: ["Veg", "Non-veg"] }), f("attr_shelfDays", "Kitne din chalta hai")]],
  [/hardware|paint|cement|steel|iron|tile|marble|plywood|timber|glass|sanitary|plumbing|building/, [f("attr_brand", "Brand", "suggest", { from: "/r/masters?kind=BRAND&limit=500" }), f("attr_material", "Material"), f("attr_grade", "Grade / finish")]],
  [/book|stationery/, [f("attr_author", "Lekhak"), f("attr_publisher", "Publisher"), f("attr_isbn", "ISBN")]],
];
export const tradeFields = (businessType: string) => TRADES.find(([re]) => re.test(businessType.toLowerCase()))?.[1] ?? [f("attr_brand", "Brand", "suggest", { from: "/r/masters?kind=BRAND&limit=500" }), f("attr_manufacturer", "Company")];

const packAttributes = (v: Record<string, any>) => {
  const out: Record<string, any> = { attributes: {} };
  let any = false;
  for (const [k, x] of Object.entries(v))
    if (!k.startsWith("attr_")) out[k] = x;
    else {
      any = true;
      if (x !== null && x !== "") out.attributes[k.slice(5)] = String(x);
    }
  if (!any) delete out.attributes;
  return out;
};
const unpackAttributes = ({ attributes, ...row }: any) => ({ ...row, ...Object.fromEntries(Object.entries(attributes ?? {}).map(([k, x]) => [`attr_${k}`, x])) });

export function resourceViews(businessType: string): Record<string, ResourceView> {
  return {
    products: {
      resource: "products", title: "Product", one: "Product", fields: [...productFields(businessType), ...tradeFields(businessType)],
      pack: packAttributes, unpack: unpackAttributes,
      columns: [
        { key: "name", label: "Item" }, { key: "sku", label: "SKU" }, { key: "category", label: "Category" }, money("costPrice", "Kharid"), money("sellingPrice", "Bikri"),
        { key: "stock", label: "Stock", num: true, nosort: true, render: (r) => `${(r.stocks ?? []).reduce((t: number, s: any) => t + Number(s.quantity), 0)} ${r.unit}` },
      ],
    },
    warehouses: {
      resource: "warehouses", title: "Godown", one: "Godown",
      fields: [f("name", "Naam", "text", { required: true }), f("type", "Type", "select", { options: WAREHOUSE_TYPES, required: true }), f("branchId", "Branch", "select", { from: "/r/branches?limit=200" }), f("temperature", "Temperature °C", "number"), f("capacity", "Capacity", "number"), f("isDefault", "Billing isi se ho", "check"), f("address", "Pata", "textarea", { half: false })],
      columns: [{ key: "name", label: "Naam" }, { key: "type", label: "Type" }, { key: "branch", label: "Branch", render: (r) => r.branch?.name ?? "-", nosort: true }, { key: "address", label: "Pata" }],
    },
    branches: {
      resource: "branches", title: "Branch", one: "Branch",
      fields: [f("name", "Naam", "text", { required: true }), f("phone", "Phone", "tel"), f("billPrefix", "Bill series (jaise SHP1; khali = INV)"), f("address", "Pata", "textarea", { half: false }), f("lat", "Latitude", "number"), f("lng", "Longitude", "number")],
      columns: [{ key: "name", label: "Naam" }, { key: "phone", label: "Phone" }, { key: "billPrefix", label: "Bill series" }, { key: "address", label: "Pata" }],
    },
    customers: partyView("customers", "Customer", "Customer"),
    suppliers: partyView("suppliers", "Supplier", "Supplier"),
    inquiry: {
      resource: "inquiries", sums: { value: { label: "Andaza kul", money: true } }, title: "Inquiry", one: "Inquiry",
      fields: [f("name", "Naam", "text", { required: true }), f("phone", "Mobile", "tel"), f("status", "Status", "select", { options: ["NEW", "TALKED", "QUOTED", "WON", "LOST"], def: "NEW" }), f("value", "Andaza ₹", "number"), f("followUpAt", "Follow-up", "date"), f("message", "Kya chahiye", "textarea", { half: false })],
      columns: [{ key: "name", label: "Naam" }, { key: "phone", label: "Mobile" }, { key: "message", label: "Zarurat" }, money("value", "Andaza"), day("followUpAt", "Follow-up"), tag("status", "Status")],
    },
    scheme: {
      resource: "schemes", title: "Scheme", one: "Scheme",
      fields: [f("name", "Naam", "text", { required: true }), f("productId", "Product", "select", { from: "/r/products?limit=1000", required: true }), f("buyQty", "Kitne khareedne par", "number", { required: true }), f("freeQty", "Kitne free", "number", { required: true }), f("validTill", "Kab tak", "date"), f("active", "Chalu", "check", { def: true })],
      columns: [{ key: "name", label: "Scheme" }, { key: "buyQty", label: "Khareedo", num: true }, { key: "freeQty", label: "Free", num: true }, day("validTill", "Kab tak"), { key: "active", label: "Chalu", render: (r) => (r.active ? "Haan" : "Nahi") }],
    },
    appoint: {
      resource: "appointments", title: "Appointment", one: "Appointment",
      fields: [f("name", "Naam", "text", { required: true }), f("phone", "Mobile", "tel"), f("at", "Kab", "datetime-local", { required: true }), f("staffId", "Kaun dekhega", "select", { from: "/jobs/technicians" }), f("service", "Kaam"), f("status", "Status", "select", { options: ["BOOKED", "ARRIVED", "DONE", "CANCELLED"], def: "BOOKED" })],
      columns: [{ key: "at", label: "Kab", render: (r) => dateTime(r.at) }, { key: "name", label: "Naam" }, { key: "phone", label: "Mobile" }, { key: "service", label: "Kaam" }, tag("status", "Status")],
    },
    assets: {
      resource: "assets", sums: { amcAmount: { label: "AMC kul", money: true } }, title: "Warranty / AMC", one: "Saman",
      fields: [f("name", "Saman", "text", { required: true }), f("partyId", "Customer", "select", { from: "/r/customers?limit=1000" }), f("serial", "Serial"), f("warrantyUntil", "Warranty tak", "date"), f("amcUntil", "AMC tak", "date"), f("amcAmount", "AMC ₹", "number"), f("nextServiceAt", "Agli service", "date")],
      columns: [{ key: "name", label: "Saman" }, { key: "serial", label: "Serial" }, day("warrantyUntil", "Warranty"), day("amcUntil", "AMC"), day("nextServiceAt", "Agli service")],
    },
    rent: {
      resource: "rentals", sums: { rate: { label: "Kiraya / din", money: true }, deposit: { label: "Deposit", money: true } }, title: "Kiraya", one: "Kiraya",
      fields: [f("item", "Saman", "text", { required: true }), f("partyId", "Customer", "select", { from: "/r/customers?limit=1000" }), f("rate", "Kiraya ₹ / din", "number"), f("deposit", "Deposit ₹", "number"), f("fromDate", "Diya", "date"), f("dueDate", "Wapas kab", "date"), f("returnedAt", "Wapas aaya", "date"), f("status", "Status", "select", { options: ["OUT", "RETURNED"], def: "OUT" })],
      columns: [{ key: "item", label: "Saman" }, money("rate", "Kiraya"), money("deposit", "Deposit"), day("dueDate", "Wapas kab"), tag("status", "Status")],
    },
    empties: {
      resource: "empties", sums: { given: { label: "Diye" }, received: { label: "Wapas mile" } }, title: "Khali bottle / crate", one: "Entry",
      fields: [f("partyId", "Customer", "select", { from: "/r/customers?limit=1000", required: true }), f("item", "Kya", "text", { required: true }), f("given", "Diye", "number"), f("received", "Wapas mile", "number")],
      columns: [{ key: "item", label: "Kya" }, { key: "given", label: "Diye", num: true }, { key: "received", label: "Mile", num: true }, { key: "due", label: "Baki", num: true, nosort: true, render: (r) => r.given - r.received }],
    },
    rx: {
      resource: "prescriptions", title: "Parcha", one: "Parcha",
      fields: [f("patient", "Mareez", "text", { required: true }), f("doctor", "Doctor"), f("phone", "Mobile", "tel"), f("date", "Tareekh", "date"), f("notes", "Dawai / note", "textarea", { half: false })],
      columns: [day("date", "Tareekh"), { key: "patient", label: "Mareez" }, { key: "doctor", label: "Doctor" }, { key: "notes", label: "Note" }],
    },
    paisa: {
      resource: "expenses", sums: { amount: { label: "Kul kharcha", money: true } }, title: "Kharcha", one: "Kharcha",
      fields: [f("label", "Kis cheez ka", "text", { required: true }), f("category", "Category", "suggest", { from: "/r/masters?kind=EXPENSE&limit=500" }), f("amount", "Rakam ₹", "number", { required: true }), f("method", "Mode", "select", { options: ["CASH", "UPI", "BANK", "CARD", "CHEQUE"], def: "CASH" }), f("spentAt", "Tareekh", "date")],
      columns: [day("spentAt", "Tareekh"), { key: "label", label: "Kharcha" }, { key: "category", label: "Category" }, money("amount", "Rakam"), tag("method", "Mode")],
    },
    issues: {
      resource: "tickets", title: "Complaint / madad", one: "Complaint",
      fields: [f("subject", "Vishay", "text", { required: true, half: false }), f("priority", "Priority", "select", { options: ["LOW", "NORMAL", "HIGH"], def: "NORMAL" }), f("message", "Poori baat", "textarea", { required: true, half: false })],
      columns: [day("createdAt", "Tareekh"), { key: "subject", label: "Vishay" }, { key: "reply", label: "Jawab", nosort: true, render: (r) => r.replies?.at(-1)?.message ?? "-" }, tag("status", "Status")],
    },
    agents: {
      resource: "agents", title: "Agent", one: "Agent",
      fields: [f("name", "Naam", "text", { required: true }), f("phone", "Mobile", "tel"), f("area", "Ilaka"), f("commissionPct", "Commission %", "number"), f("active", "Chalu", "check", { def: true })],
      columns: [{ key: "name", label: "Naam" }, { key: "phone", label: "Mobile" }, { key: "area", label: "Ilaka" }, { key: "commissionPct", label: "Commission %", num: true }, { key: "active", label: "Chalu", render: (r) => (r.active ? "Haan" : "Nahi") }],
    },
    holidays: {
      resource: "holidays", title: "Chhutti ka calendar", one: "Holiday",
      fields: [f("date", "Tareekh", "date", { required: true }), f("name", "Kis liye", "text", { required: true })],
      columns: [day("date", "Tareekh"), { key: "name", label: "Kis liye" }],
    },
    vehicles: {
      resource: "vehicles", title: "Gaadi", one: "Gaadi",
      fields: [f("number", "Gaadi number", "text", { required: true }), f("name", "Naam / model", "suggest", { from: "/r/masters?kind=VEHICLE_TYPE&limit=500" }), f("status", "Status", "select", { options: ["ACTIVE", "REPAIR", "OFF"], def: "ACTIVE" }), f("insuranceUntil", "Insurance tak", "date"), f("pucUntil", "PUC tak", "date"), f("capacityKg", "Kitna vajan (kg)", "number"), f("serviceAt", "Agli service", "date")],
      columns: [{ key: "number", label: "Number" }, { key: "name", label: "Model" }, day("insuranceUntil", "Insurance"), day("pucUntil", "PUC"), { key: "capacityKg", label: "Kg", num: true }, tag("status", "Status")],
    },
    masters: {
      resource: "masters", title: "Master list", one: "Naam",
      fields: [f("kind", "Kis list mein", "select", { options: MASTER_KINDS, required: true }), f("name", "Naam", "text", { required: true }), f("active", "Chalu", "check", { def: true })],
      columns: [{ key: "name", label: "Naam" }, tag("kind", "List"), { key: "active", label: "Chalu", render: (r) => (r.active ? "Haan" : "Nahi") }],
    },
    log: {
      resource: "logs", title: "Activity log", one: "Entry", readonly: true, fields: [],
      columns: [{ key: "createdAt", label: "Kab", render: (r) => dateTime(r.createdAt) }, { key: "userName", label: "Kisne" }, tag("action", "Kaam"), { key: "entity", label: "Kis par" }, { key: "summary", label: "Detail" }],
    },
  };
}

export const CollectButton = ({ party, balance, supplier, reload }: { party: { id: string; name: string }; balance: number; supplier?: boolean; reload: () => void }) => (
  <Action
    kind="soft"
    button={supplier ? "Paisa do" : "Paisa lo"}
    title={`${party.name}: baki ${inr(balance)}`}
    fields={[{ name: "amount", label: "Rakam ₹", type: "number", required: true, def: balance > 0 ? balance : "" }, { name: "method", label: "Mode", type: "select", options: ["CASH", "UPI", "CARD", "BANK", "CHEQUE"], def: "CASH" }, { name: "reference", label: "Reference / UTR" }]}
    submit={async (v) => (await api("/money/payments", { ...v, partyId: party.id }), reload())}
  />
);
