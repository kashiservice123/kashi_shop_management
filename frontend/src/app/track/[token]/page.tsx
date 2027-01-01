"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";
import MapView, { Pin } from "@/components/MapView";
import { Form, Loading, Tag, useData, useRun } from "@/components/ui";
import { api, dateTime, inr } from "@/lib/api";

const FLOW = ["CREATED", "PACKED", "ASSIGNED", "ON_WAY", "NEAR", "DELIVERED"];
const LABEL = ["Order bana", "Pack hua", "Driver ko diya", "Raste mein", "Paas aa gaya", "De diya"];

export default function Track() {
  const { token } = useParams<{ token: string }>();
  const { data: d, error, reload } = useData<any>(`/public/track/${encodeURIComponent(token)}`);
  const run = useRun();
  useEffect(() => {
    const t = setInterval(reload, 15_000);

    return () => clearInterval(t);
  }, [reload]);
  if (!d) return <div className="auth"><div className="card"><Loading error={error} /></div></div>;
  const at = FLOW.indexOf(d.status);
  const pins: Pin[] = [];
  if (d.lat != null) pins.push({ lat: d.lat, lng: d.lng, label: "Aapka ghar", kind: "drop" });
  if (d.driver?.lastLat != null) pins.push({ lat: d.driver.lastLat, lng: d.driver.lastLng, label: d.driver.name, kind: "driver" });
  return (
    <div className="auth">
      <div className="card wide">
        <h1>{d.shop.name}</h1>
        <p>{d.number} · <Tag>{d.status}</Tag></p>
        {at >= 0 && <ol className="way">{LABEL.map((l, i) => <li key={l} className={i <= at ? "on" : ""}><b>{i + 1}</b>{l}</li>)}</ol>}
        {d.otp && <p className="otp">Saman milne par ye OTP driver ko dein <b>{d.otp}</b></p>}
        <p>{d.address}{Number(d.cashToCollect) > 0 && ` · Dena: ${inr(d.cashToCollect)}`}</p>
        {d.bill && (
          <details>
            <summary>Bill {d.bill.number}: {inr(d.bill.total)}</summary>
            <ul className="list">{d.bill.lines.map((l: any, i: number) => <li key={i}>{l.name} × {Number(l.quantity)} · {inr(l.total)}</li>)}</ul>
          </details>
        )}
        {d.shop.upiId && Number(d.cashToCollect) > 0 && d.otp && <a className="btn primary" href={`upi://pay?pa=${encodeURIComponent(d.shop.upiId)}&pn=${encodeURIComponent(d.shop.name)}&am=${Number(d.cashToCollect)}&cu=INR&tn=${encodeURIComponent(d.number)}`}>UPI se {inr(d.cashToCollect)} bharein</a>}
        {d.driver && <p>Driver: <b>{d.driver.name}</b>{d.driver.lastSeenAt && ` · location ${dateTime(d.driver.lastSeenAt)}`}</p>}
        {pins.length > 0 && <MapView pins={pins} />}
        {d.status === "DELIVERED" && (d.rated ? <p>Rating ke liye dhanyavaad! ⭐</p> : (
          <Form label="Rating bhejein" submit={(v) => run(async () => (await api(`/public/track/${encodeURIComponent(token)}/review`, v), reload()), "Dhanyavaad!")} fields={[
            { name: "rating", label: "Seva kaisi rahi?", type: "select", required: true, options: [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: "⭐".repeat(n) })) },
            { name: "comment", label: "Kuch kehna ho" },
          ]} />
        ))}
        <details>
          <summary>Shikayat karein</summary>
          <Form label="Shikayat bhejein" submit={(v) => run(() => api(`/public/track/${encodeURIComponent(token)}/complaint`, v), "Shikayat dukaan tak pahunch gayi")} fields={[{ name: "message", label: "Kya dikkat hui?", type: "textarea", required: true }]} />
        </details>
        {d.shop.phone && <a className="btn ghost" href={`tel:${d.shop.phone}`}>Dukaan ko call karein</a>}
      </div>
    </div>
  );
}
