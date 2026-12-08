import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ordering & Till Platform",
  description: "Ordering and till platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
