"use client";

import {
  AlarmClock, ArrowLeftRight, Banknote, BarChart3, Bell, Boxes, Building2, CalendarCheck, CalendarClock, ChefHat, ClipboardCheck, ClipboardList, CreditCard, Factory, FileText,
  Gift, LayoutDashboard, LifeBuoy, LogOut, LucideIcon, Menu, Milk, Package, PhoneCall, Pill, Receipt, Route, ScrollText, Settings, ShieldCheck, ShoppingCart, Store,
  Truck, Undo2, UserCog, Users, Wallet, Warehouse, Wrench, X, AlertTriangle, PiggyBank, Percent, Tags, KeyRound,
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
import { Guide, Messages, Pack, Requests } from "@/views/Extra";
import { Leaves, MyWork, Performance } from "@/views/Team";
import Dashboard from "@/views/Dashboard";
import * as office from "@/views/Office";
import Portal from "@/views/Portal";
import * as service from "@/views/Service";
import * as stock from "@/views/Stock";
import { ResourcePage } from "./ResourcePage";
import { Loading, useData } from "./ui";

const ICONS: Record<string, LucideIcon> = {
  home: LayoutDashboard, pos: ShoppingCart, bills: Receipt, returns: Undo2, emi: CalendarClock, inquiry: PhoneCall, scheme: Gift, kitchen: ChefHat, products: Tags, stock: Boxes,
  warehouses: Warehouse, purchase: ClipboardList, transfer: ArrowLeftRight, count: ClipboardCheck, damage: AlertTriangle, expiry: AlarmClock, production: Factory, rx: Pill, rent: KeyRound,
  empties: Milk, jobs: Wrench, appoint: CalendarCheck, assets: ShieldCheck, delivery: Truck, tracking: Route, customers: Users, suppliers: Package, paisa: Wallet, cash: Banknote, gst: Percent,
  reports: BarChart3, staff: UserCog, attendance: CalendarCheck, salary: PiggyBank, roles: ShieldCheck, issues: LifeBuoy, log: ScrollText, myplan: CreditCard, settings: Settings,
  sahome: LayoutDashboard, sashops: Store, sasubs: Banknote, saplans: CreditCard, salead: PhoneCall, tickets: LifeBuoy, portal: FileText, shop: ShoppingCart, claim: Undo2, requests: Undo2, pack: Package, vehicles: Truck, masters: Tags, guide: LifeBuoy,
  agents: Users, mywork: CalendarCheck, leaves: CalendarClock, performance: BarChart3, messages: Bell, myagent: Wallet,
  sasetup: ClipboardCheck, satypes: Tags, saweb: FileText, sasupport: Users,
};

export type Me = { user: { id: string; name: string; role: string }; modules: string[]; shop: any };

function Screen({ module, me, reloadMe }: { module: string; me: Me; reloadMe: () => void }) {
  const views = resourceViews(me.shop?.businessType ?? "");
  const resource = (key: string) => <ResourcePage key={key} view={views[key]} />;
  switch (module) {
    case "home": return <Dashboard modules={me.modules} />;
    case "pos": return <billing.Pos table={me.modules.includes("kitchen")} />;
    case "bills": return <billing.Bills />;
    case "returns": return <billing.Bills returns />;
    case "emi": return <billing.Emi />;
    case "kitchen": return <billing.Kitchen />;
    case "stock": return <stock.StockList mode="stock" canOrder={me.modules.includes("purchase")} />;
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
    case "cash": return <><office.Cash modules={me.modules} /><office.Dues /></>;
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
    case "satypes": return <admin.AdminTypes />;
    case "saweb": return <admin.AdminSite />;
    case "sasupport": return <admin.AdminSupport />;
    case "claim": return <Portal tab="claim" />;
    case "requests": return <Requests />;
    case "pack": return <Pack />;
    case "agents": return <>{resource("agents")}<AgentBook /></>;
    case "myagent": return <MyAgent />;
    case "mywork": return <MyWork />;
    case "leaves": return <><Leaves />{resource("holidays")}</>;
    case "performance": return <Performance />;
    case "messages": return <Messages />;
    case "guide": return <Guide modules={me.modules} />;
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

export default function Shell({ module }: { module: string }) {
  const router = useRouter();
  const { data: me, error, reload } = useData<Me>("/auth/me");
  const [drawer, setDrawer] = useState(false);
  const menu = me ? menuFor(me.user.role, me.modules) : [];
  const current = menu.includes(module) ? module : menu[0];

  useEffect(() => {
    if (error) router.replace("/login");
  }, [error, router]);
  useEffect(() => {
    if (me && current && current !== module) router.replace(`/app/${current}`);
    setDrawer(false);
  }, [me, current, module, router]);

  if (!me) return <div className="boot"><Loading /></div>;
  const left = me.shop ? Math.ceil((new Date(me.shop.periodEnd).getTime() - Date.now()) / 86_400_000) : 0;
  const logout = () => api("/auth/logout", {}).finally(() => location.assign("/login"));
  const link = (m: string) => {
    const Icon = ICONS[m] ?? Building2;
    return (
      <Link key={m} href={`/app/${m}`} aria-current={m === current ? "page" : undefined}>
        <Icon size={19} />
        <span>{MODULE_LABELS[m]}</span>
      </Link>
    );
  };
  const tabs = ["home", "pos", "stock", "bills", "tracking", "jobs", "portal", "shop", "sahome", "sashops", "sasubs"].filter((m) => menu.includes(m)).slice(0, 4);

  return (
    <div className="shell">
      <aside className={drawer ? "open" : ""}>
        <div className="brand">
          <img src={me.shop?.logo || "/icons/icon-192.png"} alt="" width={38} height={38} />
          <div><b>KashiShop</b><small>{me.shop?.name ?? "Platform admin"}</small></div>
          <button type="button" className="icon-btn close" aria-label="Menu band" onClick={() => setDrawer(false)}><X size={18} /></button>
        </div>
        <nav aria-label="Modules">
          {GROUPS.map(([title, list]) => {
            const items = list.filter((m) => menu.includes(m));
            return items.length ? (
              <div key={title}>
                {title && <h3>{title}</h3>}
                {items.map(link)}
              </div>
            ) : null;
          })}
        </nav>
        <button type="button" className="logout" onClick={logout}><LogOut size={18} /> Logout</button>
      </aside>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <div className="main">
        <header className="top">
          <button type="button" className="icon-btn burger" aria-label="Menu" onClick={() => setDrawer(true)}><Menu size={20} /></button>
          <h1>{MODULE_LABELS[current] ?? ""}</h1>
          <span className="grow" />
          {me.shop && <Alerts />}
          <div className="who"><b>{me.user.name}</b><small>{me.user.role}</small></div>
        </header>
        {me.shop && (me.shop.subStatus === "EXPIRED" || left <= 5) && (
          <p className="ribbon">
            {me.shop.subStatus === "EXPIRED" ? "Plan khatam: abhi sirf dekh sakte hain." : `Plan ${Math.max(0, left)} din mein khatam hoga.`}{" "}
            {me.modules.includes("myplan") && <Link href="/app/myplan">Renew karein</Link>}
          </p>
        )}
        <main key={current} className="content">
          {current ? <Screen module={current} me={me} reloadMe={reload} /> : <p className="empty">Aapko abhi koi module nahi mila. Malik se permission maangein.</p>}
        </main>
      </div>
      <nav className="bottom" aria-label="Shortcuts">
        {tabs.map(link)}
        <button type="button" onClick={() => setDrawer(true)}><Menu size={19} /><span>Sab</span></button>
      </nav>
    </div>
  );
}
