import readSheets from "read-excel-file/node";
import { describe, expect, it } from "vitest";
import { buildPdf, buildXlsx, safeText } from "@/client/export.ts";
import type { Snapshot } from "@/client/city.ts";
import { figures } from "@/client/derive.ts";
import { Engine } from "@/core/engine.ts";
import { loadGraph } from "@/core/graph.ts";
import { ENTRY_TIME } from "@/core/time.ts";
import { dict } from "@/i18n.ts";
import { buildMap, SERVICE_AREA } from "../../scripts/build-map.ts";
import { gridCity } from "../fixtures/grid.ts";

const g = loadGraph(buildMap(gridCity(), SERVICE_AREA).graph);
const e = new Engine(g, 4);
e.seek(ENTRY_TIME);
const merchants = g.merchants.map((m, i) => ({ name: i % 5 ? m.name : `=HYPERLINK("http://evil.test","${m.name}")`, kind: m.kind, lon: 0, lat: 0 }));
const snapshot = {
  seed: 4, orders: e.state.orders, couriers: e.state.couriers.map((c) => ({ ...c, path: null, lon: 0, lat: 0, places: [] })),
  info: { zones: g.zones, merchants, extract: "" }, filter: { zone: null, slot: null, late: null },
} as unknown as Snapshot;

describe("day report", () => {
  it("neutralises anything Excel would run as a formula", () => {
    for (const v of ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", " =1"]) expect(safeText(v)).toBe(`'${v}`);
    expect(safeText("Café = bueno")).toBe("Café = bueno");
  });

  it("writes real numbers and dates that add up to the panel", async () => {
    const file = Buffer.from(await (await buildXlsx(snapshot, ENTRY_TIME, dict.es)).arrayBuffer());
    const [day, orders] = (await readSheets(file)) as unknown as { data: unknown[][] }[];
    const rows = orders.data.slice(1);
    const f = figures(e.state.orders);
    expect(rows).toHaveLength(e.state.orders.length);
    expect(day.data[3][1]).toBe(f.delivered);
    expect(rows.every((r) => r[6] instanceof Date && r[7] instanceof Date && typeof r[12] === "number")).toBe(true);
    const sales = rows.filter((r) => r[8] !== null).reduce((sum, r) => sum + (r[12] as number), 0);
    expect(sales).toBeCloseTo(f.sales / 100, 2);
    expect(rows.some((r) => String(r[2]).startsWith("'=HYPERLINK"))).toBe(true);
    expect(rows.some((r) => String(r[2]).startsWith("="))).toBe(false);
  });

  it("builds a PDF in both languages", async () => {
    for (const lang of ["es", "en"] as const) {
      const bytes = new Uint8Array(await (await buildPdf(snapshot, ENTRY_TIME, dict[lang], lang)).arrayBuffer());
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    }
  });
});
