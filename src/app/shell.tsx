import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { dict, type Lang } from "@/i18n.ts";
import "./globals.css";

const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#e3e8e2" };

export function meta(lang: Lang): Metadata {
  const t = dict[lang];
  const path = lang === "es" ? "/" : "/en";
  return {
    metadataBase: new URL(site), title: t.title, description: t.description, applicationName: "Despacho",
    authors: [{ name: "Juan Pablo Meza" }],
    alternates: { canonical: path, languages: { es: "/", en: "/en", "x-default": "/" } },
    openGraph: { type: "website", url: path, siteName: "Despacho", title: t.title, description: t.description, locale: lang === "es" ? "es_GT" : "en_US", images: [{ url: "/map/share.png", width: 1200, height: 630, alt: t.title }] },
    twitter: { card: "summary_large_image" },
    formatDetection: { telephone: false },
  };
}

/** Reading the request makes every page dynamic, which the nonce of the CSP needs. */
export async function Shell({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  await headers();
  return (
    <html lang={lang}>
      <head><link rel="preload" href="/fonts/overpass.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /></head>
      <body>{children}</body>
    </html>
  );
}
