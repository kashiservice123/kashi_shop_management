import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "KashiShopManagement",
    short_name: "KashiShop",
    description: "Dukaan, godown aur billing",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f6f8f9",
    theme_color: "#111233",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Bill banao", url: "/app/pos" }],
  };
}
