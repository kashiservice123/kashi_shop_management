import type { Metadata, Viewport } from "next";
import { Mukta } from "next/font/google";
import Pwa from "@/components/Pwa";
import { ToastProvider } from "@/components/ui";
import "./globals.css";

const mukta = Mukta({ subsets: ["latin", "devanagari"], weight: ["400", "600", "700", "800"], display: "swap", variable: "--font" });

export const metadata: Metadata = {
  title: "KashiShopManagement",
  description: "Dukaan, godown, agency, billing aur delivery ek jagah se.",
  applicationName: "KashiShop",
  appleWebApp: { capable: true, title: "KashiShop", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-180.png" },
};
export const viewport: Viewport = { themeColor: "#0f565b", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="hi-Latn" className={mukta.variable}>
      <body>
        <ToastProvider>
          {children}
          <Pwa />
        </ToastProvider>
      </body>
    </html>
  );
}
