/** What each plan is for, in words. Limits and feature ticks come from the server. */
export const PLAN_COPY: Record<string, { line: string; badge?: string; points: string[] }> = {
  Free: { line: "Chhoti dukaan ki shuruaat", points: ["GST bill aur return", "Product aur stock", "Customer khata aur galla", "Mobile app (PWA)"] },
  Silver: { line: "Badhti dukaan aur godown", badge: "Sabse lokpriya", points: ["Free ka sab kuch", "Purchase, expiry, batch aur transfer", "EMI, GST report aur munafa", "Staff haazri, chhutti aur salary", "Repair job aur warranty", "Email, SMS, WhatsApp"] },
  Gold: { line: "Agency, delivery aur kai branch", badge: "Sab kuch", points: ["Silver ka sab kuch", "Live GPS tracking aur driver app", "Delivery, packing, OTP aur gaadi", "Agent aur commission", "Staff performance aur review", "Unlimited branch, staff, godown"] },
};

/** Rows of the comparison table: a tick when the plan opens that screen. */
export const COMPARE: [string, string][] = [
  ["GST bill, return", "pos"], ["Product aur stock", "products"], ["Customer khata", "customers"], ["Galla / cash", "cash"], ["Purchase / GRN", "purchase"], ["Expiry aur batch", "expiry"],
  ["Kai godown, transfer", "transfer"], ["EMI / kist", "emi"], ["GST aur munafa report", "reports"], ["Staff haazri aur salary", "salary"], ["Repair job, warranty", "jobs"],
  ["SMS / WhatsApp / email", "messages"], ["Delivery aur OTP", "delivery"], ["Live GPS tracking", "tracking"], ["Agent commission", "agents"], ["Performance aur review", "performance"],
];

export const limit = (n: number) => (n > 500 ? "Unlimited" : String(n));
