"use client";

import { Download } from "lucide-react";
import { ReactNode, useEffect, useMemo, useState } from "react";
import { downloadCsv, inr } from "@/lib/api";
import { Btn, Column, SearchBox, Stat, Table, useToast } from "./ui";

export type Total<T> = { label: string; match?: (r: T) => boolean; sum?: (r: T) => number; money?: boolean; tone?: "warn" | "good" };
export type Bulk<T> = { label: string; kind?: "primary" | "soft" | "danger" | "ghost"; confirm?: string; when?: (r: T) => boolean; run: (row: T) => Promise<unknown> };

const read = (row: any, c: Column): unknown => (c.value ? c.value(row) : row[c.key]);
const compare = (a: unknown, b: unknown) => {
  const x = Number(a), y = Number(b);
  if (a !== "" && b !== "" && !Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return String(a ?? "").localeCompare(String(b ?? ""), "en", { numeric: true });
};

/** Every list in the app: totals you can click, search, filters, sorting, multi-select actions, pages and CSV. */
export function DataView<T extends { id?: string }>({ rows, columns, status, totals = [], filters = [], actions, bulk = [], reload, name, empty, search }: {
  rows: T[];
  columns: Column<T>[];
  status?: (r: T) => string;
  totals?: Total<T>[];
  filters?: { label: string; get: (r: T) => string | undefined | null }[];
  actions?: (r: T) => ReactNode;
  bulk?: Bulk<T>[];
  reload?: () => void;
  name: string;
  empty?: string;
  search?: (r: T) => string;
}) {
  const [q, setQ] = useState("");
  const [card, setCard] = useState("all");
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => (setPage(1), setSelected([])), [q, card, picked]);

  const statuses = useMemo(() => (status ? [...new Set(rows.map(status))].filter(Boolean).sort() : []), [rows, status]);
  const cards = [
    { key: "all", label: "Sab", value: rows.length as ReactNode, match: (() => true) as (r: T) => boolean, tone: undefined as Total<T>["tone"] },
    ...statuses.map((s) => ({ key: `s:${s}`, label: s.replace(/_/g, " "), value: rows.filter((r) => status!(r) === s).length as ReactNode, match: (r: T) => status!(r) === s, tone: undefined })),
    ...totals.map((t) => {
      const match = t.match ?? ((r: T) => (t.sum ? t.sum(r) !== 0 : true));
      const hit = rows.filter(match);
      const value = t.sum ? hit.reduce((a, r) => a + t.sum!(r), 0) : hit.length;
      return { key: `t:${t.label}`, label: t.label, value: (t.money ? inr(value) : value) as ReactNode, match, tone: t.tone };
    }),
  ];
  const active = cards.find((c) => c.key === card) ?? cards[0];

  const text = (r: T) => (search ? search(r) : columns.map((c) => read(r, c)).join(" ")).toLowerCase();
  let shown = rows.filter((r) => active.match(r) && (!q || text(r).includes(q.trim().toLowerCase())) && filters.every((f, i) => !picked[i] || f.get(r) === picked[i]));
  if (sort) {
    const col = columns.find((c) => c.key === sort.key)!;
    shown = [...shown].sort((a, b) => compare(read(a, col), read(b, col)) * (sort.dir === "asc" ? 1 : -1));
  }
  const pages = Math.max(1, Math.ceil(shown.length / 25));
  const at = Math.min(page, pages);
  const chosen = shown.filter((r) => selected.includes(r.id!));

  async function apply(b: Bulk<T>) {
    const todo = chosen.filter(b.when ?? (() => true));
    if (!todo.length) return toast("Chune hue records par ye kaam lagu nahi hota", true);
    if (b.confirm && !window.confirm(`${todo.length} record: ${b.confirm}`)) return;
    setBusy(true);
    let done = 0, error = "";
    for (const row of todo) {
      try {
        await b.run(row);
        done++;
      } catch (e: any) {
        error = e.message;
      }
    }
    setBusy(false);
    setSelected([]);
    reload?.();
    toast(error ? `${done} ho gaye, ${todo.length - done} nahi: ${error}` : `${done} ho gaye`, !!error);
  }
  const exportCsv = () => downloadCsv(name, (chosen.length ? chosen : shown).map((r) => Object.fromEntries(columns.map((c) => [c.label, read(r, c) ?? ""]))));
  const selectable = bulk.length > 0;

  return (
    <div className="dataview">
      <div className="stats mini">
        {cards.map((c) => <Stat key={c.key} label={c.label} value={c.value} tone={c.tone} active={c.key === active.key} onClick={() => setCard(c.key === card ? "all" : c.key)} />)}
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} />
        {filters.map((f, i) => (
          <select key={f.label} value={picked[i] ?? ""} onChange={(e) => setPicked({ ...picked, [i]: e.target.value })} aria-label={f.label}>
            <option value="">{f.label}: sab</option>
            {[...new Set(rows.map(f.get))].filter((v): v is string => !!v).sort().map((v) => <option key={v} value={v}>{v.replace(/_/g, " ")}</option>)}
          </select>
        ))}
        <select aria-label="Sort" value={sort ? `${sort.key}:${sort.dir}` : ""} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort(key ? { key, dir: dir as "asc" } : undefined); }}>
          <option value="">Sort: naya pehle</option>
          {columns.filter((c) => !c.nosort).flatMap((c) => [<option key={`${c.key}a`} value={`${c.key}:asc`}>{c.label} ▲</option>, <option key={`${c.key}d`} value={`${c.key}:desc`}>{c.label} ▼</option>])}
        </select>
        <Btn kind="ghost" onClick={exportCsv} disabled={!shown.length}><Download size={15} /> CSV</Btn>
      </div>
      {chosen.length > 0 && (
        <div className="bulkbar">
          <b>{chosen.length} chune</b>
          {bulk.map((b) => <Btn key={b.label} kind={b.kind ?? "soft"} busy={busy} onClick={() => apply(b)}>{b.label}</Btn>)}
          <button type="button" className="link" onClick={() => setSelected(shown.map((r) => r.id!))}>Sab {shown.length} chunein</button>
        </div>
      )}
      <Table
        columns={columns}
        rows={shown.slice((at - 1) * 25, at * 25)}
        selected={selectable ? selected : undefined}
        onSelect={selectable ? setSelected : undefined}
        actions={actions}
        sort={sort}
        onSort={(key) => setSort((s) => ({ key, dir: s?.key === key && s.dir === "asc" ? "desc" : "asc" }))}
        empty={rows.length ? "Is khoj ya filter mein kuch nahi mila. Filter hatakar dekhein." : (empty ?? "Abhi yahan kuch nahi hai. Naya kaam hote hi yahan dikhega.")}
      />
      {pages > 1 && (
        <nav className="pager">
          <Btn kind="ghost" disabled={at <= 1} onClick={() => setPage(at - 1)}>Peeche</Btn>
          <span>Page {at} / {pages} · {shown.length} record</span>
          <Btn kind="ghost" disabled={at >= pages} onClick={() => setPage(at + 1)}>Aage</Btn>
        </nav>
      )}
    </div>
  );
}
