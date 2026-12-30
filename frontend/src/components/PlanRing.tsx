"use client";

import { ArrowRight, Check, ChevronLeft, ChevronRight, Minus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { Modal } from "@/components/ui";
import { rupees } from "@/lib/api";
import { GROUPS, MODULE_LABELS } from "@/lib/nav";
import { limit, PLAN_COPY } from "@/lib/plans";

const WAIT = 4000;
// the screens a shop sees; the platform's own are not part of any plan
const SECTIONS = GROUPS.filter(([name]) => name && name !== "Platform");

/** The plans as a turning ring of cards: one in front, the others waiting behind it. */
export function PlanRing({ plans, addons, yearly }: { plans: any[]; addons: any[]; yearly: boolean }) {
  const [active, setActive] = useState(1);
  const [held, setHeld] = useState(false);
  const [open, setOpen] = useState<any>(null);
  const [still, setStill] = useState(false);
  const count = plans.length;
  const front = count ? active % count : 0;
  const turning = count > 1 && !held && !open && !still;

  useEffect(() => setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  useEffect(() => {
    if (!turning) return;
    const t = setTimeout(() => setActive((v) => (v + 1) % count), WAIT);
    return () => clearTimeout(t);
  }, [turning, active, count]);

  const step = (by: number) => setActive((front + by + count) % count);
  const amount = (p: any) => Number(p.price) * (yearly ? 10 : 1);
  const per = yearly ? "saal" : "mahina";
  const signup = (p: any) => (
    <Link className={`btn ${p.name === "Free" ? "ghost" : "primary"}`} href={`/register?plan=${p.name}`}>{p.name === "Free" ? "Free shuru karein" : `${p.name} lein`}</Link>
  );
  const limits = (p: any) => (
    <ul className="plan-limits">
      {([["Branch", p.branches], ["Staff", p.staff], ["Godown", p.warehouses]] as const).map(([label, n]) => <li key={label}><b>{limit(n)}</b><small>{label}</small></li>)}
    </ul>
  );

  return (
    <div className="ring" onPointerEnter={(e) => e.pointerType === "mouse" && setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="plans">
        {plans.map((p, i) => {
          // where this card stands round the ring: 0 in front, 1 to the right, -1 to the left
          let off = (i - front + count) % count;
          if (off > count / 2) off -= count;
          const copy = PLAN_COPY[p.name];
          return (
            <article
              key={p.id}
              className={`card price-card ${p.name.toLowerCase()} ${off === 0 ? "front" : "back"}`}
              style={{ "--off": off, "--far": Math.abs(off) } as CSSProperties}
              onClickCapture={(e) => {
                if (off !== 0) {
                  e.preventDefault();
                  e.stopPropagation();
                  setActive(i);
                }
              }}
              onClick={(e) => !(e.target as Element).closest("a, button") && setOpen(p)}
            >
              {copy?.badge && <span className="badge">{copy.badge}</span>}
              <h3>{p.name}</h3>
              <p className="hint">{copy?.line}</p>
              <p className="price" key={amount(p)}>{rupees(amount(p))}<small> / {per}</small></p>
              {limits(p)}
              <h4>Isme kya milta hai{!!p.modules?.length && <em>{p.modules.length} screen</em>}</h4>
              <ul className="points">{copy?.points.map((x) => <li key={x}><Check size={15} />{x}</li>)}</ul>
              <div className="plan-act">
                <button type="button" className="btn ghost" tabIndex={off === 0 ? 0 : -1} onClick={() => setOpen(p)}>Poori detail</button>
                {signup(p)}
              </div>
              {off === 0 && turning && <span className="timer" style={{ animationDuration: `${WAIT}ms` }} />}
            </article>
          );
        })}
      </div>

      {count > 1 && (
        <div className="ring-nav">
          <button type="button" className="icon-btn" aria-label="Pichhla plan" onClick={() => step(-1)}><ChevronLeft size={18} /></button>
          {plans.map((p, i) => <button key={p.id} type="button" className="dot" aria-current={i === front} onClick={() => setActive(i)}>{p.name}</button>)}
          <button type="button" className="icon-btn" aria-label="Agla plan" onClick={() => step(1)}><ChevronRight size={18} /></button>
        </div>
      )}

      {open && (
        <Modal title={`${open.name} plan ki poori detail`} onClose={() => setOpen(null)} wide>
          <div className="plan-detail">
            <div className="plan-head">
              <div><p className="price">{rupees(amount(open))}<small> / {per}</small></p><p className="hint">{PLAN_COPY[open.name]?.line}</p></div>
              {limits(open)}
            </div>
            <ul className="points two">{PLAN_COPY[open.name]?.points.map((x) => <li key={x}><Check size={15} />{x}</li>)}</ul>
            {!!open.modules?.length && (
              <>
                <h3>Kaun kaunsi screen khulti hai</h3>
                <div className="plan-groups">
                  {SECTIONS.map(([name, keys]) => (
                    <section key={name}>
                      <h4>{name}</h4>
                      <ul>
                        {keys.map((k) => {
                          const has = open.modules.includes(k);
                          return <li key={k} className={has ? "" : "off"}>{has ? <Check size={14} aria-label="haan" /> : <Minus size={14} aria-label="nahi" />}{MODULE_LABELS[k]}</li>;
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              </>
            )}
            {!!addons.length && open.name !== "Gold" && (
              <>
                <h3>Alag se jod sakte hai</h3>
                <div className="plan-addons">
                  {addons.map((a) => <p key={a.key}><b>{a.name}</b><span>{rupees(Number(a.price))} / mahina</span><small>{a.description}</small></p>)}
                </div>
              </>
            )}
            <div className="row wrap">
              {signup(open)}
              <Link className="btn ghost" href="/register">14 din free trial <ArrowRight size={16} /></Link>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
