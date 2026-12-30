import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import Pwa from "@/components/Pwa";
import { ToastProvider } from "@/components/ui";
import "./globals.css";
import "./site.css";

const body = Inter({ subsets: ["latin"], display: "swap", variable: "--font" });
const display = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["600", "700", "800"], display: "swap", variable: "--display" });

export const metadata: Metadata = {
  title: "KashiShopManagement",
  description: "Dukaan, godown, agency, billing aur delivery ek jagah se.",
  applicationName: "KashiShop",
  appleWebApp: { capable: true, title: "KashiShop", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-180.png" },
};
export const viewport: Viewport = { themeColor: "#111233", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="hi-Latn" className={`${body.variable} ${display.variable}`} suppressHydrationWarning>
      <body>
        {/* before the first paint, so a saved theme does not flash */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('ksm-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}" }} />
        <ToastProvider>
          {children}
          <Pwa />
        </ToastProvider>
      </body>
    </html>
  );
}
