import { Boxes, Check, Receipt, Truck } from "lucide-react";
import Link from "next/link";
import { ReactNode } from "react";
import { useBrand } from "@/lib/brand";
import { Logo } from "./Logo";
import ThemeSwitch from "./ThemeSwitch";

/** Brand on the left, the form on the right; only the form on a phone. */
export default function AuthLayout({ title, hint, wide, children }: { title: string; hint?: string; wide?: boolean; children: ReactNode }) {
  const brand = useBrand();
  return (
    <div className="auth-page">
      <aside className="auth-side">
        <div className="glow" aria-hidden="true"><i /><i /><i /></div>
        <Link href="/" className="plain"><Logo light size={38} brand={brand} /></Link>
        <div>
          <h2>{brand?.tagline ?? "Aapki dukaan, aapke haath mein."}</h2>
          {brand?.banner && <img className="banner-img" src={brand.banner} alt="" />}
          <ul>
            {["Bill, stock aur khata ek saath", "Har staff ki apni screen aur permission", "Mobile par bhi, app ki tarah"].map((t, i) => (
              <li key={t} style={{ ["--i" as any]: i }}><Check size={16} />{t}</li>
            ))}
          </ul>
        </div>
        <div className="auth-art" aria-hidden="true">
          <span><Receipt size={20} /></span>
          <span><Boxes size={20} /></span>
          <span><Truck size={20} /></span>
        </div>
      </aside>
      <main className="auth-main">
        <span className="auth-theme"><ThemeSwitch /></span>
        <div className={`auth-box ${wide ? "wide" : ""}`}>
          <Link href="/" className="plain auth-logo"><Logo brand={brand} /></Link>
          <h1>{title}</h1>
          {hint && <p className="hint">{hint}</p>}
          {children}
          {brand?.supportPhone && <p className="hint">Madad: <a href={`tel:${brand.supportPhone}`}>{brand.supportPhone}</a>{brand.supportEmail && <> · <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a></>}</p>}
        </div>
      </main>
    </div>
  );
}
