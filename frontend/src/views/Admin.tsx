"use client";

import { Plus } from "lucide-react";
import { Bars } from "@/components/charts";
import { DataView } from "@/components/DataView";
import { useState } from "react";
import { Action, Btn, Card, Empty, Form, Loading, Modal, Stat, Tag, useData, useRun } from "@/components/ui";
import { api, date, dateTime, inr } from "@/lib/api";
import { ImageDrop } from "@/components/ImageDrop";

export function AdminHome() {
  const { data: d, error } = useData<any>("/admin/stats");
  if (!d) return <Loading error={error} />;
  return (
    <>
      <div className="stats">
        <Stat href="/app/sashops" label="Dukaan" value={d.shops} hint={`${d.users} user`} />
        <Stat href="/app/sasubs" label="Mahine ki kamai (MRR)" value={inr(d.mrr)} tone="good" />
        <Stat href="/app/sasubs" label="Ab tak mila" value={inr(d.collected)} />
        <Stat href="/app/sasubs" label="Payment pending" value={d.pending} tone="warn" />
        <Stat href="/app/salead" label="Nayi lead" value={d.leads} />
        <Stat href="/app/tickets" label="Khuli complaint" value={d.tickets} />
      </div>
      <div className="grid2">
        <Card title="Subscription status"><Bars data={d.status} money={false} unit="Status" /></Card>
        <Card title="Kaunsi dukaan zyada"><Bars data={d.types} money={false} unit="Type" /></Card>
        <Card title="Mahine ke hisab se payment"><Bars data={d.monthly} unit="Mahina" /></Card>
      </div>
    </>
  );
}

/** `manage` is false for support staff, who can only look. */
export function AdminShops({ manage }: { manage: boolean }) {
  const { data, error, reload } = useData<any[]>("/admin/shops");
  const { data: plans } = useData<any>(manage ? "/admin/plans" : null);
  const bulk = (action: string) => (s: any) => api("/admin/shops/bulk", { ids: [s.id], action });
  const [peek, setPeek] = useState<string | null>(null);
  return (
    <Card title="Sab dukaan">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="shops" rows={data} reload={reload} status={(s) => (s.active ? s.subStatus : "BAND")}
          search={(s) => `${s.name} ${s.businessType} ${s.phone ?? ""} ${s.users[0]?.name ?? ""} ${s.users[0]?.email ?? ""}`}
          totals={[{ label: "7 din mein khatam", tone: "warn", match: (s) => s.active && new Date(s.periodEnd).getTime() - Date.now() < 7 * 86_400_000 }]}
          filters={[{ label: "Plan", get: (s) => s.plan }, { label: "Business type", get: (s) => s.businessType }]}
          columns={[
            { key: "name", label: "Dukaan", render: (s: any) => <>{s.name}<small>{s.businessType}{s.customType ? " (custom)" : ""}</small></> },
            { key: "owner", label: "Malik", value: (s) => s.users[0]?.name, render: (s: any) => <>{s.users[0]?.name}<small>{s.users[0]?.phone}</small></> },
            { key: "plan", label: "Plan" },
            { key: "subStatus", label: "Status", render: (s: any) => <><Tag>{s.subStatus}</Tag> {!s.active && <Tag>CANCELLED</Tag>} {s.deleteRequestedAt && <Tag>DELETE PENDING</Tag>}</> },
            { key: "periodEnd", label: "Kab tak", render: (s: any) => date(s.periodEnd) },
            { key: "bills", label: "Bill", num: true, value: (s) => s._count.rSale, render: (s: any) => s._count.rSale },
          ]}
          bulk={manage ? [
            { label: "30 din badhao", run: bulk("EXTEND") },
            { label: "Chalu", run: bulk("ENABLE") },
            { label: "Band", kind: "danger", confirm: "in dukaano ka login band karein?", run: bulk("DISABLE") },
          ] : []}
          actions={(s: any) => (
            <>
              <Btn kind="ghost" onClick={() => setPeek(s.id)}>Dekho</Btn>
              {manage && <>
              <Action kind="soft" button="Badlo" title={s.name} initial={s} fields={[
                { name: "plan", label: "Plan", type: "select", options: plans?.plans.map((p: any) => p.name) ?? [] },
                { name: "subStatus", label: "Status", type: "select", options: ["TRIAL", "ACTIVE", "GRACE", "EXPIRED"] },
                { name: "periodEnd", label: "Kab tak", type: "date" },
                { name: "active", label: "Login chalu", type: "check" },
              ]} submit={(v) => api(`/admin/shops/${s.id}`, v, "PATCH").then(reload)} />
              <Action kind="ghost" button="Password" title={`${s.name}: malik ka naya password`} fields={[{ name: "password", label: "Naya password (8+)", type: "password", required: true }]} submit={(v) => api(`/admin/shops/${s.id}/password`, v)} done="Password badal diya" /></>}
            </>
          )}
        />
      )}
      {peek && <ShopPeek id={peek} onClose={() => setPeek(null)} />}
    </Card>
  );
}

export function AdminBilling() {
  const { data, error, reload } = useData<any[]>("/admin/invoices");
  const run = useRun();
  const paid = (i: any) => api(`/admin/invoices/${i.id}/paid`, {});
  return (
    <Card title="Subscription payment">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="subscription" rows={data} reload={reload} status={(i) => i.status}
          totals={[{ label: "Aana baki", money: true, tone: "warn", sum: (i) => (i.status === "PENDING" ? Number(i.amount) : 0) }, { label: "Mil gaya", money: true, tone: "good", sum: (i) => (i.status === "PAID" ? Number(i.amount) : 0) }]}
          filters={[{ label: "Plan", get: (i) => i.plan }]}
          columns={[
            { key: "number", label: "No." }, { key: "tenant", label: "Dukaan", value: (i) => i.tenant.name, render: (i: any) => i.tenant.name }, { key: "plan", label: "Plan" },
            { key: "amount", label: "Rakam", num: true, render: (i: any) => inr(i.amount) }, { key: "reference", label: "UTR" },
            { key: "status", label: "Status", render: (i: any) => <Tag>{i.status}</Tag> },
          ]}
          bulk={[{ label: "Paisa mil gaya", when: (i) => i.status === "PENDING", confirm: "bank mein paisa mil gaya?", run: paid }]}
          actions={(i: any) => i.status === "PENDING" && <Btn kind="soft" onClick={async () => confirm(`${inr(i.amount)} bank mein mil gaya?`) && (await run(() => paid(i), "Plan chalu kar diya")) && reload()}>Paisa mil gaya</Btn>}
        />
      )}
    </Card>
  );
}

export function AdminPlans() {
  const { data, error, reload } = useData<any>("/admin/plans");
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="plans">
        {data.plans.map((p: any) => (
          <Card key={p.id} title={p.name}>
            <p className="price">{inr(p.price)}<small> / mahina</small></p>
            <p>{p.branches} branch · {p.staff} staff · {p.warehouses} godown</p>
            <Action kind="soft" button="Badlo" title={p.name} initial={p} fields={[{ name: "price", label: "Daam ₹", type: "number" }, { name: "branches", label: "Branch", type: "number" }, { name: "staff", label: "Staff", type: "number" }, { name: "warehouses", label: "Godown", type: "number" }, { name: "active", label: "Website par dikhe", type: "check" }]} submit={(v) => api(`/admin/plans/${p.id}`, v, "PATCH").then(reload)} />
          </Card>
        ))}
      </div>
      <Card title="Add-on package" actions={<Action button="Jodein / badlein" title="Package" fields={[{ name: "key", label: "Code (chhote akshar)", required: true }, { name: "name", label: "Naam", required: true }, { name: "price", label: "Daam ₹", type: "number", required: true }, { name: "description", label: "Kya milega", required: true }, { name: "once", label: "Sirf ek baar", type: "check" }, { name: "active", label: "Chalu", type: "check", def: true }]} submit={(v) => api("/admin/addons", v).then(reload)} />}>
        <DataView
          name="addons" rows={data.addons as any[]} status={(a) => (a.active ? "CHALU" : "BAND")}
          columns={[{ key: "key", label: "Code" }, { key: "name", label: "Naam" }, { key: "description", label: "Kya milega" }, { key: "price", label: "Daam", num: true, render: (a: any) => inr(a.price) }]}
        />
      </Card>
    </>
  );
}

const LEAD = ["NEW", "CALLED", "DEMO", "WON", "LOST"];

export function AdminLeads({ manage }: { manage: boolean }) {
  const { data, error, reload } = useData<any[]>("/admin/leads");
  const set = (status: string) => (l: any) => api(`/admin/leads/${l.id}`, { status }, "PATCH");
  return (
    <Card title="Website se aayi lead">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="lead" rows={data} reload={reload} status={(l) => l.status} empty="Abhi koi lead nahi"
          columns={[
            { key: "createdAt", label: "Din", render: (l: any) => date(l.createdAt) }, { key: "name", label: "Naam" }, { key: "phone", label: "Mobile" }, { key: "business", label: "Business" }, { key: "message", label: "Baat" },
            { key: "status", label: "Status", render: (l: any) => <Tag>{l.status}</Tag> },
          ]}
          bulk={[
            ...["CALLED", "DEMO", "WON", "LOST"].map((s) => ({ label: s, run: set(s) })),
            ...(manage ? [{ label: "Hatayein", kind: "danger" as const, confirm: "lead mita dein?", run: (l: any) => api(`/admin/leads/${l.id}`, undefined, "DELETE") }] : []),
          ]}
          actions={(l: any) => (
            <>
              <Action kind="soft" button="Badlo" title={l.name} initial={l} fields={[{ name: "status", label: "Status", type: "select", options: LEAD }, { name: "notes", label: "Note", type: "textarea" }]} submit={(v) => api(`/admin/leads/${l.id}`, v, "PATCH").then(reload)} />
              <a className="btn ghost" href={`tel:${l.phone}`}>Call</a>
            </>
          )}
        />
      )}
    </Card>
  );
}

export function AdminTickets() {
  const { data, error, reload } = useData<any[]>("/admin/tickets");
  return (
    <Card title="Dukaandaro ki complaint">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="complaint" rows={data} reload={reload} status={(t) => t.status} empty="Koi complaint nahi"
          filters={[{ label: "Priority", get: (t) => t.priority }, { label: "Dukaan", get: (t) => t.tenant.name }]}
          columns={[
            { key: "createdAt", label: "Din", render: (t: any) => date(t.createdAt) }, { key: "tenant", label: "Dukaan", value: (t) => t.tenant.name, render: (t: any) => t.tenant.name },
            { key: "subject", label: "Vishay", render: (t: any) => <>{t.subject}<small>{t.message}</small></> }, { key: "priority", label: "Priority" },
            { key: "status", label: "Status", render: (t: any) => <Tag>{t.status}</Tag> },
          ]}
          bulk={[{ label: "Band karo", when: (t) => t.status !== "CLOSED", confirm: "complaint band karein?", run: (t) => api(`/admin/tickets/${t.id}/reply`, { message: "Complaint band ki gayi.", status: "CLOSED" }) }]}
          actions={(t: any) => <Action kind="soft" button="Jawab" title={t.subject} fields={[{ name: "message", label: "Jawab", type: "textarea", required: true }, { name: "status", label: "Status", type: "select", options: ["ANSWERED", "CLOSED", "OPEN"], def: "ANSWERED" }]} submit={(v) => api(`/admin/tickets/${t.id}/reply`, v).then(reload)} />}
        />
      )}
    </Card>
  );
}

export function AdminSetup() {
  const { data, error } = useData<any[]>("/admin/setup");
  const step = (key: string, label: string) => ({ key, label, value: (s: any) => (s[key] ? "Haan" : "Nahi"), render: (s: any) => (s[key] ? "✓" : "—") });
  return (
    <Card title="Dukaano ka setup">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="setup" rows={data} status={(s) => s.status}
          totals={[{ label: "Ek bhi bill nahi", tone: "warn", match: (s) => !s.bill }]}
          filters={[{ label: "Business type", get: (s) => s.businessType }]}
          columns={[
            { key: "name", label: "Dukaan", render: (s: any) => <>{s.name}<small>{s.businessType}</small></> },
            step("product", "Product"), step("stock", "Stock"), step("customer", "Customer"), step("bill", "Bill"), step("staff", "Staff"),
            { key: "done", label: "Pura", num: true, render: (s: any) => `${s.done}/5` },
            { key: "status", label: "Status", render: (s: any) => <Tag>{s.status}</Tag> },
          ]}
          actions={(s: any) => s.phone && <a className="btn ghost" href={`tel:${s.phone}`}>Call</a>}
        />
      )}
    </Card>
  );
}

export function AdminTypes() {
  const { data, error, reload } = useData<any[]>("/admin/types");
  const { data: site, reload: reloadSite } = useData<any>("/admin/site");
  const run = useRun();
  const save = (extraTypes: string[]) => api("/admin/site", { extraTypes }, "PUT").then(() => (reload(), reloadSite()));
  const without = (name: string) => site.extraTypes.filter((t: string) => t !== name);
  return (
    <Card title="Business type master" actions={site && <Action icon={<Plus size={16} />} button="Naya type" title="Business type jodein" fields={[{ name: "name", label: "Naam", required: true }]} submit={(v) => save([...without(String(v.name)), String(v.name)])} />}>
      {!data || !site ? <Loading error={error} /> : (
        <DataView
          name="business-types" rows={data} status={(t) => t.source}
          totals={[{ label: "Use ho rahe", tone: "good", match: (t) => t.shops > 0 }]}
          filters={[{ label: "Group", get: (t) => t.group }]}
          columns={[{ key: "name", label: "Type" }, { key: "group", label: "Group" }, { key: "shops", label: "Dukaan", num: true }, { key: "source", label: "Kahan se", render: (t: any) => <Tag>{t.source}</Tag> }]}
          actions={(t: any) => (
            <>
              {t.source === "CUSTOM" && <Btn kind="soft" onClick={() => run(() => save([...site.extraTypes, t.name]), "Master mein jod diya")}>Master mein jodein</Btn>}
              {t.source === "ADDED" && <Btn kind="ghost" onClick={() => confirm(`${t.name} hatayein?`) && run(() => save(without(t.name)), "Hata diya")}>Hatayein</Btn>}
            </>
          )}
        />
      )}
    </Card>
  );
}

export function AdminSite() {
  const { data, error, reload } = useData<any>("/admin/site");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  return (
    <Card title="Website ka content" actions={<a className="btn ghost" href="/" target="_blank" rel="noreferrer">Website dekhein</a>}>
      <p className="hint">Khali chhoda to website par pehle wala likha hua hi dikhega.</p>
      <Form initial={data} submit={async (v) => (await run(() => api("/admin/site", v, "PUT"), "Website badal di")) && reload()} fields={[
        { name: "announcement", label: "Upar ki suchna" }, { name: "heroTitle", label: "Badi heading" },
        { name: "heroText", label: "Heading ke neeche", type: "textarea" }, { name: "about", label: "Hamare baare mein", type: "textarea" },
        { name: "phone", label: "Phone", half: true }, { name: "email", label: "Email", half: true },
        { name: "address", label: "Pata" }, { name: "hours", label: "Kholne ka samay" },
      ]} />
    </Card>
  );
}

export function AdminSupport() {
  const { data, error, reload } = useData<any[]>("/admin/support");
  const run = useRun();
  const drop = (u: any) => api(`/admin/support/${u.id}`, undefined, "DELETE");
  return (
    <Card title="Support staff" actions={<Action icon={<Plus size={16} />} button="Naya support login" title="Support staff" fields={[{ name: "name", label: "Naam", required: true }, { name: "email", label: "Email", type: "email", required: true }, { name: "password", label: "Password (8+)", type: "password", required: true }]} submit={(v) => api("/admin/support", v).then(reload)} />}>
      <p className="hint">Support staff sirf dukaan, lead, complaint aur setup dekh sakte hain. Plan aur paisa nahi badal sakte.</p>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="support" rows={data} reload={reload} empty="Abhi koi support staff nahi"
          columns={[{ key: "name", label: "Naam" }, { key: "email", label: "Email" }, { key: "lastLoginAt", label: "Aakhri login", render: (u: any) => date(u.lastLoginAt) }]}
          bulk={[{ label: "Hatayein", kind: "danger", confirm: "login hata dein?", run: drop }]}
          actions={(u: any) => <Btn kind="ghost" onClick={async () => confirm(`${u.name} ka login hata dein?`) && (await run(() => drop(u), "Hata diya")) && reload()}>Hatayein</Btn>}
        />
      )}
    </Card>
  );
}

/** A shop's summary, readable only while its owner allows support access. */
function ShopPeek({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useData<any>(`/admin/shops/${id}/peek`);
  return (
    <Modal title={data?.shop?.name ?? "Dukaan"} onClose={onClose} wide>
      {!data ? <Loading error={error} /> : (
        <>
          <p className="hint">Owner ne {dateTime(data.until)} tak dekhne ki ijaazat di hai. Ye dekhna dukaan ke activity log mein likha gaya.</p>
          <div className="stats">
            <Stat label="Product" value={data.counts.rProduct} /><Stat label="Bill" value={data.counts.rSale} /><Stat label="Party" value={data.counts.rParty} />
            <Stat label="User" value={data.counts.users} /><Stat label="Delivery" value={data.counts.rDelivery} />
          </div>
          <h3>Aakhri bill</h3>
          {data.bills.length ? <ul className="list">{data.bills.map((b: any) => <li key={b.number}>{b.number} · {inr(b.total)} · <Tag>{b.status}</Tag> · {dateTime(b.createdAt)}</li>)}</ul> : <Empty>Koi bill nahi</Empty>}
          <h3>Activity</h3>
          <ul className="list">{data.logs.map((l: any) => <li key={l.id}>{dateTime(l.createdAt)} · {l.userName} · {l.action} · {l.summary}</li>)}</ul>
        </>
      )}
    </Modal>
  );
}

/** Which shops use KSM, which are stuck, and who is near a plan limit. */
export function AdminUsage() {
  const { data, error, reload } = useData<any[]>("/admin/usage");
  return (
    <Card title="Usage aur at-risk dukaan">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="usage" rows={data} reload={reload} status={(s) => s.tags[0]}
          search={(s) => `${s.name} ${s.businessType}`}
          totals={[{ label: "At risk (7 din koi bill nahi)", tone: "warn", match: (s) => s.tags.includes("AT_RISK") }, { label: "Limit 80%+", match: (s) => s.tags.includes("LIMIT_80") }]}
          filters={[{ label: "Plan", get: (s) => s.plan }, { label: "Status", get: (s) => s.subStatus }]}
          columns={[
            { key: "name", label: "Dukaan", render: (s: any) => <>{s.name}<small>{s.businessType}</small></> },
            { key: "bills30", label: "Bill (30 din)", num: true },
            { key: "lastBill", label: "Aakhri bill", render: (s: any) => date(s.lastBill) },
            { key: "lastLogin", label: "Aakhri login", render: (s: any) => date(s.lastLogin) },
            { key: "limits", label: "Limit use", nosort: true, render: (s: any) => `Staff ${s.limits.staff}% · Branch ${s.limits.branches}% · Godown ${s.limits.warehouses}%` },
            { key: "tags", label: "Tag", nosort: true, render: (s: any) => s.tags.map((t: string) => <Tag key={t}>{t}</Tag>) },
          ]}
        />
      )}
    </Card>
  );
}

/** Failed logins, the IPs behind them and locked accounts. */
export function AdminSecurity() {
  const { data, error, reload } = useData<any>("/admin/security");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="stats">
        <Stat label="Galat login (7 din)" value={data.failed.length} tone={data.failed.length > 50 ? "warn" : undefined} />
        <Stat label="Lock account" value={data.locked.length} />
      </div>
      <Card title="Lock hue account">
        {data.locked.length ? (
          <ul className="list">{data.locked.map((u: any) => (
            <li key={u.id}>{u.name} · {u.email ?? u.phone} · {dateTime(u.lockedUntil)} tak <Btn kind="soft" onClick={async () => (await run(() => api(`/admin/users/${u.id}/unlock`, {}), "Unlock ho gaya")) && reload()}>Unlock</Btn></li>
          ))}</ul>
        ) : <Empty>Koi account lock nahi</Empty>}
      </Card>
      <Card title="Sabse zyada galat login wale IP">
        {data.byIp.length ? <ul className="list">{data.byIp.map((r: any) => <li key={r.ip ?? "-"}>{r.ip ?? "-"} · {r.count} baar</li>)}</ul> : <Empty>Kuch nahi</Empty>}
      </Card>
      <Card title="Galat login">
        <DataView name="failed" rows={data.failed} reload={reload} status={(r) => r.reason}
          search={(r) => `${r.login} ${r.ip}`}
          columns={[{ key: "createdAt", label: "Kab", render: (r: any) => dateTime(r.createdAt) }, { key: "login", label: "Login" }, { key: "ip", label: "IP" }, { key: "reason", label: "Wajah", render: (r: any) => <Tag>{r.reason}</Tag> }]}
        />
      </Card>
    </>
  );
}

function ImagePick({ label, value, onChange, wide }: { label: string; value?: string | null; maxKb?: number; onChange: (v: string | null) => Promise<unknown>; wide?: boolean }) {
  const run = useRun();
  return <ImageDrop label={label} value={value} wide={wide} png={!wide} maxSide={wide ? 1200 : 256} onChange={(v) => run(() => onChange(v), v ? "Save ho gaya" : "Hata diya")} />;
}

function ThemePick({ value, onPick }: { value: string; onPick: (t: string) => void }) {
  const colors: Record<string, string> = { indigo: "#4f46e5", emerald: "#0f766e", rose: "#e11d48", amber: "#b45309", slate: "#334155" };
  return (
    <div className="swatches" role="group" aria-label="Theme">
      {Object.entries(colors).map(([t, c]) => <button key={t} type="button" title={t} aria-label={t} aria-pressed={value === t} style={{ background: c }} onClick={() => onPick(t)} />)}
    </div>
  );
}

/** Everything the platform used to keep in .env: gateway, mail, SMS, name, logo, banner and theme. */
export function AdminPlatform() {
  const { data, error, reload } = useData<any>("/admin/platform");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  const save = async (body: object) => (await run(() => api("/admin/platform", body, "PUT"), "Save ho gaya")) && reload();
  const set = (yes: boolean) => (yes ? "set hai; khali chhodein to wahi rahega" : "set nahi");
  const b = data.branding;
  return (
    <>
      <Card title="Naam, logo aur theme">
        <p className="hint">Login page, pay page aur app mein yahi dikhta hai (white-label brand wale domain par us brand ka).</p>
        <ImagePick label="Logo chunein" value={b.logo} maxKb={200} onChange={(logo) => save({ branding: { logo } })} />
        <ImagePick label="Banner chunein" value={b.banner} maxKb={600} wide onChange={(banner) => save({ branding: { banner } })} />
        <ThemePick value={b.theme} onPick={(theme) => save({ branding: { theme } })} />
        <Form initial={b} label="Naam save" submit={(v) => save({ branding: { name: v.name || null, tagline: v.tagline || null, color: v.color || null } })} fields={[
          { name: "name", label: "Platform ka naam", half: true }, { name: "color", label: "Rang (#4f46e5)", half: true }, { name: "tagline", label: "Tagline" },
        ]} />
      </Card>
      <Card title="Plan ka online payment (gateway)">
        <p className="hint">Dukaanein apna plan yahin se online bharti hain; paisa aate hi plan apne aap chalu ho jaata hai. DUMMY test mode hai. Razorpay webhook ka address:</p>
        <p className="dns">{typeof location !== "undefined" ? location.origin : ""}/api/v1/public/webhooks/razorpay</p>
        <Form initial={data.gateway} label="Gateway save" submit={(v) => save({ gateway: v })} fields={[
          { name: "provider", label: "Gateway", type: "select", options: [{ value: "DUMMY", label: "Test (DUMMY)" }, { value: "RAZORPAY", label: "Razorpay" }], half: true },
          { name: "mode", label: "Mode", type: "select", options: [{ value: "TEST", label: "Test" }, { value: "LIVE", label: "Live (asli paisa)" }], half: true },
          { name: "keyId", label: "Key ID", half: true },
          { name: "keySecret", label: `Key secret (${set(data.gateway.hasKeySecret)})`, type: "password", half: true },
          { name: "webhookSecret", label: `Webhook secret (${set(data.gateway.hasWebhookSecret)})`, type: "password" },
        ]} />
      </Card>
      <Card title="Platform ka email (SMTP)">
        <p className="hint">Password reset, plan ki yaad aur suchnayein isi se jaati hain, jab dukaan ne apna email set na kiya ho. Password {set(data.smtp.hasPass)}.</p>
        <Form initial={data.smtp} label="Email save" submit={(v) => save({ smtp: v })} fields={[
          { name: "host", label: "SMTP server", half: true }, { name: "port", label: "Port", type: "number", def: 587, half: true },
          { name: "user", label: "Username", half: true }, { name: "pass", label: "Password", type: "password", half: true }, { name: "from", label: "Kis naam se jaye (email)" },
        ]} />
      </Card>
      <Card title="Platform ka SMS gateway">
        <p className="hint">{"{phone}"} aur {"{message}"} apne aap bharte hain. Key {set(data.sms.hasAuth)}.</p>
        <Form initial={data.sms} label="SMS save" submit={(v) => save({ sms: v })} fields={[
          { name: "url", label: "URL (https://...)" }, { name: "method", label: "Method", type: "select", options: ["GET", "POST"], def: "GET", half: true },
          { name: "auth", label: "Authorization header", type: "password", half: true }, { name: "body", label: "POST body (JSON)", type: "textarea" },
        ]} />
      </Card>
    </>
  );
}

const BRAND_FIELDS = [
  { name: "name", label: "Brand ka naam", required: true, half: true },
  { name: "domain", label: "Domain (billing.reseller.in)", half: true },
  { name: "theme", label: "Theme", type: "select" as const, options: ["indigo", "emerald", "rose", "amber", "slate"], def: "indigo", half: true },
  { name: "color", label: "Rang (#4f46e5)", half: true },
  { name: "supportPhone", label: "Madad ka number", half: true },
  { name: "supportEmail", label: "Madad ka email", type: "email" as const, half: true },
  { name: "footer", label: "Bill / page ke neeche line" },
  { name: "active", label: "Chalu", type: "check" as const, def: true },
];
const clean = (v: Record<string, any>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === "" ? null : x]));

/** White-label: resellers running the software under their own name and web address. */
export function AdminBrands() {
  const { data, error, reload } = useData<any[]>("/admin/brands");
  const { data: shops, reload: reloadShops } = useData<any[]>("/admin/shops");
  const run = useRun();
  const [open, setOpen] = useState<string | null>(null);
  const brand = data?.find((b) => b.id === open);
  return (
    <Card title="White-label brand" actions={<Action button={<><Plus size={15} /> Naya brand</>} title="Naya brand" fields={BRAND_FIELDS} submit={(v) => api("/admin/brands", clean(v)).then(reload)} />}>
      <p className="hint">Reseller apne naam, logo, theme aur domain se ye software bech sakta hai. Us domain par register hui dukaan apne aap brand ki hoti hai.</p>
      {!data ? <Loading error={error} /> : (
        <DataView name="brands" rows={data} reload={reload} status={(b) => (!b.active ? "BAND" : b.verifiedAt ? "VERIFIED" : b.domain ? "PENDING" : "NO_DOMAIN")}
          search={(b) => `${b.name} ${b.domain ?? ""}`}
          columns={[
            { key: "name", label: "Brand", render: (b: any) => <>{b.name}<small>{b.theme}</small></> },
            { key: "domain", label: "Domain" },
            { key: "verifiedAt", label: "Verify", render: (b: any) => (b.verifiedAt ? date(b.verifiedAt) : <Tag>PENDING</Tag>) },
            { key: "shops", label: "Dukaan", num: true },
          ]}
          actions={(b: any) => (
            <>
              <Btn kind="ghost" onClick={() => setOpen(b.id)}>Kholo</Btn>
              <Action kind="soft" button="Badlo" title={b.name} initial={b} fields={BRAND_FIELDS} submit={(v) => api(`/admin/brands/${b.id}`, clean(v), "PATCH").then(reload)} />
            </>
          )}
        />
      )}
      {brand && (
        <Modal title={brand.name} onClose={() => setOpen(null)} wide>
          <ImagePick label="Logo" value={brand.logo} maxKb={200} onChange={(logo) => api(`/admin/brands/${brand.id}`, { logo }, "PATCH").then(reload)} />
          <ImagePick label="Banner" value={brand.banner} maxKb={600} wide onChange={(banner) => api(`/admin/brands/${brand.id}`, { banner }, "PATCH").then(reload)} />
          {brand.dns && !brand.verifiedAt && (
            <>
              <p>Reseller apne domain ki DNS mein ye TXT record daale, aur domain ko is app ke server par CNAME kare:</p>
              <p className="dns">TXT · {brand.dns.name} · {brand.dns.value}</p>
              <Btn onClick={() => run(async () => (await api(`/admin/brands/${brand.id}/verify`, {}), reload()), "Domain verify ho gaya")}>Verify</Btn>
            </>
          )}
          <h3>Is brand ki dukaanein</h3>
          <ul className="list">
            {shops?.filter((s) => s.brandId === brand.id).map((s) => (
              <li key={s.id}>{s.name} <Btn kind="ghost" onClick={() => run(async () => (await api(`/admin/shops/${s.id}/brand`, { brandId: null }, "PUT"), reloadShops(), reload()), "Brand se hata diya")}>Hatao</Btn></li>
            ))}
          </ul>
          <Form label="Dukaan jodein" submit={(v) => run(async () => (await api(`/admin/shops/${v.shop}/brand`, { brandId: brand.id }, "PUT"), reloadShops(), reload()), "Dukaan brand mein jud gayi")} fields={[
            { name: "shop", label: "Dukaan", type: "select", required: true, options: (shops ?? []).filter((s) => s.brandId !== brand.id).map((s) => ({ value: s.id, label: s.name })) },
          ]} />
          <div className="row end">
            <Btn kind="danger" onClick={() => confirm(`${brand.name} brand hatayein?`) && run(async () => (await api(`/admin/brands/${brand.id}`, undefined, "DELETE"), setOpen(null), reload()), "Brand hata diya")}>Brand hatayein</Btn>
          </div>
        </Modal>
      )}
    </Card>
  );
}

const OWN_DB_STATUS: Record<string, string> = {
  REQUESTED: "Arzi aayi", SAVED: "URL save", CONNECTED: "Connect ho gaya", MIGRATED: "Tables ready",
  MOVING: "Data ja raha hai", ACTIVE: "Apne database par", RETURNING: "Wapas aa raha hai", RETURNED: "Platform par wapas", FAILED: "Ruka",
};

/** Shops that run on their own database: each step in order, with the next one highlighted. */
export function AdminOwnDb() {
  const { data, error, reload } = useData<any[]>("/admin/own-db");
  const { data: shops } = useData<any[]>("/admin/shops");
  const run = useRun();
  const [busy, setBusy] = useState<string | null>(null);
  const step = (r: any, path: string, done: string, ask?: string) => (
    <Btn kind={busy ? "ghost" : "soft"} disabled={!!busy} onClick={() => (!ask || confirm(ask)) && (setBusy(r.tenantId), run(async () => { await api(`/admin/own-db/${r.tenantId}/${path}`, {}); }, done).finally(() => { setBusy(null); reload(); }))}>{busy === r.tenantId ? "Chal raha hai..." : done.split(":")[0]}</Btn>
  );
  const urlField = { name: "url", label: "Database URL (postgresql://user:password@host:5432/naam)", required: true };
  return (
    <Card title="Apna database" actions={<Action button={<><Plus size={15} /> Dukaan jodein</>} title="Dukaan ko apna database dein" fields={[{ name: "tenantId", label: "Dukaan", type: "select", required: true, options: (shops ?? []).map((s) => ({ value: s.id, label: s.name })) }, urlField, { name: "note", label: "Note" }]} submit={(v: any) => api(`/admin/own-db/${v.tenantId}`, { url: v.url, note: v.note || undefined }, "PUT").then(reload)} />}>
      <p className="hint">Har dukaan platform ke database par chalti hai. Koi dukaan apna database chahe to kadam ek-ek karke: URL save, connection jaanch, tables banana, phir data le jana. Login, plan aur billing hamesha platform par rehte hain. Data le jaate waqt 1-2 minute dukaan mein naya bill nahi banega.</p>
      {!data ? <Loading error={error} /> : !data.length ? <Empty>Abhi kisi dukaan ne apna database nahi maanga. Upar “Dukaan jodein” se shuru karein.</Empty> : (
        <DataView name="own-db" rows={data} reload={reload} status={(r) => r.status}
          search={(r) => `${r.shop?.name ?? ""} ${r.where ?? ""}`}
          columns={[
            { key: "shop", label: "Dukaan", render: (r: any) => <>{r.shop?.name ?? r.tenantId}<small>{r.shop?.plan} {r.note ? `· ${r.note}` : ""}</small></> },
            { key: "status", label: "Haal", render: (r: any) => <><Tag>{OWN_DB_STATUS[r.status] ?? r.status}</Tag>{r.lastError && <small className="err">{r.lastError}</small>}</> },
            { key: "where", label: "Database", render: (r: any) => r.where ?? <small>URL nahi</small> },
            { key: "activatedAt", label: "Chalu", render: (r: any) => (r.activatedAt ? dateTime(r.activatedAt) : "") },
          ]}
          actions={(r: any) => (
            <>
              {!["MOVING", "ACTIVE", "RETURNING"].includes(r.status) && <Action kind="ghost" button={r.hasUrl ? "URL badlo" : "URL daalo"} title={`${r.shop?.name ?? ""}: database URL`} fields={[urlField]} submit={(v: any) => api(`/admin/own-db/${r.tenantId}`, { url: v.url }, "PUT").then(reload)} />}
              {r.hasUrl && ["SAVED", "FAILED", "REQUESTED", "CONNECTED", "RETURNED"].includes(r.status) && step(r, "test", "Connection jaanchein: database se jud gaya")}
              {["CONNECTED", "RETURNED"].includes(r.status) && step(r, "migrate", "Tables banayein: tables ready")}
              {["MIGRATED", "RETURNED"].includes(r.status) && step(r, "move", "Data le jayein: dukaan ab apne database par hai", `${r.shop?.name ?? "Dukaan"} ka saara data naye database mein jayega aur dukaan wahan chalegi. Aage badhein?`)}
              {r.status === "ACTIVE" && step(r, "return", "Wapas platform par: dukaan platform par laut aayi", "Dukaan ka data platform par wapas aayega. Uska apna database jaisa hai waisa rahega. Aage badhein?")}
            </>
          )}
        />
      )}
    </Card>
  );
}

/** Changes the platform team made outside shops. */
export function AdminAudit() {
  const { data, error, reload } = useData<any[]>("/admin/audit");
  return (
    <Card title="Platform activity log">
      {!data ? <Loading error={error} /> : (
        <DataView name="platform-audit" rows={data} reload={reload} status={(r) => r.action} search={(r) => `${r.userName} ${r.entity} ${r.summary ?? ""}`}
          columns={[
            { key: "createdAt", label: "Kab", render: (r: any) => dateTime(r.createdAt) },
            { key: "userName", label: "Kisne" },
            { key: "action", label: "Kya", render: (r: any) => <Tag>{r.action}</Tag> },
            { key: "entity", label: "Kis par" },
            { key: "summary", label: "Detail" },
          ]}
        />
      )}
    </Card>
  );
}
