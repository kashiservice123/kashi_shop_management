"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

// real screens of the app, taken from the demo shop
const SCREENS = [
  { key: "pos", name: "Billing", title: "Counter par turant bill", does: ["Naam se dhundhein ya barcode scan karein", "Cash, UPI, udhaar ya EMI", "GST apne aap, bill print ya WhatsApp"] },
  { key: "stock", name: "Stock", title: "Har saman ka hisaab", does: ["Kitna maal, kis godown mein", "Kam stock aur expiry ki khabar", "Purchase, transfer aur ginti"] },
  { key: "bills", name: "Khata aur bill", title: "Paisa kahin nahi atakta", does: ["Sab bill ek jagah, search aur filter", "Kiska kitna baki hai", "Return aur cancel ka poora record"] },
  { key: "home", name: "Report", title: "Din ka haal ek nazar mein", does: ["Aaj ki bikri aur munafa", "Sabse zyada bikne wala saman", "Aaj kis baat par dhyan dena hai"] },
];

/**
 * The software screens. On a wide screen the section stays put and scrolling walks through them,
 * each one swinging flat and ticking off what it does. On a phone you tap the tabs.
 */
export function Tour() {
  const track = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState(0);
  const [pinned, setPinned] = useState(false);
  const screen = SCREENS[tab]!;

  useEffect(() => {
    const el = track.current!;
    const wide = window.matchMedia("(min-width: 901px) and (min-height: 560px)");
    const read = () => {
      setPinned(wide.matches);
      if (!wide.matches) return el.style.setProperty("--in", "1");
      const run = el.offsetHeight - (window.innerHeight - 66);
      const p = Math.min(0.999, Math.max(0, (66 - el.getBoundingClientRect().top) / run));
      const at = p * SCREENS.length;
      setTab(Math.floor(at));
      el.style.setProperty("--p", String(p));
      // how far into this screen: it turns flat over the first half
      el.style.setProperty("--in", String(Math.min(1, (at % 1) * 2)));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);

  const pick = (i: number) => {
    if (!pinned) return setTab(i);
    const el = track.current!;
    const run = el.offsetHeight - (window.innerHeight - 66);
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 66 + ((i + 0.6) / SCREENS.length) * run, behavior: "smooth" });
  };

  return (
    <section id="software" className="tour-track" ref={track}>
      <div className="tour-view">
        <div className="head"><p className="eyebrow">Software</p><h2>Andar se aisa dikhta hai</h2><p>Ye demo dukaan ki asli screen hai.<span className="only-wide"> Scroll karte jayein.</span></p></div>
        <div className="tour-tabs" role="tablist">
          {SCREENS.map((x, i) => <button key={x.key} type="button" role="tab" aria-selected={i === tab} onClick={() => pick(i)}>{x.name}</button>)}
        </div>
        <div className="tour">
          <div key={screen.key} className="tour-copy">
            <h3>{screen.title}</h3>
            <ul>{screen.does.map((d, i) => <li key={d} style={{ animationDelay: `${0.15 + i * 0.18}s` }}><Check size={17} />{d}</li>)}</ul>
            <Link className="btn primary" href="/register">Khud chalakar dekhein</Link>
          </div>
          <figure className="window">
            <span aria-hidden="true"><i /><i /><i /></span>
            <img key={`i-${screen.key}`} className="for-indigo" src={`/shots/${screen.key}-indigo.jpg`} alt={`${screen.name} screen`} width={1600} height={1000} />
            <img key={`e-${screen.key}`} className="for-emerald" src={`/shots/${screen.key}-emerald.jpg`} alt={`${screen.name} screen`} width={1600} height={1000} />
          </figure>
        </div>
        <div className="tour-line" aria-hidden="true"><i /></div>
      </div>
    </section>
  );
}
