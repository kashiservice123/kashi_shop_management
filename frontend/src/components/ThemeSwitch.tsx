"use client";

import { Palette } from "lucide-react";
import { THEME_LABEL, THEMES } from "@/lib/brand";

/** Steps through the looks and remembers the choice on this device. */
export default function ThemeSwitch() {
  const flip = () => {
    const root = document.documentElement;
    const at = THEMES.indexOf((root.dataset.theme ?? "indigo") as any);
    const next = THEMES[(at + 1) % THEMES.length];
    root.dataset.theme = next;
    try {
      localStorage.setItem("ksm-theme", next);
    } catch {
      /* private window: the look resets next visit */
    }
  };
  return (
    <button type="button" className="icon-btn" onClick={flip} aria-label="Theme badlein" title={`Theme badlein: ${THEMES.map((t) => THEME_LABEL[t]).join(" / ")}`}>
      <Palette size={18} />
    </button>
  );
}
