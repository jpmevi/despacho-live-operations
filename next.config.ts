import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";

/** Panel, phone and server must agree on the streets, so the map files carry their own version. */
const hash = createHash("sha256");
for (const f of ["public/map/graph.json", "public/map/base.json"]) if (existsSync(f)) hash.update(readFileSync(f));
const mapVersion = hash.digest("hex").slice(0, 10);
const { version: maplibre } = JSON.parse(readFileSync("node_modules/maplibre-gl/package.json", "utf8")) as { version: string };

const security = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];
const forever = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

const config: NextConfig = {
  poweredByHeader: false,
  env: { MAP_VERSION: mapVersion, MAPLIBRE_VERSION: maplibre },
  reactStrictMode: true,
  experimental: { globalNotFound: true },
  serverExternalPackages: ["@electric-sql/pglite"],
  outputFileTracingIncludes: { "/api/**": ["./public/map/graph.json"] },
  outputFileTracingExcludes: { "/*": ["./node_modules/@electric-sql/**"] },
  headers: async () => [
    { source: "/:path*", headers: security },
    { source: "/fonts/:path*", headers: forever },
    { source: "/map/:path*", headers: forever },
  ],
};

export default config;
