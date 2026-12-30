"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import { Form, useData, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const run = useRun();
  const { data: demos } = useData<any[]>("/public/demo-logins");
  const [pick, setPick] = useState<any>(null);
  return (
    <AuthLayout title="Login karein" hint="Malik, staff, driver, customer, supplier: sab yahin se. Login ke baad aapki apni screen khulegi.">
      <Form key={pick?.login ?? "own"} initial={pick ?? undefined} label="Andar jayein" submit={(v) => run(async () => (await api("/auth/login", v), router.replace("/app")))} fields={[
        { name: "login", label: "Email ya mobile", required: true }, { name: "password", label: "Password", type: "password", required: true },
      ]} />
      <div className="auth-links">
        <Link href="/forgot">Password bhool gaye?</Link>
        <span>Nayi dukaan? <Link href="/register">Register karein</Link></span>
      </div>
      {!!demos?.length && (
        <section className="demo-box">
          <h3>Demo se dekhein</h3>
          <p className="hint">Role chunein, email aur password apne aap bhar jayenge.</p>
          <div className="demo-roles">
            {demos.map((d) => (
              <button key={d.login} type="button" aria-pressed={pick?.login === d.login} title={`${d.name} · ${d.shop}`} onClick={() => setPick(d)}>
                <b>{d.role === "OWNER" ? "Malik" : d.role.toLowerCase()}</b>
                <small>{d.shop}</small>
              </button>
            ))}
          </div>
        </section>
      )}
    </AuthLayout>
  );
}
