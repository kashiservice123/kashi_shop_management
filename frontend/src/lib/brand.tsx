"use client";

import { useEffect, useState } from "react";
import { api } from "./api";

export type Brand = {
  kind: "PLATFORM" | "BRAND" | "SHOP";
  name: string;
  logo: string | null;
  banner: string | null;
  color: string | null;
  theme: string;
  tagline: string | null;
  supportPhone: string | null;
  supportEmail: string | null;
  footer: string | null;
};

export const THEMES = ["indigo", "emerald", "rose", "amber", "slate"] as const;
export const THEME_LABEL: Record<string, string> = { indigo: "Indigo", emerald: "Emerald", rose: "Rose", amber: "Amber", slate: "Slate" };

let cached: Promise<Brand | null> | null = null;

/** Applies a brand's look, unless the person picked their own theme on this device. */
export function applyBrand(b: { theme?: string | null; name?: string } | null | undefined) {
  if (!b) return;
  try {
    if (!localStorage.getItem("ksm-theme") && b.theme && THEMES.includes(b.theme as any)) document.documentElement.dataset.theme = b.theme;
  } catch {
    /* private window */
  }
}

/** The name, logo and theme for the web address in use: the platform's, a reseller brand's or a shop's own. */
export function useBrand() {
  const [brand, setBrand] = useState<Brand | null>(null);
  useEffect(() => {
    cached ??= api<Brand>(`/public/brand?host=${encodeURIComponent(location.hostname)}`).catch(() => null);
    let live = true;
    cached.then((b) => {
      if (!live || !b) return;
      setBrand(b);
      applyBrand(b);
      if (b.kind !== "PLATFORM" || b.name !== "KashiShop") document.title = b.name;
    });
    return () => {
      live = false;
    };
  }, []);
  return brand;
}
