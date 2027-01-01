"use client";

import Link from "next/link";
import { useState } from "react";
import { DataView } from "@/components/DataView";
import { Action, Btn, Card, Loading, Modal, Tag, useData, useRun } from "@/components/ui";
import { api, date } from "@/lib/api";
import { MODULE_LABELS } from "@/lib/nav";

/** Returns and complaints from customers, claims from suppliers. */
export function Requests() {
  const { data, error, reload } = useData<any[]>("/requests");
  const { data: live } = useData<any>("/delivery/drivers");
  const decide = (status: string) => (r: any) => api(`/requests/${r.id}/decide`, { status });
  const open = (r: any) => !["DONE", "REJECTED"].includes(r.status);
  return (
    <Card title="Return aur claim">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="return-claim" rows={data} reload={reload} status={(r) => r.status} empty="Koi return ya claim nahi"
          totals={[{ label: "Faisla baki", tone: "warn", match: (r) => r.status === "PENDING" }]}
          filters={[{ label: "Type", get: (r) => r.type }, { label: "Naam", get: (r) => r.party?.name }]}
          columns={[
            { key: "number", label: "No." }, { key: "createdAt", label: "Din", render: (r: any) => date(r.createdAt) },
            { key: "type", label: "Type", render: (r: any) => <Tag>{r.type}</Tag> },
            { key: "party", label: "Kisne", value: (r) => r.party?.name, render: (r: any) => <>{r.party?.name}<small>{r.party?.phone}</small></> },
            { key: "message", label: "Dikkat", render: (r: any) => <>{r.message}<small>{r.reply}</small></> },
            { key: "driver", label: "Pickup" },
            { key: "status", label: "Status", render: (r: any) => <Tag>{r.status}</Tag> },
          ]}
          bulk={[
            { label: "Manzoor", when: (r) => r.status === "PENDING", run: decide("APPROVED") },
            { label: "Ho gaya", when: open, run: decide("DONE") },
            { label: "Mana", kind: "danger", when: open, confirm: "mana karein?", run: decide("REJECTED") },
          ]}
          actions={(r: any) => (
            <Action kind="soft" button="Faisla" title={`${r.number}: ${r.message}`} initial={r} fields={[
              { name: "status", label: "Status", type: "select", options: ["PENDING", "APPROVED", "REJECTED", "PICKED", "DONE"], required: true },
              { name: "driverId", label: "Pickup driver", type: "select", options: (live?.drivers ?? []).map((d: any) => ({ value: d.id, label: d.name })) },
              { name: "reply", label: "Jawab", type: "textarea" },
            ]} submit={(v) => api(`/requests/${r.id}/decide`, v).then(reload)} />
          )}
        />
      )}
      <p className="hint">Paisa wapas ya stock jodne ke liye “Return” screen se bill kholein.</p>
    </Card>
  );
}

/** Tick every item into the bag before the order leaves the shop. */
export function Pack() {
  const { data, error, reload } = useData<any[]>("/delivery");
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(null);
  const run = useRun();
  if (!data) return <Loading error={error} />;
  const d = data.find((x) => x.id === open);
  const all = d && d.items.every((l: any) => done[l.id]);
  const [kg, setKg] = useState("");
  const pack = async () => (await run(() => api(`/delivery/${d.id}/status`, { status: "PACKED", weightKg: kg ? Number(kg) : undefined }), "Pack ho gaya")) && (setOpen(null), setKg(""), reload());
  return (
    <Card title="Packing">
      <DataView
        name="packing" rows={data.filter((x) => !["DELIVERED", "CANCELLED", "FAILED"].includes(x.status))} status={(x) => (x.status === "CREATED" ? "PACK_KARNA" : "PACK_HO_GAYA")} empty="Pack karne ko kuch nahi"
        columns={[
          { key: "number", label: "No." },
          { key: "party", label: "Customer", value: (x) => x.party?.name ?? "-", render: (x: any) => x.party?.name ?? "-" },
          { key: "address", label: "Pata" },
          { key: "items", label: "Item", num: true, value: (x) => x.items.length, render: (x: any) => x.items.length || "—" },
          { key: "status", label: "Status", render: (x: any) => <Tag>{x.status}</Tag> },
        ]}
        actions={(x: any) => x.status === "CREATED" && <Btn kind="soft" onClick={() => (setDone({}), setOpen(x.id))}>Checklist</Btn>}
      />
      {d && (
        <Modal title={`${d.number}: saman milaayein`} onClose={() => setOpen(null)}>
          {!d.items.length && <p className="hint">Is delivery ke saath bill ka item nahi hai.</p>}
          {d.items.map((l: any) => (
            <label key={l.id} className="line">
              <span><input type="checkbox" checked={!!done[l.id]} onChange={(e) => setDone({ ...done, [l.id]: e.target.checked })} /> {l.name}</span>
              <b>× {Number(l.quantity) + Number(l.freeQty ?? 0)}</b>
            </label>
          ))}
          <label className="field half"><span>Vajan (kg, gaadi load ke liye)</span><input type="number" min="0" step="any" value={kg} onChange={(e) => setKg(e.target.value)} /></label>
          <Btn disabled={!all} onClick={pack}>Pack ho gaya</Btn>
        </Modal>
      )}
    </Card>
  );
}

const GUIDE: [string, string][] = [
  ["settings", "Dukaan ka naam, GSTIN, UPI aur map par location bharein."],
  ["warehouses", "Har godown aur branch jodein."],
  ["products", "Saman jodein: ek ek karke ya CSV se ek saath."],
  ["purchase", "Supplier se maal mangayein aur aane par ginkar stock mein lein."],
  ["customers", "Customer aur unki udhaar limit jodein."],
  ["pos", "Bill banayein: cash, UPI, card, udhaar ya EMI."],
  ["delivery", "Ghar pahunchana ho to driver dein; customer ko tracking link bhejein."],
  ["jobs", "Repair ke liye job card banayein, part aur majdoori jodein."],
  ["cash", "Raat ko galla ginkar din band karein."],
  ["staff", "Staff ka login banayein aur role se tay karein ki kaun kya dekhe."],
  ["reports", "Munafa aur kharcha dekhein."],
];

/** The whole journey of each job, step by step, with who does it. */
const FLOWS: [string, string, string[]][] = [
  ["pos", "Bikri", ["Customer aaya", "Saman chuna / scan", "Parcha (dawai ho to)", "Bill + GST", "Cash / UPI / udhaar / EMI", "Bill bheja", "Stock ghata, khata juda"]],
  ["purchase", "Kharid aur stock", ["Kam stock alert", "Purchase order", "Maal aaya", "Ginti (GRN)", "Stock juda (batch / expiry)", "Supplier ka khata", "Payment"]],
  ["delivery", "Delivery", ["Order", "Pack checklist", "Driver diya", "GPS par raste mein", "OTP se diya", "Cash jama", "Customer rating"]],
  ["jobs", "Repair", ["Job card", "Jaanch aur andaza", "Customer ki haan", "Part lagaya", "Taiyar", "Bill + guarantee", "De diya"]],
  ["returns", "Return / shikayat", ["Customer ne bheja", "Malik ka faisla", "Driver pickup", "Return bill", "Stock / kharab saman", "Paisa ya khata"]],
  ["staff", "Staff", ["Login aur role", "Check in", "Kaam (bill, repair, delivery)", "Check out", "Chhutti ki arzi", "Performance aur review", "Salary - advance"]],
  ["agents", "Agent", ["Agent jodein", "Bill par agent chunein", "Commission apne aap", "Return par ghatta hai", "Commission do"]],
  ["cash", "Din ka hisaab", ["Bikri aur vasooli", "Kharcha likha", "Galla gina", "Farq ki wajah", "Din band", "Report aur GST"]],
];

export function Guide({ modules }: { modules: string[] }) {
  const steps = GUIDE.filter(([m]) => modules.includes(m));
  const [step, setStep] = useState<number | null>(null);
  const [m, text] = step === null ? ["", ""] : steps[step];
  return (
    <Card title="Kaise chalayein" actions={steps.length > 0 && <Btn onClick={() => setStep(0)}>Tour shuru karein</Btn>}>
      {steps.map(([key, help], i) => (
        <details key={key} open={i === 0}>
          <summary>{i + 1}. {MODULE_LABELS[key]}</summary>
          <p>{help} <Link href={`/app/${key}`}>Kholein →</Link></p>
        </details>
      ))}
      <p className="hint">Har list mein: upar ke total dabayein to wahi record dikhte hain; khojein, filter aur sort karein; kai record chunkar ek saath kaam karein; CSV nikalein.</p>
      <h3>Business flow</h3>
      {FLOWS.filter(([key]) => modules.includes(key)).map(([key, title, path]) => (
        <details key={title}>
          <summary>{title}</summary>
          <ol className="way">{path.map((p, i) => <li key={p} className="on"><b>{i + 1}</b>{p}</li>)}</ol>
          <p><Link href={`/app/${key}`}>Ye screen kholein →</Link></p>
        </details>
      ))}
      {step !== null && (
        <Modal title={`${step + 1} / ${steps.length}: ${MODULE_LABELS[m]}`} onClose={() => setStep(null)}>
          <p>{text}</p>
          <div className="row wrap">
            <Btn kind="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>Peeche</Btn>
            <Btn onClick={() => setStep(step + 1 < steps.length ? step + 1 : null)}>{step + 1 < steps.length ? "Aage" : "Ho gaya"}</Btn>
            <Link className="btn soft" href={`/app/${m}`}>Ye screen kholein</Link>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function Messages() {
  const { data, error } = useData<any[]>("/comms/log");
  return (
    <Card title="Bheje gaye sandesh">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="sandesh" rows={data} status={(m) => m.status} empty="Abhi koi sandesh nahi. Settings mein email / SMS / WhatsApp jodein."
          filters={[{ label: "Channel", get: (m) => m.channel }]}
          columns={[
            { key: "createdAt", label: "Din", render: (m: any) => date(m.createdAt) }, { key: "channel", label: "Kisse" }, { key: "recipient", label: "Kisko" },
            { key: "subject", label: "Vishay" }, { key: "status", label: "Status", render: (m: any) => <><Tag>{m.status}</Tag><small>{m.error}</small></> },
          ]}
        />
      )}
    </Card>
  );
}

/** Everything to pick for open deliveries, in rack order, with the batch that expires first. */
export function PickList() {
  const { data, error } = useData<any[]>("/godam/picklist");
  if (!data) return <Loading error={error} />;
  if (!data.length) return null;
  return (
    <Card title="Pick list (rack ke kram mein)" actions={<Btn kind="ghost" onClick={() => window.print()}>Print</Btn>}>
      <ul className="list">
        {data.map((r) => (
          <li key={r.productId}><b>{r.rack || "-"}</b> {r.name} × <b>{r.qty} {r.unit}</b>{r.batches.length > 0 && <small> batch {r.batches.join(", ")}</small>}<small> · {r.orders.join(", ")}</small></li>
        ))}
      </ul>
    </Card>
  );
}

/** Goods brought back by drivers / delivery boys: count them into the godown. */
export function ReturnsIn() {
  const { data, reload } = useData<any[]>("/godam/returns");
  if (!data?.length) return null;
  return (
    <Card title="Wapas aaya maal (godown mein lena hai)">
      <ul className="list">
        {data.map((d) => (
          <li key={d.id}>
            <b>{d.number}</b> {d.driver ?? ""} · {d.lines.map((l: any) => `${l.name} ${l.qty}`).join(", ")}
            <Action kind="soft" button="Gin kar lo" title={`${d.number}: kya mila?`}
              fields={d.lines.flatMap((l: any) => [
                { name: `g_${l.productId}`, label: `${l.name}: achha (bataya ${l.qty})`, type: "number" as const, def: l.qty, half: true },
                { name: `d_${l.productId}`, label: `${l.name}: kharab`, type: "number" as const, def: 0, half: true },
              ])}
              submit={async (v) => {
                const r = await api(`/godam/returns/${d.id}`, { lines: d.lines.map((l: any) => ({ productId: l.productId, good: Number(v[`g_${l.productId}`]) || 0, damaged: Number(v[`d_${l.productId}`]) || 0 })) });
                if (r.missingValue > 0) alert(`Kam mila: ₹${r.missingValue} delivery wale ke khate mein likha`);
                reload();
              }} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
