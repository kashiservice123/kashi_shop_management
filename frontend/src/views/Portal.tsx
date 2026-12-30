"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { DataView } from "@/components/DataView";
import { Action, Btn, Card, Loading, SearchBox, Stat, Tag, useData, useRun } from "@/components/ui";
import { api, date, inr } from "@/lib/api";

const items = (lines: any[]) => lines.map((l) => `${l.name} × ${Number(l.qty ?? l.quantity)}`).join(", ");

export default function Portal({ tab }: { tab: string }) {
  const { data: d, error, reload } = useData<any>("/portal");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [address, setAddress] = useState("");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const run = useRun();
  if (!d) return <Loading error={error} />;
  const supplier = !!d.orders;
  if (tab === "claim") return <Claims supplier={supplier} records={supplier ? d.orders : d.bills} />;

  if (tab === "shop" && !supplier) {
    const total = d.products.reduce((t: number, p: any) => t + (cart[p.id] ?? 0) * Number(p.sellingPrice), 0);
    const order = async () => {
      const lines = Object.entries(cart).filter(([, qty]) => qty > 0).map(([productId, qty]) => ({ productId, qty }));
      if (await run(() => api("/portal/order", { lines, address }), "Order pahunch gaya")) setCart({}), reload();
    };
    return (
      <Card title={`${d.shop.name}: order karein`}>
        <div className="toolbar">
          <SearchBox value={q} onChange={setQ} placeholder="Saman khojein" />
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
            <option value="">Sab category</option>
            {[...new Set<string>(d.products.map((p: any) => p.category).filter(Boolean))].sort().map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="tiles">
          {d.products.filter((p: any) => (!cat || p.category === cat) && p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 80).map((p: any) => (
            <div key={p.id}>
              <b>{p.name}</b>
              <span>{inr(p.sellingPrice)} / {p.unit}</span>
              <input type="number" min="0" placeholder="Matra" aria-label={`${p.name} matra`} value={cart[p.id] || ""} onChange={(e) => setCart({ ...cart, [p.id]: Number(e.target.value) })} />
            </div>
          ))}
        </div>
        <label className="field"><span>Delivery ka pata</span><input value={address} onChange={(e) => setAddress(e.target.value)} /></label>
        <p className="line big"><span>Andaza (GST alag)</span><b>{inr(total)}</b></p>
        <Btn disabled={!total || !address} onClick={order}>Order bhejo</Btn>
      </Card>
    );
  }

  return (
    <>
      <div className="stats">
        <Stat label={supplier ? "Aapko milna baki" : "Aapka baki"} value={inr(d.balance)} tone={d.balance > 0 ? "warn" : "good"} />
        <Stat label="Dukaan" value={d.shop.name} hint={d.shop.phone} />
        {d.shop.upiId && !supplier && d.balance > 0 && <a className="btn primary" href={`upi://pay?pa=${encodeURIComponent(d.shop.upiId)}&pn=${encodeURIComponent(d.shop.name)}&am=${d.balance}&cu=INR`}>UPI se bharein</a>}
      </div>
      {supplier ? (
        <Card title="Mere order">
          <DataView
            name="mere-order" rows={d.orders as any[]} status={(o) => o.status}
            totals={[{ label: "Kul rakam", money: true, sum: (o) => Number(o.total) }]}
            columns={[
              { key: "number", label: "PO" }, { key: "lines", label: "Item", value: (o) => items(o.lines), render: (o: any) => items(o.lines) },
              { key: "total", label: "Rakam", num: true, render: (o: any) => inr(o.total) }, { key: "status", label: "Status", render: (o: any) => <Tag>{o.status}</Tag> },
            ]}
            actions={(o: any) => o.status === "ORDERED" && <Action kind="soft" button="Jawab do" title={o.number} fields={[{ name: "note", label: "Kab bhejenge", required: true }]} submit={(v) => api("/portal/dispatch", { ...v, purchaseId: o.id }).then(reload)} />}
          />
        </Card>
      ) : (
        <>
          <Card title="Mere bill">
            <DataView
              name="mere-bill" rows={d.bills as any[]} status={(b) => b.status}
              totals={[{ label: "Kul kharidari", money: true, sum: (b) => (b.status === "CANCELLED" ? 0 : Number(b.total)) }]}
              columns={[
                { key: "number", label: "Bill" }, { key: "createdAt", label: "Din", render: (b: any) => date(b.createdAt) },
                { key: "lines", label: "Item", value: (b) => items(b.lines), render: (b: any) => items(b.lines) },
                { key: "total", label: "Kul", num: true, render: (b: any) => inr(b.total) }, { key: "status", label: "Status", render: (b: any) => <Tag>{b.status}</Tag> },
              ]}
            />
          </Card>
          <Card title="Delivery">
            <DataView
              name="meri-delivery" rows={d.deliveries as any[]} status={(x) => x.status} empty="Koi delivery nahi"
              columns={[{ key: "number", label: "No." }, { key: "address", label: "Pata" }, { key: "status", label: "Status", render: (x: any) => <Tag>{x.status}</Tag> }]}
              actions={(x: any) => <a className="btn ghost" href={`/track/${x.trackToken}`}>Track</a>}
            />
          </Card>
          {d.jobs.length > 0 && (
            <Card title="Mera repair">
              <DataView
                name="mera-repair" rows={d.jobs as any[]} status={(j) => j.status}
                columns={[{ key: "number", label: "Job" }, { key: "item", label: "Saman" }, { key: "total", label: "Rakam", num: true, render: (j: any) => inr(j.total) }, { key: "status", label: "Status", render: (j: any) => <Tag>{j.status}</Tag> }]}
              />
            </Card>
          )}
        </>
      )}
      <Card title="Payment">
        <DataView
          name="meri-payment" rows={d.payments as any[]} empty="Abhi koi payment nahi"
          totals={[{ label: "Kul payment", money: true, sum: (p) => Number(p.amount) }]}
          filters={[{ label: "Mode", get: (p) => p.method }]}
          columns={[{ key: "createdAt", label: "Din", render: (p: any) => date(p.createdAt) }, { key: "method", label: "Mode" }, { key: "amount", label: "Rakam", num: true, render: (p: any) => inr(p.amount) }]}
        />
      </Card>
    </>
  );
}

function Claims({ supplier, records }: { supplier: boolean; records: any[] }) {
  const { data, error, reload } = useData<any[]>("/requests/mine");
  return (
    <Card title={supplier ? "Claim" : "Return / shikayat"} actions={
      <Action icon={<Plus size={16} />} button={supplier ? "Naya claim" : "Nayi shikayat"} title={supplier ? "Claim bhejein" : "Return / shikayat"} fields={[
        { name: "refId", label: supplier ? "Order (ho to)" : "Bill (ho to)", type: "select", options: records.map((r) => ({ value: r.id, label: `${r.number} · ${inr(r.total)}` })) },
        { name: "message", label: "Kya dikkat hai", type: "textarea", required: true },
      ]} submit={(v) => api("/requests/mine", v).then(reload)} done="Dukaan ko bhej diya" />
    }>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="meri-shikayat" rows={data} status={(r) => r.status} empty="Abhi kuch nahi bheja"
          columns={[
            { key: "number", label: "No." }, { key: "createdAt", label: "Din", render: (r: any) => date(r.createdAt) },
            { key: "message", label: "Dikkat" }, { key: "reply", label: "Dukaan ka jawab" },
            { key: "status", label: "Status", render: (r: any) => <Tag>{r.status}</Tag> },
          ]}
        />
      )}
    </Card>
  );
}
