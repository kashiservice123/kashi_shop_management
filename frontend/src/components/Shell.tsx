"use client";

import {
  AlarmClock, ArrowLeftRight, Banknote, BarChart3, Bell, Boxes, Building2, CalendarCheck, CalendarClock, ChefHat, ClipboardCheck, ClipboardList, CreditCard, Factory, FileText,
  Database, Gift, LayoutDashboard, LifeBuoy, LogOut, LucideIcon, Menu, Milk, Package, PhoneCall, Pill, Receipt, Route, ScrollText, Settings, ShieldCheck, Palette, History, HelpCircle, ShoppingCart, Store,
  Truck, Undo2, UserCog, Users, Wallet, Warehouse, Wrench, X, AlertTriangle, PiggyBank, Percent, Tags, KeyRound, ChevronDown, Lock, PanelLeft, Plus, Search,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, dateTime } from "@/lib/api";
import { GROUPS, menuFor, MODULE_LABELS } from "@/lib/nav";
import { resourceViews } from "@/lib/views";
import * as admin from "@/views/Admin";
import * as billing from "@/views/Billing";
import { AgentBook, MyAgent } from "@/views/Agents";
import { Guide, Messages, Pack, PickList, Requests, ReturnsIn } from "@/views/Extra";
import { Leaves, MyWork, Performance } from "@/views/Team";
import Dashboard from "@/views/Dashboard";
import * as office from "@/views/Office";
import Portal from "@/views/Portal";
import * as service from "@/views/Service";
import * as stock from "@/views/Stock";
import { Mark } from "./Logo";
import { applyBrand } from "@/lib/brand";
import { SCREEN_HELP } from "@/lib/help";
import ThemeSwitch from "./ThemeSwitch";
import { ResourcePage } from "./ResourcePage";
import { Loading, useData } from "./ui";

const ICONS: Record<string, LucideIcon> = {
  home: LayoutDashboard, pos: ShoppingCart, bills: Receipt, returns: Undo2, emi: CalendarClock, inquiry: PhoneCall, scheme: Gift, kitchen: ChefHat, products: Tags, stock: Boxes,
  warehouses: Warehouse, purchase: ClipboardList, transfer: ArrowLeftRight, count: ClipboardCheck, damage: AlertTriangle, expiry: AlarmClock, production: Factory, rx: Pill, rent: KeyRound,
  empties: Milk, jobs: Wrench, appoint: CalendarCheck, assets: ShieldCheck, delivery: Truck, tracking: Route, customers: Users, suppliers: Package, paisa: Wallet, cash: Banknote, gst: Percent,
  reports: BarChart3, staff: UserCog, attendance: CalendarCheck, salary: PiggyBank, roles: ShieldCheck, issues: LifeBuoy, log: ScrollText, myplan: CreditCard, settings: Settings,
  sahome: LayoutDashboard, sashops: Store, sasubs: Banknote, saplans: CreditCard, salead: PhoneCall, tickets: LifeBuoy, portal: FileText, shop: ShoppingCart, claim: Undo2, requests: Undo2, pack: Package, vehicles: Truck, masters: Tags, guide: LifeBuoy,
  agents: Users, mywork: CalendarCheck, leaves: CalendarClock, performance: BarChart3, messages: Bell, myagent: Wallet,
  sasetup: ClipboardCheck, satypes: Tags, saweb: FileText, sasupport: Users, sausage: BarChart3, sasecurity: ShieldCheck, approvals: ClipboardCheck, saplatform: Settings, sabrands: Palette, saowndb: Database, saaudit: History,
};

export type Me = { user: { id: string; name: string; role: string }; modules: string[]; locked?: string[]; shop: any };

function Screen({ module, me, reloadMe }: { module: string; me: Me; reloadMe: () => void }) {
  const views = resourceViews(me.shop?.businessType ?? "");
  const resource = (key: string) => <ResourcePage key={key} view={views[key]} />;
  switch (module) {
    case "home": return <Dashboard modules={me.modules} />;
    case "pos": return <billing.Pos table={me.modules.includes("kitchen")} />;
    case "bills": return <><billing.Bills /><billing.Quotes /></>;
    case "returns": return <billing.Bills returns />;
    case "emi": return <billing.Emi />;
    case "kitchen": return <billing.Kitchen />;
    case "stock": return <><ReturnsIn /><stock.StockList mode="stock" canOrder={me.modules.includes("purchase")} /></>;
    case "count": return <stock.StockList key="count" mode="count" />;
    case "damage": return <stock.StockList key="damage" mode="damage" />;
    case "expiry": return <stock.Expiry />;
    case "purchase": return <stock.Purchases />;
    case "transfer": return <stock.Transfer />;
    case "production": return <stock.Production />;
    case "warehouses": return <>{resource("warehouses")}{resource("branches")}</>;
    case "jobs": return <service.Jobs />;
    case "delivery": return <service.Delivery />;
    case "tracking": return <service.Trips />;
    case "customers":
    case "suppliers": return <>{resource(module)}</>;
    case "cash": return <><office.MyShift /><office.Cash modules={me.modules} /><office.CarrierCash />{["OWNER", "MANAGER", "ACCOUNTANT"].includes(me.user.role) && <office.Shifts />}<office.Dues /></>;
    case "gst": return <office.Gst modules={me.modules} />;
    case "reports": return <office.Reports modules={me.modules} />;
    case "staff": return <office.Staff />;
    case "attendance": return <office.Attendance />;
    case "salary": return <office.Salary />;
    case "roles": return <office.Roles />;
    case "settings": return <office.Settings onSaved={reloadMe} owner={me.user.role === "OWNER"} />;
    case "myplan": return <office.MyPlan />;
    case "portal": return <Portal tab="khata" />;
    case "shop": return <Portal tab="shop" />;
    case "sahome": return <admin.AdminHome />;
    case "sashops": return <admin.AdminShops manage={me.user.role === "SUPERADMIN"} />;
    case "sasubs": return <admin.AdminBilling />;
    case "saplans": return <admin.AdminPlans />;
    case "salead": return <admin.AdminLeads manage={me.user.role === "SUPERADMIN"} />;
    case "sasetup": return <admin.AdminSetup />;
    case "sausage": return <admin.AdminUsage />;
    case "approvals": return <office.Approvals />;
    case "sasecurity": return <admin.AdminSecurity />;
    case "satypes": return <admin.AdminTypes />;
    case "saweb": return <admin.AdminSite />;
    case "saplatform": return <admin.AdminPlatform />;
    case "sabrands": return <admin.AdminBrands />;
    case "saowndb": return <admin.AdminOwnDb />;
    case "saaudit": return <admin.AdminAudit />;
    case "sasupport": return <admin.AdminSupport />;
    case "claim": return <Portal tab="claim" />;
    case "requests": return <Requests />;
    case "pack": return <><ReturnsIn /><PickList /><Pack /></>;
    case "agents": return <>{resource("agents")}<AgentBook /></>;
    case "myagent": return <MyAgent />;
    case "mywork": return <MyWork />;
    case "leaves": return <><Leaves />{resource("holidays")}</>;
    case "performance": return <Performance />;
    case "messages": return <Messages />;
    case "guide": return <Guide modules={me.modules} />;
    case "empties": return <><service.Subscriptions />{resource("empties")}</>;
    case "vehicles": return <>{resource("vehicles")}<service.VehicleSpend /></>;
    case "tickets": return <admin.AdminTickets />;
    default: return views[module] ? resource(module) : null;
  }
}

function Alerts() {
  const { data, reload } = useData<any[]>("/account/notifications");
  const [open, setOpen] = useState(false);
  const unread = data?.filter((n) => !n.readAt).length ?? 0;
  useEffect(() => {
    const t = setInterval(reload, 60_000);
    return () => clearInterval(t);
  }, [reload]);
  return (
    <div className="alerts">
      <button type="button" className="icon-btn" aria-label={`${unread} nayi khabar`} onClick={() => setOpen(!open)}>
        <Bell size={19} />
        {unread > 0 && <em>{unread}</em>}
      </button>
      {open && (
        <div className="pop">
          <header>
            <b>Khabar</b>
            <button type="button" className="link" onClick={() => api("/account/notifications/read", {}).then(reload)}>Sab padh li</button>
          </header>
          {!data?.length && <p className="empty">Kuch naya nahi</p>}
          {data?.map((n) => (
            <p key={n.id} className={n.readAt ? "" : "new"}>
              <b>{n.title}</b>
              {n.body}
              <small>{dateTime(n.createdAt)}</small>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** What this screen is for and the first steps: open by itself the first time, then behind "?". */
function ScreenHelp({ module, open, setOpen }: { module: string; open: boolean; setOpen: (v: boolean) => void }) {
  const help = SCREEN_HELP[module];
  if (!help || !open) return null;
  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(`ksm-help-${module}`, "1");
    } catch {
      /* private window */
    }
  };
  return (
    <div className="screen-help" role="note">
      <p><b>{help.what}</b></p>
      <ol>{help.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <button type="button" className="btn soft" onClick={close}>Samajh gaya</button>
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export default function Shell({ module }: { module: string }) {
  const router = useRouter();
  const { data: me, error, reload } = useData<Me>("/auth/me");
  const [drawer, setDrawer] = useState(false);
  const [rail, setRail] = useState(false);
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<string[]>([]);
  const [help, setHelp] = useState(false);
  const menu = me ? menuFor(me.user.role, me.modules) : [];
  const current = menu.includes(module) ? module : menu[0];

  useEffect(() => {
    if (error) router.replace("/login");
  }, [error, router]);
  // a white-label brand's look, unless the person picked their own theme here
  useEffect(() => {
    const b = (me?.shop as any)?.brand;
    if (b?.active) applyBrand(b);
  }, [me]);
  // the help note opens by itself on a screen this person has not seen before
  useEffect(() => {
    try {
      setHelp(!!current && !!SCREEN_HELP[current] && !localStorage.getItem(`ksm-help-${current}`));
    } catch {
      setHelp(false);
    }
  }, [current]);
  useEffect(() => {
    if (me && current && current !== module) router.replace(`/app/${current}`);
    setDrawer(false);
    setQ("");
  }, [me, current, module, router]);
  useEffect(() => {
    try {
      setRail(localStorage.getItem("ksm-rail") === "1");
      setClosed(JSON.parse(localStorage.getItem("ksm-closed") ?? "[]"));
    } catch {
      /* private window: the menu just starts open */
    }
  }, []);
  const remember = (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* nothing to do without storage */
    }
  };

  if (!me) return <div className="boot"><Loading /></div>;
  const left = me.shop ? Math.ceil((new Date(me.shop.periodEnd).getTime() - Date.now()) / 86_400_000) : 0;
  const forever = left > 3650;
  const trial = me.shop?.subStatus === "TRIAL";
  const locked = me.locked ?? [];
  const logout = () => api("/auth/logout", {}).finally(() => location.assign("/login"));
  const link = (m: string) => {
    const Icon = ICONS[m] ?? Building2;
    return (
      <Link key={m} href={`/app/${m}`} title={MODULE_LABELS[m]} aria-current={m === current ? "page" : undefined}>
        <Icon size={18} strokeWidth={1.9} />
        <span>{MODULE_LABELS[m]}</span>
      </Link>
    );
  };
  const lockedLink = (m: string) => {
    const Icon = ICONS[m] ?? Building2;
    return (
      <Link key={m} href="/app/myplan" className="locked" title={`${MODULE_LABELS[m]}: bade plan mein`}>
        <Icon size={18} strokeWidth={1.9} />
        <span>{MODULE_LABELS[m]}</span>
        <Lock className="lock" />
      </Link>
    );
  };
  const hit = (m: string) => (MODULE_LABELS[m] ?? "").toLowerCase().includes(q.trim().toLowerCase());
  const group = GROUPS.find(([, list]) => list.includes(current ?? ""))?.[0] || "Home";
  const tabs = ["home", "pos", "stock", "bills", "tracking", "jobs", "portal", "shop", "sahome", "sashops", "sasubs"].filter((m) => menu.includes(m)).slice(0, 4);
  const wide = rail && !drawer;

  return (
    <div className={`shell ${wide ? "rail" : ""}`}>
      <aside className={drawer ? "open" : ""}>
        <div className="brand">
          {me.shop?.logo ? <img src={me.shop.logo} alt="" width={36} height={36} /> : <Mark />}
          <div><b>{me.shop?.name ?? "KashiShop"}</b><small>{me.shop?.businessType ?? "Platform admin"}{(me.shop as any)?.brand?.active ? ` · ${(me.shop as any).brand.name}` : ""}</small></div>
          <button type="button" className="icon-btn close" aria-label="Menu band" onClick={() => setDrawer(false)}><X size={18} /></button>
        </div>
        {menu.length > 6 && (
          <label className="side-search">
            <Search size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Menu dhundhein" aria-label="Menu dhundhein" />
          </label>
        )}
        <nav aria-label="Modules">
          {GROUPS.map(([title, list]) => {
            const items = list.filter((m) => menu.includes(m) && hit(m));
            const shut = list.filter((m) => locked.includes(m) && !menu.includes(m) && hit(m));
            if (!items.length && !shut.length) return null;
            // searching, the icon rail and the current page always show their items
            const open = !title || wide || !!q || !closed.includes(title) || list.includes(current ?? "");
            return (
              <div key={title || "top"}>
                {title && (
                  <button
                    type="button" className="nav-head" aria-expanded={open}
                    onClick={() => {
                      const next = closed.includes(title) ? closed.filter((t) => t !== title) : [...closed, title];
                      setClosed(next);
                      remember("ksm-closed", JSON.stringify(next));
                    }}
                  >
                    {title}
                    <ChevronDown size={13} />
                  </button>
                )}
                {open && items.map(link)}
                {open && shut.map(lockedLink)}
              </div>
            );
          })}
        </nav>
        <div className="side-foot">
          {me.shop && menu.includes("myplan") && (
            <Link href="/app/myplan" className="plan-card">
              <b><span>{me.shop.plan} plan</span><span>{trial ? "Trial" : ""}</span></b>
              <small>{forever ? "Hamesha free" : me.shop.subStatus === "EXPIRED" ? "Khatam ho gaya" : me.shop.subStatus === "GRACE" ? "Grace chal raha" : `${Math.max(0, left)} din baki`}</small>
              {!forever && <i><u style={{ width: `${Math.min(100, Math.max(4, (left / (trial ? 14 : me.shop.yearly ? 365 : 30)) * 100))}%` }} /></i>}
            </Link>
          )}
          <div className="user">
            <span className="avatar">{initials(me.user.name)}</span>
            <div><b>{me.user.name}</b><small>{me.user.role.toLowerCase()}</small></div>
            <button type="button" className="logout" onClick={logout} aria-label="Logout" title="Logout"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <div className="main">
        <header className="top">
          <button type="button" className="icon-btn burger" aria-label="Menu" onClick={() => setDrawer(true)}><Menu size={19} /></button>
          <button type="button" className="icon-btn wide-only" aria-label="Menu chhota ya bada karein" aria-pressed={rail} onClick={() => (setRail(!rail), remember("ksm-rail", rail ? "0" : "1"))}><PanelLeft size={18} /></button>
          <div className="title">
            <small>{group}</small>
            <h1>{MODULE_LABELS[current] ?? ""}</h1>
          </div>
          {current && SCREEN_HELP[current] && <button type="button" className="icon-btn" aria-label="Ye screen kis kaam ki hai?" title="Madad" aria-pressed={help} onClick={() => setHelp(!help)}><HelpCircle size={18} /></button>}
          <span className="grow" />
          {menu.includes("pos") && current !== "pos" && <Link href="/app/pos" className="btn primary wide-only"><Plus size={16} /> Naya bill</Link>}
          <ThemeSwitch />
          {me.shop && <Alerts />}
        </header>
        {me.shop && (me.shop.subStatus === "EXPIRED" || me.shop.subStatus === "GRACE" || left <= 5) && (
          <p className="ribbon">
            {me.shop.subStatus === "EXPIRED" ? "Plan khatam: abhi sirf dekh sakte hain." : me.shop.subStatus === "GRACE" ? `Plan ki tareekh nikal gayi. ${Math.max(0, 7 + left)} din mein renew karein, warna dukaan sirf dekhne layak rahegi.` : `Plan ${Math.max(0, left)} din mein khatam hoga.`}{" "}
            {me.modules.includes("myplan") && <Link href="/app/myplan">Renew karein</Link>}
          </p>
        )}
        <main key={current} className="content">
          {current && <ScreenHelp module={current} open={help} setOpen={setHelp} />}
          {current ? <Screen module={current} me={me} reloadMe={reload} /> : <p className="empty">Aapko abhi koi module nahi mila. Malik se permission maangein.</p>}
        </main>
      </div>
      <nav className="bottom" aria-label="Shortcuts">
        {tabs.map(link)}
        <button type="button" onClick={() => setDrawer(true)}><Menu size={18} /><span>Sab</span></button>
      </nav>
    </div>
  );
}
