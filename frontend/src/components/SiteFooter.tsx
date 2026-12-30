import { ArrowUp, Clock, Mail, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/Logo";

type Links = readonly (readonly [string, string])[];

const PRODUCT: Links = [["#kahani", "Order se delivery tak"], ["#software", "Software ki screen"], ["#plans", "Plan aur daam"], ["#demo", "Free demo"], ["#about", "Hamare baare mein"], ["#contact", "Inquiry bhejein"]];
const FEATURE_LINKS = ["GST billing", "Stock aur godown", "Khata aur EMI", "Purchase aur agency", "Delivery aur GPS", "Repair aur warranty", "Staff aur salary"];
const BUSINESS: Links = [["Kirana Store", "Kirana"], ["Medical Store", "Medical"], ["Mobile Shop", "Mobile aur electronics"], ["Garment Shop", "Kapde"], ["Hardware Shop", "Hardware"], ["General Warehouse", "Godown"], ["FMCG Agency", "Agency"]];
const ACCOUNT: Links = [["/register", "Naya account"], ["/login", "Login"], ["/login?demo=1", "Live demo"], ["/forgot", "Password bhool gaye"]];

export function SiteFooter({ site }: { site: any }) {
  return (
    <footer className="land-foot">
      <div className="foot-cta">
        <div><h3>Aaj hi apni dukaan online hisaab par layein</h3><p>14 din sab feature free. Card ki zaroorat nahi.</p></div>
        <div className="row wrap"><Link className="btn light lg" href="/register">Free trial shuru karein</Link><a className="btn outline lg" href="#contact">Baat karein</a></div>
      </div>

      <div className="foot-grid">
        <div className="foot-brand">
          <Logo light />
          <p>Dukaan, godown aur agency ka poora hisaab: bill, stock, khata, staff, repair aur delivery ek hi jagah.</p>
          <ul className="foot-contact">
            {site?.phone && <li><Phone size={16} /><a href={`tel:${site.phone}`}>{site.phone}</a></li>}
            {site?.email && <li><Mail size={16} /><a href={`mailto:${site.email}`}>{site.email}</a></li>}
            {site?.address && <li><MapPin size={16} />{site.address}</li>}
            <li><Clock size={16} />{site?.hours || "Somvar se Shanivar, subah 10 se shaam 7"}</li>
          </ul>
        </div>
        <nav aria-label="Product"><h4>Product</h4>{PRODUCT.map(([href, label]) => <a key={href} href={href}>{label}</a>)}</nav>
        <nav aria-label="Features"><h4>Features</h4>{FEATURE_LINKS.map((label) => <a key={label} href="#features">{label}</a>)}</nav>
        <nav aria-label="Business"><h4>Business</h4>{BUSINESS.map(([type, label]) => <Link key={type} href={`/register?type=${encodeURIComponent(type)}`}>{label}</Link>)}<a href="#business">Sab dekhein</a></nav>
        <nav aria-label="Account"><h4>Account</h4>{ACCOUNT.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}</nav>
      </div>

      <ul className="foot-roles">
        <li>Sabke liye alag login:</li>
        {["Malik", "Manager", "Cashier", "Godown", "Driver", "Agent", "Customer", "Supplier"].map((r) => <li key={r}>{r}</li>)}
      </ul>

      <div className="foot-end">
        <small>© {new Date().getFullYear()} KashiShopManagement · Mobile par app ki tarah chalta hai (PWA)</small>
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Upar jayein <ArrowUp size={15} /></button>
      </div>
    </footer>
  );
}
