"use client";

import { useState } from "react";
import { DataView } from "@/components/DataView";
import { Action, Btn, Card, Loading, Modal, Stat, useData } from "@/components/ui";
import { api, date, inr } from "@/lib/api";

const bills = (rows: any[]) => (
  <DataView
    name="agent-bill" rows={rows} empty="Abhi koi bill nahi"
    totals={[{ label: "Commission", money: true, sum: (e) => e.commission }]}
    columns={[{ key: "number", label: "Bill" }, { key: "createdAt", label: "Din", render: (e: any) => date(e.createdAt) }, { key: "customer", label: "Customer" }, { key: "total", label: "Bill ₹", num: true, render: (e: any) => inr(e.total) }, { key: "commission", label: "Commission", num: true, render: (e: any) => inr(e.commission) }]}
  />
);

/** What each agent sold, earned and is still owed. */
export function AgentBook() {
  const { data, error, reload } = useData<any[]>("/agents/summary");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Agent ka hisaab" actions={<Btn kind="ghost" onClick={reload}>Taaza karein</Btn>}>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="agent-hisaab" rows={data} empty="Upar agent jodein, phir bill banate waqt agent chunein"
          totals={[{ label: "Kul bikri", money: true, sum: (a) => a.sales }, { label: "Commission dena baki", money: true, tone: "warn", sum: (a) => a.balance }]}
          columns={[
            { key: "name", label: "Agent" }, { key: "bills", label: "Bill", num: true }, { key: "customers", label: "Customer", num: true },
            { key: "sales", label: "Bikri", num: true, render: (a: any) => inr(a.sales) }, { key: "earned", label: "Bana", num: true, render: (a: any) => inr(a.earned) },
            { key: "paid", label: "Diya", num: true, render: (a: any) => inr(a.paid) }, { key: "balance", label: "Baki", num: true, render: (a: any) => inr(a.balance) },
          ]}
          actions={(a: any) => (
            <>
              <Btn kind="ghost" onClick={() => setOpen(a.id)}>Bill</Btn>
              {a.balance > 0 && <Action kind="soft" button="Commission do" title={a.name} fields={[{ name: "amount", label: "Rakam ₹", type: "number", required: true, def: a.balance }, { name: "method", label: "Mode", type: "select", options: ["CASH", "UPI", "BANK"], def: "CASH" }]} submit={(v) => api(`/agents/${a.id}/pay`, v).then(reload)} />}
            </>
          )}
        />
      )}
      {open && <Statement id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function Statement({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useData<any>(`/agents/${id}`);
  return (
    <Modal title={data?.agent.name ?? "Agent"} onClose={onClose}>
      {!data ? <Loading error={error} /> : bills(data.entries)}
    </Modal>
  );
}

/** The agent's own login. */
export function MyAgent() {
  const { data, error } = useData<any>("/agents/mine");
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="stats">
        <Stat label="Meri bikri" value={inr(data.sales)} hint={`${data.bills} bill, ${data.customers} customer`} />
        <Stat label="Commission bana" value={inr(data.earned)} />
        <Stat label="Mil chuka" value={inr(data.paid)} tone="good" />
        <Stat label="Baki" value={inr(data.balance)} tone="warn" />
      </div>
      <Card title="Mere bill">{bills(data.entries)}</Card>
      <Card title="Payment">
        {!data.payments.length && <p className="empty">Abhi koi payment nahi</p>}
        {data.payments.map((p: any) => <p key={p.id} className="line"><span>{date(p.createdAt)} · {p.method}</span><b>{inr(p.amount)}</b></p>)}
      </Card>
    </>
  );
}
