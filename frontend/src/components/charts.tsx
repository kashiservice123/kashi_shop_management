"use client";

import { useState } from "react";
import { inr } from "@/lib/api";

type Point = { name: string; amount: number };
const nice = (max: number) => {
  if (max <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / p / (max / p > 5 ? 2 : 1)) * p * (max / p > 5 ? 2 : 1);
};
const short = (n: number) => (n >= 1e7 ? `${+(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(1)}L` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(Math.round(n)));

const TableView = ({ head, rows }: { head: string[]; rows: (string | number)[][] }) => (
  <details className="data">
    <summary>Table dekhein</summary>
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} data-label={head[j]}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
);

/** Two series over time on one axis, with a crosshair tooltip. */
export function Trend({ data, series }: { data: Record<string, any>[]; series: { key: string; label: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = 240, L = 46, B = 26, T = 10;
  const max = nice(Math.max(...data.flatMap((d) => series.map((s) => d[s.key]))));
  const x = (i: number) => L + (i * (W - L - 8)) / Math.max(1, data.length - 1);
  const y = (v: number) => T + (H - B - T) * (1 - Math.max(0, v) / max);
  const label = (d: string) => `${+d.slice(8)}/${+d.slice(5, 7)}`;
  return (
    <div className="chart">
      <div className="legend">
        {series.map((s, i) => (
          <span key={s.key}><i style={{ background: `var(--series-${i + 1})` }} />{s.label}</span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.label).join(" aur ")} onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(data.length - 1, Math.round(((px - L) / (W - L - 8)) * (data.length - 1)))));
        }}>
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line x1={L} x2={W} y1={y(max * g)} y2={y(max * g)} className="grid" />
            <text x={L - 6} y={y(max * g) + 4} textAnchor="end">{short(max * g)}</text>
          </g>
        ))}
        {data.map((d, i) => (i % Math.ceil(data.length / 7) === 0 ? <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{label(d.date)}</text> : null))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="cross" />}
        {series.map((s, n) => (
          <g key={s.key}>
            <polyline className="line" pathLength={1} style={{ stroke: `var(--series-${n + 1})` }} points={data.map((d, i) => `${x(i)},${y(d[s.key])}`).join(" ")} />
            {hover !== null && <circle cx={x(hover)} cy={y(data[hover][s.key])} r={4.5} className="dot" style={{ fill: `var(--series-${n + 1})` }} />}
          </g>
        ))}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{label(data[hover].date)}</b>
          {series.map((s, i) => (
            <span key={s.key}><i style={{ background: `var(--series-${i + 1})` }} />{s.label}: {inr(data[hover][s.key])}</span>
          ))}
        </div>
      )}
      <TableView head={["Din", ...series.map((s) => s.label)]} rows={data.map((d) => [label(d.date), ...series.map((s) => inr(d[s.key]))])} />
    </div>
  );
}

/** Ranked horizontal bars for one measure, value written at the tip. */
export function Bars({ data, money = true, unit = "Naam" }: { data: Point[]; money?: boolean; unit?: string }) {
  if (!data.length) return <p className="empty">Abhi data nahi hai</p>;
  const max = Math.max(...data.map((d) => d.amount), 1);
  const show = (v: number) => (money ? inr(v) : String(v));
  return (
    <div className="chart">
      <ul className="bars">
        {data.map((d, i) => (
          <li key={d.name} title={`${d.name}: ${show(d.amount)}`}>
            <span>{d.name.replace(/_/g, " ")}</span>
            <i><u style={{ width: `${(Math.max(0, d.amount) / max) * 100}%`, animationDelay: `${i * 60}ms` }} /></i>
            <b>{show(d.amount)}</b>
          </li>
        ))}
      </ul>
      <TableView head={[unit, money ? "Rakam" : "Ginti"]} rows={data.map((d) => [d.name, show(d.amount)])} />
    </div>
  );
}
