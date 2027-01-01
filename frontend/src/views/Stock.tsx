"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { DataView } from "@/components/DataView";
import { Action, Btn, Card, Empty, Field, Loading, Modal, Tag, useData, useRun, useToast } from "@/components/ui";
import { withApproval } from "@/lib/approval";
import { api, date, inr } from "@/lib/api";

const serials = (v?: string) => (v ? v.split(/[\s,]+/).filter(Boolean) : undefined);
const godownField: Field = { name: "warehouseId", label: "Godown", type: "select", from: "/r/warehouses?limit=200", half: true };

export function StockList({ mode , canOrder }: { mode: "stock" | "count" | "damage"; canOrder?: boolean }) {
  const [wh, setWh] = useState("");
  const { data, error, reload } = useData<any[]>(`/inventory${wh ? `?warehouseId=${wh}` : ""}`);
  const { data: godowns } = useData<any>("/r/warehouses?limit=200");
  const action = (p: any) => {
    const def = wh || undefined;
    if (mode === "count")
      return <Action kind="soft" button="Ginti" title={`${p.name}: record mein ${p.quantity}`} fields={[{ name: "actual", label: "Asli ginti", type: "number", required: true }, { ...godownField, def }, { name: "batchNo", label: "Batch", half: true }, { name: "note", label: "Note" }]} submit={async (v) => {
        const mine = await api<any[]>("/approvals?status=APPROVED").catch(() => []);
        const approvalId = mine.find((a) => a.type === "STOCK_ADJUST" && a.refId === p.id)?.id;
        const r = await withApproval(() => api("/inventory/count", { ...v, productId: p.id, approvalId }), { refId: p.id });
        if (r === "ASKED") alert("Farq ke liye approval ki arzi bhej di. Approve hone par dobara ginti save karein.");
        reload();
      }} />;
    if (mode === "damage")
      return <Action kind="danger" button="Ghatao" title={`${p.name}: kharab / chori`} fields={[{ name: "qty", label: "Kitna", type: "number", required: true, half: true }, { name: "reason", label: "Wajah", type: "select", options: ["DAMAGE", "EXPIRED", "THEFT", "SUPPLIER_RETURN"], def: "DAMAGE", half: true }, { ...godownField, def }, ...(p.tracking === "SERIAL" ? [{ name: "serials", label: "Serial (comma se)", required: true } as Field] : []), { name: "note", label: "Note", type: "suggest", from: "/r/masters?kind=DAMAGE_REASON&limit=500" }]} submit={async (v) => (await api("/inventory/damage", { ...v, serials: serials(v.serials), productId: p.id }), reload())} />;
    return (
      <Action kind="soft" button="Maal jodo" title={`${p.name}: stock in`} fields={[{ name: "qty", label: "Kitna", type: "number", required: true, half: true }, { ...godownField, def }, { name: "batchNo", label: "Batch", half: true }, { name: "expiry", label: "Expiry", type: "date", half: true }, ...(p.tracking === "SERIAL" ? [{ name: "serials", label: "Serial / IMEI (comma ya nayi line)", type: "textarea", required: true } as Field] : [])]} submit={async (v) => (await api("/inventory/in", { ...v, serials: serials(v.serials), productId: p.id }), reload())} />
    );
  };
  const rows = data ?? [];
  return (
    <Card title={mode === "count" ? "Ginti (stock check)" : mode === "damage" ? "Kharab saman" : "Stock"} actions={mode === "stock" && canOrder && <Reorder />}>
      <div className="toolbar">
        <select value={wh} onChange={(e) => setWh(e.target.value)} aria-label="Godown">
          <option value="">Sab godown</option>
          {godowns?.items.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="stock" rows={rows} actions={action}
          search={(p) => `${p.name} ${p.sku} ${p.barcode ?? ""} ${p.category} ${p.rack ?? ""}`}
          filters={[{ label: "Category", get: (p) => p.category }, { label: "Condition", get: (p) => p.condition }]}
          totals={[
            { label: "Kam stock", tone: "warn", match: (p) => p.low },
            { label: "Khatam", tone: "warn", match: (p) => p.quantity <= 0 && p.tracking !== "SERVICE" },
            ...(rows[0]?.costValue !== undefined ? [{ label: "Stock ki keemat", money: true, sum: (p: any) => p.costValue }] : []),
          ]}
          columns={[
            { key: "name", label: "Item", render: (p: any) => <>{p.name}<small>{[p.size, p.color, p.condition !== "NEW" && p.condition].filter(Boolean).join(" · ")}</small></> },
            { key: "sku", label: "SKU" },
            { key: "rack", label: "Rack" },
            { key: "quantity", label: "Stock", num: true, render: (p: any) => <span className={p.low ? "err" : ""}>{p.quantity} {p.unit}</span> },
            ...(rows[0]?.costValue !== undefined ? [{ key: "costValue", label: "Keemat", num: true, render: (p: any) => inr(p.costValue) }] : []),
          ]}
        />
      )}
    </Card>
  );
}

export function Expiry() {
  const { data, error, reload } = useData<any[]>("/inventory/expiry?days=1000");
  const run = useRun();
  const now = Date.now();
  const within = (days: number) => (s: any) => new Date(s.expiry).getTime() <= now + days * 86_400_000;
  const drop = (s: any) => api("/inventory/damage", { productId: s.productId, warehouseId: s.warehouseId, batchNo: s.batchNo, qty: Number(s.quantity), reason: "EXPIRED" });
  return (
    <Card title="Expiry">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="expiry" rows={data} reload={reload} empty="Kuch expire hone wala nahi"
          status={(s) => (new Date(s.expiry).getTime() < now ? "EXPIRED" : within(30)(s) ? "30 DIN MEIN" : "BAAD MEIN")}
          totals={[{ label: "90 din tak", tone: "warn", match: within(90) }]}
          filters={[{ label: "Godown", get: (s) => s.warehouse.name }]}
          columns={[
            { key: "product", label: "Item", value: (s) => s.product.name, render: (s: any) => s.product.name },
            { key: "batchNo", label: "Batch" },
            { key: "warehouse", label: "Godown", value: (s) => s.warehouse.name, render: (s: any) => s.warehouse.name },
            { key: "quantity", label: "Matra", num: true, render: (s: any) => `${Number(s.quantity)} ${s.product.unit}` },
            { key: "expiry", label: "Expiry", render: (s: any) => <span className={new Date(s.expiry).getTime() < now ? "err" : ""}>{date(s.expiry)}</span> },
          ]}
          bulk={[{ label: "Stock se hatao", kind: "danger", confirm: "company ko wapas / hata dein?", run: drop }]}
          actions={(s: any) => <Btn kind="soft" onClick={async () => confirm("Company ko wapas / hata dein?") && (await run(() => drop(s), "Stock se hata diya")) && reload()}>Wapas bhejo</Btn>}
        />
      )}
    </Card>
  );
}

type Row = { productId: string; qty: string; cost: string };

/** A small list of product + quantity rows, used by purchase, transfer and production. */
function Lines({ rows, set, cost, label }: { rows: Row[]; set: React.Dispatch<React.SetStateAction<Row[]>>; cost?: boolean; label: string }) {
  const { data } = useData<any>("/r/products?limit=1000&sort=name&dir=asc");
  // functional update: two quick edits in a row must not undo each other
  const patch = (i: number, p: Partial<Row>) => set((all) => all.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <fieldset className="lines">
      <legend>{label}</legend>
      {rows.map((r, i) => (
        <div key={i}>
          <select value={r.productId} aria-label="Product" onChange={(e) => patch(i, { productId: e.target.value, cost: String(data?.items.find((p: any) => p.id === e.target.value)?.costPrice ?? "") })}>
            <option value="">Product...</option>
            {data?.items.map((p: any) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}
          </select>
          <input type="number" min="0" step="any" placeholder="Matra" aria-label="Matra" value={r.qty} onChange={(e) => patch(i, { qty: e.target.value })} />
          {(() => {
            const p = data?.items.find((x: any) => x.id === r.productId);
            const size = Number(p?.packSize) || 0;
            if (!size) return null;
            // case / peti to pieces, done here so nobody multiplies by hand
            return <input type="number" min="0" step="any" placeholder={p.packUnit ?? "pack"} aria-label={`${p.packUnit ?? "pack"} (1 = ${size})`} title={`1 ${p.packUnit ?? "pack"} = ${size} ${p.unit ?? "pcs"}`} onChange={(e) => patch(i, { qty: e.target.value ? String(Number(e.target.value) * size) : "" })} />;
          })()}
          {cost && <input type="number" min="0" step="any" placeholder="Daam" aria-label="Daam" value={r.cost} onChange={(e) => patch(i, { cost: e.target.value })} />}
          <button type="button" className="icon-btn danger" aria-label="Hatao" onClick={() => set((all) => all.filter((_, j) => j !== i))} disabled={rows.length === 1}><Trash2 size={15} /></button>
        </div>
      ))}
      <Btn kind="ghost" onClick={() => set((all) => [...all, { productId: "", qty: "", cost: "" }])}><Plus size={14} /> Aur item</Btn>
    </fieldset>
  );
}

const blank = () => [{ productId: "", qty: "", cost: "" }];
const filled = (r: Row[]) => r.filter((x) => x.productId && Number(x.qty) > 0);

function Select({ label, path, value, set }: { label: string; path: string; value: string; set: (v: string) => void }) {
  const { data } = useData<any>(path);
  return (
    <label className="field half">
      <span>{label}</span>
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Chunein...</option>
        {data?.items.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </label>
  );
}

export function Purchases() {
  const { data, error, reload } = useData<any[]>("/inventory/purchases");
  const [open, setOpen] = useState(false);
  const [receiving, setReceiving] = useState<any>(null);
  const [supplierId, setSupplier] = useState("");
  const [warehouseId, setWarehouse] = useState("");
  const [rows, setRows] = useState<Row[]>(blank);
  const [got, setGot] = useState<Record<string, any>>({});
  const run = useRun();
  const toast = useToast();

  const order = async () => {
    const lines = filled(rows).map((r) => ({ productId: r.productId, qty: Number(r.qty), cost: Number(r.cost) || 0 }));
    if (await run(() => api("/inventory/purchases", { supplierId, warehouseId: warehouseId || null, lines }), "Order ban gaya")) setOpen(false), setRows(blank()), reload();
  };
  const [bill, setBill] = useState({ supplierBillNo: "", vehicleNo: "" });
  const left = (l: any) => Math.max(0, Number(l.qty) - Number(l.receivedSoFar ?? 0));
  const receive = async () => {
    const lines = receiving.lines.map((l: any) => {
      const g = got[l.productId] ?? {};
      return { productId: l.productId, received: Number(g.received ?? left(l)), damaged: Number(g.damaged) || 0, batchNo: g.batchNo || undefined, expiry: g.expiry || undefined, rack: g.rack || undefined, serials: serials(g.serials) };
    });
    let msg = "Maal stock mein jud gaya";
    const ok = await run(async () => {
      const mine = await api<any[]>("/approvals?status=APPROVED").catch(() => []);
      const approvalId = mine.find((a) => a.type === "GRN_EXCESS" && a.refId === receiving.id)?.id;
      const r: any = await withApproval(() => api("/godam/grn", { purchaseId: receiving.id, ...bill, approvalId, lines }), { refId: receiving.id });
      if (r === "ASKED") msg = "Zyada maal ke liye approval maanga. Approve hone par dobara save karein.";
      else if (r.status === "SUBMITTED") msg = `${r.number}: malik ke approval ke baad stock badhega`;
      else if (r.warnings?.length) msg = `Stock juda. Dhyan dein: ${r.warnings.join(", ")}`;
    });
    if (ok) toast(msg), setReceiving(null), setGot({}), setBill({ supplierBillNo: "", vehicleNo: "" }), reload(), reloadGrn();
  };
  const { data: grns, reload: reloadGrn } = useData<any[]>("/godam/grn");
  const { data: me } = useData<any>("/auth/me");
  const boss = ["OWNER", "MANAGER"].includes(me?.user?.role);

  return (
    <Card title="Purchase aur maal aana (GRN)" actions={<Btn onClick={() => setOpen(true)}><Plus size={16} /> Naya order</Btn>}>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="purchases" rows={data} reload={reload} status={(p) => p.status} empty="Abhi koi order nahi"
          totals={[{ label: "Mangaya (rakam)", money: true, sum: (p) => (p.status === "ORDERED" ? Number(p.total) : 0) }, { label: "Aaya hua maal", money: true, tone: "good", sum: (p) => (["RECEIVED", "PART_RECEIVED", "CLOSED"].includes(p.status) ? Number(p.total) : 0) }, { label: "Aadha aaya", tone: "warn", match: (p) => p.status === "PART_RECEIVED" }]}
          filters={[{ label: "Supplier", get: (p) => p.supplier }]}
          columns={[
            { key: "number", label: "PO" },
            { key: "supplier", label: "Supplier" },
            { key: "createdAt", label: "Din", render: (p: any) => date(p.createdAt) },
            { key: "lines", label: "Item", value: (p) => p.lines.map((l: any) => `${l.name} × ${l.qty}`).join(", "), render: (p: any) => p.lines.map((l: any) => `${l.name} ${Number(l.receivedSoFar ?? 0)}/${l.qty}`).join(", ").slice(0, 80) },
            { key: "total", label: "Rakam", num: true, render: (p: any) => inr(p.total) },
            { key: "status", label: "Status", render: (p: any) => <Tag>{p.status}</Tag> },
          ]}
          bulk={[{ label: "Order cancel", kind: "danger", confirm: "order cancel karein?", when: (p) => ["DRAFT", "ORDERED"].includes(p.status), run: (p) => api(`/inventory/purchases/${p.id}/cancel`, {}) }]}
          actions={(p: any) => (
            <>
              {p.status === "DRAFT" && boss && <Btn kind="soft" onClick={async () => (await run(() => api(`/inventory/purchases/${p.id}/send`, {}), "Order supplier ko bheja")) && reload()}>Bhejo</Btn>}
              {["ORDERED", "PART_RECEIVED"].includes(p.status) && <Btn kind="soft" onClick={() => (setGot({}), setReceiving(p))}>Maal gino</Btn>}
              {p.status === "PART_RECEIVED" && <Btn kind="ghost" onClick={async () => confirm("Baaki maal nahi aayega? Order band karein.") && (await run(() => api(`/inventory/purchases/${p.id}/close`, {}), "Order band")) && reload()}>Band karo</Btn>}
              {["DRAFT", "ORDERED"].includes(p.status) && <Btn kind="ghost" onClick={async () => confirm("Order cancel?") && (await run(() => api(`/inventory/purchases/${p.id}/cancel`, {}), "Cancel")) && reload()}>Cancel</Btn>}
            </>
          )}
        />
      )}
      {open && (
        <Modal title="Purchase order" onClose={() => setOpen(false)} wide>
          <div className="form">
            <Select label="Supplier *" path="/r/suppliers?limit=1000" value={supplierId} set={setSupplier} />
            <Select label="Godown" path="/r/warehouses?limit=200" value={warehouseId} set={setWarehouse} />
          </div>
          <Lines rows={rows} set={setRows} cost label="Kya mangana hai" />
          <Btn disabled={!supplierId || !filled(rows).length} onClick={order}>Order banao</Btn>
        </Modal>
      )}
      {receiving && (
        <Modal title={`Maal gino (GRN): ${receiving.number}`} onClose={() => setReceiving(null)} wide>
          <div className="form">
            <label className="field half"><span>Supplier ka bill no.</span><input value={bill.supplierBillNo} onChange={(e) => { const v = e.target.value; setBill((b) => ({ ...b, supplierBillNo: v })); }} /></label>
            <label className="field half"><span>Gaadi no.</span><input value={bill.vehicleNo} onChange={(e) => { const v = e.target.value; setBill((b) => ({ ...b, vehicleNo: v })); }} /></label>
          </div>
          {receiving.lines.map((l: any) => {
            const set = (k: string, v: string) => setGot((s) => ({ ...s, [l.productId]: { ...s[l.productId], [k]: v } }));
            return (
              <fieldset key={l.productId} className="lines">
                <legend>{l.name} (mangaya {l.qty}, aa chuka {Number(l.receivedSoFar ?? 0)})</legend>
                <div>
                  <input type="number" min="0" defaultValue={left(l)} aria-label="Mila" onChange={(e) => set("received", e.target.value)} />
                  <input type="number" min="0" placeholder="Kharab" onChange={(e) => set("damaged", e.target.value)} />
                  <input placeholder="Batch" onChange={(e) => set("batchNo", e.target.value)} />
                  <input type="date" aria-label="Expiry" onChange={(e) => set("expiry", e.target.value)} />
                  <input placeholder="Rack" onChange={(e) => set("rack", e.target.value)} />
                </div>
                <input placeholder="Serial / IMEI (sirf serial wale item)" onChange={(e) => set("serials", e.target.value)} />
              </fieldset>
            );
          })}
          <Btn onClick={receive}>GRN save karo</Btn>
        </Modal>
      )}
      {!!grns?.length && (
        <>
          <h3>GRN (maal aane ki parchi)</h3>
          <DataView name="grn" rows={grns} reload={reloadGrn} status={(g) => g.status}
            totals={[{ label: "Approve baki", tone: "warn", match: (g) => g.status === "SUBMITTED" }, { label: "Debit note", money: true, sum: (g) => Number(g.debitNote) }]}
            columns={[
              { key: "number", label: "GRN" },
              { key: "createdAt", label: "Din", render: (g: any) => date(g.createdAt) },
              { key: "supplierBillNo", label: "Supplier bill" },
              { key: "lines", label: "Item", nosort: true, render: (g: any) => g.lines.map((l: any) => `${l.name} ${l.accepted}${l.short ? ` (kam ${l.short})` : ""}${l.damaged ? ` (kharab ${l.damaged})` : ""}`).join(", ") },
              { key: "total", label: "Rakam", num: true, render: (g: any) => inr(g.total) },
              { key: "userName", label: "Kisne" },
            ]}
            actions={(g: any) => g.status === "SUBMITTED" && boss && (
              <>
                <Btn kind="soft" onClick={async () => (await run(() => api(`/godam/grn/${g.id}/approve`, {}), "Stock badh gaya")) && (reloadGrn(), reload())}>Approve</Btn>
                <Btn kind="ghost" onClick={async () => { const reason = prompt("Kyon reject?"); if (reason && (await run(() => api(`/godam/grn/${g.id}/reject`, { reason }), "Reject"))) reloadGrn(); }}>Reject</Btn>
              </>
            )}
          />
        </>
      )}
    </Card>
  );
}

export function Transfer() {
  const { data, error, reload } = useData<any[]>("/inventory/transfers");
  const [open, setOpen] = useState(false);
  const [fromId, setFrom] = useState("");
  const [toId, setTo] = useState("");
  const [rows, setRows] = useState<Row[]>(blank);
  const run = useRun();
  const send = async () => {
    const lines = filled(rows).map((r) => ({ productId: r.productId, qty: Number(r.qty) }));
    if (await run(() => api("/inventory/transfers", { fromId, toId, lines }), "Maal bhej diya")) setOpen(false), setRows(blank()), reload();
  };
  return (
    <Card title="Godown se godown" actions={<Btn onClick={() => setOpen(true)}><Plus size={16} /> Maal bhejo</Btn>}>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="transfers" rows={data} reload={reload} status={(t) => t.status} empty="Koi transfer nahi"
          filters={[{ label: "Se", get: (t) => t.from }, { label: "Tak", get: (t) => t.to }]}
          columns={[
            { key: "number", label: "No." },
            { key: "from", label: "Se" },
            { key: "to", label: "Tak" },
            { key: "lines", label: "Item", value: (t) => t.lines.map((l: any) => `${l.name} × ${l.qty}`).join(", "), render: (t: any) => t.lines.map((l: any) => `${l.name} × ${l.qty}`).join(", ") },
            { key: "createdAt", label: "Din", render: (t: any) => date(t.createdAt) },
            { key: "status", label: "Status", render: (t: any) => <Tag>{t.status}</Tag> },
          ]}
          bulk={[{ label: "Sab maal aa gaya", when: (t) => t.status === "IN_TRANSIT", run: (t) => api(`/inventory/transfers/${t.id}/receive`, {}) }]}
          actions={(t: any) => t.status === "IN_TRANSIT" ? (
            <Action kind="soft" button="Gin kar lo" title={`${t.number}: kitna aaya?`} fields={t.lines.map((l: any) => ({ name: l.productId, label: `${l.name} (bheja ${l.qty})`, type: "number", def: l.qty, required: true }))}
              submit={async (v) => { const r = await api(`/inventory/transfers/${t.id}/receive`, { lines: t.lines.map((l: any) => ({ productId: l.productId, received: Number(v[l.productId]) })) }); if (r.shortage?.length) alert(`Kam aaya: ${r.shortage.map((x: any) => `${x.name} ${x.short}`).join(", ")}. Malik ko bata diya.`); reload(); }} />
          ) : t.shortage?.length ? <small className="err">Kam: {t.shortage.map((x: any) => `${x.name} ${x.short}`).join(", ")}</small> : null}
        />
      )}
      {open && (
        <Modal title="Transfer" onClose={() => setOpen(false)} wide>
          <div className="form">
            <Select label="Kahan se" path="/r/warehouses?limit=200" value={fromId} set={setFrom} />
            <Select label="Kahan" path="/r/warehouses?limit=200" value={toId} set={setTo} />
          </div>
          <Lines rows={rows} set={setRows} label="Kya bhejna hai" />
          <Btn disabled={!fromId || !toId || !filled(rows).length} onClick={send}>Bhejo</Btn>
        </Modal>
      )}
    </Card>
  );
}

export function Production() {
  const [inputs, setIn] = useState<Row[]>(blank);
  const [outputs, setOut] = useState<Row[]>(blank);
  const [warehouseId, setWarehouse] = useState("");
  const run = useRun();
  const { data: moves, reload } = useData<any[]>("/inventory/moves");
  const save = async () => {
    const map = (r: Row[]) => filled(r).map((x) => ({ productId: x.productId, qty: Number(x.qty) }));
    if (await run(() => api("/inventory/production", { warehouseId: warehouseId || null, inputs: map(inputs), outputs: map(outputs) }), "Production darj")) setIn(blank()), setOut(blank()), reload();
  };
  const made = (moves ?? []).filter((m) => m.type === "PRODUCTION").slice(0, 30);
  return (
    <>
      <Card title="Production: kaccha maal se taiyar maal">
        <div className="form"><Select label="Godown" path="/r/warehouses?limit=200" value={warehouseId} set={setWarehouse} /></div>
        <Lines rows={inputs} set={setIn} label="Kya laga" />
        <Lines rows={outputs} set={setOut} label="Kya bana" />
        <Btn disabled={!filled(inputs).length || !filled(outputs).length} onClick={save}>Darj karo</Btn>
      </Card>
      <Card title="Pichhla production">
        {made.length ? made.map((m) => <p key={m.id} className="line"><span>{m.note} · {m.product}</span><b className={Number(m.quantity) < 0 ? "err" : ""}>{Number(m.quantity)}</b></p>) : <Empty>Abhi kuch nahi</Empty>}
      </Card>
    </>
  );
}

/** Suggested order from the last 30 days of sales, one purchase order per supplier. */
function Reorder() {
  const [open, setOpen] = useState(false);
  const [lead, setLead] = useState("7");
  const { data, reload } = useData<any[]>(open ? `/inventory/reorder?leadDays=${Number(lead) || 7}` : null);
  const run = useRun();
  const groups = new Map<string, any[]>();
  for (const r of data ?? []) groups.set(r.supplierId ?? "", [...(groups.get(r.supplierId ?? "") ?? []), r]);
  const order = async (supplierId: string, rows: any[]) => {
    (await run(() => api("/inventory/purchases", { supplierId, lines: rows.map((r) => ({ productId: r.productId, qty: r.suggested, cost: r.cost })) }), "Order ban gaya, Purchase mein dekhein")) && reload();
  };
  return (
    <>
      <Btn onClick={() => setOpen(true)}>Kya mangayein?</Btn>
      {open && (
        <Modal title="Reorder list (30 din ki bikri se)" onClose={() => setOpen(false)} wide>
          <label className="field half"><span>Supplier kitne din mein deta hai</span><input type="number" min={1} value={lead} onChange={(e) => setLead(e.target.value)} /></label>
          <p className="hint">Sujhaav = roz ki bikri × din + kam stock alert − abhi ka stock</p>
          {!data ? <Loading /> : !data.length ? <Empty>Abhi kuch mangane ki zaroorat nahi</Empty> : [...groups].map(([sid, rows]) => (
            <fieldset key={sid} className="lines">
              <legend>{rows[0].supplier ?? "Supplier pata nahi"}</legend>
              <ul className="list">{rows.map((r) => <li key={r.productId}>{r.name}: abhi {r.have} {r.unit}, roz {r.daily} → <b>{r.suggested} {r.unit}</b></li>)}</ul>
              {sid ? <Btn kind="soft" onClick={() => order(sid, rows)}>Is supplier ka order banao</Btn> : <small>Pehli baar Purchase screen se order banayein</small>}
            </fieldset>
          ))}
        </Modal>
      )}
    </>
  );
}
