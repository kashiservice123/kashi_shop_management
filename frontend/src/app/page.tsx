"use client";

import { Apple, ArrowRight, BarChart3, Bike, Boxes, Building2, Check, Clock, Gem, HeartPulse, Mail, MapPin, Minus, PackageCheck, Phone, PlayCircle, Receipt, Shirt, ShieldCheck, Smartphone, Sprout, Store, Truck, Users, Warehouse, Wrench } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { Logo } from "@/components/Logo";
import { Reveal, Tilt } from "@/components/motion";
import { PlanRing } from "@/components/PlanRing";
import { SiteFooter } from "@/components/SiteFooter";
import { Tour } from "@/components/Tour";
import { Form, useData, useRun } from "@/components/ui";
import { api } from "@/lib/api";
import { COMPARE } from "@/lib/plans";

const Scene3D = dynamic(() => import("@/components/Scene3D"), { ssr: false, loading: () => <div className="scene" /> });

const Story = dynamic(() => import("@/components/story/Story"), { ssr: false, loading: () => <section className="story" /> });

const NAV = [["#kahani", "Kahani"], ["#features", "Features"], ["#software", "Software"], ["#business", "Business"], ["#plans", "Plan"], ["#demo", "Free demo"], ["#about", "Hamare baare mein"], ["#contact", "Contact"]] as const;

const FEATURES = [
  [Receipt, "Billing jo rukti nahi", "GST bill, udhaar limit, kist, return aur scheme. Barcode scan karein, bill WhatsApp par bhejein."],
  [Boxes, "Stock aur godown", "Kai godown, batch-expiry, serial / IMEI, transfer, ginti aur kam stock ki list."],
  [Truck, "Delivery aur GPS", "Live map, delivery radius, OTP se saman dena aur customer ka tracking link."],
  [Wrench, "Repair aur warranty", "Job card, part ka kharcha, majdoori, guarantee aur AMC."],
  [PackageCheck, "Purchase aur agency", "Order, maal ginti, supplier khata, route, agent commission aur khali bottle."],
  [BarChart3, "Galla, GST, munafa", "Din ka cash milaan, kharcha, salary aur seedhe samajh aane wale chart."],
  [Users, "Staff par nazar", "Haazri, chhutti, salary, performance, aur kaunsa customer kisne sambhala."],
  [ShieldCheck, "Har role ki alag screen", "Permission aap tay karein. Cashier ko munafa nahi dikhta, driver ko khata nahi."],
] as const;

const CATEGORIES = [
  [Store, "Kirana aur retail", "Kirana Store", "General store, supermarket, mini mart"],
  [Shirt, "Kapde aur footwear", "Garment Shop", "Garment, saree, boutique, joote"],
  [Smartphone, "Mobile aur electronics", "Mobile Shop", "Mobile, computer, TV, appliance"],
  [HeartPulse, "Medical", "Medical Store", "Medical, pharmacy, surgical, optical"],
  [Apple, "Khana-peena", "Sweet Shop / Mithai Shop", "Mithai, bakery, dairy, restaurant"],
  [Building2, "Hardware aur building", "Hardware Shop", "Hardware, paint, cement, electrical"],
  [Bike, "Automobile", "Bike Showroom", "Showroom, parts, tyre, garage"],
  [Gem, "Jewellery aur lifestyle", "Gold Jewellery Shop", "Jewellery, gift, book, furniture"],
  [Sprout, "Kheti", "Fertilizer Shop", "Khaad, beej, pashu aahar, mill"],
  [Warehouse, "Godown", "General Warehouse", "General, cold storage, grain"],
  [Truck, "Agency aur distributor", "FMCG Agency", "FMCG, medical, water, C&F"],
  [PackageCheck, "Kuch aur?", "", "Apna naam likhein, software taiyar"],
] as const;

const FAQ = [
  ["Free trial mein kya milta hai?", "14 din tak Gold ke saare feature. Card ya payment nahi maangi jati."],
  ["Trial khatam hone par?", "Free plan chuna ho to kaam chalta rehta hai. Silver ya Gold chuna ho to renew karne tak data dekh sakte hai."],
  ["Mobile par chalega?", "Haan. Browser se 'Install' dabayein, app ki tarah khulega. Internet zaroori hai."],
  ["Mera business list mein nahi hai.", "Register karte waqt apna naam likh dein. Saare module khul jate hai."],
];

const DEFAULT_ABOUT =
  "KashiShopManagement dukaan, godown aur agency ke roz ke kaam ko ek jagah lata hai: bill, stock, khata, staff, repair aur delivery. Kirana se lekar medical, mobile, hardware, cold storage aur FMCG agency tak, har dhandhe ki apni zaroorat hoti hai, isliye screen bhi usi hisab se banti hai. Bhasha seedhi Hinglish rakhi gayi hai, taaki dukaan ka koi bhi aadmi bina training ke chala sake.";

function Plans({ plans, addons }: { plans: any[]; addons: any[] }) {
  const [yearly, setYearly] = useState(false);
  return (
    <>
      <Reveal>
        <div className="billing" role="tablist" aria-label="Payment ka samay">
          <button type="button" role="tab" aria-selected={!yearly} onClick={() => setYearly(false)}>Har mahina</button>
          <button type="button" role="tab" aria-selected={yearly} onClick={() => setYearly(true)}>Saal bhar <em>2 mahine free</em></button>
        </div>
      </Reveal>
      <Reveal><PlanRing plans={plans} addons={addons} yearly={yearly} /></Reveal>
      {plans.length > 0 && (
        <Reveal>
          <details className="compare">
            <summary>Har feature ka mukabla dekhein</summary>
            <table>
              <thead><tr><th>Feature</th>{plans.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
              <tbody>
                {COMPARE.map(([label, key]) => (
                  <tr key={key}>
                    <td>{label}</td>
                    {plans.map((p) => <td key={p.id}>{p.modules?.includes(key) ? <Check size={17} className="yes" aria-label="haan" /> : <Minus size={17} className="no" aria-label="nahi" />}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </Reveal>
      )}
    </>
  );
}

export default function Landing() {
  const { data: price } = useData<any>("/public/plans");
  const { data: site } = useData<any>("/public/site");
  const { data: demos } = useData<any[]>("/public/demo-logins");
  const [sent, setSent] = useState(false);
  const [menu, setMenu] = useState(false);
  const run = useRun();
  return (
    <div className="land">
      {site?.announcement && <p className="ribbon">{site.announcement}</p>}
      <header className="land-top">
        <Link href="/" className="plain"><Logo /></Link>
        <nav className={menu ? "open" : ""} onClick={() => setMenu(false)}>
          {NAV.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        </nav>
        <Link className="btn ghost" href="/login">Login</Link>
        <Link className="btn primary hide-s" href="/register">Free trial</Link>
        <button type="button" className="icon-btn menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><span /><span /><span /></button>
      </header>

      <div className="hero-track">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">Shop management software</p>
            <h1>{site?.heroTitle || "Dukaan ka bill, stock aur khata, ek hi software mein"}</h1>
            <p className="lead">{site?.heroText || "Kirana, medical, mobile, hardware, godown ya agency: billing se delivery tak ka roz ka kaam aasaan."}</p>
            <div className="row wrap cta">
              <Link className="btn primary lg" href="/register">14 din free chalayein <ArrowRight size={17} /></Link>
              <a className="btn ghost lg" href="#demo"><PlayCircle size={18} /> Demo dekhein</a>
            </div>
            <ul className="ticks">
              {["GST billing", "Card ki zaroorat nahi", "Mobile aur computer dono par"].map((t) => <li key={t}><Check size={16} />{t}</li>)}
            </ul>
          </div>
          <Scene3D />
        </section>
      </div>

      <Story />

      <section id="features" className="band">
        <Reveal className="head"><p className="eyebrow">Features</p><h2>Jo roz chahiye, sab andar</h2><p>Alag-alag app aur register ki zaroorat nahi.</p></Reveal>
        <div className="bento">
          {FEATURES.map(([Icon, title, text], i) => (
            <Reveal key={title} delay={(i % 4) * 70}>
              <Tilt>
                <span className="ico"><Icon size={22} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </Tilt>
            </Reveal>
          ))}
        </div>
      </section>

      <Tour />

      <section id="business" className="band">
        <Reveal className="head"><p className="eyebrow">Har dukaan ke liye</p><h2>Apna business chunein</h2><p>Screen aur product ke field business ke hisab se apne aap set ho jate hai.</p></Reveal>
        <div className="cats">
          {CATEGORIES.map(([Icon, name, type, text], i) => (
            <Reveal key={name} delay={(i % 4) * 70}>
              <Link href={type ? `/register?type=${encodeURIComponent(type)}` : "/register"} className="cat">
                <span className="ico"><Icon size={22} /></span>
                <div><b>{name}</b><small>{text}</small></div>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="plans" className="band pale">
        <Reveal className="head"><p className="eyebrow">Plan</p><h2>Chhota shuru karein, badhte jayein</h2><p>Har plan ke feature usi hisab se khulte hai. Kabhi bhi badal sakte hai.</p></Reveal>
        <Plans plans={price?.plans ?? []} addons={price?.addons ?? []} />
      </section>

      <section id="demo" className="band">
        <Reveal>
          <div className="demo">
            <div>
              <p className="eyebrow">Free demo</p>
              <h2>Pehle chalake dekhein, phir faisla karein</h2>
              <p>{demos?.length ? "Taiyar data wali dukaan mein kisi bhi role se andar jayein: malik, cashier, driver ya customer." : "14 din ka free trial lein: apni dukaan banayein aur saare feature khud chalakar dekhein."}</p>
              <div className="row wrap">
                {!!demos?.length && <Link className="btn light lg" href="/login?demo=1"><PlayCircle size={18} /> Live demo kholein</Link>}
                <Link className="btn outline lg" href="/register">14 din free trial</Link>
              </div>
            </div>
            <ul>
              {[[Clock, "2 minute mein shuru"], [Smartphone, "Phone par app ki tarah"], [ShieldCheck, "Aapka data sirf aapka"]].map(([Icon, t]: any) => <li key={t}><Icon size={19} />{t}</li>)}
            </ul>
          </div>
        </Reveal>
      </section>

      <section id="about" className="band pale">
        <div className="split">
          <Reveal>
            <p className="eyebrow">Hamare baare mein</p>
            <h2>Dukaandaar ki bhasha mein bana software</h2>
            <p className="lead">{site?.about || DEFAULT_ABOUT}</p>
          </Reveal>
          <Reveal delay={120}>
            <div className="faq">
              <h3>Aksar puchhe jane wale sawal</h3>
              {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </div>
          </Reveal>
        </div>
      </section>

      <section id="contact" className="band">
        <div className="split">
          <Reveal>
            <p className="eyebrow">Contact</p>
            <h2>Sawal hai? Hum call karenge</h2>
            <p className="lead">Naam aur mobile chhod dein. Demo, plan ya apne business ke baare mein jo bhi puchhna ho.</p>
            <ul className="contacts">
              {site?.phone && <li><span className="ico"><Phone size={18} /></span><div><small>Phone</small><a href={`tel:${site.phone}`}>{site.phone}</a></div></li>}
              {site?.email && <li><span className="ico"><Mail size={18} /></span><div><small>Email</small><a href={`mailto:${site.email}`}>{site.email}</a></div></li>}
              {site?.address && <li><span className="ico"><MapPin size={18} /></span><div><small>Pata</small><b>{site.address}</b></div></li>}
              <li><span className="ico"><Clock size={18} /></span><div><small>Samay</small><b>{site?.hours || "Somvar se Shanivar, subah 10 se shaam 7"}</b></div></li>
            </ul>
          </Reveal>
          <Reveal delay={120}>
            <div className="card inquiry">
              {sent ? (
                <div className="sent"><span className="ico"><Check size={26} /></span><h3>Inquiry mil gayi</h3><p>Shukriya! Hum jaldi call karenge.</p></div>
              ) : (
                <>
                  <h3>Inquiry bhejein</h3>
                  <Form label="Call maangein" submit={async (v) => (await run(() => api("/public/lead", v))) && setSent(true)} fields={[
                    { name: "name", label: "Naam", required: true, half: true }, { name: "phone", label: "Mobile", type: "tel", required: true, half: true },
                    { name: "business", label: "Kaunsa business" }, { name: "message", label: "Kya chahiye", type: "textarea" },
                  ]} />
                </>
              )}
            </div>
          </Reveal>
        </div>
      </section>

      <SiteFooter site={site} />
    </div>
  );
}
