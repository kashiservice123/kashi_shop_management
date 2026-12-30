"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DataView } from "@/components/DataView";
import MapView, { Pin } from "@/components/MapView";
import { Action, Btn, Card, Empty, Loading, SearchBox, Tabs, Tag, useData, useRun } from "@/components/ui";
import { api, date, dateTime, inr, waLink } from "@/lib/api";

const STAGES: [string, string][] = [["RECEIVED", "Jama"], ["DIAGNOSING", "Jaanch"], ["AWAITING_APPROVAL", "Customer ki haan"], ["AWAITING_PARTS", "Part ka intezar"], ["IN_PROGRESS", "Ban raha"], ["READY", "Taiyar"], ["DELIVERED", "De diya"]];

export function Jobs() {
  const [q, setQ] = useState("");
  const [view, setView] = useState("list");
  const { data, error, reload } = useData<any[]>(`/jobs${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  const act = (path: string, body: unknown) => api(`/jobs/${path}`, body).then((r) => (reload(), r));
  const label = (s: string) => STAGES.find(([v]) => v === s)?.[1] ?? s;
  const openJob = (j: any) => !["DELIVERED", "CANCELLED"].includes(j.status);
  const setStatus = (status: string) => (j: any) => api(`/jobs/${j.id}/status`, { status });
  const actions = (j: any) => {
    const i = STAGES.findIndex(([v]) => v === j.status);
    return openJob(j) && (
      <>
        <Action kind="soft" button="Status" title={j.number} initial={j} fields={[
          { name: "status", label: "Status", type: "select", options: [...STAGES.slice(0, 6).map(([v, l]) => ({ value: v, label: l })), { value: "CANCELLED", label: "Cancel" }], required: true, def: STAGES[Math.min(i + 1, 5)]?.[0] },
          { name: "labourCharge", label: "Majdoori ₹", type: "number", half: true }, { name: "estimate", label: "Andaza ₹", type: "number", half: true },
          { name: "technicianId", label: "Technician", type: "select", from: "/jobs/technicians" }, { name: "note", label: "Note" },
        ]} submit={(v) => act(`${j.id}/status`, v)} />
        <Action kind="ghost" button="+ Part" title={`${j.number}: part lagao`} fields={[
          { name: "productId", label: "Part", type: "select", from: "/r/products?limit=1000", required: true },
          { name: "qty", label: "Kitna", type: "number", required: true, def: 1, half: true }, { name: "price", label: "Daam ₹ (khali = list)", type: "number", half: true },
        ]} submit={(v) => act(`${j.id}/parts`, v)} />
        {j.status === "READY" && (
          <Action button="Bill banao aur do" title={`${j.number}: ${inr(j.total)}`} fields={[
            { name: "paid", label: "Abhi mila ₹", type: "number", def: Number(j.total), half: true },
            { name: "method", label: "Mode", type: "select", options: ["CASH", "UPI", "CARD"], def: "CASH", half: true },
            { name: "warrantyMonths", label: "Repair ki guarantee (mahine)", type: "number", def: 0 },
          ]} submit={(v) => act(`${j.id}/deliver`, v)} />
        )}
        {j.phone && <a className="btn ghost" target="_blank" rel="noreferrer" href={waLink(j.phone, `Namaste, aapka ${j.item} (${j.number}): ${label(j.status)}. ${inr(j.total)}`)}>WhatsApp</a>}
      </>
    );
  };
  return (
    <>
      <div className="toolbar">
        <Tabs tabs={[["list", "List"], ["board", "Board"]]} value={view} onChange={setView} />
        {view === "board" && <SearchBox value={q} onChange={setQ} placeholder="Job no., saman, serial, mobile" />}
        <Action icon={<Plus size={16} />} button="Naya job card" title="Repair job card" fields={[
          { name: "customerName", label: "Customer", required: true, half: true }, { name: "phone", label: "Mobile", type: "tel", half: true },
          { name: "partyId", label: "Khata (udhaar ke liye)", type: "select", from: "/r/customers?limit=1000", half: true },
          { name: "item", label: "Saman", required: true, half: true }, { name: "serial", label: "Serial / IMEI", half: true },
          { name: "estimate", label: "Andaza ₹", type: "number", half: true }, { name: "technicianId", label: "Technician", type: "select", from: "/jobs/technicians", half: true },
          { name: "promisedAt", label: "Kab tak", type: "date", half: true }, { name: "problem", label: "Kharabi", type: "textarea", required: true },
        ]} submit={(v) => api("/jobs", v).then(reload)} />
      </div>
      {!data ? <Loading error={error} /> : view === "list" ? (
        <Card title="Repair job">
          <DataView
            name="jobs" rows={data} reload={reload} status={(j) => j.status} empty="Koi job card nahi"
            totals={[{ label: "Der ho rahi", tone: "warn", match: (j) => j.late }, { label: "Warranty wale", match: (j) => j.underWarranty }, { label: "Kul rakam", money: true, sum: (j) => Number(j.total) }]}
            filters={[{ label: "Technician", get: (j) => j.technician }]}
            columns={[
              { key: "number", label: "Job" },
              { key: "item", label: "Saman", render: (j: any) => <>{j.item}<small>{j.problem}</small></> },
              { key: "customerName", label: "Customer", render: (j: any) => <>{j.customerName}<small>{j.phone}</small></> },
              { key: "technician", label: "Technician" },
              { key: "total", label: "Rakam", num: true, render: (j: any) => inr(j.total) },
              { key: "status", label: "Status", render: (j: any) => <Tag>{j.status}</Tag> },
            ]}
            bulk={[
              { label: "Ban raha", when: openJob, run: setStatus("IN_PROGRESS") },
              { label: "Part ka intezar", when: openJob, run: setStatus("AWAITING_PARTS") },
              { label: "Taiyar", when: openJob, run: setStatus("READY") },
              { label: "Cancel", kind: "danger", confirm: "job cancel karein?", when: openJob, run: setStatus("CANCELLED") },
            ]}
            actions={actions}
          />
        </Card>
      ) : (
        <div className="board">
          {STAGES.map(([status, title]) => {
            const list = data.filter((j) => j.status === status);
            return (
              <section key={status}>
                <h2>{title} <span>{list.length}</span></h2>
                {list.map((j) => (
                  <article key={j.id}>
                    <b>{j.number} · {j.item}</b>
                    <p>{j.customerName} · {j.problem}</p>
                    <p>
                      {j.underWarranty && <Tag>WARRANTY_DONE</Tag>} {j.late && <Tag>OVERDUE</Tag>} {j.technician && <small>{j.technician}</small>}
                    </p>
                    <p className="line"><span>{j.parts.length} part · majdoori {inr(j.labourCharge)}</span><b>{inr(j.total)}</b></p>
                    <div className="row wrap">{actions(j)}</div>
                    {j.warrantyUntil && <small>Guarantee {date(j.warrantyUntil)} tak</small>}
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

const openTrip = (d: any) => !["DELIVERED", "CANCELLED"].includes(d.status);
const inHand = (d: any) => Number(d.cashCollected) > 0 && !d.cashDeposited;

export function Delivery() {
  const { data, error, reload } = useData<any[]>("/delivery");
  const { data: live, reload: reloadLive } = useData<any>("/delivery/drivers");
  const run = useRun();
  const [driver, setDriver] = useState("");
  useEffect(() => {
    const t = setInterval(() => (reload(), reloadLive()), 15_000);
    return () => clearInterval(t);
  }, [reload, reloadLive]);
  if (!data) return <Loading error={error} />;
  const pins: Pin[] = [];
  if (live?.shop.lat != null) pins.push({ ...live.shop, label: live.shop.name, kind: "shop" });
  for (const d of live?.drivers ?? []) if (d.lastLat != null) pins.push({ lat: d.lastLat, lng: d.lastLng, label: `${d.name} · ${dateTime(d.lastSeenAt)}`, kind: "driver" });
  for (const d of data) if (d.lat != null && !["DELIVERED", "CANCELLED"].includes(d.status)) pins.push({ lat: d.lat, lng: d.lng, label: `${d.number} ${d.address}`, kind: "drop" });
  const driverOptions = (live?.drivers ?? []).map((d: any) => ({ value: d.id, label: d.name }));
  const move = async (id: string, body: object) => (await run(() => api(`/delivery/${id}/status`, body), "Ho gaya")) && reload();
  return (
    <>
      <Card title="Live map" actions={<small>{live?.shop.lat == null ? "Settings mein dukaan ki location lagayein" : `Radius ${live.shop.radiusKm} km`}</small>}>
        <MapView pins={pins} radiusKm={live?.shop.radiusKm} />
      </Card>
      <Card title="Delivery" actions={
        <Action icon={<Plus size={16} />} button="Nayi delivery" title="Delivery" fields={[
          { name: "partyId", label: "Customer", type: "select", from: "/r/customers?limit=1000" }, { name: "address", label: "Pata", required: true },
          { name: "lat", label: "Latitude", type: "number", half: true }, { name: "lng", label: "Longitude", type: "number", half: true },
          { name: "driverId", label: "Driver", type: "select", options: driverOptions, half: true }, { name: "cash", label: "Cash lena ₹", type: "number", half: true },
          { name: "force", label: "Radius se bahar ho tab bhi", type: "check" },
        ]} submit={(v) => api("/delivery", v).then(reload)} />
      }>
        <div className="toolbar">
          <label className="inline">Bulk mein driver
            <select value={driver} onChange={(e) => setDriver(e.target.value)}>
              <option value="">Chunein</option>
              {driverOptions.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        </div>
        <DataView
          name="delivery" rows={data} reload={() => (reload(), reloadLive())} status={(d) => d.status} empty="Koi delivery nahi"
          totals={[
            { label: "Cash lena baki", money: true, tone: "warn", sum: (d) => (openTrip(d) ? Number(d.cashToCollect) : 0) },
            { label: "Driver ke paas cash", money: true, tone: "warn", sum: (d) => (inHand(d) ? Number(d.cashCollected) : 0) },
          ]}
          filters={[{ label: "Driver", get: (d) => d.driver }]}
          columns={[
            { key: "number", label: "No." },
            { key: "party", label: "Customer", value: (d) => d.party?.name ?? "-", render: (d: any) => d.party?.name ?? "-" },
            { key: "address", label: "Pata" },
            { key: "driver", label: "Driver" },
            { key: "cashToCollect", label: "Cash", num: true, render: (d: any) => inr(d.cashToCollect) },
            { key: "status", label: "Status", render: (d: any) => <Tag>{d.status}</Tag> },
          ]}
          bulk={[
            { label: "Pack", when: (d) => d.status === "CREATED", run: (d) => api(`/delivery/${d.id}/status`, { status: "PACKED" }) },
            { label: "Driver do", when: openTrip, run: async (d) => { if (!driver) throw new Error("Pehle upar driver chunein"); await api(`/delivery/${d.id}/status`, { status: "ASSIGNED", driverId: driver }); } },
            { label: "Cash jama", when: inHand, confirm: "cash mil gaya?", run: (d) => api(`/delivery/${d.id}/deposit`, {}) },
            { label: "Cancel", kind: "danger", when: openTrip, confirm: "delivery cancel karein?", run: (d) => api(`/delivery/${d.id}/status`, { status: "CANCELLED" }) },
          ]}
          actions={(d: any) => (
            <>
              {openTrip(d) && (
                <Action kind="soft" button="Aage" title={d.number} fields={[
                  { name: "status", label: "Status", type: "select", options: ["PACKED", "ASSIGNED", "ON_WAY", "NEAR", "DELIVERED", "FAILED", "CANCELLED"], required: true },
                  { name: "driverId", label: "Driver", type: "select", options: driverOptions }, { name: "otp", label: "OTP (De diya ke liye)" }, { name: "note", label: "Note" },
                ]} submit={(v) => api(`/delivery/${d.id}/status`, v).then(reload)} />
              )}
              <a className="btn ghost" target="_blank" rel="noreferrer" href={d.party?.phone ? waLink(d.party.phone, `Aapka order track karein: ${location.origin}/track/${d.trackToken}`) : `/track/${d.trackToken}`}>
                {d.party?.phone ? "Link bhejo" : "Track"}
              </a>
              {inHand(d) && <Btn kind="ghost" onClick={async () => (await run(() => api(`/delivery/${d.id}/deposit`, {}), "Cash jama")) && reload()}>Cash jama</Btn>}
              {d.status === "CREATED" && <Btn kind="ghost" onClick={() => move(d.id, { status: "PACKED" })}>Pack</Btn>}
            </>
          )}
        />
      </Card>
    </>
  );
}

/** The driver's own screen: trips, live GPS sharing, OTP hand-over and SOS. */
export function Trips() {
  const [tab, setTab] = useState("trips");
  const { data, error, reload } = useData<any[]>("/delivery");
  const [sharing, setSharing] = useState(false);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [problem, setProblem] = useState("");
  const last = useRef(0);
  const run = useRun();

  useEffect(() => {
    if (!sharing) return;
    if (!navigator.geolocation) return setProblem("Is phone mein GPS nahi mila");
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const at = { lat: p.coords.latitude, lng: p.coords.longitude };
        setHere(at), setProblem("");
        if (Date.now() - last.current < 15_000) return;
        last.current = Date.now();
        api("/delivery/ping", at).then((r) => r.near && reload()).catch((e) => setProblem(e.message));
      },
      (e) => setProblem(`Location nahi mili: ${e.message}`),
      { enableHighAccuracy: true, maximumAge: 10_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [sharing, reload]);

  if (!data) return <Loading error={error} />;
  const open = data.filter((d) => !["DELIVERED", "CANCELLED"].includes(d.status));
  const pins: Pin[] = [...(here ? [{ ...here, label: "Aap", kind: "driver" as const }] : []), ...open.filter((d) => d.lat != null).map((d) => ({ lat: d.lat, lng: d.lng, label: d.address, kind: "drop" as const }))];
  const tabs = <Tabs tabs={[["trips", "Safar"], ["cash", "Cash"], ["pickup", "Return pickup"], ["kharcha", "Gaadi kharcha"]]} value={tab} onChange={setTab} />;
  if (tab !== "trips") return <>{tabs}{tab === "cash" ? <DriverCash rows={data} /> : tab === "pickup" ? <Pickups /> : <VehicleSpend />}</>;
  return (
    <>
      {tabs}
      <Card title="Mera safar" actions={
        <>
          <Btn kind={sharing ? "danger" : "primary"} onClick={() => setSharing(!sharing)}>{sharing ? "GPS band" : "GPS chalu karo"}</Btn>
          <Action kind="danger" button="SOS" title="Madad chahiye" fields={[{ name: "message", label: "Kya hua", required: true }]} submit={(v) => api("/delivery/sos", v)} done="Malik ko khabar bhej di" />
        </>
      }>
        {problem && <p className="err">{problem}</p>}
        <p className="hint">{sharing ? "Location har 15 second mein dukaan ko ja rahi hai. Screen band na karein." : "Nikalte waqt GPS chalu karein."}</p>
        <MapView pins={pins} />
      </Card>
      {!open.length && <Card><Empty>Abhi koi delivery nahi</Empty></Card>}
      <div className="cards">
        {open.map((d) => (
          <Card key={d.id} title={d.number} actions={<Tag>{d.status}</Tag>}>
            <p><b>{d.party?.name}</b><br />{d.address}</p>
            {Number(d.cashToCollect) > 0 && <p className="big">Cash lena: {inr(d.cashToCollect)}</p>}
            <div className="row wrap">
              {d.party?.phone && <a className="btn ghost" href={`tel:${d.party.phone}`}>Call</a>}
              <a className="btn ghost" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${d.lat != null ? `${d.lat},${d.lng}` : encodeURIComponent(d.address)}`}>Raasta</a>
              {d.status !== "ON_WAY" && d.status !== "NEAR" && <Btn kind="soft" onClick={async () => (await run(() => api(`/delivery/${d.id}/status`, { status: "ON_WAY" }), "Nikal gaye")) && (setSharing(true), reload())}>Nikla</Btn>}
              <Action button="De diya" title="Customer ka OTP" fields={[{ name: "otp", label: "4 anko ka OTP", required: true }, { name: "cash", label: "Cash mila ₹", type: "number", def: Number(d.cashToCollect) }]} submit={(v) => api(`/delivery/${d.id}/status`, { ...v, status: "DELIVERED" }).then(reload)} />
              <Action kind="ghost" button="Nahi mila" title="Delivery nahi hui" fields={[{ name: "note", label: "Wajah", required: true }]} submit={(v) => api(`/delivery/${d.id}/status`, { ...v, status: "FAILED" }).then(reload)} />
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}

function DriverCash({ rows }: { rows: any[] }) {
  return (
    <Card title="Cash ka hisaab">
      <DataView
        name="mera-cash" rows={rows.filter((d) => Number(d.cashCollected) > 0)} status={(d) => (d.cashDeposited ? "JAMA" : "HAATH_MEIN")} empty="Abhi koi cash nahi"
        totals={[{ label: "Haath mein cash", money: true, tone: "warn", sum: (d) => (inHand(d) ? Number(d.cashCollected) : 0) }]}
        columns={[
          { key: "number", label: "No." },
          { key: "address", label: "Pata" },
          { key: "cashCollected", label: "Cash", num: true, render: (d: any) => inr(d.cashCollected) },
          { key: "deliveredAt", label: "Kab", render: (d: any) => dateTime(d.deliveredAt) },
        ]}
      />
      <p className="hint">Cash dukaan par dene ke baad malik “Cash jama” dabayenge.</p>
    </Card>
  );
}

function Pickups() {
  const { data, error, reload } = useData<any[]>("/requests/pickups");
  const run = useRun();
  if (!data) return <Loading error={error} />;
  if (!data.length) return <Card><Empty>Koi return pickup nahi</Empty></Card>;
  return (
    <div className="cards">
      {data.map((r) => (
        <Card key={r.id} title={r.number}>
          <p><b>{r.party?.name}</b><br />{r.party?.address}<br />{r.message}</p>
          <div className="row wrap">
            {r.party?.phone && <a className="btn ghost" href={`tel:${r.party.phone}`}>Call</a>}
            <Btn onClick={async () => (await run(() => api(`/requests/pickups/${r.id}`, {}), "Saman utha liya")) && reload()}>Saman le liya</Btn>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function VehicleSpend() {
  const { data, error, reload } = useData<any>("/delivery/vehicle-expense");
  if (!data) return <Loading error={error} />;
  return (
    <Card title="Gaadi ka kharcha" actions={
      <Action icon={<Plus size={16} />} button="Kharcha likho" title="Gaadi kharcha" fields={[
        { name: "vehicleId", label: "Gaadi", type: "select", options: data.vehicles.map((v: any) => ({ value: v.id, label: v.number })) },
        { name: "work", label: "Kya kaam (petrol, repair...)", required: true },
        { name: "km", label: "Meter (km)", type: "number", half: true }, { name: "amount", label: "Rakam ₹", type: "number", required: true, half: true },
      ]} submit={(v) => api("/delivery/vehicle-expense", v).then(reload)} />
    }>
      <DataView
        name="gaadi-kharcha" rows={data.expenses as any[]} empty="Abhi koi kharcha nahi"
        totals={[{ label: "Kul kharcha", money: true, sum: (e) => Number(e.amount) }]}
        columns={[
          { key: "createdAt", label: "Din", render: (e: any) => date(e.createdAt) },
          { key: "label", label: "Vivaran" },
          { key: "amount", label: "Rakam", num: true, render: (e: any) => inr(e.amount) },
        ]}
      />
    </Card>
  );
}
