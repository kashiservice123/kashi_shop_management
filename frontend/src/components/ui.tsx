"use client";

import { ImageDrop } from "./ImageDrop";

import { Eye, EyeOff, Loader2, Search, X } from "lucide-react";
import Link from "next/link";
import { createContext, FormEvent, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

/* ---------- toast ---------- */
const ToastCtx = createContext<(msg: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; bad?: boolean; id: number } | null>(null);
  const show = useCallback((msg: string, bad?: boolean) => setT({ msg, bad, id: Date.now() }), []);
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = zone.current;
    if (el?.matches(":popover-open")) el.hidePopover();
    if (!t) return;
    el?.showPopover?.();
    const timer = setTimeout(() => setT(null), 4000);
    return () => clearTimeout(timer);
  }, [t]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div aria-live="polite" ref={zone} popover="manual" className="toast-zone">{t && <div key={t.id} className={`toast ${t.bad ? "bad" : ""}`}>{t.msg}</div>}</div>
    </ToastCtx.Provider>
  );
}

/** Runs an action, shows the error or success, and reports whether it worked. */
export function useRun() {
  const toast = useToast();
  return useCallback(
    async (fn: () => Promise<unknown>, done?: string) => {
      try {
        await fn();
        if (done) toast(done);
        return true;
      } catch (e: any) {
        toast(e.message, true);
        return false;
      }
    },
    [toast],
  );
}

export function useData<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((v) => v + 1), []);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setError("");
    api<T>(path).then(
      (d) => live && setData(d),
      (e) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [path, tick]);
  return { data, error, reload };
}

/* ---------- basics ---------- */
export function Btn({ children, kind = "primary", busy, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "ghost" | "danger" | "soft"; busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy} className={`btn ${kind} ${p.className ?? ""}`}>
      {busy && <Loader2 size={16} className="spin" />}
      {children}
    </button>
  );
}

export const Card = ({ title, actions, children, className = "" }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>
    {(title || actions) && (
      <header>
        <h2>{title}</h2>
        <div className="row">{actions}</div>
      </header>
    )}
    {children}
  </section>
);

/** A total. When it can be clicked it is a button or link that shows the records behind the number. */
export function Stat({ label, value, hint, tone, onClick, href, active }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "warn" | "good"; onClick?: () => void; href?: string; active?: boolean }) {
  const inner = (
    <>
      <span>{label}</span>
      <b>{value}</b>
      {hint && <small>{hint}</small>}
    </>
  );
  const cls = `stat ${tone ?? ""} ${active ? "active" : ""}`;
  if (href) return <Link href={href} className={cls}>{inner}</Link>;
  if (onClick) return <button type="button" className={cls} aria-pressed={!!active} onClick={onClick}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export const Tag = ({ children }: { children: string }) => {
  const tone = /PAID|DONE|DELIVERED|ACTIVE|READY|RECEIVED$|WON|CLOSED|PRESENT/.test(children)
    ? "good"
    : /CANCEL|FAIL|EXPIRED|OVERDUE|LOST|ABSENT/.test(children)
      ? "bad"
      : "mid";
  return <span className={`tag ${tone}`}>{children.replace(/_/g, " ")}</span>;
};

export const Loading = ({ error }: { error?: string }) =>
  error ? (
    <p className="empty err">{error}</p>
  ) : (
    <div className="skeleton" aria-label="Load ho raha hai">
      <i />
      <i />
      <i />
    </div>
  );

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

export const SearchBox = ({ value, onChange, placeholder = "Search..." }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <label className="search">
    <Search size={17} />
    <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
  </label>
);

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} onClose={onClose}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Band karein">
          <X size={18} />
        </button>
      </header>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

/* ---------- schema-driven form ---------- */
export type Field = {
  name: string;
  label: string;
  type?: "text" | "number" | "email" | "tel" | "password" | "date" | "datetime-local" | "select" | "textarea" | "check" | "suggest" | "image";
  options?: (string | { value: string; label: string })[];
  from?: string; // load options from an API list
  required?: boolean;
  half?: boolean;
  def?: unknown;
};

export function useOptions(path?: string) {
  const { data } = useData<any>(path ?? null);
  const list: any[] = (Array.isArray(data) ? data : (data?.items ?? [])).filter((x: any) => x.active !== false);
  return list.map((x) => ({ value: x.id as string, label: [x.name, x.phone ?? x.sku].filter(Boolean).join(" · ") }));
}

function Password(p: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <span className="secret">
      <input {...p} type={show ? "text" : "password"} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Chhupayein" : "Dikhayein"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
    </span>
  );
}

function FieldInput({ f, value, set }: { f: Field; value: any; set: (v: any) => void }) {
  const remote = useOptions(f.from);
  const suggest = f.type === "suggest";
  const id = `f-${f.name}`;
  const common = { id, required: f.required, value: value ?? "", onChange: (e: any) => set(e.target.value) };
  let input: ReactNode;
  if (suggest) {
    // free text with the shop's own master list offered as suggestions
    input = (
      <>
        <input {...common} list={`${id}-list`} autoComplete="off" />
        <datalist id={`${id}-list`}>{remote.map((o) => <option key={o.value} value={o.label} />)}</datalist>
      </>
    );
  } else if (f.type === "select" || f.from) {
    const options = f.from ? remote : (f.options ?? []).map((o) => (typeof o === "string" ? { value: o, label: o.replace(/_/g, " ") } : o));
    input = (
      <select {...common}>
        <option value="">Chunein...</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (f.type === "textarea") input = <textarea rows={3} {...common} />;
  else if (f.type === "check") input = <input id={id} type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} />;
  else if (f.type === "password") input = <Password {...common} />;
  else if (f.type === "image") return <div className={`field ${f.half ? "half" : ""}`}><ImageDrop label={`${f.label}${f.required ? " *" : ""}`} value={value} maxSide={900} onChange={set} /></div>;
  else input = <input {...common} type={f.type ?? "text"} step={f.type === "number" ? "any" : undefined} />;
  return (
    <label htmlFor={id} className={`field ${f.half ? "half" : ""} ${f.type === "check" ? "check" : ""}`}>
      <span>
        {f.label}
        {f.required && " *"}
      </span>
      {input}
    </label>
  );
}

const toInput = (f: Field, v: any) => {
  if (v == null) return v;
  if (f.type === "date") return String(v).slice(0, 10);
  if (f.type === "datetime-local") {
    const d = new Date(v);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }
  return v;
};

export function Form({ fields, initial, submit, label = "Save karein" }: { fields: Field[]; initial?: Record<string, any>; submit: (v: Record<string, any>) => Promise<unknown>; label?: string }) {
  const [v, setV] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => [f.name, toInput(f, initial?.[f.name] ?? f.def)])));
  const [busy, setBusy] = useState(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    // empty boxes clear a value when editing and are left out when creating
    const out = Object.fromEntries(
      fields.flatMap((f) => {
        const x = v[f.name];
        if (x === "" || x === undefined || x === null) return initial && initial[f.name] != null && !f.required ? [[f.name, null]] : [];
        return [[f.name, f.type === "number" ? Number(x) : f.type === "datetime-local" ? new Date(x).toISOString() : x]];
      }),
    );
    try {
      await submit(out);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={send} className="form">
      {fields.map((f) => (
        <FieldInput key={f.name} f={f} value={v[f.name]} set={(x) => setV((s) => ({ ...s, [f.name]: x }))} />
      ))}
      <div className="form-actions">
        <Btn type="submit" busy={busy}>
          {label}
        </Btn>
      </div>
    </form>
  );
}

/** Button that opens a form in a dialog and closes it when the action succeeds. */
/** A button that opens a small form; `done` may depend on the result (e.g. "arzi bheji" vs "ho gaya"). */
export function Action({ button, title, fields, initial, submit, done, kind, icon }: { button: ReactNode; title: string; fields: Field[]; initial?: Record<string, any>; submit: (v: any) => Promise<unknown>; done?: string | ((result: any) => string); kind?: "primary" | "ghost" | "danger" | "soft"; icon?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <>
      <Btn kind={kind} onClick={() => setOpen(true)}>
        {icon}
        {button}
      </Btn>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <Form fields={fields} initial={initial} submit={async (v) => {
            try {
              const r = await submit(v);
              toast(typeof done === "function" ? done(r) : (done ?? "Ho gaya"));
              setOpen(false);
            } catch (e: any) {
              toast(e.message, true);
            }
          }} />
        </Modal>
      )}
    </>
  );
}

/* ---------- table that turns into cards on phones ---------- */
export type Column<T = any> = { key: string; label: string; render?: (row: T) => ReactNode; num?: boolean; value?: (row: T) => unknown; nosort?: boolean };

export function Table<T extends { id?: string }>({ columns, rows, selected, onSelect, actions, empty = "Abhi kuch nahi hai", onSort, sort }: {
  columns: Column<T>[];
  rows: T[];
  selected?: string[];
  onSelect?: (ids: string[]) => void;
  actions?: (row: T) => ReactNode;
  empty?: string;
  onSort?: (key: string) => void;
  sort?: { key: string; dir: "asc" | "desc" };
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const ids = rows.map((r) => r.id!).filter(Boolean);
  const all = !!selected && ids.every((i) => selected.includes(i));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {onSelect && (
              <th className="pick">
                <input type="checkbox" aria-label="Sab chunein" checked={all} onChange={() => onSelect(all ? [] : ids)} />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} className={c.num ? "num" : ""}>
                {onSort && !c.nosort ? (
                  <button type="button" className="sort" onClick={() => onSort(c.key)}>
                    {c.label}
                    {sort?.key === c.key ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
            {actions && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} style={{ ["--i" as any]: Math.min(i, 12) }}>
              {onSelect && (
                <td className="pick">
                  <input type="checkbox" aria-label="Chunein" checked={selected!.includes(r.id!)} onChange={(e) => onSelect(e.target.checked ? [...selected!, r.id!] : selected!.filter((x) => x !== r.id))} />
                </td>
              )}
              {columns.map((c) => (
                <td key={c.key} data-label={c.label} className={c.num ? "num" : ""}>
                  {c.render ? c.render(r) : String((r as any)[c.key] ?? "-")}
                </td>
              ))}
              {actions && (
                <td className="acts">
                  <div className="row">{actions(r)}</div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Tabs = ({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) => (
  <div className="tabs" role="tablist">
    {tabs.map(([k, l]) => (
      <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}>
        {l}
      </button>
    ))}
  </div>
);

/** CSV, Excel and PDF of whatever list is on screen; `rows` may load more first. */
export function ExportButtons({ name, title, rows, disabled }: { name: string; title: string; rows: () => Record<string, unknown>[] | Promise<Record<string, unknown>[]>; disabled?: boolean }) {
  const run = useRun();
  const go = (kind: "csv" | "xlsx" | "pdf") => run(async () => {
    const { exportRows } = await import("@/lib/export");
    const list = await rows();
    if (!list.length) throw new Error("Nikalne ke liye koi record nahi");
    exportRows(kind, name, title, list);
  });
  return (
    <span className="row export" role="group" aria-label="Download">
      <Btn kind="ghost" disabled={disabled} onClick={() => go("csv")} title="CSV (Excel / Google Sheets mein khulta hai)">CSV</Btn>
      <Btn kind="ghost" disabled={disabled} onClick={() => go("xlsx")} title="Excel file (.xlsx)">Excel</Btn>
      <Btn kind="ghost" disabled={disabled} onClick={() => go("pdf")} title="PDF (print window se Save as PDF)">PDF</Btn>
    </span>
  );
}
