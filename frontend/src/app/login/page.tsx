"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Form, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const run = useRun();
  return (
    <div className="auth">
      <div className="card">
        <Link href="/" className="logo">KashiShop<span>Management</span></Link>
        <h1>Login</h1>
        <p className="hint">Malik, staff, driver, customer, supplier: sab yahin se. Login ke baad aapki apni screen khulegi.</p>
        <Form label="Andar jayein" submit={(v) => run(async () => (await api("/auth/login", v), router.replace("/app")))} fields={[
          { name: "login", label: "Email ya mobile", required: true }, { name: "password", label: "Password", type: "password", required: true },
        ]} />
        <p><Link href="/forgot">Password bhool gaye?</Link></p>
        <p>Nayi dukaan? <Link href="/register">Register karein</Link></p>
      </div>
    </div>
  );
}
