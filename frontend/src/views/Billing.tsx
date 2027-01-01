"use client";

import { Minus, Plus, Printer, ScanLine, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DataView } from "@/components/DataView";
import { PayLinkButton } from "@/components/PayLink";
import { Action, Btn, Card, Empty, ExportButtons, Loading, Modal, SearchBox, Stat, Table, Tag, useData, useRun, useToast } from "@/components/ui";
import { api, date, dateTime, inr, waLink } from "@/lib/api";
import { withApproval } from "@/lib/approval";

type Line = { key: string; productId?: string; name: string; qty: number; price: number; taxRate: number; serial?: string; serials?: string[]; unit?: string };

const LEGAL: Record<string, string> = { drugLicence: "Drug licence", fssai: "FSSAI", licence: "Licence" };

export function Bill({ id, onClose, onChange }: { id: string; onClose: () => void; onChange?: () => void }) {
  const { data: s, error, reload } = useData<any>(`/sales/${id}`);
  const run = useRun();
  if (!s) return <Modal title="Bill" onClose={onClose}><Loading error={error} /></Modal>;
  const due = Number(s.total) - Number(s.returned) - Number(s.paid);
  const text = `${s.shop.name}\nBill ${s.number} ₹${s.total}${due > 0 ? `\nBaki ₹${due}` : ""}\nDhanyavaad!`;
  const returnable = s.lines.filter((l: any) => Number(l.quantity) > Number(l.returnedQty));
  return (
    <Modal title={`Bill ${s.number}`} onClose={onClose}>
      <div className="bill" id="print">
        {s.shop.logo && <img className="logo-img" src={s.shop.logo} alt="" />}
        <h3>{s.shop.name}</h3>
        {s.shop.billTitle && <p><b>{s.shop.billTitle}</b></p>}
        {Object.keys(s.shop.legal ?? {}).length > 0 && <p>{Object.entries(s.shop.legal).map(([k, v]) => `${LEGAL[k] ?? k}: ${v}`).join(" · ")}</p>}
        <p>{[s.shop.address, s.shop.phone, s.shop.gstin && `GSTIN ${s.shop.gstin}`].filter(Boolean).join(" · ")}</p>
        <p>{dateTime(s.createdAt)} · {s.party?.name ?? "Walk-in"} <Tag>{s.status}</Tag>{s.printCount > 0 && <b> · DUPLICATE</b>}</p>
        {s.gst?.buyer && (s.gst.buyer.gstin || s.gst.buyer.address) && <p>Grahak: {[s.gst.buyer.gstin && `GSTIN ${s.gst.buyer.gstin}`, s.gst.buyer.state, s.gst.buyer.address].filter(Boolean).join(" · ")}</p>}
        {s.dueDate && due > 0 && s.status !== "CANCELLED" && <p>Paisa dene ki tareekh: <b>{date(s.dueDate)}</b></p>}
        {s.cancelReason && <p className="err">Cancel: {s.cancelReason}</p>}
        {(s.servedByName || s.agentName) && <p>{[s.servedByName && `Sewa: ${s.servedByName}`, s.agentName && `Agent: ${s.agentName}`].filter(Boolean).join(" · ")}</p>}
        <table>
          <tbody>
            {s.lines.map((l: any) => (
              <tr key={l.id}>
                <td>
                  {l.name}
                  <small>
                    {Number(l.quantity)} × {inr(l.unitPrice)} · GST {Number(l.taxRate)}%
                    {s.gst?.hsn?.[l.id] && ` · HSN ${s.gst.hsn[l.id]}`}
                    {Number(l.freeQty) > 0 && ` · ${Number(l.freeQty)} free`}
                    {l.batchNo && ` · batch ${l.batchNo}`}
                    {l.serial && ` · SN ${l.serial}`}
                    {l.warrantyUntil && ` · warranty ${date(l.warrantyUntil)}`}
                    {Number(l.returnedQty) > 0 && ` · ${Number(l.returnedQty)} wapas`}
                  </small>
                </td>
                <td className="num">{inr(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {Number(s.discount) > 0 && <p className="line"><span>Discount</span><span>−{inr(s.discount)}</span></p>}
        {s.gst?.rows?.length > 0 && (
          <table className="gst-table">
            <thead><tr><th>GST</th><th className="num">Taxable</th>{s.gst.interState ? <th className="num">IGST</th> : <><th className="num">CGST</th><th className="num">SGST</th></>}</tr></thead>
            <tbody>
              {s.gst.rows.map((r: any) => (
                <tr key={r.rate}><td>{r.rate}%</td><td className="num">{inr(r.taxable)}</td>{s.gst.interState ? <td className="num">{inr(r.igst)}</td> : <><td className="num">{inr(r.cgst)}</td><td className="num">{inr(r.sgst)}</td></>}</tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="line big"><span>Kul</span><b>{inr(s.total)}</b></p>
        <p className="line"><span>Mila</span><span>{inr(s.paid)}</span></p>
        {s.payments?.filter((p: any) => p.direction === "IN").length > 1 && <p className="hint">{s.payments.filter((p: any) => p.direction === "IN").map((p: any) => `${p.method} ${inr(p.amount)}`).join(" + ")}</p>}
        {(s.pointsUsed > 0 || s.pointsEarned > 0) && <p className="hint">{s.pointsUsed > 0 && `${s.pointsUsed} points use hue. `}{s.pointsEarned > 0 && `${s.pointsEarned} naye points mile.`}</p>}
        {s.shop.footer && <p className="hint">{s.shop.footer}</p>}
        {Number(s.returned) > 0 && <p className="line"><span>Return</span><span>{inr(s.returned)}</span></p>}
        {due > 0 && s.status !== "CANCELLED" && <p className="line err"><span>Baki</span><b>{inr(due)}</b></p>}
      </div>
      <div className="row end">
        <Btn kind="ghost" onClick={async () => { await api(`/sales/${id}/print`, {}).catch(() => null); window.print(); reload(); }}><Printer size={15} /> Print</Btn>
        {s.party?.phone && <a className="btn ghost" target="_blank" rel="noreferrer" href={waLink(s.party.phone, text)}>WhatsApp</a>}
        {due > 0 && s.status !== "CANCELLED" && <PayLinkButton saleId={s.id} phone={s.party?.phone} />}
        {s.partyId && (["EMAIL", "SMS", "WHATSAPP"] as const).map((channel) => (s.party?.[channel === "EMAIL" ? "email" : "phone"] ? (
          <Btn key={channel} kind="ghost" onClick={() => run(() => api("/comms/send", { kind: "BILL", id: s.id, channel }), "Bhej diya")}>{channel === "EMAIL" ? "Email" : channel === "SMS" ? "SMS" : "Auto WhatsApp"}</Btn>
        ) : null))}
        {s.status !== "CANCELLED" && returnable.length > 0 && (
          <Action
            kind="soft"
            button="Return"
            title={`Return: ${s.number}`}
            fields={[
              { name: "lineId", label: "Item", type: "select", required: true, options: returnable.map((l: any) => ({ value: l.id, label: l.name })) },
              { name: "qty", label: "Kitna", type: "number", required: true, def: 1 },
              { name: "refundMode", label: "Paisa kaise", type: "select", options: ["CASH", "UPI", "KHATA"], def: "CASH" },
              { name: "reference", label: "UPI refund ka UTR (UPI ho to)" },
              { name: "damaged", label: "Saman kharab hai (stock mein na jode)", type: "check" },
              { name: "reason", label: "Wajah", type: "suggest", from: "/r/masters?kind=RETURN_REASON&limit=500" },
            ]}
            submit={async (v) => {
              const mine = await api<any[]>("/approvals?status=APPROVED").catch(() => []);
              const approvalId = mine.find((a) => a.type === "RETURN" && a.refId === id)?.id;
              const res = await withApproval(() => api(`/sales/${id}/return`, { refundMode: v.refundMode, reference: v.reference, reason: v.reason, approvalId, lines: [{ lineId: v.lineId, qty: v.qty, damaged: v.damaged }] }), { refId: id });
              if (res === "ASKED") alert("Return ki arzi bhej di. Approve hone par dobara Return dabayein.");
              reload(), onChange?.();
            }}
          />
        )}
        {s.status !== "CANCELLED" && (
          <Action kind="danger" button="Cancel bill" title={`${s.number} cancel karein? Stock wapas jud jayega.`}
            fields={[{ name: "reason", label: "Cancel ki wajah", type: "suggest", from: "/r/masters?kind=CANCEL_REASON&limit=500", required: true }]}
            done={(r) => (r?.pending ? "Cancel ki arzi malik / manager ko bhej di" : "Bill cancel")}
            submit={async (v) => {
              const r = await api(`/sales/${id}/cancel`, { reason: v.reason });
              reload();
              onChange?.();
              return r;
            }}
          />
        )}
      </div>
    </Modal>
  );
}

export function Pos({ table }: { table?: boolean }) {
  const { data: stock, error, reload } = useData<any[]>("/inventory");
  const { data: customers, reload: reloadCustomers } = useData<any>("/r/customers?limit=1000&sort=name&dir=asc");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [partyId, setParty] = useState("");
  const [discount, setDiscount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [paid, setPaid] = useState("");
  const [mixCash, setMixCash] = useState("");
  const [mixUpi, setMixUpi] = useState("");
  const [mixRef, setMixRef] = useState("");
  const [points, setPoints] = useState("");
  const [needOtp, setNeedOtp] = useState(false);
  const [otp, setOtp] = useState("");
  const [emiMonths, setEmiMonths] = useState("");
  const [address, setAddress] = useState("");
  const [tableNo, setTableNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [bill, setBill] = useState<string | null>(null);
  const { data: staff } = useData<any[]>("/team/names");
  const { data: agents } = useData<any[]>("/agents/list");
  const [servedById, setServedBy] = useState("");
  const [agentId, setAgent] = useState("");
  const [patient, setPatient] = useState("");
  const [doctor, setDoctor] = useState("");
  const toast = useToast();
  const run = useRun();
  const { data: held, reload: reloadHeld } = useData<any[]>("/shifts/held");
  const { data: shift } = useData<any>("/shifts/current");

  async function hold() {
    const label = prompt("Kiska bill? (naam ya table)", party?.name ?? "");
    if (!label) return;
    if (await run(() => api("/shifts/held", { label, payload: { cart, partyId, discount, method } }), "Bill hold par")) setCart([]), setParty(""), setDiscount(""), reloadHeld();
  }
  async function resume(h: any) {
    if (cart.length && !confirm("Abhi wala cart hata kar hold bill kholein?")) return;
    setCart(h.payload.cart ?? []), setParty(h.payload.partyId ?? ""), setDiscount(h.payload.discount ?? ""), setMethod(h.payload.method ?? "CASH");
    await api(`/shifts/held/${h.id}`, undefined, "DELETE").catch(() => null);
    reloadHeld();
  }

  const party = customers?.items.find((c: any) => c.id === partyId);
  const wholesale = party && ["WHOLESALE", "AGENCY"].includes(party.kind);
  const categories = useMemo(() => [...new Set((stock ?? []).map((p) => p.category))], [stock]);
  const shown = (stock ?? []).filter((p) => (!cat || p.category === cat) && `${p.name} ${p.sku} ${p.barcode ?? ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  const priceOf = (p: any) => Number(wholesale && Number(p.wholesalePrice) > 0 ? p.wholesalePrice : p.sellingPrice);

  function add(p: any) {
    setCart((c) => {
      if (p.tracking === "SERIAL") {
        const free = p.serials.find((s: string) => !c.some((l) => l.serial === s));
        if (!free) return toast("Is item ka aur serial stock mein nahi", true), c;
        return [...c, { key: `${p.id}:${free}`, productId: p.id, name: p.name, qty: 1, price: priceOf(p), taxRate: Number(p.taxRate), serial: free, serials: p.serials }];
      }
      const has = c.find((l) => l.productId === p.id);
      if (has) return c.map((l) => (l === has ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { key: p.id, productId: p.id, name: p.name, qty: 1, price: priceOf(p), taxRate: Number(p.taxRate), unit: p.unit }];
    });
  }
  // switching to a wholesale customer re-prices the cart
  useEffect(() => {
    setCart((c) => c.map((l) => { const p = stock?.find((x) => x.id === l.productId); return p ? { ...l, price: priceOf(p) } : l; }));
  }, [wholesale]); // eslint-disable-line react-hooks/exhaustive-deps

  function scan(e: React.FormEvent) {
    e.preventDefault();
    const code = q.trim().toLowerCase();
    const hit = stock?.find((p) => [p.barcode, p.sku].some((v) => v?.toLowerCase() === code) || p.serials.some((s: string) => s.toLowerCase() === code)) ?? (shown.length === 1 ? shown[0] : null);
    if (hit) add(hit), setQ("");
  }

  const needRx = cart.some((l) => stock?.find((p) => p.id === l.productId)?.attributes?.rxRequired === "Haan");
  const pct = Number(discount) || 0;
  const sub = cart.reduce((t, l) => t + l.qty * l.price, 0);
  const tax = cart.reduce((t, l) => t + (l.qty * l.price * (1 - pct / 100) * l.taxRate) / 100, 0);
  const total = Math.round(sub * (1 - pct / 100) + tax);
  const customerPoints = Number(customers?.items.find((c: any) => c.id === partyId)?.points ?? 0);
  const set = (key: string, patch: Partial<Line>) => setCart((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function save() {
    setBusy(true);
    let asked = false;
    const done = await run(async () => {
     try {
      const lines = cart.map(({ productId, name, qty, price, taxRate, serial }) => ({ productId, name, qty, price, taxRate, serial }));
      const cheap = cart.find((l) => l.productId && l.price < priceOf(stock?.find((p) => p.id === l.productId) ?? { sellingPrice: 0 }));
      const sale = await withApproval((approvalIds) => api("/sales", {
        approvalIds,
        partyId: partyId || null,
        channel: table ? "TABLE" : "COUNTER",
        tableNo: tableNo || null,
        servedById: servedById || null,
        agentId: agentId || null,
        rx: patient ? { patient, doctor } : undefined,
        discount: pct,
        method: method === "MIX" ? "CASH" : method,
        paid: method === "CREDIT" || method === "MIX" ? undefined : paid === "" ? undefined : Number(paid),
        payments: method === "MIX" ? [{ method: "CASH", amount: Number(mixCash) || 0 }, { method: "UPI", amount: Number(mixUpi) || 0, reference: mixRef || null }] : undefined,
        redeemPoints: Number(points) || 0,
        creditOtp: otp || undefined,
        emi: emiMonths ? { months: Number(emiMonths), downPayment: Number(paid) || 0 } : undefined,
        delivery: address ? { address } : undefined,
        lines,
      }), { payload: cheap?.productId ? { productId: cheap.productId } : undefined });
      if (sale === "ASKED") return void (asked = true);
      setCart([]), setPaid(""), setMixCash(""), setMixUpi(""), setMixRef(""), setPoints(""), setDiscount(""), setEmiMonths(""), setAddress(""), setTableNo(""), setPatient(""), setDoctor(""), setAgent("");
      setBill(sale.id);
      if (method === "MIX") setMethod("CASH");
      reload();
      // points and udhaar shown next to the customer change with every bill
      if (partyId) reloadCustomers();
      setNeedOtp(false), setOtp("");
     } catch (e: any) {
      // the shop wants the customer's OTP before udhaar: show the box for it
      if (e?.data?.needsOtp) setNeedOtp(true);
      throw e;
     }
    });
    if (done) toast(asked ? "Approval ki arzi bhej di. Approve hone par dobara 'Bill banao' dabayein." : "Bill ban gaya");
    setBusy(false);
  }

  return (
    <div className="pos">
      {shift?.required && !shift.shift && <p className="ribbon">Bill se pehle Galla screen par shift kholein.</p>}
      <Card title="Item chunein" actions={
        <Action kind="ghost" button="Custom item" title="Custom item / service" fields={[{ name: "name", label: "Naam", required: true }, { name: "qty", label: "Kitna", type: "number", required: true, def: 1, half: true }, { name: "price", label: "Daam ₹", type: "number", required: true, half: true }, { name: "taxRate", label: "GST %", type: "number", def: 0, half: true }]} submit={async (v) => setCart((c) => [...c, { key: `x${Date.now()}`, name: v.name, qty: v.qty, price: v.price, taxRate: v.taxRate ?? 0 }])} done="Cart mein juda" />
      }>
        <form onSubmit={scan} className="toolbar">
          <SearchBox value={q} onChange={setQ} placeholder="Naam likhein ya barcode scan karein" />
          <Btn type="submit" kind="ghost"><ScanLine size={16} /> Jodo</Btn>
        </form>
        <div className="chips">
          {["", ...categories].map((c) => (
            <button type="button" key={c} aria-pressed={cat === c} onClick={() => setCat(c)}>{c || "Sab"}</button>
          ))}
        </div>
        {!stock ? <Loading error={error} /> : !stock.length ? <Empty>Pehle Product aur Stock jodein.</Empty> : (
          <div className="tiles">
            {shown.map((p) => (
              <button type="button" key={p.id} onClick={() => add(p)} disabled={p.tracking !== "SERVICE" && p.quantity <= 0}>
                <b>{p.name}</b>
                <span>{inr(priceOf(p))}</span>
                <small className={p.low ? "err" : ""}>{p.tracking === "SERVICE" ? "Service" : `${p.quantity} ${p.unit}`}</small>
              </button>
            ))}
          </div>
        )}
      </Card>
      <Card title={`Cart (${cart.length})`} className="cart">
        {!cart.length && <Empty>Item par tap karein</Empty>}
        <ul>
          {cart.map((l) => (
            <li key={l.key}>
              <div>
                <b>{l.name}</b>
                {l.serials ? (
                  <select value={l.serial} onChange={(e) => set(l.key, { serial: e.target.value })} aria-label="Serial">
                    {l.serials.map((s) => <option key={s}>{s}</option>)}
                  </select>
                ) : (
                  <span className="qty">
                    <button type="button" aria-label="Kam" onClick={() => set(l.key, { qty: Math.max(1, l.qty - 1) })}><Minus size={14} /></button>
                    <input type="number" step="any" min="0" value={l.qty} onChange={(e) => set(l.key, { qty: Number(e.target.value) })} aria-label="Matra" />
                    <button type="button" aria-label="Zyada" onClick={() => set(l.key, { qty: l.qty + 1 })}><Plus size={14} /></button>
                  </span>
                )}
              </div>
              <div className="right">
                <input type="number" step="any" min="0" value={l.price} onChange={(e) => set(l.key, { price: Number(e.target.value) })} aria-label="Daam" />
                <button type="button" className="icon-btn danger" aria-label="Hatao" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}><Trash2 size={15} /></button>
              </div>
            </li>
          ))}
        </ul>
        <div className="form">
          <label className="field half">
            <span>Customer</span>
            <select value={partyId} onChange={(e) => setParty(e.target.value)}>
              <option value="">Walk-in</option>
              {customers?.items.map((c: any) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
            </select>
          </label>
          <div className="field half end">
            <Action kind="ghost" button="+ Naya customer" title="Naya customer" fields={[{ name: "name", label: "Naam", required: true }, { name: "phone", label: "Mobile", type: "tel" }, { name: "creditLimit", label: "Udhaar limit ₹", type: "number" }]} submit={async (v) => { const c = await api("/r/customers", v); reloadCustomers(); setParty(c.id); }} />
          </div>
          <label className="field half"><span>Mode</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {["CASH", "UPI", "CARD", "BANK", "CHEQUE", "CREDIT", "MIX"].map((m) => <option key={m} value={m}>{m === "CREDIT" ? "UDHAAR" : m === "MIX" ? "CASH + UPI" : m}</option>)}
            </select>
          </label>
          {method === "MIX" && (
            <>
              <label className="field half"><span>Cash ₹</span><input type="number" min="0" value={mixCash} onChange={(e) => setMixCash(e.target.value)} /></label>
              <label className="field half"><span>UPI ₹</span><input type="number" min="0" value={mixUpi} placeholder={String(Math.max(0, total - (Number(mixCash) || 0)))} onChange={(e) => setMixUpi(e.target.value)} /></label>
              <label className="field half"><span>UPI ka UTR</span><input value={mixRef} onChange={(e) => setMixRef(e.target.value)} /></label>
            </>
          )}
          {needOtp && partyId && (
            <>
              <div className="field half end">
                <Btn kind="soft" onClick={() => run(async () => { const r = await api("/sales/credit-otp", { partyId, amount: Math.max(1, total - (Number(paid) || 0)) }); toast(`OTP ${r.to} par bheja`); })}>Customer ko OTP bhejo</Btn>
              </div>
              <label className="field half"><span>Customer ka OTP</span><input inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value)} /></label>
            </>
          )}
          {customerPoints > 0 && <label className="field half"><span>Points use karein ({customerPoints} hain)</span><input type="number" min="0" max={customerPoints} value={points} onChange={(e) => setPoints(e.target.value)} /></label>}
          <label className="field half"><span>Discount %</span><input type="number" min="0" max="100" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
          {method !== "CREDIT" && method !== "MIX" && <label className="field half"><span>{emiMonths ? "Down payment ₹" : "Abhi mila ₹"}</span><input type="number" min="0" value={paid} placeholder={emiMonths ? "0" : String(total)} onChange={(e) => setPaid(e.target.value)} /></label>}
          <label className="field half"><span>EMI (mahine)</span><input type="number" min="2" max="60" value={emiMonths} placeholder="nahi" onChange={(e) => setEmiMonths(e.target.value)} /></label>
          {table && <label className="field half"><span>Table no.</span><input value={tableNo} onChange={(e) => setTableNo(e.target.value)} /></label>}
          {!!staff?.length && (
            <label className="field half"><span>Kisne sambhala</span>
              <select value={servedById} onChange={(e) => setServedBy(e.target.value)}>
                <option value="">Main khud</option>
                {staff.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
          )}
          {!!agents?.length && (
            <label className="field half"><span>Agent</span>
              <select value={agentId} onChange={(e) => setAgent(e.target.value)}>
                <option value="">Koi nahi</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({Number(a.commissionPct)}%)</option>)}
              </select>
            </label>
          )}
          {needRx && (
            <>
              <label className="field half"><span>Mareez ka naam *</span><input value={patient} onChange={(e) => setPatient(e.target.value)} /></label>
              <label className="field half"><span>Doctor</span><input value={doctor} onChange={(e) => setDoctor(e.target.value)} /></label>
            </>
          )}
          <label className="field"><span>Ghar delivery ka pata (optional)</span><input value={address} onChange={(e) => setAddress(e.target.value)} /></label>
        </div>
        <p className="line"><span>Subtotal</span><span>{inr(sub)}</span></p>
        <p className="line"><span>GST</span><span>{inr(tax)}</span></p>
        <p className="line big"><span>Kul</span><b>{inr(total)}</b></p>
        <Btn busy={busy} disabled={!cart.length || cart.some((l) => !(l.qty > 0)) || (needRx && !patient.trim())} onClick={save} className="block">Bill banao</Btn>
        <div className="row">
          <Btn kind="ghost" disabled={!cart.length} onClick={hold}>Hold karo</Btn>
          <Btn kind="ghost" disabled={!cart.length} onClick={() => run(async () => {
            const q = await api("/quotes", { partyId: partyId || null, discount: pct, lines: cart.map((l) => ({ productId: l.productId, name: l.productId ? undefined : l.name, qty: l.qty, price: l.price, taxRate: l.taxRate })) });
            setCart([]);
            toast(`Quotation ${q.number} ban gayi (${inr(q.total)}). Sab bill > Quotation mein dekhein.`);
          })}>Quotation</Btn>
          {!!held?.length && (
            <select aria-label="Hold bill kholein" value="" onChange={(e) => { const h = held.find((x) => x.id === e.target.value); if (h) void resume(h); }}>
              <option value="">Hold bill ({held.length})</option>
              {held.map((h) => <option key={h.id} value={h.id}>{h.label} · {dateTime(h.createdAt)}</option>)}
            </select>
          )}
        </div>
      </Card>
      {bill && <Bill id={bill} onClose={() => setBill(null)} onChange={reload} />}
    </div>
  );
}

/** Estimates given to customers; one tap turns an open one into a bill at the quoted price. */
export function Quotes() {
  const { data, error, reload } = useData<any[]>("/quotes");
  const [bill, setBill] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;
  return (
    <Card title="Quotation / andaza">
      <DataView name="quotes" rows={data} reload={reload} status={(q) => q.status} search={(q) => `${q.number} ${q.name ?? ""} ${q.phone ?? ""}`}
        columns={[
          { key: "number", label: "No." },
          { key: "name", label: "Kiske liye", render: (q: any) => <>{q.name ?? "Walk-in"}<small>{q.phone}</small></> },
          { key: "total", label: "Rakam", num: true, render: (q: any) => inr(q.total) },
          { key: "validTill", label: "Kab tak", render: (q: any) => date(q.validTill) },
          { key: "status", label: "Status", render: (q: any) => <Tag>{q.status}</Tag> },
        ]}
        actions={(q: any) => (
          <>
            {q.phone && <a className="btn ghost" target="_blank" rel="noreferrer" href={waLink(q.phone, `Quotation ${q.number}\n${(q.lines as any[]).map((l) => `${l.name} x ${l.qty} = ₹${l.total}`).join("\n")}\nKul ₹${q.total} (${date(q.validTill)} tak)`)}>WhatsApp</a>}
            {q.status === "OPEN" && (
              <Action button="Bill banao" title={`${q.number}: bill banayein (${inr(q.total)})`}
                fields={[{ name: "method", label: "Paisa kaise", type: "select", options: q.partyId ? ["CASH", "UPI", "CARD", "CREDIT"] : ["CASH", "UPI", "CARD"], def: "CASH", required: true }]}
                done={(s) => (s === "ASKED" ? "Approval ki arzi bhej di" : "Bill ban gaya")}
                submit={async (v) => { const s = await withApproval((approvalIds) => api(`/quotes/${q.id}/convert`, { method: v.method, approvalIds })); if (s !== "ASKED") setBill(s.id); reload(); return s; }} />
            )}
            {q.saleId && <Btn kind="ghost" onClick={() => setBill(q.saleId)}>Bill dekho</Btn>}
          </>
        )}
      />
      {bill && <Bill id={bill} onClose={() => setBill(null)} onChange={reload} />}
    </Card>
  );
}

export function Bills({ returns }: { returns?: boolean }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "createdAt", dir: "desc" });
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const run = useRun();
  const range = { ...(from && { from }), ...(to && { to }) };
  const params = new URLSearchParams({ page: String(page), sort: sort.key, dir: sort.dir, ...(q && { q }), ...(status === "DUE" ? { due: "true" } : status && { status }), ...range });
  const { data, error, reload } = useData<any>(`/sales?${params}`);
  const { data: sum, reload: recount } = useData<any>(`/sales/summary?${new URLSearchParams(range)}`);
  useEffect(() => setSelected([]), [q, status, from, to, page]);
  const refresh = () => (reload(), recount());
  const pick = (s: string) => (setStatus(s === status ? "" : s), setPage(1));
  const row = (s: any) => ({ number: s.number, date: s.createdAt, customer: s.party?.name ?? "Walk-in", total: s.total, paid: s.paid, returned: s.returned, status: s.status });
  const cancel = async () => {
    const ids = data.items.filter((s: any) => selected.includes(s.id) && s.status !== "CANCELLED").map((s: any) => s.id);
    if (!ids.length || !confirm(`${ids.length} bill cancel karein? Stock wapas jud jayega.`)) return;
    await run(async () => {
      for (const id of ids) await api(`/sales/${id}/cancel`, {});
    }, "Bill cancel ho gaye");
    setSelected([]);
    refresh();
  };
  return (
    <Card title={returns ? "Return: bill chunein" : "Sab bill"} actions={data && <ExportButtons name="bills" title={returns ? "Return" : "Sab bill"} rows={() => data.items.filter((s: any) => !selected.length || selected.includes(s.id)).map(row)} />}>
      {sum && (
        <div className="stats mini">
          <Stat label="Sab bill" value={sum.count} active={!status} onClick={() => pick("")} />
          {["OPEN", "PARTIAL", "PAID", "CANCELLED"].map((s) => <Stat key={s} label={s} value={sum.status[s] ?? 0} active={status === s} onClick={() => pick(s)} />)}
          <Stat label="Kul bikri" value={inr(sum.total)} onClick={() => (setStatus(""), setSort({ key: "total", dir: "desc" }), setPage(1))} />
          <Stat label="Paisa mila" value={inr(sum.paid)} tone="good" onClick={() => (setStatus(""), setSort({ key: "paid", dir: "desc" }), setPage(1))} />
          <Stat label="Baki" value={inr(sum.due)} tone="warn" active={status === "DUE"} onClick={() => pick("DUE")} />
        </div>
      )}
      <div className="toolbar">
        <SearchBox value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Bill no., naam ya mobile" />
        <select value={status === "DUE" ? "" : status} onChange={(e) => (setStatus(e.target.value), setPage(1))} aria-label="Status">
          <option value="">Sab status</option>
          {["OPEN", "PARTIAL", "PAID", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <input type="date" value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} aria-label="Se" />
        <input type="date" value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} aria-label="Tak" />
        <select aria-label="Sort" value={`${sort.key}:${sort.dir}`} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort({ key, dir: dir as "asc" }); setPage(1); }}>
          {[["createdAt:desc", "Naya pehle"], ["createdAt:asc", "Purana pehle"], ["total:desc", "Bada bill pehle"], ["total:asc", "Chhota bill pehle"], ["number:asc", "Bill no. ▲"], ["status:asc", "Status ▲"], ["paid:desc", "Zyada mila pehle"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {selected.length > 0 && (
        <div className="bulkbar">
          <b>{selected.length} chune</b>
          <Btn kind="danger" onClick={cancel}>Cancel bill</Btn>
        </div>
      )}
      {!data ? <Loading error={error} /> : (
        <>
          <Table
            rows={data.items}
            selected={selected}
            onSelect={setSelected}
            sort={sort}
            onSort={(key) => (setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" })), setPage(1))}
            columns={[
              { key: "number", label: "Bill" },
              { key: "createdAt", label: "Kab", render: (s: any) => dateTime(s.createdAt) },
              { key: "party", label: "Customer", nosort: true, render: (s: any) => s.party?.name ?? "Walk-in" },
              { key: "total", label: "Kul", num: true, render: (s: any) => inr(s.total) },
              { key: "paid", label: "Mila", num: true, render: (s: any) => inr(s.paid) },
              { key: "status", label: "Status", render: (s: any) => <Tag>{s.status}</Tag> },
            ]}
            actions={(s: any) => <Btn kind="soft" onClick={() => setOpen(s.id)}>{returns ? "Return" : "Kholo"}</Btn>}
          />
          <nav className="pager">
            <Btn kind="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Peeche</Btn>
            <span>Page {page} · {data.total} bill</span>
            <Btn kind="ghost" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Aage</Btn>
          </nav>
        </>
      )}
      {open && <Bill id={open} onClose={() => setOpen(null)} onChange={refresh} />}
    </Card>
  );
}

export function Emi() {
  const { data, error, reload } = useData<any[]>("/emi");
  const run = useRun();
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;
  const rows = data.flatMap((p) => p.installments.map((i: any) => ({ ...i, customer: p.party?.name ?? "Customer", phone: p.party?.phone, plan: p, state: p.status === "CANCELLED" ? "CANCELLED" : i.status })));
  const pay = (i: any) => api(`/emi/installments/${i.id}/pay`, { method: "CASH" });
  const unpaid = (i: any) => i.state === "DUE" || i.state === "OVERDUE";
  const chosen = data.find((p) => p.id === open);
  return (
    <Card title="EMI / kist">
      <DataView
        name="emi" rows={rows} reload={reload} status={(i) => i.state} empty="Koi EMI nahi. Bill banate waqt “EMI (mahine)” bharein."
        totals={[{ label: "Baki rakam", money: true, tone: "warn", sum: (i) => (unpaid(i) ? Number(i.amount) : 0) }, { label: "Jama rakam", money: true, tone: "good", sum: (i) => (i.state === "PAID" ? Number(i.amount) : 0) }]}
        columns={[
          { key: "customer", label: "Customer" },
          { key: "no", label: "Kist", num: true },
          { key: "dueDate", label: "Tareekh", render: (i) => date(i.dueDate) },
          { key: "amount", label: "Rakam", num: true, render: (i) => inr(i.amount) },
          { key: "state", label: "Status", render: (i) => <Tag>{i.state}</Tag> },
        ]}
        bulk={[{ label: "Cash jama karo", when: unpaid, confirm: "cash mil gaya?", run: pay }]}
        actions={(i) => (
          <>
            {unpaid(i) && <Btn kind={i.state === "OVERDUE" ? "danger" : "soft"} onClick={async () => confirm(`${inr(i.amount)} cash mila?`) && (await run(() => pay(i), "Kist jama")) && reload()}>Jama</Btn>}
            <Btn kind="ghost" onClick={() => setOpen(i.plan.id)}>Plan</Btn>
          </>
        )}
      />
      {chosen && (
        <Modal title={chosen.party?.name ?? "EMI plan"} onClose={() => setOpen(null)}>
          <p className="hint">{inr(chosen.principal)} udhaar · {chosen.months} mahine · {Number(chosen.interestRate)}% byaaj · kul {inr(chosen.totalPayable)}</p>
          {chosen.installments.map((i: any) => <p key={i.id} className="line"><span>{i.no}. {date(i.dueDate)}</span><b>{inr(i.amount)}</b><Tag>{i.status}</Tag></p>)}
        </Modal>
      )}
    </Card>
  );
}

export function Kitchen() {
  const { data, error, reload } = useData<any>("/sales?channel=TABLE&limit=60");
  const run = useRun();
  useEffect(() => {
    const t = setInterval(reload, 15_000);
    return () => clearInterval(t);
  }, [reload]);
  if (!data) return <Loading error={error} />;
  const steps = ["NEW", "COOKING", "READY", "SERVED"];
  return (
    <div className="board">
      {steps.map((s, i) => (
        <section key={s}>
          <h2>{s}</h2>
          {data.items.filter((o: any) => o.kitchenStatus === s && o.status !== "CANCELLED").map((o: any) => (
            <article key={o.id}>
              <b>Table {o.tableNo ?? "-"} · {o.number}</b>
              {o.lines.map((l: any) => <p key={l.id}>{Number(l.quantity)} × {l.name}</p>)}
              {i < steps.length - 1 && <Btn kind="soft" onClick={async () => (await run(() => api(`/sales/${o.id}/kitchen`, { status: steps[i + 1] }))) && reload()}>{steps[i + 1]} →</Btn>}
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}
