"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Btn, Form, Loading, SearchBox, useData, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Register() {
  const router = useRouter();
  const run = useRun();
  const { data: groups, error } = useData<any[]>("/public/business-types");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState("Business");
  useEffect(() => {
    const p = new URLSearchParams(location.search).get("plan");
    if (p && ["Basic", "Business", "Enterprise"].includes(p)) setPlan(p);
  }, []);
  const custom = q.trim();

  return (
    <div className="auth">
      <div className="card wide">
        <Link href="/" className="logo">KashiShop<span>Management</span></Link>
        <h1>{type ? type : "Aapka kaam kya hai?"}</h1>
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
            <Form label="Dukaan banayein" submit={(v) => run(async () => (await api("/auth/register", { ...v, businessType: type }), router.replace("/app")), "Swagat hai!")} fields={[
              { name: "shopName", label: "Dukaan / business ka naam", required: true },
              { name: "ownerName", label: "Aapka naam", required: true, half: true }, { name: "phone", label: "Mobile", type: "tel", required: true, half: true },
              { name: "email", label: "Email", type: "email", required: true, half: true }, { name: "password", label: "Password (8+)", type: "password", required: true, half: true },
              { name: "plan", label: "Plan (14 din free)", type: "select", options: ["Basic", "Business", "Enterprise"], def: plan }, { name: "address", label: "Pata", type: "textarea" },
            ]} />
          </>
        )}
        <p>Pehle se account hai? <Link href="/login">Login</Link></p>
      </div>
    </div>
  );
}
