"use client";

import { Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Bars } from "@/components/charts";
import { DataView } from "@/components/DataView";
import MapView from "@/components/MapView";
import { Action, Btn, Card, Empty, ExportButtons, Field, Form, Loading, SearchBox, Stat, Tabs, Tag, useData, useRun } from "@/components/ui";
import { limit, PLAN_COPY } from "@/lib/plans";
import { api, date, dateTime, inr, rupees, todayStr, waLink } from "@/lib/api";
import { CollectButton } from "@/lib/views";
import { PayLinkButton } from "@/components/PayLink";
import { ImageDrop } from "@/components/ImageDrop";
import { MODULE_LABELS } from "@/lib/nav";

export function Dues() {
  const [type, setType] = useState("CUSTOMER");
  const { data, error, reload } = useData<any[]>(`/money/dues?type=${type}`);
  const [khata, setKhata] = useState<string | null>(null);
  const supplier = type === "SUPPLIER";
  const { data: shop } = useData<any>("/account/shop");
  const rows = [...(data ?? [])].sort((a, b) => b.balance - a.balance);
  const upi = (p: any) => (shop?.upiId ? `\nUPI se bharein: upi://pay?pa=${encodeURIComponent(shop.upiId)}&pn=${encodeURIComponent(shop.name)}&am=${p.balance}&cu=INR` : "");
  return (
    <>
      <Tabs tabs={[["CUSTOMER", "Lena hai (customer)"], ["SUPPLIER", "Dena hai (supplier)"]]} value={type} onChange={(v) => (setType(v), setKhata(null))} />
      {khata && <Khata id={khata} close={() => setKhata(null)} />}
      <Card title="Khata">
        {!data ? <Loading error={error} /> : (
          <DataView
            key={type} name={supplier ? "dena" : "lena"} rows={rows}
            totals={[
              { label: "Kul baki", money: true, tone: "warn", sum: (p) => Math.max(0, p.balance) },
              { label: "Advance jama", money: true, tone: "good", sum: (p) => Math.max(0, -p.balance) },
              { label: "Hisaab barabar", match: (p) => p.balance === 0 },
              ...(supplier ? [] : [{ label: "30 din se purana", tone: "warn" as const, match: (p: any) => p.dueDays > 30 }, { label: "Limit paar", tone: "warn" as const, match: (p: any) => p.overLimit }]),
            ]}
            columns={[
              { key: "name", label: "Naam" }, { key: "phone", label: "Mobile" },
              { key: "balance", label: "Baki", num: true, render: (p: any) => <b className={p.balance > 0 ? "err" : ""}>{inr(p.balance)}</b> },
              ...(supplier ? [] : [{ key: "dueDays", label: "Kitne din", num: true, render: (p: any) => (p.dueDays ? <span className={p.dueDays > 30 ? "err" : ""}>{p.dueDays} din</span> : "-") }]),
            ]}
            actions={(p: any) => (
              <>
                <CollectButton party={p} balance={p.balance} supplier={supplier} reload={reload} />
                <Btn kind="ghost" onClick={() => setKhata(p.id)}>Hisaab</Btn>
                {!supplier && p.balance > 0 && p.phone && <a className="btn ghost" target="_blank" rel="noreferrer" href={waLink(p.phone, `Namaste ${p.name} ji, aapka ${inr(p.balance)} baki hai. Kripya jama karein.${upi(p)}`)}>Yaad dilao</a>}
                {!supplier && p.balance > 0 && <PayLinkButton partyId={p.id} phone={p.phone} label="Online link" />}
              </>
            )}
          />
        )}
      </Card>
    </>
  );
}

function Khata({ id, close }: { id: string; close: () => void }) {
  const { data, error } = useData<any>(`/money/khata/${id}`);
  return (
    <Card title={data ? `Hisaab: ${data.party.name}` : "Hisaab"} actions={<><Btn kind="ghost" onClick={close}>Band</Btn>{data && <ExportButtons name={`khata-${data.party.name}`} title={`Khata: ${data.party.name}`} rows={() => data.entries} />}</>}>
      {!data ? <Loading error={error} /> : (
        <>
          {data.entries.map((e: any, i: number) => <p key={i} className="line"><span>{date(e.at)} · {e.label}</span><b className={e.amount < 0 ? "good" : ""}>{inr(e.amount)}</b></p>)}
          <p className="line big"><span>Baki</span><b>{inr(data.balance)}</b></p>
        </>
      )}
    </Card>
  );
}

export function Cash({ modules }: { modules: string[] }) {
  const link = linker(modules);
  const [day, setDay] = useState(todayStr());
  const { data: d, error, reload } = useData<any>(`/money/cash?date=${day}`);
  return (
    <Card title="Galla / cash" actions={<input type="date" value={day} max={todayStr()} onChange={(e) => setDay(e.target.value)} aria-label="Din" />}>
      {!d ? <Loading error={error} /> : (
        <>
          <div className="stats">
            <Stat href={link("bills")} label="Cash aaya" value={inr(d.cashIn)} tone="good" />
            <Stat href={link("suppliers")} label="Cash gaya" value={inr(d.cashOut)} />
            <Stat href={link("paisa")} label="Kharcha" value={inr(d.expense)} />
            <Stat label="Galle mein hona chahiye" value={inr(d.expected)} tone="warn" />
          </div>
          {d.byMethod.map((m: any) => <p key={m.direction + m.method} className="line"><span>{m.direction === "IN" ? "Mila" : "Diya"} · {m.method}</span><b>{inr(m.amount)}</b></p>)}
          {d.closed ? (
            <p className="hint">Din band: gina {inr(d.closed.counted)}, farq {inr(Number(d.closed.counted) - Number(d.closed.expected))} {d.closed.reason}</p>
          ) : null}
          {day === todayStr() && <Action button="Din band karo" title="Galla ginein" fields={[{ name: "counted", label: "Asli cash ₹", type: "number", required: true }, { name: "reason", label: "Farq ho to wajah" }]} submit={(v) => api("/money/cash/close", v).then(reload)} />}
        </>
      )}
    </Card>
  );
}

const linker = (modules: string[]) => (m: string) => (modules.includes(m) ? `/app/${m}` : undefined);

function useRange() {
  const [from, setFrom] = useState(() => todayStr().slice(0, 8) + "01");
  const [to, setTo] = useState(todayStr);
  return {
    query: `?from=${from}&to=${to}`,
    inputs: <><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="Se" /><input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="Tak" /></>,
  };
}

export function Gst({ modules }: { modules: string[] }) {
  const range = useRange();
  const { data, error } = useData<any>(`/reports/gst${range.query}`);
  const link = linker(modules);
  return (
    <Card title="GST hisaab" actions={range.inputs}>
      {!data ? <Loading error={error} /> : (
        <>
          <div className="stats"><Stat href={link("bills")} label="Taxable bikri" value={inr(data.taxable)} /><Stat href={link("bills")} label="GST" value={inr(data.tax)} /><Stat href={link("bills")} label="Bill" value={data.bills} /><Stat label="CGST + SGST" value={inr(data.cgst + data.sgst)} /><Stat label="IGST (doosre state)" value={inr(data.igst)} /><Stat label="GSTIN wale (B2B)" value={inr(data.b2b)} /><Stat label="Aam grahak (B2C)" value={inr(data.b2c)} /></div>
          <DataView
            name="gst" rows={data.rows.map((r: any) => ({ ...r, id: String(r.rate) })) as any[]} empty="Is samay koi bikri nahi"
            totals={[{ label: "CGST", money: true, sum: (r) => Number(r.cgst) }, { label: "SGST", money: true, sum: (r) => Number(r.sgst) }]}
            columns={[
              { key: "rate", label: "Rate", render: (r: any) => `${r.rate}%` },
              { key: "taxable", label: "Taxable", num: true, render: (r: any) => inr(r.taxable) },
              { key: "cgst", label: "CGST", num: true, render: (r: any) => inr(r.cgst) },
              { key: "sgst", label: "SGST", num: true, render: (r: any) => inr(r.sgst) },
            ]}
          />
          <h3>HSN ke hisab se</h3>
          <DataView
            name="gst-hsn" rows={data.hsn.map((h: any) => ({ ...h, id: h.hsn })) as any[]} empty="Is samay koi bikri nahi"
            columns={[
              { key: "hsn", label: "HSN" },
              { key: "taxable", label: "Taxable", num: true, render: (r: any) => inr(r.taxable) },
              { key: "tax", label: "GST", num: true, render: (r: any) => inr(r.tax) },
            ]}
          />
          <p className="hint">Ye bikri ka andaza hai. Return file karne se pehle apne CA se milaan karein.</p>
        </>
      )}
    </Card>
  );
}

export function Reports({ modules }: { modules: string[] }) {
  const link = linker(modules);
  const range = useRange();
  const { data, error } = useData<any>(`/reports/profit${range.query}`);
  return (
    <>
      <div className="toolbar">{range.inputs}</div>
      {!data ? <Loading error={error} /> : (
        <>
          <div className="stats">
            <Stat href={link("bills")} label="Bikri (bina GST)" value={inr(data.revenue)} hint={`${data.bills} bill`} />
            <Stat href={link("stock")} label="Maal ki laagat" value={inr(data.cost)} />
            <Stat href={link("bills")} label="Gross munafa" value={inr(data.gross)} tone="good" />
            <Stat href={link("paisa")} label="Kharcha" value={inr(data.expense)} />
            <Stat href={link("cash")} label="Shuddh munafa" value={inr(data.net)} tone={data.net < 0 ? "warn" : "good"} />
          </div>
          <div className="grid2">
            <Card title="Din ke hisab se bikri" actions={<ExportButtons name="daily-sales" title="Din ke hisab se bikri" rows={() => data.daily} />}><Bars data={data.daily.slice(-15)} unit="Din" /></Card>
            <Card title="Kharcha kahan gaya"><Bars data={data.expenses} unit="Category" /></Card>
          </div>
        </>
      )}
    </>
  );
}

const staffFields = (roles: string[], editing: boolean): Field[] => [
  { name: "name", label: "Naam", required: true, half: true },
  { name: "role", label: "Role", type: "select", options: roles, required: true, half: true },
  { name: "phone", label: "Mobile", type: "tel", half: true },
  { name: "email", label: "Email", type: "email", half: true },
  { name: "password", label: editing ? "Naya password (khali = wahi)" : "Password (8+)", type: "password", required: !editing, half: true },
  { name: "salary", label: "Mahine ki salary ₹", type: "number", half: true },
  { name: "partyId", label: "Customer / supplier khata (portal login ke liye)", type: "select", from: "/r/customers?limit=1000" },
  { name: "agentId", label: "Agent (AGENT role ke liye)", type: "select", from: "/agents/list" },
];

export function Staff() {
  const { data, error, reload } = useData<any[]>("/staff");
  const { data: r } = useData<any>("/staff/roles");
  const run = useRun();
  const roles = r ? Object.keys(r.roles) : [];
  const save = (id: string | null, v: any) => {
    const body = { ...v };
    if (!body.password) delete body.password;
    return api(id ? `/staff/${id}` : "/staff", body, id ? "PATCH" : "POST").then(reload);
  };
  const other = (u: any) => u.role !== "OWNER";
  const drop = (u: any) => api("/staff/bulk-delete", { ids: [u.id] });
  return (
    <Card title="Staff aur login" actions={
      <>
        <Action icon={<Plus size={16} />} button="Naya login" title="Staff / portal login" fields={staffFields(roles, false)} submit={(v) => save(null, v)} />
        <Action kind="ghost" button="Supplier portal" title="Supplier ka login" fields={[{ name: "partyId", label: "Supplier", type: "select", from: "/r/suppliers?limit=1000", required: true }, { name: "name", label: "Naam", required: true }, { name: "email", label: "Email", type: "email" }, { name: "phone", label: "Mobile", type: "tel" }, { name: "password", label: "Password (8+)", type: "password", required: true }]} submit={(v) => save(null, { ...v, role: "SUPPLIER" })} />
      </>
    }>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="staff" rows={data} reload={reload} status={(u) => (u.active ? "CHALU" : "BAND")}
          filters={[{ label: "Role", get: (u) => u.role }]}
          totals={[{ label: "Kabhi login nahi", tone: "warn", match: (u) => !u.lastLoginAt }, { label: "Mahine ki salary", money: true, sum: (u) => Number(u.salary ?? 0) }]}
          columns={[
            { key: "name", label: "Naam" }, { key: "role", label: "Role", render: (u: any) => <Tag>{u.role}</Tag> },
            { key: "phone", label: "Mobile" }, { key: "email", label: "Email" },
            { key: "lastLoginAt", label: "Aakhri login", render: (u: any) => dateTime(u.lastLoginAt) },
            { key: "active", label: "Chalu", value: (u) => (u.active ? "Haan" : "Band"), render: (u: any) => (u.active ? "Haan" : "Band") },
          ]}
          bulk={[
            { label: "Login chalu", when: other, run: (u) => api(`/staff/${u.id}`, { active: true }, "PATCH") },
            { label: "Login band", when: other, confirm: "login band karein?", run: (u) => api(`/staff/${u.id}`, { active: false }, "PATCH") },
            { label: "Hatayein", kind: "danger", when: other, confirm: "login hata dein?", run: drop },
          ]}
          actions={(u: any) => other(u) && (
            <>
              <Action kind="soft" button="Badlo" title={u.name} initial={u} fields={[...staffFields(roles, true), { name: "active", label: "Login chalu", type: "check" }]} submit={(v) => save(u.id, v)} />
              <Btn kind="ghost" onClick={async () => confirm(`${u.name} ka login hata dein?`) && (await run(() => drop(u), "Hata diya")) && reload()}><Trash2 size={15} /></Btn>
            </>
          )}
        />
      )}
    </Card>
  );
}

export function Roles() {
  const { data, error, reload } = useData<any>("/staff/roles");
  const [role, setRole] = useState("MANAGER");
  const [mine, setMine] = useState<string[]>([]);
  const run = useRun();
  useEffect(() => setMine(data?.roles[role] ?? []), [data, role]);
  if (!data) return <Loading error={error} />;
  const portal = role === "CUSTOMER" || role === "SUPPLIER";
  return (
    <Card title="Role aur permission" actions={
      <>
        <Action kind="ghost" button="Naya role" title="Apna role banayein" fields={[{ name: "role", label: "Naam (A-Z, _)", required: true }]} submit={(v) => { const name = String(v.role).toUpperCase().replace(/[^A-Z0-9_]+/g, "_"); return api("/staff/roles", { role: name, modules: [] }, "PUT").then(() => (reload(), setRole(name))); }} />
        {!data.defaults.includes(role) && <Btn kind="danger" onClick={async () => (await run(() => api(`/staff/roles/${role}`, undefined, "DELETE"), "Role hataya")) && (setRole("MANAGER"), reload())}>Role hatayein</Btn>}
      </>
    }>
      <div className="chips">{Object.keys(data.roles).map((r) => <button key={r} type="button" aria-pressed={r === role} onClick={() => setRole(r)}>{r}</button>)}</div>
      {portal ? <Empty>Ye portal login hai: sirf apna khata aur order dikhta hai.</Empty> : (
        <>
          {Object.entries(data.groups as Record<string, string[]>).map(([g, mods]) => {
            const open = mods.filter((m) => data.enabled.includes(m));
            return open.length ? (
              <fieldset key={g} className="perms">
                <legend>{g}</legend>
                {open.map((m) => (
                  <label key={m}><input type="checkbox" checked={mine.includes(m)} onChange={(e) => setMine(e.target.checked ? [...mine, m] : mine.filter((x) => x !== m))} /> {MODULE_LABELS[m] ?? m}</label>
                ))}
              </fieldset>
            ) : null;
          })}
          <Btn onClick={async () => (await run(() => api("/staff/roles", { role, modules: mine }, "PUT"), "Permission save")) && reload()}>Save karein</Btn>
        </>
      )}
    </Card>
  );
}

const MARKS: [string, string][] = [["PRESENT", "Haazir"], ["HALF", "Aadha"], ["LEAVE", "Chhutti"], ["ABSENT", "Gair"]];

export function Attendance() {
  const [day, setDay] = useState(todayStr());
  const [only, setOnly] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const { data: staff, error } = useData<any[]>("/staff");
  const { data: marks, reload } = useData<any[]>(`/staff/attendance?month=${day.slice(0, 7)}`);
  const run = useRun();
  if (!staff) return <Loading error={error} />;
  const list = staff.filter((u) => !["OWNER", "CUSTOMER", "SUPPLIER"].includes(u.role));
  const markOf = (id: string) => marks?.find((m) => m.userId === id && m.date === day)?.status ?? "NONE";
  const shown = list.filter((u) => (!only || markOf(u.id) === only) && `${u.name} ${u.role}`.toLowerCase().includes(q.toLowerCase()));
  const mark = async (ids: string[], status: string) =>
    (await run(async () => {
      for (const userId of ids) await api("/staff/attendance", { userId, date: day, status });
    })) && (setSel([]), reload());
  return (
    <Card title="Haazri" actions={<input type="date" value={day} max={todayStr()} onChange={(e) => e.target.value && (setDay(e.target.value), setSel([]))} aria-label="Din" />}>
      <div className="stats mini">
        <Stat label="Sab staff" value={list.length} active={!only} onClick={() => setOnly("")} />
        {[...MARKS, ["NONE", "Nahi lagi"] as [string, string]].map(([v, l]) => <Stat key={v} label={l} value={list.filter((u) => markOf(u.id) === v).length} active={only === v} onClick={() => setOnly(only === v ? "" : v)} />)}
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Naam ya role" />
        <Btn kind="ghost" onClick={() => setSel(sel.length === shown.length ? [] : shown.map((u) => u.id))}>Sab chunein</Btn>
      </div>
      {sel.length > 0 && <div className="bulkbar"><b>{sel.length} chune</b>{MARKS.map(([v, l]) => <Btn key={v} kind="soft" onClick={() => mark(sel, v)}>{l}</Btn>)}</div>}
      {!list.length && <Empty>Pehle staff jodein</Empty>}
      {shown.map((u) => (
        <div key={u.id} className="line">
          <label><input type="checkbox" checked={sel.includes(u.id)} onChange={(e) => setSel(e.target.checked ? [...sel, u.id] : sel.filter((x) => x !== u.id))} /> {u.name} <small>{u.role}</small></label>
          <Tabs tabs={MARKS} value={markOf(u.id)} onChange={(status) => mark([u.id], status)} />
        </div>
      ))}
    </Card>
  );
}

export function Salary() {
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const { data, error, reload } = useData<any[]>(`/staff/salary?month=${month}`);
  const pay = (s: any, amount: number, method: string) => api("/staff/salary/pay", { userId: s.userId, month, amount, method });
  const advance = (s: any, v: any) => api("/staff/salary/advance", { ...v, userId: s.userId, month }).then(reload);
  return (
    <Card title="Salary" actions={<input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mahina" />}>
      {!data ? <Loading error={error} /> : (
        <DataView
          key={month} name="salary" rows={data.map((s) => ({ ...s, id: s.userId })) as any[]} reload={reload} empty="Staff mein salary bharein"
          status={(s) => (s.paidAt ? "PAID" : "DUE")}
          totals={[{ label: "Dena baki", money: true, tone: "warn", sum: (s) => (s.paidAt ? 0 : Number(s.payable)) }, { label: "Advance diya", money: true, sum: (s) => Number(s.advance) }, { label: "Kul banta hai", money: true, sum: (s) => Number(s.earned) }]}
          filters={[{ label: "Role", get: (s) => s.role }]}
          columns={[
            { key: "name", label: "Naam" }, { key: "role", label: "Role" },
            { key: "salary", label: "Salary", num: true, render: (s: any) => inr(s.salary) },
            { key: "absent", label: "Gair din", num: true },
            { key: "earned", label: "Banta hai", num: true, render: (s: any) => inr(s.earned) },
            { key: "advance", label: "Advance", num: true, render: (s: any) => inr(s.advance) },
            { key: "payable", label: "Dena", num: true, render: (s: any) => inr(s.paidAt ? 0 : s.payable) },
            { key: "paidAt", label: "Status", render: (s: any) => <Tag>{s.paidAt ? "PAID" : "DUE"}</Tag> },
          ]}
          bulk={[{ label: "Cash salary do", when: (s) => !s.paidAt && Number(s.payable) > 0, confirm: "cash salary de di?", run: (s) => pay(s, s.payable, "CASH") }]}
          actions={(s: any) => !s.paidAt && (
            <>
            <Action kind="ghost" button="Advance" title={`${s.name}: advance`} fields={[{ name: "amount", label: "Rakam ₹", type: "number", required: true }, { name: "method", label: "Mode", type: "select", options: ["CASH", "UPI", "BANK"], def: "CASH" }]} submit={(v) => advance(s, v)} />
            <Action kind="soft" button="Salary do" title={s.name} fields={[{ name: "amount", label: "Rakam ₹", type: "number", required: true, def: s.payable }, { name: "method", label: "Mode", type: "select", options: ["CASH", "UPI", "BANK"], def: "CASH" }]} submit={(v) => pay(s, Number(v.amount), String(v.method)).then(reload)} />
            </>
          )}
        />
      )}
    </Card>
  );
}

export function Settings({ onSaved, owner }: { onSaved: () => void; owner: boolean }) {
  const { data: shop, error, reload } = useData<any>("/account/shop");
  const { data: r } = useData<any>("/staff/roles");
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [mods, setMods] = useState<string[] | null>(null);
  const run = useRun();
  if (!shop) return <Loading error={error} />;
  const at = pos ?? (shop.lat != null ? { lat: shop.lat, lng: shop.lng } : null);
  const chosen = mods ?? shop.modules;
  const save = async (body: object) => (await run(() => api("/account/shop", body, "PATCH"), "Save ho gaya")) && (reload(), onSaved());
  return (
    <>
      <Card title="Dukaan ki jaankari">
        <Form initial={shop} submit={save} fields={[
          { name: "name", label: "Dukaan ka naam", required: true, half: true }, { name: "businessType", label: "Business type", required: true, half: true },
          { name: "phone", label: "Phone", half: true }, { name: "gstin", label: "GSTIN", half: true }, { name: "upiId", label: "UPI ID", half: true },
          { name: "deliveryRadiusKm", label: "Delivery radius (km)", type: "number", required: true, half: true }, { name: "email", label: "Dukaan ka email", type: "email", half: true },
          { name: "whatsapp", label: "WhatsApp number", type: "tel", half: true }, { name: "state", label: "State (GST ke liye)", half: true }, { name: "address", label: "Pata", type: "textarea" },
        ]} />
      </Card>
      <Branding shop={shop} save={save} />
      {owner && <Messaging />}
      {owner && <PaymentGateway />}
      {owner && <MyDomain />}
      {owner && <ShopRules />}
      {owner && <SupportAccess shop={shop} reload={reload} />}
      {owner && <OwnDatabase />}
      {owner && <DeleteShop shop={shop} reload={reload} />}
      <Card title="Dukaan ki location" actions={
        <>
          <Btn kind="ghost" onClick={() => navigator.geolocation?.getCurrentPosition((p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }))}>Meri location</Btn>
          <Btn disabled={!pos} onClick={() => save(pos!)}>Location save</Btn>
        </>
      }>
        <p className="hint">Map par tap karke dukaan chunein. Delivery radius isi se naapa jata hai.</p>
        <MapView pins={at ? [{ ...at, label: shop.name, kind: "shop" }] : []} radiusKm={shop.deliveryRadiusKm} onPick={(lat, lng) => setPos({ lat, lng })} />
      </Card>
      {r && (
        <Card title="Kaunse module chahiye" actions={<Btn disabled={!mods} onClick={() => save({ modules: chosen })}>Save</Btn>}>
          {Object.entries(r.groups as Record<string, string[]>).map(([g, list]) => (
            <fieldset key={g} className="perms">
              <legend>{g}</legend>
              {list.map((m) => <label key={m}><input type="checkbox" checked={chosen.includes(m)} onChange={(e) => setMods(e.target.checked ? [...chosen, m] : chosen.filter((x: string) => x !== m))} /> {MODULE_LABELS[m] ?? m}</label>)}
            </fieldset>
          ))}
        </Card>
      )}
      <Card title="Password badlein">
        <Form label="Password badlein" submit={(v) => run(() => api("/auth/password", v), "Password badal gaya")} fields={[{ name: "current", label: "Purana password", type: "password", required: true, half: true }, { name: "next", label: "Naya password (8+)", type: "password", required: true, half: true }]} />
      </Card>
    </>
  );
}

export function MyPlan() {
  const { data, error, reload } = useData<any>("/account/plan");
  const [yearly, setYearly] = useState("0");
  const [addons, setAddons] = useState<string[]>([]);
  const run = useRun();
  if (!data) return <Loading error={error} />;
  const { shop, plans, invoices, usage } = data;
  const left = Math.ceil((new Date(shop.periodEnd).getTime() - Date.now()) / 86_400_000);
  const amount = (price: number) => {
    const monthly = price + data.addons.filter((a: any) => addons.includes(a.key) && !a.once).reduce((t: number, a: any) => t + Number(a.price), 0);
    const once = data.addons.filter((a: any) => addons.includes(a.key) && a.once).reduce((t: number, a: any) => t + Number(a.price), 0);
    return (yearly === "1" ? monthly * 10 : monthly) + once;
  };
  return (
    <>
      <div className="stats">
        <Stat label="Plan" value={shop.plan} hint={<Tag>{shop.subStatus}</Tag>} />
        <Stat label="Din baki" value={left > 3650 ? "Hamesha" : Math.max(0, left)} hint={left > 3650 ? "Free plan" : date(shop.periodEnd)} tone={left < 7 ? "warn" : "good"} />
        <Stat label="Staff" value={usage.staff} />
        <Stat label="Branch / godown" value={`${usage.branches} / ${usage.warehouses}`} />
      </div>
      <Tabs tabs={[["0", "Har mahina"], ["1", "Saal ka, 2 mahine free"]]} value={yearly} onChange={setYearly} />
      <div className="chips">
        {data.addons.map((a: any) => (
          <button key={a.key} type="button" aria-pressed={addons.includes(a.key)} title={a.description} onClick={() => setAddons(addons.includes(a.key) ? addons.filter((x) => x !== a.key) : [...addons, a.key])}>
            {a.name} +{inr(a.price)}{a.once ? " (ek baar)" : ""}
          </button>
        ))}
      </div>
      <div className="plans">
        {plans.map((p: any) => (
          <Card key={p.id} title={p.name} className={`price-card ${p.name.toLowerCase()} ${p.name === shop.plan ? "on" : ""}`}>
            <p className="price">{rupees(amount(Number(p.price)))}<small> / {yearly === "1" ? "saal" : "mahina"}</small></p>
            <p className="limits">{limit(p.branches)} branch · {limit(p.staff)} staff · {limit(p.warehouses)} godown</p>
            <ul>{PLAN_COPY[p.name]?.points.map((x) => <li key={x}><Check size={15} />{x}</li>)}</ul>
            <Btn onClick={async () => (await run(() => api("/account/plan", { plan: p.name, addons, yearly: yearly === "1" }), Number(p.price) || addons.length ? "Invoice ban gaya. Neeche Online pay dabayein ya UPI ka UTR bharein." : "Free plan chalu ho gaya")) && (Number(p.price) || addons.length ? reload() : location.reload())}>{p.name === shop.plan && shop.subStatus !== "TRIAL" ? "Renew karein" : "Ye plan lo"}</Btn>
          </Card>
        ))}
      </div>
      <Card title="Invoice">
        {data.upi && <p className="hint">UPI se bhejein: <b>{data.upi}</b>, phir UTR number yahan likhein.</p>}
        <DataView
          name="mere-invoice" rows={invoices as any[]} status={(i) => i.status} empty="Abhi koi invoice nahi"
          totals={[{ label: "Baki bharna", money: true, tone: "warn", sum: (i) => (i.status === "PENDING" ? Number(i.amount) : 0) }, { label: "Bhar diya", money: true, tone: "good", sum: (i) => (i.status === "PAID" ? Number(i.amount) : 0) }]}
          columns={[
            { key: "number", label: "No." }, { key: "plan", label: "Plan" },
            { key: "amount", label: "Rakam", num: true, render: (i: any) => inr(i.amount) },
            { key: "createdAt", label: "Din", render: (i: any) => date(i.createdAt) },
            { key: "reference", label: "UTR" },
            { key: "status", label: "Status", render: (i: any) => <Tag>{i.status}</Tag> },
          ]}
          actions={(i: any) => i.status === "PENDING" && (
            <>
              <Btn onClick={() => run(async () => { const p = await api(`/account/invoices/${i.id}/pay`, {}); location.assign(p.url); })}>Online pay</Btn>
              <Action kind="soft" button="UTR bharo" title={i.number} fields={[{ name: "reference", label: "UTR / transaction no.", required: true }]} submit={(v) => api(`/account/invoices/${i.id}/reference`, v).then(reload)} />
            </>
          )}
        />
      </Card>
    </>
  );
}

/** Logo and licence numbers printed on every bill. */
function Branding({ shop, save }: { shop: any; save: (body: object) => Promise<unknown> }) {
  const t = shop.businessType.toLowerCase();
  const licences: [string, string][] = [
    ...(/medical|pharma|surgical|veterinary/.test(t) ? [["drugLicence", "Drug licence no."] as [string, string]] : []),
    ...(/food|kirana|grocery|bakery|sweet|dairy|milk|restaurant|cafe|hotel|meat|chicken|fish/.test(t) ? [["fssai", "FSSAI no."] as [string, string]] : []),
    ["licence", "Dukaan / trade licence no."],
  ];
  return (
    <Card title="Logo aur licence">
      <div className="row wrap">
        {shop.logo && <img className="logo-img" src={shop.logo} alt="Logo" />}
        <ImageDrop label="Dukaan ka logo (bill par chhapta hai)" value={shop.logo} png maxSide={256} onChange={(logo) => save({ logo })} />
        {shop.logo && <Btn kind="ghost" onClick={() => save({ logo: null })}>Logo hatayein</Btn>}
      </div>
      <Form initial={shop.legal} submit={(v) => save({ legal: Object.fromEntries(Object.entries(v).filter(([, x]) => x)) })} fields={licences.map(([name, label]) => ({ name, label, half: true }))} />
    </Card>
  );
}

/** The shop's own email, SMS and WhatsApp accounts. Passwords are never shown again. */
function Messaging() {
  const { data, error, reload } = useData<any>("/comms/settings");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  const put = async (body: object) => (await run(() => api("/comms/settings", body, "PUT"), "Save ho gaya")) && reload();
  const set = (yes: boolean) => (yes ? "set hai; khali chhodein to wahi rahega" : "set nahi");
  return (
    <Card title="Email, SMS aur WhatsApp" actions={
      <Action kind="ghost" button="Test bhejein" title="Test sandesh" fields={[{ name: "channel", label: "Kisse", type: "select", options: ["EMAIL", "SMS", "WHATSAPP"], def: "EMAIL", required: true }, { name: "to", label: "Email ya mobile", required: true }]} submit={async (v) => { const r = await api("/comms/test", v); if (!r.ok) throw new Error(r.error); }} done="Test sandesh chala gaya" />
    }>
      <h3>Email (SMTP)</h3>
      <p className="hint">Gmail ke liye: smtp.gmail.com, port 587 aur “App password”. Password {set(data.smtp.hasPass)}.</p>
      <Form initial={data.smtp} submit={(v) => put({ smtp: v })} fields={[
        { name: "host", label: "SMTP server", half: true }, { name: "port", label: "Port", type: "number", def: 587, half: true },
        { name: "user", label: "Username", half: true }, { name: "pass", label: "Password", type: "password", half: true }, { name: "from", label: "Kis naam se jaye (email)" },
      ]} />
      <h3>SMS gateway</h3>
      <p className="hint">Apne SMS company ka URL dein; {"{phone}"} aur {"{message}"} apne aap bharte hai. Key {set(data.sms.hasAuth)}.</p>
      <Form initial={data.sms} submit={(v) => put({ sms: v })} fields={[
        { name: "url", label: "URL (https://...)" }, { name: "method", label: "Method", type: "select", options: ["GET", "POST"], def: "GET", half: true },
        { name: "auth", label: "Authorization header", type: "password", half: true }, { name: "body", label: "POST body (JSON)", type: "textarea" },
      ]} />
      <h3>WhatsApp Business API (Meta)</h3>
      <p className="hint">Token {set(data.whatsapp.hasToken)}. Meta sirf 24 ghante ke andar baat kar chuke customer ko sada message bhejne deta hai; baaki ke liye unka approved template chahiye.</p>
      <Form initial={data.whatsapp} submit={(v) => put({ whatsapp: v })} fields={[{ name: "phoneId", label: "Phone number ID", half: true }, { name: "token", label: "Access token", type: "password", half: true }]} />
      <h3>Apne aap bhejna</h3>
      <Form initial={data} submit={(v) => put({ autoBill: !!v.autoBill, autoOtp: !!v.autoOtp, lowStockEmail: !!v.lowStockEmail })} fields={[
        { name: "autoBill", label: "Har bill customer ko bhejein", type: "check" },
        { name: "autoOtp", label: "Delivery nikalte hi OTP aur tracking link bhejein", type: "check" },
        { name: "lowStockEmail", label: "Kam stock ki list roz mujhe email karein", type: "check" },
      ]} />
    </Card>
  );
}

/** The shop's own payment gateway, so customers can pay bills and khata online. */
function PaymentGateway() {
  const { data, error, reload } = useData<any>("/comms/gateway");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  const set = (yes: boolean) => (yes ? "set hai; khali chhodein to wahi rahega" : "set nahi");
  return (
    <Card title="Online payment (gateway)">
      <p className="hint">
        &ldquo;DUMMY&rdquo; test mode hai: asli paisa nahi katta, par bill aur khata ka poora flow chalta hai. Asli payment ke liye Razorpay account ki key yahan bharein aur
        Razorpay dashboard ke webhook mein ye address daalein:
      </p>
      <p className="dns">{data.webhookUrl}</p>
      <Form initial={data} label="Gateway save" submit={(v) => run(async () => (await api("/comms/gateway", v, "PUT"), reload()), "Gateway save ho gaya")} fields={[
        { name: "provider", label: "Gateway", type: "select", options: [{ value: "DUMMY", label: "Test (DUMMY)" }, { value: "RAZORPAY", label: "Razorpay" }], half: true },
        { name: "mode", label: "Mode", type: "select", options: [{ value: "TEST", label: "Test" }, { value: "LIVE", label: "Live (asli paisa)" }], half: true },
        { name: "keyId", label: "Key ID", half: true },
        { name: "keySecret", label: `Key secret (${set(data.hasKeySecret)})`, type: "password", half: true },
        { name: "webhookSecret", label: `Webhook secret (${set(data.hasWebhookSecret)})`, type: "password" },
      ]} />
    </Card>
  );
}

/** The shop on its own web address, e.g. billing.meradukaan.in. */
function MyDomain() {
  const { data, error, reload } = useData<any>("/account/domain");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  return (
    <Card title="Apna domain">
      {data.brand && <p className="hint">Aapki dukaan <b>{data.brand.name}</b> brand ke saath hai.</p>}
      <p className="hint">Apne domain par login aur bill page khulega, aapke naam aur logo ke saath.</p>
      <Form initial={{ domain: data.domain ?? "" }} label="Domain save" submit={(v) => run(async () => (await api("/account/domain", { domain: v.domain || null }, "PUT"), reload()), "Domain save ho gaya")} fields={[{ name: "domain", label: "Domain (jaise billing.meradukaan.in)" }]} />
      {data.dns && !data.verifiedAt && (
        <>
          <p>Apne domain ki DNS settings mein do record daalein, phir &ldquo;Verify&rdquo; dabayein:</p>
          <p className="dns">TXT · {data.dns.name} · {data.dns.value}</p>
          {data.cname && <p className="dns">CNAME · {data.domain} · {data.cname}</p>}
          <Btn onClick={() => run(async () => (await api("/account/domain/verify", {}), reload()), "Domain verify ho gaya")}>Verify</Btn>
        </>
      )}
      {data.verifiedAt && <p className="good">Domain verify ho gaya ({date(data.verifiedAt)}).</p>}
    </Card>
  );
}

const ROLE_ROWS = ["MANAGER", "CASHIER", "SALESMAN", "ACCOUNTANT", "RECEPTION"];

/** The owner's rules: who may give how much discount, udhaar or return, shifts, COD limits. */
function ShopRules() {
  const { data: shop, reload } = useData<any>("/account/shop");
  const run = useRun();
  const [limits, setLimits] = useState<Record<string, any> | null>(null);
  if (!shop) return null;
  const s = shop.settings;
  const cur = limits ?? Object.fromEntries(ROLE_ROWS.map((r) => [r, s.limits[r] ?? DEFAULT_LIMIT[r]]));
  const save = async (body: object) => (await run(() => api("/account/rules", body, "PATCH"), "Niyam save ho gaye")) && reload();
  const set = (role: string, k: string, v: any) => setLimits((old) => { const base = old ?? cur; return { ...base, [role]: { ...base[role], [k]: v } }; });
  return (
    <Card title="Dukaan ke niyam" actions={<Btn disabled={!limits} onClick={() => save({ limits: cur }).then(() => setLimits(null))}>Limit save</Btn>}>
      <p className="hint">Limit se upar ka discount, udhaar ya return manager / owner ke approval se hi hoga.</p>
      <div className="table-wrap"><table>
        <thead><tr><th>Role</th><th>Discount % tak</th><th>Return ₹ tak</th><th>Udhaar de sakta</th></tr></thead>
        <tbody>{ROLE_ROWS.map((r) => (
          <tr key={r}>
            <td>{r}</td>
            <td><input type="number" min={0} max={100} value={cur[r].discountPct} onChange={(e) => set(r, "discountPct", Number(e.target.value))} aria-label={`${r} discount`} /></td>
            <td><input type="number" min={0} value={cur[r].returnMax} onChange={(e) => set(r, "returnMax", Number(e.target.value))} aria-label={`${r} return`} /></td>
            <td><input type="checkbox" checked={cur[r].credit} onChange={(e) => set(r, "credit", e.target.checked)} aria-label={`${r} udhaar`} /></td>
          </tr>
        ))}</tbody>
      </table></div>
      <Form initial={s} label="Baaki niyam save" submit={save} fields={[
        { name: "requireShift", label: "Bill se pehle shift kholna zaroori", type: "check", half: true },
        { name: "returnWindowDays", label: "Return kitne din tak (0 = kabhi bhi)", type: "number", half: true },
        { name: "cashDiffNote", label: "Galla farq par note (₹ se upar)", type: "number", half: true },
        { name: "holdHours", label: "Hold bill kitne ghante", type: "number", half: true },
        { name: "codLimit", label: "Delivery boy / driver ke paas max cash ₹", type: "number", half: true },
        { name: "maxOpenOrders", label: "Ek delivery boy par max order", type: "number", half: true },
        { name: "requireAccept", label: "Delivery boy order accept kare", type: "check", half: true },
        { name: "lockUnsettledDriver", label: "Pichhla hisaab baaki to nayi trip band", type: "check", half: true },
        { name: "ewayLimit", label: "E-way bill kis rakam se upar ₹", type: "number", half: true },
        { name: "grnAutoApprove", label: "GRN se stock turant badhe", type: "check", half: true },
        { name: "grnWithoutPo", label: "Bina PO maal receive ho sake", type: "check", half: true },
        { name: "gstScheme", label: "GST", type: "select", options: [{ value: "REGULAR", label: "Regular (Tax Invoice)" }, { value: "COMPOSITION", label: "Composition (Bill of Supply, GST nahi)" }], half: true },
        { name: "loyaltyEarnPer", label: "Loyalty: kitne ₹ par 1 point (0 = band)", type: "number", half: true },
        { name: "loyaltyPointValue", label: "1 point = kitne ₹", type: "number", half: true },
        { name: "creditOtp", label: "Udhaar se pehle customer ke mobile par OTP (SMS / WhatsApp chahiye)", type: "check" },
      ]} />
    </Card>
  );
}
const DEFAULT_LIMIT: Record<string, { discountPct: number; returnMax: number; credit: boolean }> = {
  MANAGER: { discountPct: 100, returnMax: 1e9, credit: true }, ACCOUNTANT: { discountPct: 0, returnMax: 0, credit: true },
  CASHIER: { discountPct: 5, returnMax: 1000, credit: false }, SALESMAN: { discountPct: 5, returnMax: 0, credit: false }, RECEPTION: { discountPct: 0, returnMax: 0, credit: false },
};

/** KSM support may look at this shop only while the owner allows it. */
function SupportAccess({ shop, reload }: { shop: any; reload: () => void }) {
  const run = useRun();
  const open = shop.supportUntil && new Date(shop.supportUntil).getTime() > Date.now();
  const set = async (hours: number) => (await run(() => api("/account/support-access", { hours }), hours ? "Support 24 ghante dekh sakta hai" : "Support access band")) && reload();
  return (
    <Card title="KSM support ko dikhana" actions={open ? <Btn kind="danger" onClick={() => set(0)}>Band karein</Btn> : <Btn onClick={() => set(24)}>24 ghante ke liye dikhane dein</Btn>}>
      <p className="hint">{open ? `Support ${dateTime(shop.supportUntil)} tak aapki dukaan ki jaankari dekh sakta hai. Har baar dekhne par aapko suchna milegi.` : "Support aapki dukaan ka data tabhi dekh sakta hai jab aap ijaazat dein."}</p>
    </Card>
  );
}

const OWN_DB_TEXT: Record<string, string> = {
  REQUESTED: "Arzi mil gayi. KSM team aapse database ki jaankari lekar set karegi.",
  SAVED: "Database ka pata mil gaya. KSM team jaanch kar aage badhegi.",
  CONNECTED: "Aapke database se connection ho gaya. Ab tables banengi.",
  MIGRATED: "Tables ban gayi. Agla kadam: data shift.",
  MOVING: "Data shift ho raha hai. 1-2 minute naya bill nahi banega.",
  ACTIVE: "Aapki dukaan apne database par chal rahi hai.",
  RETURNING: "Data platform par wapas aa raha hai.",
  RETURNED: "Dukaan platform ke database par wapas hai. Aapka database jaisa tha waisa hai.",
  FAILED: "Kuch kadam ruka hai. KSM team dekh rahi hai.",
};

/** Pro: the owner can ask to run the shop on a database of their own. */
function OwnDatabase() {
  const { data, reload } = useData<any>("/account/own-db");
  const busy = data && ["CONNECTED", "MIGRATED", "MOVING", "ACTIVE", "RETURNING"].includes(data.status);
  return (
    <Card title="Apna database (Pro)">
      <p className="hint">Aam taur par aapka data KSM ke surakshit database mein rehta hai. Aap chahein to dukaan ka data apne khud ke PostgreSQL database par rakh sakte hain. Login aur plan KSM par hi rehte hain.</p>
      {data && <p><Tag>{data.status}</Tag> {OWN_DB_TEXT[data.status] ?? ""}{data.where ? ` (${data.where})` : ""}</p>}
      {!busy && (
        <Action kind="soft" button={data ? "Arzi badlein" : "Arzi bhejein"} title="Apna database" done="Arzi bhej di. KSM team aage ka kaam karegi."
          fields={[{ name: "note", label: "Kuch batana ho (server kahan hai, kab tak)" }, { name: "url", label: "Database URL, agar tayyar hai (postgresql://...)" }]}
          submit={(v: any) => api("/account/own-db", { note: v.note || undefined, url: v.url || undefined }).then(reload)} />
      )}
    </Card>
  );
}

/** The owner can ask for the whole shop to be deleted; it happens 30 days later and can be taken back. */
function DeleteShop({ shop, reload }: { shop: any; reload: () => void }) {
  const run = useRun();
  const on = shop.deleteRequestedAt ? new Date(new Date(shop.deleteRequestedAt).getTime() + 30 * 86_400_000) : null;
  return (
    <Card title="Dukaan aur data delete">
      {on ? (
        <>
          <p className="err">Aapki dukaan aur saara data {date(on.toISOString())} ko hat jayega.</p>
          <Btn onClick={() => run(async () => (await api("/account/delete-request", undefined, "DELETE"), reload()), "Delete ki arzi wapas le li")}>Arzi wapas lein</Btn>
        </>
      ) : (
        <>
          <p className="hint">Dukaan band karni ho to yahan arzi dein. Data turant nahi hatta: 30 din baad hatta hai, tab tak arzi wapas le sakte hain. Pehle zaroori list ka CSV nikal lein.</p>
          <Action kind="danger" button="Delete ki arzi" title="Pakka? Dukaan ka naam likhein" fields={[{ name: "confirm", label: `Dukaan ka naam (${shop.name})`, required: true }]} done="Arzi de di. 30 din baad data hatega." submit={(v) => api("/account/delete-request", v).then(reload)} />
        </>
      )}
    </Card>
  );
}

/** Owner / manager inbox: big discounts, udhaar, lower prices, cancels and returns waiting for a yes. */
export function Approvals() {
  const { data, error, reload } = useData<any[]>("/approvals");
  const run = useRun();
  const decide = async (a: any, approve: boolean) => {
    const reason = approve ? undefined : prompt("Mana karne ki wajah?");
    if (!approve && !reason) return;
    (await run(() => api(`/approvals/${a.id}/decide`, { approve, reason }), approve ? "Approve kiya" : "Mana kiya")) && reload();
  };
  return (
    <Card title="Approval">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="approvals" rows={data} reload={reload} status={(a) => a.status} empty="Koi arzi nahi"
          totals={[{ label: "Pending", tone: "warn", match: (a) => a.status === "PENDING" }]}
          filters={[{ label: "Type", get: (a) => a.type }, { label: "Kisne", get: (a) => a.requestedBy }]}
          columns={[
            { key: "createdAt", label: "Kab", render: (a: any) => dateTime(a.createdAt) },
            { key: "type", label: "Kya", render: (a: any) => <Tag>{a.type}</Tag> },
            { key: "summary", label: "Arzi" },
            { key: "decidedBy", label: "Faisla", render: (a: any) => (a.decidedBy ? `${a.decidedBy}${a.reason ? `: ${a.reason}` : ""}` : "-") },
          ]}
          actions={(a: any) => a.status === "PENDING" && (
            <>
              <Btn kind="soft" onClick={() => decide(a, true)}>Haan</Btn>
              <Btn kind="ghost" onClick={() => decide(a, false)}>Nahi</Btn>
            </>
          )}
        />
      )}
    </Card>
  );
}

const NOTE_VALUES = [2000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

/** The cashier's own drawer: open with cash, close with a note-wise count. */
export function MyShift() {
  const { data, error, reload } = useData<any>("/shifts/current");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  if (!data.shift)
    return (
      <Card title={data.required ? "Shift kholein (bill se pehle zaroori)" : "Shift kholein"}>
        <Form label="Shift kholo" submit={async (v) => (await run(() => api("/shifts/open", v), "Shift khul gayi")) && reload()} fields={[
          { name: "openingCash", label: "Galle mein abhi cash ₹", type: "number", required: true, half: true },
          { name: "counter", label: "Counter", def: "Counter 1", half: true },
          { name: "note", label: "Pichhli shift se farq ho to wajah" },
        ]} />
      </Card>
    );
  const counted = Object.entries(counts).reduce((t, [n, c]) => t + Number(n) * (Number(c) || 0), 0);
  const diff = counted - data.expected;
  return (
    <Card title={`Meri shift: ${data.shift.counter}`}>
      <div className="stats">
        <Stat label="Shuru mein" value={inr(data.opening)} />
        <Stat label="Cash bikri" value={inr(data.cashIn)} tone="good" />
        <Stat label="COD jama" value={inr(data.cod)} />
        <Stat label="Wapas diya" value={inr(data.cashOut)} />
        <Stat label="UPI / card" value={inr(data.upi + data.card)} />
        <Stat label="Galle mein hona chahiye" value={inr(data.expected)} tone="warn" />
      </div>
      <fieldset className="perms">
        <legend>Note ginein</legend>
        {NOTE_VALUES.map((n) => (
          <label key={n}>₹{n} × <input type="number" min={0} value={counts[n] ?? ""} onChange={(e) => { const v = e.target.value; setCounts((c) => ({ ...c, [n]: v })); }} aria-label={`${n} ke note`} style={{ width: 70 }} /></label>
        ))}
      </fieldset>
      <p className="line big"><span>Gina</span><b>{inr(counted)}</b></p>
      <p className={`line ${Math.abs(diff) > 0 ? "err" : ""}`}><span>Farq</span><b>{inr(diff)}</b></p>
      <label className="field"><span>Farq ki wajah</span><input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <Btn onClick={async () => (await run(() => api("/shifts/close", { notes: Object.fromEntries(Object.entries(counts).filter(([, c]) => Number(c) > 0).map(([n, c]) => [n, Number(c)])), reason: reason || undefined }), "Shift band ho gayi")) && (setCounts({}), setReason(""), reload())}>Shift band karo</Btn>
    </Card>
  );
}

/** Day close review for the owner: every shift's count against the system. */
export function Shifts() {
  const { data, error, reload } = useData<any[]>("/shifts");
  return (
    <Card title="Sab shift">
      {!data ? <Loading error={error} /> : (
        <DataView name="shifts" rows={data} reload={reload} status={(s) => s.status} empty="Abhi koi shift nahi"
          totals={[{ label: "Farq wali", tone: "warn", match: (s) => s.status === "CLOSED" && Number(s.diff) !== 0 }]}
          filters={[{ label: "Cashier", get: (s) => s.userName }, { label: "Counter", get: (s) => s.counter }]}
          columns={[
            { key: "openedAt", label: "Khuli", render: (s: any) => dateTime(s.openedAt) },
            { key: "userName", label: "Cashier" },
            { key: "counter", label: "Counter" },
            { key: "expected", label: "Hona", num: true, render: (s: any) => inr(s.expected) },
            { key: "counted", label: "Gina", num: true, render: (s: any) => (s.status === "CLOSED" ? inr(s.counted) : "-") },
            { key: "diff", label: "Farq", num: true, render: (s: any) => (s.status === "CLOSED" ? <span className={Number(s.diff) ? "err" : ""}>{inr(s.diff)}</span> : "-") },
            { key: "reason", label: "Wajah" },
          ]}
        />
      )}
    </Card>
  );
}

/** Cash with the delivery boys and drivers, deposited order by order or all at once. */
export function CarrierCash() {
  const { data, error, reload } = useData<any[]>("/delivery/cash");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  if (!data.length) return null;
  return (
    <Card title="Delivery boy / driver ka cash">
      <ul className="list">
        {data.map((p) => (
          <li key={p.id}>
            <b>{p.name}</b> <Tag>{p.role}</Tag> haath mein {inr(p.inHand)} · khata {inr(p.khata)}
            {p.inHand > 0 && (
              <Action kind="soft" button="Jama lo" title={`${p.name}: ${p.orders.length} order, hona ${inr(p.inHand)}`} fields={[{ name: "counted", label: "Kitna cash mila ₹", type: "number", required: true, def: p.inHand }, { name: "note", label: "Note" }]} submit={(v) => api("/delivery/settle", { ...v, userId: p.id }).then(reload)} done="Jama ho gaya" />
            )}
            {p.orders.map((o: any) => <small key={o.id}>{o.number}: {inr(o.cashCollected)} <button type="button" className="link" onClick={async () => (await run(() => api(`/delivery/${o.id}/deposit`, {}), "Jama")) && reload()}>jama</button></small>)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
