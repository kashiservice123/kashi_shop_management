"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Form, useData, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const run = useRun();
  const { data: demos } = useData<any[]>("/public/demo-logins");
  const [pick, setPick] = useState<any>(null);
  return (
    <div className="auth">
      <div className="card">
        <Link href="/" className="logo">KashiShop<span>Management</span></Link>
        <h1>Login</h1>
        <p className="hint">Malik, staff, driver, customer, supplier: sab yahin se. Login ke baad aapki apni screen khulegi.</p>
        {!!demos?.length && (
          <>
            <p className="hint"><b>Demo:</b> role chunein, email aur password apne aap bhar jayenge.</p>
            <div className="chips">
              {demos.map((d) => <button key={d.login} type="button" aria-pressed={pick?.login === d.login} title={`${d.name} · ${d.shop}`} onClick={() => setPick(d)}>{d.role === "OWNER" ? `OWNER · ${d.shop}` : d.role}</button>)}
            </div>
          </>
        )}
        <Form key={pick?.login ?? "own"} initial={pick ?? undefined} label="Andar jayein" submit={(v) => run(async () => (await api("/auth/login", v), router.replace("/app")))} fields={[
          { name: "login", label: "Email ya mobile", required: true }, { name: "password", label: "Password", type: "password", required: true },
        ]} />
        <p><Link href="/forgot">Password bhool gaye?</Link></p>
        <p>Nayi dukaan? <Link href="/register">Register karein</Link></p>
      </div>
    </div>
  );
}
