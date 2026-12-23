/** MapLibre loads its worker from a URL. Serving our own copy keeps the CSP strict. */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("node_modules/maplibre-gl/package.json", "utf8")) as { version: string };
mkdirSync("public/map", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", `public/map/worker-${version}.mjs`);
