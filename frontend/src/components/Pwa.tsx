"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";

/** Registers the service worker and offers "install app" when the browser allows it. */
export default function Pwa() {
  const [prompt, setPrompt] = useState<any>(null);
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js");
    const onPrompt = (e: Event) => (e.preventDefault(), setPrompt(e));
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  if (!prompt) return null;
  return (
    <button type="button" className="btn primary install" onClick={async () => (await prompt.prompt(), setPrompt(null))}>
      <Download size={16} /> App install karein
    </button>
  );
}
