"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import { Btn, Form, Loading, SearchBox, useData, useRun } from "@/components/ui";
import { api, rupees } from "@/lib/api";
import { PLAN_COPY } from "@/lib/plans";

export default function Register() {
  const router = useRouter();
  const run = useRun();
  const { data: groups, error } = useData<any[]>("/public/business-types");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState("Silver");
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    setType(query.get("type") ?? "");
    const p = query.get("plan");
    if (p && ["Free", "Silver", "Gold"].includes(p)) setPlan(p);
  }, []);
  const { data: price } = useData<any>("/public/plans");
  const custom = q.trim();

  return (
    <AuthLayout wide title={type || "Aapka kaam kya hai?"} hint={type ? "Bas thodi jaankari, phir aapki dukaan taiyar." : "Apna business chunein. Screen usi hisab se banegi."}>
        {!type ? (
          <>
            <SearchBox value={q} onChange={setQ} placeholder="Kirana, medical, mobile, godown, agency..." />
            {!groups && <Loading error={error} />}
            {groups?.map((g) => {
              const list = g.types.filter((t: string) => t.toLowerCase().includes(q.toLowerCase()));
              return list.length ? (
                <div key={g.id}>
                  <h3>{g.name}</h3>
                  <div className="chips">{list.map((t: string) => <button type="button" key={t} onClick={() => setType(t)}>{t}</button>)}</div>
                </div>
              ) : null;
            })}
            <div className="custom">
              <p>List mein nahi hai? Upar apne kaam ka naam likhein.</p>
              <Btn disabled={custom.length < 3} onClick={() => setType(custom)}>{custom.length < 3 ? "Apna naam likhein" : `"${custom}" se banayein`}</Btn>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="link" onClick={() => setType("")}>← Type badlein</button>
            <div className="plan-pick" role="radiogroup" aria-label="Plan">
              {(price?.plans ?? []).map((p: any) => (
                <button key={p.id} type="button" role="radio" aria-checked={plan === p.name} onClick={() => setPlan(p.name)}>
                  <b>{p.name}</b>
                  <span>{rupees(p.price)}<small> / mahina</small></span>
                  <small>{PLAN_COPY[p.name]?.line}</small>
                </button>
              ))}
            </div>
            <p className="hint">Pehle 14 din har plan mein saare feature free.</p>
            <Form label="Dukaan banayein" submit={(v) => run(async () => (await api("/auth/register", { ...v, plan, businessType: type, host: location.hostname }), router.replace("/app")), "Swagat hai!")} fields={[
              { name: "shopName", label: "Dukaan / business ka naam", required: true },
              { name: "ownerName", label: "Aapka naam", required: true, half: true }, { name: "phone", label: "Mobile", type: "tel", required: true, half: true },
              { name: "email", label: "Email", type: "email", required: true, half: true }, { name: "password", label: "Password (8+)", type: "password", required: true, half: true },
              { name: "address", label: "Pata", type: "textarea" },
            ]} />
          </>
        )}
      <p>Pehle se account hai? <Link href="/login">Login</Link></p>
    </AuthLayout>
  );
}
