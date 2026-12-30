"use client";

import { Banknote, Boxes, PackageCheck, Receipt, Truck, Wrench } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Btn, Form, useData, useRun } from "@/components/ui";
import { api, inr } from "@/lib/api";

const Scene3D = dynamic(() => import("@/components/Scene3D"), { ssr: false, loading: () => <div className="scene"><img className="poster" src="/models/poster.png" alt="" /></div> });

const FEATURES = [
  [Receipt, "Bill, khata, EMI", "GST bill, udhaar limit, kist, return aur WhatsApp par bhejna."],
  [Boxes, "Stock aur godown", "Ek se zyada godown, batch-expiry, serial / IMEI, transfer aur ginti."],
  [Wrench, "Repair aur warranty", "Job card, part ka kharcha, majdoori, guarantee aur AMC."],
  [Truck, "Delivery aur GPS", "Live map, delivery radius, OTP se saman dena, customer tracking link."],
  [PackageCheck, "Purchase aur agency", "Order, maal ginti, scheme, route aur khali bottle ka hisaab."],
  [Banknote, "Galla, GST, munafa", "Din ka cash milaan, kharcha, salary aur seedhe chart."],
] as const;

const PROBLEMS = [
  ["Udhaar bhool jata hai", "Har customer ka khata, limit aur ek tap mein yaad-dehani."],
  ["Dawai expire ho gayi", "Pehle expire, pehle biko. 30 din pehle khabar."],
  ["Stock match nahi hota", "Har aana-jaana darj, ginti mein farq aur kisne badla dikhta hai."],
  ["Driver kahan hai?", "Map par live, paas pahunchte hi status apne aap."],
  ["Repair ka saman kho jata hai", "Job number, status board aur late ka alert."],
  ["Staff sab kuch dekh leta hai", "Har role ki alag screen, permission aap tay karein."],
];

const STEPS = ["Order", "Bill", "Pack", "Driver", "OTP se delivery", "Khata saaf"];

export default function Landing() {
  const { data: groups } = useData<any[]>("/public/business-types");
  const { data: price } = useData<any>("/public/plans");
  const { data: site } = useData<any>("/public/site");
  const [sent, setSent] = useState(false);
  const run = useRun();
  const types: string[] = groups?.flatMap((g) => g.types) ?? [];

  return (
    <div className="land">
      {site?.announcement && <p className="ribbon">{site.announcement}</p>}
      <header className="land-top">
        <b className="logo">KashiShop<span>Management</span></b>
        <nav>
          <a href="#kaam">Kya milega</a>
          <a href="#plan">Plan</a>
          <a href="#baat">Baat karein</a>
        </nav>
        <Link className="btn ghost" href="/login">Login</Link>
        <Link className="btn primary" href="/register">Shuru karein</Link>
      </header>

      <section className="hero">
        <div>
          <h1>{site?.heroTitle || <>Dukaan, godown aur agency — <em>ek hi jagah se</em></>}</h1>
          <p>{site?.heroText || "Billing se delivery tak. Kirana ho, medical ho, mobile ya godown: screen aapke dhandhe ke hisab se banti hai."}</p>
          <div className="row wrap">
            <Link className="btn primary" href="/register">14 din free chalayein</Link>
            <Link className="btn ghost" href="/login">Login karein</Link>
          </div>
        </div>
        <Scene3D />
      </section>

      {types.length > 0 && (
        <div className="marquee" aria-label="Business types">
          <div>{[...types, ...types].map((t, i) => <span key={i} aria-hidden={i >= types.length}>{t}</span>)}</div>
        </div>
      )}

      <section id="kaam" className="band">
        <h2>Jo roz chahiye, sab andar</h2>
        <div className="features">
          {FEATURES.map(([Icon, title, text], i) => (
            <article key={title} style={{ ["--i" as any]: i }}>
              <Icon size={26} />
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="band dark">
        <h2>Roz ki dikkat, seedha hal</h2>
        <div className="features">
          {PROBLEMS.map(([p, s]) => (
            <article key={p}>
              <p>{p}</p>
              <h3>{s}</h3>
            </article>
          ))}
        </div>
      </section>

      <section className="band">
        <h2>Ek order, shuru se ant tak</h2>
        <ol className="way">
          {STEPS.map((s, i) => <li key={s} style={{ ["--i" as any]: i }}><b>{i + 1}</b>{s}</li>)}
        </ol>
      </section>

      <section id="plan" className="band pale">
        <h2>Plan</h2>
        <p>Saal ka lein to 2 mahine free. Chhota shuru karein, baad mein badhayein.</p>
        <div className="plans">
          {price?.plans.map((p: any) => (
            <article key={p.id} className="card">
              <h3>{p.name}</h3>
              <p className="price">{inr(p.price)}<small> / mahina</small></p>
              <p>{p.branches > 100 ? "Unlimited" : p.branches} branch · {p.staff > 500 ? "unlimited" : p.staff} staff · {p.warehouses > 100 ? "unlimited" : p.warehouses} godown</p>
              <Link className="btn primary" href={`/register?plan=${p.name}`}>Ise chunein</Link>
            </article>
          ))}
        </div>
      </section>

      <section id="baat" className="band">
        <h2>Baat karein</h2>
        {site?.about && <p>{site.about}</p>}
        {(site?.phone || site?.email || site?.address || site?.hours) && (
          <p>
            {site.phone && <a href={`tel:${site.phone}`}>{site.phone}</a>} {site.email && <a href={`mailto:${site.email}`}>{site.email}</a>}
            <br />{[site.address, site.hours].filter(Boolean).join(" · ")}
          </p>
        )}
        <div className="card narrow">
          {sent ? <p>Shukriya! Hum jaldi call karenge.</p> : (
            <Form label="Call maangein" submit={async (v) => (await run(() => api("/public/lead", v))) && setSent(true)} fields={[
              { name: "name", label: "Naam", required: true, half: true }, { name: "phone", label: "Mobile", type: "tel", required: true, half: true },
              { name: "business", label: "Kaunsa business" }, { name: "message", label: "Kya chahiye", type: "textarea" },
            ]} />
          )}
        </div>
      </section>

      <footer className="land-foot">
        <b>KashiShopManagement</b>
        <Btn kind="ghost" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Upar</Btn>
      </footer>
    </div>
  );
}
