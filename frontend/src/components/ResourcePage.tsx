"use client";

import { Download, Pencil, Plus, RotateCcw, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";
import { api, downloadCsv, inr, parseCsv } from "@/lib/api";
import { Btn, Card, Column, ExportButtons, Field, Form, Loading, Modal, SearchBox, Stat, Table, useData, useRun, useToast } from "./ui";

export type ResourceView = {
  resource: string;
  title: string;
  one: string;
  columns: Column[];
  fields: Field[];
  sums?: Record<string, { label: string; money?: boolean }>;
  soft?: boolean;
  readonly?: boolean;
  rowActions?: (row: any, reload: () => void) => ReactNode;
  /** between the form / CSV shape and the API shape */
  pack?: (values: Record<string, any>) => Record<string, any>;
  unpack?: (row: any) => any;
};

type Summary = { total: number; deleted: number; groups: Record<string, { value: string; count: number }[]>; sums: Record<string, number>; bulk: string[] };

/** Record types served by the generic API: full CRUD with totals, filters, sorting and bulk changes. */
export function ResourcePage({ view }: { view: ResourceView }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [bin, setBin] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<any>(null);
  const [bulkEdit, setBulkEdit] = useState(false);
  const run = useRun();
  const toast = useToast();

  useEffect(() => {
    const t = setTimeout(() => (setTerm(q), setPage(1)), 250);
    return () => clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ page: String(page), limit: "25", ...filters });
  if (term) params.set("q", term);
  if (bin) params.set("deleted", "true");
  if (sort) params.set("sort", sort.key), params.set("dir", sort.dir);
  const base = `/r/${view.resource}`;
  const { data, error, reload } = useData<{ items: any[]; total: number; limit: number }>(`${base}?${params}`);
  const { data: summary, reload: recount } = useData<Summary>(`${base}/summary`);
  useEffect(() => setSelected([]), [term, page, filters, bin]);

  const refresh = () => (reload(), recount());
  const after = async (fn: () => Promise<unknown>, msg: string) => {
    if (await run(fn, msg)) setSelected([]), setEditing(null), setBulkEdit(false), refresh();
  };
  const remove = (ids: string[]) => {
    if (confirm(`${ids.length} record hatayein?${view.soft === false ? "" : " Baad mein 'Hataye gaye' se wapas la sakte hain."}`)) void after(() => api(`${base}/bulk-delete`, { ids }), "Hata diya");
  };
  const setFilter = (key: string, value: string) => (setFilters((f) => { const next = { ...f }; value ? (next[key] = value) : delete next[key]; return next; }), setPage(1), setBin(false));
  const reset = () => (setFilters({}), setBin(false), setSort(undefined), setQ(""), setPage(1));

  async function importFile(file?: File) {
    if (!file) return;
    const rows = parseCsv(await file.text()).map((r: any) => view.pack?.(r) ?? r);
    if (!rows.length) return toast("CSV khali hai", true);
    await run(async () => {
      const r = await api(`${base}/import`, { rows: rows.slice(0, 500) });
      toast(`${r.created} jude${r.failed ? `, ${r.failed} fail. ${r.errors[0]}` : ""}`, !!r.failed);
      refresh();
    });
  }
  /** The records on screen (or the ones ticked), up to 1000, with readable column names. */
  async function exportRowsNow() {
    let rows = data!.items.filter((r) => selected.includes(r.id));
    if (!rows.length) {
      const p = new URLSearchParams(params);
      p.set("page", "1"), p.set("limit", "1000");
      rows = (await api(`${base}?${p}`)).items;
    }
    const cols = view.columns;
    return rows.map((r: any) => Object.fromEntries(cols.map((c) => [c.label, c.value ? c.value(r) : typeof r[c.key] === "object" ? "" : (r[c.key] ?? "")])));
  }
  async function exportAll() {
    await run(async () => {
      let rows = data!.items.filter((r) => selected.includes(r.id));
      if (!rows.length) {
        const p = new URLSearchParams(params);
        p.set("page", "1"), p.set("limit", "1000");
        rows = (await api(`${base}?${p}`)).items;
      }
      downloadCsv(view.resource, rows.map(({ tenantId, stocks, deletedAt, ...r }: any) => view.unpack?.(r) ?? r));
    });
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const bulkFields = view.fields.filter((f) => summary?.bulk.includes(f.name)).map((f): Field => (f.type === "check" ? { ...f, type: "select", options: [{ value: "true", label: "Haan" }, { value: "false", label: "Nahi" }], required: false, def: undefined } : { ...f, required: false, def: undefined }));
  const clean = !bin && !Object.keys(filters).length;

  const labelOf = (field: string) => view.fields.find((f) => f.name === field)?.label ?? field;

  return (
    <Card
      title={view.title}
      actions={
        <>
          <ExportButtons name={view.resource} title={view.title} rows={exportRowsNow} disabled={!data?.items.length} />
          {!view.readonly && (
          <>
            <label className="btn ghost" title={`CSV columns: ${view.fields.map((f) => f.name).join(", ")}`}>
              <Upload size={15} /> Import
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => (importFile(e.target.files?.[0]), (e.target.value = ""))} />
            </label>
            <Btn kind="ghost" onClick={exportAll} disabled={!data} title="Saare field, wapas Import karne layak">
              <Download size={15} /> Backup CSV
            </Btn>
            <Btn onClick={() => setEditing({})}>
              <Plus size={16} /> {view.one} jodein
            </Btn>
          </>
          )}
        </>
      }
    >
      {summary && (
        <div className="stats mini">
          <Stat label="Sab" value={summary.total} active={clean} onClick={reset} />
          {Object.entries(summary.groups).flatMap(([field, values]) =>
            values.map((g) => (
              <Stat key={field + g.value} label={`${labelOf(field)}: ${g.value.replace(/_/g, " ")}`} value={g.count} active={filters[field] === g.value} onClick={() => setFilter(field, filters[field] === g.value ? "" : g.value)} />
            )),
          )}
          {Object.entries(summary.sums).map(([field, total]) => {
            const meta = view.sums?.[field];
            return meta ? (
              <Stat key={field} label={meta.label} value={meta.money ? inr(total) : total} tone="good" active={sort?.key === field} onClick={() => (setFilters({}), setBin(false), setSort({ key: field, dir: "desc" }), setPage(1))} />
            ) : null;
          })}
          {view.soft !== false && !view.readonly && <Stat label="Hataye gaye" value={summary.deleted} tone="warn" active={bin} onClick={() => (setBin(!bin), setFilters({}), setPage(1))} />}
        </div>
      )}
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder={`${view.title} mein khojein`} />
        {summary && Object.entries(summary.groups).filter(([, v]) => v.length).map(([field, values]) => (
          <select key={field} value={filters[field] ?? ""} onChange={(e) => setFilter(field, e.target.value)} aria-label={labelOf(field)}>
            <option value="">{labelOf(field)}: sab</option>
            {values.map((v) => <option key={v.value} value={v.value}>{v.value.replace(/_/g, " ")}</option>)}
          </select>
        ))}
        <select aria-label="Sort" value={sort ? `${sort.key}:${sort.dir}` : ""} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort(key ? { key, dir: dir as "asc" } : undefined); setPage(1); }}>
          <option value="">Sort: default</option>
          {view.columns.filter((c) => !c.nosort).flatMap((c) => [<option key={`${c.key}a`} value={`${c.key}:asc`}>{c.label} ▲</option>, <option key={`${c.key}d`} value={`${c.key}:desc`}>{c.label} ▼</option>])}
        </select>
      </div>
      {selected.length > 0 && (
        <div className="bulkbar">
          <b>{selected.length} chune</b>
          {bin ? (
            <Btn kind="soft" onClick={() => after(() => api(`${base}/restore`, { ids: selected }), "Wapas aa gaye")}>
              <RotateCcw size={15} /> Wapas laayein
            </Btn>
          ) : (
            <>
              {bulkFields.length > 0 && <Btn kind="soft" onClick={() => setBulkEdit(true)}><SlidersHorizontal size={15} /> Status / detail badlein</Btn>}
              <Btn kind="danger" onClick={() => remove(selected)}>
                <Trash2 size={15} /> Hatayein
              </Btn>
            </>
          )}
        </div>
      )}
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Table
            columns={view.columns}
            rows={data.items}
            selected={view.readonly ? undefined : selected}
            onSelect={view.readonly ? undefined : setSelected}
            sort={sort}
            onSort={(key) => (setSort((s) => ({ key, dir: s?.key === key && s.dir === "asc" ? "desc" : "asc" })), setPage(1))}
            empty={term || !clean ? "Is khoj ya filter mein kuch nahi mila. Filter hatakar dekhein." : `Abhi koi ${view.one.toLowerCase()} nahi hai. Upar \u201c${view.one} jodein\u201d dabakar pehla jodein.`}
            actions={
              view.readonly || bin
                ? undefined
                : (row) => (
                    <>
                      {view.rowActions?.(row, refresh)}
                      <button type="button" className="icon-btn" aria-label="Badlein" onClick={() => setEditing(row)}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" className="icon-btn danger" aria-label="Hatayein" onClick={() => remove([row.id])}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  )
            }
          />
          <nav className="pager">
            <Btn kind="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Peeche</Btn>
            <span>Page {page} / {pages} · {data.total} record</span>
            <Btn kind="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Aage</Btn>
          </nav>
        </>
      )}
      {editing && (
        <Modal title={editing.id ? `${view.one} badlein` : `Naya ${view.one}`} onClose={() => setEditing(null)}>
          <Form
            fields={view.fields}
            initial={editing.id ? (view.unpack?.(editing) ?? editing) : undefined}
            submit={(v) => after(() => api(editing.id ? `${base}/${editing.id}` : base, view.pack?.(v) ?? v, editing.id ? "PATCH" : "POST"), "Save ho gaya")}
          />
        </Modal>
      )}
      {bulkEdit && (
        <Modal title={`${selected.length} record ek saath badlein`} onClose={() => setBulkEdit(false)}>
          <p className="hint">Sirf wahi bharein jo badalna hai.</p>
          <Form
            fields={bulkFields}
            submit={(v) => (Object.keys(v).length ? after(() => api(`${base}/bulk-update`, { ids: selected, data: v }), "Sab badal gaya") : Promise.resolve(toast("Kuch badalne ko bharein", true)))}
          />
        </Modal>
      )}
    </Card>
  );
}
