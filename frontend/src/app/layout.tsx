import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Didicrew DevOps Control Plane | didinova.com",
  description:
    "Infrastructure management, Docker fleet observability, Cloudflare Tunnel monitoring, and live logs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className="dark">
      <body className="min-h-screen bg-[#090d16] text-slate-200 antialiased">
        {children}
      </body>
    </html>
  );
}
