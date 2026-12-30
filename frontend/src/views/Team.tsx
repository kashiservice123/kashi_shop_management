"use client";

import { LogIn, LogOut, Plus } from "lucide-react";
import { useState } from "react";
import { DataView } from "@/components/DataView";
import { Action, Btn, Card, Loading, Modal, Stat, Tag, useData, useRun } from "@/components/ui";
import { api, date, dateTime, inr, todayStr } from "@/lib/api";

const LEAVE = [{ value: "PAID", label: "Chhutti (salary ke saath)" }, { value: "SICK", label: "Bimari" }, { value: "UNPAID", label: "Bina salary" }];
const time = (v?: string) => (v ? new Date(v).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—");

/** The place to share a position, if the phone allows it; checking in works without it too. */
const position = () =>
  new Promise<object>((done) => {
    if (!navigator.geolocation) return done({});
    navigator.geolocation.getCurrentPosition((p) => done({ lat: p.coords.latitude, lng: p.coords.longitude }), () => done({}), { timeout: 4000 });
  });

export function MyWork() {
  const { data, error, reload } = useData<any>("/team/me");
  const run = useRun();
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const now = data.today;
  const punch = async (path: string, message: string) => {
    setBusy(true);
    await run(async () => api(`/team/${path}`, path === "checkin" ? await position() : {}), message);
    setBusy(false);
    reload();
  };
  const stars = data.reviews.length ? (data.reviews.reduce((t: number, r: any) => t + r.rating, 0) / data.reviews.length).toFixed(1) : "—";
  return (
    <>
      <Card title="Aaj" actions={
        !now?.checkIn ? <Btn busy={busy} onClick={() => punch("checkin", "Check-in ho gaya")}><LogIn size={16} /> Check in</Btn>
          : !now.checkOut ? <Btn kind="soft" busy={busy} onClick={() => punch("checkout", "Check-out ho gaya")}><LogOut size={16} /> Check out</Btn> : <Tag>DONE</Tag>
      }>
        <div className="stats">
          <Stat label="Aaye" value={time(now?.checkIn)} />
          <Stat label="Gaye" value={time(now?.checkOut)} />
          <Stat label="Is mahine haazir" value={data.attendance.filter((a: any) => a.date.startsWith(todayStr().slice(0, 7)) && ["PRESENT", "HALF"].includes(a.status)).length} />
          <Stat label="Meri rating" value={stars} hint={`${data.reviews.length} review`} />
        </div>
      </Card>
      <Card title="Chhutti" actions={<Action icon={<Plus size={16} />} button="Chhutti maangein" title="Chhutti ki arzi" fields={[{ name: "fromDate", label: "Se", type: "date", required: true, half: true }, { name: "toDate", label: "Tak", type: "date", required: true, half: true }, { name: "type", label: "Kaisi", type: "select", options: LEAVE, def: "PAID" }, { name: "reason", label: "Wajah" }]} submit={(v) => api("/team/leave", v).then(reload)} done="Arzi bhej di" />}>
        <DataView
          name="meri-chhutti" rows={data.leaves as any[]} status={(l) => l.status} empty="Koi arzi nahi"
          columns={[{ key: "fromDate", label: "Se", render: (l: any) => date(l.fromDate) }, { key: "toDate", label: "Tak", render: (l: any) => date(l.toDate) }, { key: "type", label: "Kaisi" }, { key: "reason", label: "Wajah" }, { key: "status", label: "Status", render: (l: any) => <Tag>{l.status}</Tag> }]}
        />
      </Card>
      <Card title="Haazri">
        <DataView
          name="meri-haazri" rows={data.attendance as any[]} status={(a) => a.status} empty="Abhi koi haazri nahi"
          totals={[{ label: "Kul ghante", sum: (a) => a.hours }]}
          columns={[{ key: "date", label: "Din", render: (a: any) => date(a.date) }, { key: "checkIn", label: "Aaye", render: (a: any) => time(a.checkIn) }, { key: "checkOut", label: "Gaye", render: (a: any) => time(a.checkOut) }, { key: "hours", label: "Ghante", num: true }, { key: "status", label: "Status", render: (a: any) => <Tag>{a.status}</Tag> }]}
        />
      </Card>
      <Card title="Salary">
        <DataView
          name="meri-salary" rows={data.slips as any[]} empty="Abhi koi salary slip nahi"
          totals={[{ label: "Mili hui salary", money: true, sum: (s) => (s.paidAt ? Number(s.amount) : 0) }]}
          columns={[{ key: "month", label: "Mahina" }, { key: "advance", label: "Advance", num: true, render: (s: any) => inr(s.advance) }, { key: "amount", label: "Mili", num: true, render: (s: any) => inr(s.amount) }, { key: "paidAt", label: "Kab", render: (s: any) => (s.paidAt ? date(s.paidAt) : "Baki") }]}
        />
      </Card>
      <div className="grid2">
        <Card title="Aane wali chhuttiyan">
          {!data.holidays.length && <p className="empty">Koi nahi</p>}
          {data.holidays.map((h: any) => <p key={h.id} className="line"><span>{h.name}</span><b>{date(h.date)}</b></p>)}
        </Card>
        <Card title="Mere review">
          {!data.reviews.length && <p className="empty">Abhi koi review nahi</p>}
          {data.reviews.map((r: any) => <p key={r.id} className="line"><span>{"⭐".repeat(r.rating)} {r.comment}</span><small>{r.byName} · {date(r.createdAt)}</small></p>)}
        </Card>
      </div>
    </>
  );
}

export function Leaves() {
  const { data, error, reload } = useData<any[]>("/team/leaves");
  const decide = (status: string) => (l: any) => api(`/team/leaves/${l.id}/decide`, { status });
  const pending = (l: any) => l.status === "PENDING";
  const run = useRun();
  return (
    <Card title="Chhutti ki arziyan">
      {!data ? <Loading error={error} /> : (
        <DataView
          name="chhutti" rows={data} reload={reload} status={(l) => l.status} empty="Koi arzi nahi"
          totals={[{ label: "Manzoor din", sum: (l) => (l.status === "APPROVED" ? l.days : 0) }]}
          filters={[{ label: "Staff", get: (l) => l.staff?.name }, { label: "Type", get: (l) => l.type }]}
          columns={[
            { key: "staff", label: "Staff", value: (l) => l.staff?.name, render: (l: any) => <>{l.staff?.name}<small>{l.staff?.role}</small></> },
            { key: "fromDate", label: "Se", render: (l: any) => date(l.fromDate) }, { key: "toDate", label: "Tak", render: (l: any) => date(l.toDate) },
            { key: "days", label: "Din", num: true }, { key: "type", label: "Kaisi" }, { key: "reason", label: "Wajah" },
            { key: "status", label: "Status", render: (l: any) => <Tag>{l.status}</Tag> },
          ]}
          bulk={[{ label: "Manzoor", when: pending, run: decide("APPROVED") }, { label: "Mana", kind: "danger", when: pending, confirm: "mana karein?", run: decide("REJECTED") }]}
          actions={(l: any) => pending(l) && (
            <>
              <Btn kind="soft" onClick={async () => (await run(() => decide("APPROVED")(l), "Manzoor")) && reload()}>Manzoor</Btn>
              <Btn kind="ghost" onClick={async () => (await run(() => decide("REJECTED")(l), "Mana kiya")) && reload()}>Mana</Btn>
            </>
          )}
        />
      )}
    </Card>
  );
}

export function Performance() {
  const [from, setFrom] = useState(() => todayStr().slice(0, 8) + "01");
  const [to, setTo] = useState(todayStr);
  const { data, error } = useData<any[]>(`/team/performance?from=${from}&to=${to}`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Staff ka kaam" actions={<><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="Se" /><input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="Tak" /></>}>
      {!data ? <Loading error={error} /> : (
        <DataView
          name="performance" rows={data}
          totals={[{ label: "Kul bikri", money: true, sum: (u) => u.sales }, { label: "Customer sambhale", sum: (u) => u.customers + u.walkIns }]}
          filters={[{ label: "Role", get: (u) => u.role }]}
          columns={[
            { key: "name", label: "Naam", render: (u: any) => <>{u.name}<small>{u.role}</small></> },
            { key: "bills", label: "Bill", num: true }, { key: "sales", label: "Bikri", num: true, render: (u: any) => inr(u.sales) },
            { key: "customers", label: "Customer", num: true }, { key: "walkIns", label: "Walk-in", num: true },
            { key: "repairs", label: "Repair", num: true }, { key: "deliveries", label: "Delivery", num: true },
            { key: "present", label: "Haazir din", num: true }, { key: "hours", label: "Ghante", num: true },
            { key: "rating", label: "Rating", num: true, render: (u: any) => (u.rating ? `${u.rating} ⭐ (${u.reviews})` : "—") },
          ]}
          actions={(u: any) => (
            <>
              <Btn kind="soft" onClick={() => setOpen(u.id)}>Kaam dekhein</Btn>
              <Action kind="ghost" button="Review" title={`${u.name} ka review`} fields={[{ name: "rating", label: "Rating", type: "select", required: true, options: ["5", "4", "3", "2", "1"] }, { name: "comment", label: "Baat", type: "textarea" }]} submit={(v) => api("/team/reviews", { ...v, userId: u.id })} done="Review likh diya" />
            </>
          )}
        />
      )}
      {open && <Activity id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function Activity({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useData<any>(`/team/${id}/activity`);
  return (
    <Modal title={data ? `${data.name} ne kya sambhala` : "Kaam"} onClose={onClose}>
      {!data ? <Loading error={error} /> : (
        <>
          {!data.sales.length && <p className="empty">Abhi koi bill nahi</p>}
          {data.sales.map((s: any) => (
            <p key={s.id} className="line">
              <span>{s.number} · {s.party?.name ?? "Walk-in"}<small>{s.lines.map((l: any) => `${l.name} × ${Number(l.quantity)}`).join(", ")} · {dateTime(s.createdAt)}</small></span>
              <b>{inr(s.total)}</b>
            </p>
          ))}
          {data.reviews.length > 0 && <h3>Review</h3>}
          {data.reviews.map((r: any) => <p key={r.id} className="line"><span>{"⭐".repeat(r.rating)} {r.comment}</span><small>{r.byName}</small></p>)}
        </>
      )}
    </Modal>
  );
}
