"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Form, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Reset() {
  const run = useRun();
  const [token, setToken] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => setToken(new URLSearchParams(location.search).get("token") ?? ""), []);
  return (
    <div className="auth">
      <div className="card">
        <Link href="/" className="logo">KashiShop<span>Management</span></Link>
        <h1>Naya password</h1>
        {done ? <p>Password badal gaya. Ab naye password se login karein.</p> : (
          <Form label="Password badlein" submit={(v) => run(async () => (await api("/auth/reset", { token, password: v.password }), setDone(true)))} fields={[{ name: "password", label: "Naya password (8+)", type: "password", required: true }]} />
        )}
        <p><Link href="/login">Login par jayein</Link></p>
      </div>
    </div>
  );
}
