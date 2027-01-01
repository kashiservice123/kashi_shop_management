"use client";

import { ImagePlus, X } from "lucide-react";
import { useRef, useState } from "react";

/** Shrinks a picture in the browser so only a small file is stored and sent. */
export async function shrink(file: File, maxSide: number, type: "image/png" | "image/jpeg" = "image/jpeg") {
  if (!file.type.startsWith("image/")) throw new Error("Sirf photo (PNG, JPG, WEBP) chunein");
  if (file.size > 15 * 1024 * 1024) throw new Error("Photo 15 MB se chhoti chunein");
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, 0.8);
}

/**
 * Pick a photo by tapping, or drag it onto the box. Shows a preview and a remove button.
 * `onChange` gets a small data URL (or null when removed).
 */
export function ImageDrop({ label, value, onChange, maxSide = 512, png, wide }: { label: string; value?: string | null; onChange: (v: string | null) => unknown; maxSide?: number; png?: boolean; wide?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState("");
  const take = async (file?: File) => {
    if (!file) return;
    setErr("");
    try {
      await onChange(await shrink(file, maxSide, png ? "image/png" : "image/jpeg"));
    } catch (e: any) {
      setErr(e?.message ?? "Ye photo nahi khul payi");
    }
  };
  return (
    <div className={`image-drop ${over ? "over" : ""} ${wide ? "wide" : ""}`}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => (e.preventDefault(), setOver(false), take(e.dataTransfer.files?.[0]))}>
      {value ? <img src={value} alt="" /> : <ImagePlus size={28} aria-hidden="true" />}
      <div>
        <b>{label}</b>
        <small>Photo yahan kheench kar chhodein ya</small>
        <span className="row">
          <button type="button" className="btn ghost" onClick={() => input.current?.click()}>Photo chunein</button>
          {value && <button type="button" className="btn ghost" onClick={() => onChange(null)} aria-label={`${label} hatayein`}><X size={15} /> Hatayein</button>}
        </span>
        {err && <small className="err">{err}</small>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" capture={wide ? undefined : "environment"} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void take(f); }} />
    </div>
  );
}
