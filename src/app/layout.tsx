import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegistration } from "../components/ServiceWorkerRegistration";

// One family for English and Arabic (F1). next/font serves it from this site, so the service
// worker caches it with the rest of the app and it still works offline.
const appFont = Cairo({ subsets: ["latin", "arabic"], display: "swap", variable: "--font-app" });

export const metadata: Metadata = {
  title: "Ordering & Till Platform",
  description: "Ordering and till platform",
  manifest: "/manifest.json",
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#b45309",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={appFont.variable}>
      <body className="antialiased">
        <ServiceWorkerRegistration />
        {children}
      </body>
    </html>
  );
}
