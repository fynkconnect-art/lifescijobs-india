import type { Metadata } from "next";
import { PharmaNewsPopup } from "@/components/pharma-news-popup";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PharmaPatrika | India’s Daily Life-Science Jobs", template: "%s | PharmaPatrika" },
  description: "India’s daily edition of verified pharma, biotech, clinical research and healthcare jobs.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><SiteHeader /><main>{children}</main><SiteFooter /><PharmaNewsPopup /></body></html>;
}
