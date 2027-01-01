export const MODULE_LABELS: Record<string, string> = {
  home: "Dashboard", pos: "Bill banao", bills: "Sab bill", returns: "Return", emi: "EMI / kist", inquiry: "Inquiry", scheme: "Scheme", kitchen: "Kitchen",
  products: "Product", stock: "Stock", warehouses: "Godown", purchase: "Purchase / GRN", transfer: "Transfer", count: "Ginti", damage: "Kharab saman", expiry: "Expiry",
  rx: "Parcha (Rx)", rent: "Kiraya", empties: "Khali bottle", production: "Production",
  jobs: "Repair job", appoint: "Appointment", assets: "Warranty / AMC", delivery: "Delivery", tracking: "Mera safar",
  customers: "Customer", suppliers: "Supplier", paisa: "Kharcha", cash: "Galla", gst: "GST", reports: "Report",
  staff: "Staff", attendance: "Haazri", salary: "Salary", roles: "Role & permission", issues: "Complaint", log: "Activity log", myplan: "Mera plan", settings: "Settings",
  sahome: "Overview", sashops: "Sab dukaan", sasubs: "Subscription", saplans: "Plan & package", salead: "Lead", tickets: "Complaint",
  portal: "Mera khata", shop: "Order karein", claim: "Return / claim",
  requests: "Return & claim", pack: "Packing", vehicles: "Gaadi", masters: "Master list", guide: "Guide",
  agents: "Agent", mywork: "Mera kaam", leaves: "Chhutti", performance: "Performance", messages: "Sandesh log", myagent: "Mera hisaab",
  sasetup: "Setup checklist", sausage: "Usage / at risk", approvals: "Approval", sasecurity: "Security log", satypes: "Business type", saweb: "Website", sasupport: "Support staff",
  saplatform: "Platform settings", sabrands: "White-label brand", saowndb: "Apna database", saaudit: "Platform log",
};

export const GROUPS: [string, string[]][] = [
  ["", ["home", "approvals", "myagent", "tracking", "portal", "shop", "claim", "sahome"]],
  ["Platform", ["sashops", "sausage", "sasecurity", "sasetup", "sasubs", "saplans", "salead", "tickets", "satypes", "saweb", "sasupport", "saplatform", "sabrands", "saowndb", "saaudit"]],
  ["Bikri", ["pos", "bills", "returns", "requests", "emi", "inquiry", "agents", "scheme", "kitchen"]],
  ["Stock & godown", ["products", "stock", "warehouses", "purchase", "transfer", "count", "damage", "expiry", "production", "rx", "rent", "empties"]],
  ["Service & delivery", ["jobs", "appoint", "assets", "pack", "delivery", "vehicles"]],
  ["Paisa", ["customers", "suppliers", "paisa", "cash", "gst", "reports"]],
  ["Team", ["mywork", "staff", "attendance", "leaves", "performance", "salary", "roles"]],
  ["Dukaan", ["issues", "log", "masters", "messages", "myplan", "settings", "guide"]],
];

export function menuFor(role: string, modules: string[]): string[] {
  if (role === "SUPERADMIN") return ["sahome", "sashops", "sausage", "sasecurity", "sasetup", "sasubs", "saplans", "salead", "tickets", "satypes", "saweb", "sasupport", "saplatform", "sabrands", "saowndb", "saaudit"];
  if (role === "SUPPORT") return ["tickets", "salead", "sashops", "sausage", "sasetup", "sabrands", "saowndb"];
  if (role === "AGENT") return ["myagent"];
  if (role === "CUSTOMER") return ["portal", "shop", "claim"];
  if (role === "SUPPLIER") return ["portal", "claim"];
  const order = GROUPS.flatMap(([, m]) => m);
  // the owner does not drive trips; that screen is for drivers
  return order.filter((m) => modules.includes(m) && !(m === "tracking" && ["OWNER", "MANAGER"].includes(role)));
}
