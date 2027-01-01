"use client";

import Link from "next/link";
import { Bars, Trend } from "@/components/charts";
import { Card, Empty, Loading, Stat, useData } from "@/components/ui";
import { inr } from "@/lib/api";

export default function Dashboard({ modules }: { modules: string[] }) {
  // a total is only a link when this role can open the screen behind it
  const link = (href: string) => (modules.includes(href.slice(5)) ? href : undefined);
  const { data: d, error } = useData<any>("/reports/dashboard");
  if (!d) return <Loading error={error} />;
  const todo = [
    d.approvals && ["/app/approvals", `${d.approvals} approval ki arzi`],
    d.complaints && ["/app/requests", `${d.complaints} shikayat / return ka jawab baaki`],
    d.lowCount && ["/app/stock", `${d.lowCount} item ka stock kam hai`],
    d.expiring && ["/app/expiry", `${d.expiring} batch 30 din mein expire`],
    d.emiOverdue.count && ["/app/emi", `${d.emiOverdue.count} EMI kist late (${inr(d.emiOverdue.amount)})`],
    d.openJobs && ["/app/jobs", `${d.openJobs} repair job chalu`],
    d.openDeliveries && ["/app/delivery", `${d.openDeliveries} delivery baki`],
  ].filter(Boolean) as [string, string][];
  return (
    <>
      <div className="stats">
        <Stat href={link("/app/bills")} label="Aaj ki bikri" value={inr(d.today.sales)} hint={`${d.today.bills} bill`} />
        {d.today.profit !== undefined && <Stat href={link("/app/reports")} label="Aaj ka munafa" value={inr(d.today.profit)} hint="bikri − GST − kharid" tone="good" />}
        <Stat href={link("/app/cash")} label="Aaj paisa mila" value={inr(d.today.received)} hint={`kharcha ${inr(d.today.expense)}`} />
        <Stat href={link("/app/cash")} label="Lena baki" value={inr(d.receivable)} tone="warn" />
        <Stat href={link("/app/suppliers")} label="Dena baki" value={inr(d.payable)} />
        {d.stockValue !== undefined && <Stat href={link("/app/stock")} label="Stock ki keemat" value={inr(d.stockValue)} />}
      </div>
      {d.setup && d.setup.score < 100 && modules.includes("settings") && (
        <Card title={`Setup ${d.setup.score}% poora`}>
          <ul className="todo">
            {d.setup.steps.filter((x: any) => !x.done).map((x: any) => <li key={x.label}><Link href={`/app/${x.module}`}>{x.label} →</Link></li>)}
          </ul>
        </Card>
      )}
      <div className="grid2">
        <Card title="14 din: bikri aur vasooli">
          <Trend data={d.trend} series={[{ key: "sales", label: "Bikri" }, { key: "received", label: "Paisa mila" }]} />
        </Card>
        <Card title="Aaj dhyan dein">
          {todo.length ? (
            <ul className="todo">
              {todo.map(([href, text]) => (
                <li key={href}>
                  <Link href={href}>{text} →</Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Sab theek hai. Koi kaam atka nahi.</Empty>
          )}
          {d.low.slice(0, 6).map((p: any) => (
            <p key={p.id} className="line">
              <span>{p.name}</span>
              <b className="err">
                {p.have} {p.unit}
              </b>
            </p>
          ))}
        </Card>
        <Card title="Category ke hisab se (14 din)">
          <Bars data={d.categories} unit="Category" />
        </Card>
        <Card title="Sabse zyada bika">
          <Bars data={d.top} unit="Item" />
        </Card>
        <Card title="Paisa kis mode se aaya">
          <Bars data={d.methods} unit="Mode" />
        </Card>
      </div>
    </>
  );
}
