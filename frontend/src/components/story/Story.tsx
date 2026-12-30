"use client";

import { Canvas } from "@react-three/fiber";
import Link from "next/link";
import { PointerEvent, Suspense, useEffect, useRef, useState } from "react";
import { Fallback } from "@/components/Scene3D";
import { inr } from "@/lib/api";
import World, { ITEMS, itemAt, View } from "./World";

const STEPS = [
  ["Grahak aaya", "Dukaan khuli hai. Grahak counter par aata hai, aap uska naam ya mobile dalte hai, purana khata saamne aa jata hai."],
  ["Order liya", "Saman ek-ek karke judta hai. Naam likhein ya barcode scan karein, daam aur GST apne aap lagta hai."],
  ["Bill bana", "Ek click mein GST bill. Stock usi waqt ghat jata hai, ginti alag se nahi karni."],
  ["Raseed di", "Bill print karein, ya seedha WhatsApp aur SMS par bhej dein."],
  ["Paisa mila", "Cash, UPI, udhaar ya EMI. Galla aur customer ka khata saath-saath update."],
  ["Gaadi mein load", "Home delivery ho to driver ko order milta hai, saman pack hokar gaadi mein chadhta hai."],
  ["Gaadi nikli", "Live map par gaadi dikhti hai aur OTP se delivery pakki hoti hai."],
];
const total = (n: number) => ITEMS.slice(0, n).reduce((t, x) => t + x.price, 0);

/** A tall section whose 3D scene stays on screen while scrolling plays one order through. */
export default function Story() {
  const track = useRef<HTMLElement>(null);
  const view = useRef<View>({ target: 0, s: 0, turn: 0, drag: null });
  const [theme, setTheme] = useState("");
  const [seen, setSeen] = useState(false);
  const [at, setAt] = useState({ step: 0, items: 0, paid: false });

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "emerald" ? "emerald" : "indigo");
  }, []);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      const s = Math.min(6.99, Math.max(0, -r.top / Math.max(1, r.height - window.innerHeight)) * 7);
      view.current.target = s;
      const next = { step: Math.floor(s), items: ITEMS.filter((_, i) => s > itemAt(i) + 0.15).length, paid: s > 4.45 };
      setAt((a) => (a.step === next.step && a.items === next.items && a.paid === next.paid ? a : next));
    };
    // draw only while some of the section is on screen
    const watch = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting));
    watch.observe(el);
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      watch.disconnect();
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);

  const jump = (i: number) => {
    const el = track.current!;
    window.scrollTo({ top: el.offsetTop + ((i + 0.5) / 7) * (el.offsetHeight - window.innerHeight), behavior: "smooth" });
  };
  const release = () => (view.current.drag = null);
  const [title, text] = STEPS[at.step]!;

  return (
    <section ref={track} id="kahani" className="story" aria-label="Ek order ki kahani">
      <div
        className="story-view"
        onPointerDown={(e: PointerEvent) => (view.current.drag = e.clientX)}
        onPointerMove={(e: PointerEvent) => {
          const v = view.current;
          if (v.drag === null) return;
          v.turn -= (e.clientX - v.drag) * 0.008;
          v.drag = e.clientX;
        }}
        onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
      >
        {theme && (
          <Fallback other={null}>
            <Canvas frameloop={seen ? "always" : "never"} dpr={[1, 1.75]} camera={{ fov: 34, position: [-2.2, 2.7, 8.4] }}>
              <fog attach="fog" args={["#e8f3ff", 30, 70]} />
              <Suspense fallback={null}>
                <World view={view} theme={theme} />
              </Suspense>
            </Canvas>
          </Fallback>
        )}
        <header>
          <p className="eyebrow">Ek order ki kahani</p>
          <small>Scroll karein · pakad kar ghumayein 360°</small>
        </header>
        <div key={at.step} className={`caption ${at.step % 2 ? "right" : "left"}`}>
          <b>{at.step + 1}</b>
          <h3>{title}</h3>
          <p>{text}</p>
          {at.step === 6 && <Link className="btn primary" href="/register">Apni dukaan mein chalayein</Link>}
        </div>
        {at.items > 0 && at.step < 5 && (
          <div className={`slip ${at.step % 2 ? "left" : "right"}`}>
            <h4>Bill · {at.items} saman</h4>
            <ul>
              {ITEMS.slice(0, at.items).map((x) => <li key={x.name}><i style={{ background: x.color }} /><span>{x.name}</span><em>{inr(x.price)}</em></li>)}
            </ul>
            <p><span>Kul</span><b>{inr(total(at.items))}</b></p>
            {at.paid && <strong>✓ Paid</strong>}
          </div>
        )}
        <nav aria-label="Kahani ke kadam">
          {STEPS.map(([t], i) => <button key={t} type="button" aria-label={t} aria-current={i === at.step} onClick={() => jump(i)}><span>{t}</span></button>)}
        </nav>
      </div>
    </section>
  );
}
