"use client";

import { Link2 } from "lucide-react";
import { useState } from "react";
import { api, inr, waLink } from "@/lib/api";
import { Btn, Modal, useToast } from "./ui";

/** Makes an online payment link for a bill or a customer's khata, to copy or send on WhatsApp. */
export function PayLinkButton({ saleId, partyId, phone, label = "Payment link" }: { saleId?: string; partyId?: string; phone?: string | null; label?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ url: string; amount: number; mode: string; provider: string } | null>(null);
  const make = async () => {
    setBusy(true);
    try {
      setLink(await api("/payments/link", saleId ? { saleId } : { partyId }));
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  const text = link ? `Namaste, ${inr(link.amount)} ka bhugtaan is link se karein: ${link.url}` : "";
  return (
    <>
      <Btn kind="soft" busy={busy} onClick={make}><Link2 size={15} /> {label}</Btn>
      {link && (
        <Modal title={`Payment link: ${inr(link.amount)}`} onClose={() => setLink(null)}>
          {link.mode === "TEST" && <p className="test-badge">TEST MODE: ye link asli paisa nahi leta</p>}
          <p className="dns">{link.url}</p>
          <div className="row">
            <Btn onClick={() => navigator.clipboard?.writeText(link.url).then(() => toast("Link copy ho gaya"))}>Copy</Btn>
            {phone && <a className="btn ghost" target="_blank" rel="noreferrer" href={waLink(phone, text)}>WhatsApp par bhejein</a>}
          </div>
          <p className="hint">Customer ke bharte hi bill / khata apne aap &ldquo;paid&rdquo; ho jayega.</p>
        </Modal>
      )}
    </>
  );
}
