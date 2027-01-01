"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/Logo";
import { Btn, Loading, useData } from "@/components/ui";
import { api, inr } from "@/lib/api";
import { useBrand } from "@/lib/brand";

/**
 * The link a customer or shop owner opens to pay. A real gateway takes them to its own page;
 * in test mode this page plays the bank, so the whole automatic flow can be tried with no money.
 */
export default function Pay() {
  const { token } = useParams<{ token: string }>();
  const path = `/public/pay/${encodeURIComponent(token)}`;
  const { data: p, error, reload } = useData<any>(path);
  const brand = useBrand();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  // a real gateway sends people back here; keep checking until its webhook lands
  useEffect(() => {
    if (p?.status !== "CREATED" || p.provider === "DUMMY") return;
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [p?.status, p?.provider, reload]);
  if (!p) return <div className="auth"><div className="card"><Loading error={error} /></div></div>;
  const test = async (result: "PAID" | "FAILED") => {
    setBusy(result);
    setErr("");
    try {
      await api(`${path}/dummy`, { result });
      reload();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="auth">
      <div className="card pay-card">
        <Logo brand={brand} />
        <p className="hint">{p.payTo} ko bhugtaan</p>
        <p className="amount">{inr(p.amount)}</p>
        {p.note && <p>{p.note}</p>}
        {p.status === "PAID" && <p className="good big"><CheckCircle2 size={22} /> Payment ho gaya. Dhanyavaad!</p>}
        {p.status === "FAILED" && <p className="err">Payment nahi hua. Dukaan se naya link maangein.</p>}
        {p.status === "CANCELLED" || p.status === "EXPIRED" ? <p className="err">Ye link ab nahi chalta.</p> : null}
        {p.status === "CREATED" && p.provider === "DUMMY" && (
          <>
            <span className="test-badge">TEST MODE: asli paisa nahi katega</span>
            <div className="row">
              <Btn busy={busy === "PAID"} onClick={() => test("PAID")}><CheckCircle2 size={16} /> Payment safal</Btn>
              <Btn kind="danger" busy={busy === "FAILED"} onClick={() => test("FAILED")}><XCircle size={16} /> Payment fail</Btn>
            </div>
          </>
        )}
        {p.status === "CREATED" && p.url && (
          <>
            <a className="btn primary" href={p.url}>{inr(p.amount)} online bharein</a>
            <p className="hint">Payment ke baad ye page apne aap &ldquo;ho gaya&rdquo; dikhayega.</p>
          </>
        )}
        {err && <p className="err">{err}</p>}
      </div>
    </div>
  );
}
