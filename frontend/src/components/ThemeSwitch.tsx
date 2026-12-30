"use client";

import { Palette } from "lucide-react";

/** Switches between the two looks and remembers the choice on this device. */
export default function ThemeSwitch() {
  const flip = () => {
    const root = document.documentElement;
    const next = root.dataset.theme === "emerald" ? "indigo" : "emerald";
    root.dataset.theme = next;
    try {
      localStorage.setItem("ksm-theme", next);
    } catch {
      /* private window: the look resets next visit */
    }
  };
  return (
    <button type="button" className="icon-btn" onClick={flip} aria-label="Theme badlein" title="Theme badlein: Indigo / Emerald">
      <Palette size={18} />
    </button>
  );
}
