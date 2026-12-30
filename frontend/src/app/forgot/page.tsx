"use client";

import Link from "next/link";
import { useState } from "react";
import { Form, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Forgot() {
  const run = useRun();
  const [sent, setSent] = useState(false);
  return (
    <div className="auth">
      <div className="card">
        <Link href="/" className="logo">KashiShop<span>Management</span></Link>
        <h1>Password bhool gaye</h1>
        {sent ? (
          <p>Agar account hai to 30 minute chalne wala link aapke email / mobile par bhej diya gaya hai. Na aaye to dukaan malik se naya password lagwayein.</p>
        ) : (
          <Form label="Link bhejein" submit={(v) => run(async () => (await api("/auth/forgot", v), setSent(true)))} fields={[{ name: "login", label: "Email ya mobile", required: true }]} />
        )}
        <p><Link href="/login">Login par jayein</Link></p>
      </div>
    </div>
  );
}
