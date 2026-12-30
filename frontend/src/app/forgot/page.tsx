"use client";

import Link from "next/link";
import { useState } from "react";
import AuthLayout from "@/components/AuthLayout";
import { Form, useRun } from "@/components/ui";
import { api } from "@/lib/api";

export default function Forgot() {
  const run = useRun();
  const [sent, setSent] = useState(false);
  return (
    <AuthLayout title="Password bhool gaye">
        {sent ? (
          <p>Agar account hai to 30 minute chalne wala link aapke email / mobile par bhej diya gaya hai. Na aaye to dukaan malik se naya password lagwayein.</p>
        ) : (
          <Form label="Link bhejein" submit={(v) => run(async () => (await api("/auth/forgot", v), setSent(true)))} fields={[{ name: "login", label: "Email ya mobile", required: true }]} />
        )}
        <p><Link href="/login">Login par jayein</Link></p>
    </AuthLayout>
  );
}
