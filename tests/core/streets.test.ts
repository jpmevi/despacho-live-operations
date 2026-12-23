import { describe, expect, it } from "vitest";
import { busiestStreet, streetAt, stretch } from "@/client/streets.ts";
import { Engine } from "@/core/engine.ts";
import { loadGraph } from "@/core/graph.ts";
import { ENTRY_TIME } from "@/core/time.ts";
import { buildMap, SERVICE_AREA } from "../../scripts/build-map.ts";
import { gridCity } from "../fixtures/grid.ts";

const g = loadGraph(buildMap(gridCity(), SERVICE_AREA).graph);

describe("choosing a street to close", () => {
  it("suggests one that really changes something and leaves the city untouched", () => {
    for (const seed of [1, 4, 9]) {
      const e = new Engine(g, seed);
      e.seek(ENTRY_TIME);
      const before = structuredClone(e.state);
      const street = busiestStreet(e, [])!;
      expect(e.state).toEqual(before);
      e.setEvents([{ type: "close", segments: street.segments, name: street.name, seq: 1, at: ENTRY_TIME, wall: 0 }]);
      e.seek(ENTRY_TIME);
      const entry = e.state.log.at(-1)!;
      expect(entry.kind === "impact" && entry.rerouted.length).toBeGreaterThan(0);
    }
  });

  it("keeps a closure on a single named street", () => {
    const s = stretch(g, 100);
    expect(new Set(s.map((x) => g.segName[x])).size).toBe(1);
    expect(s.length).toBeGreaterThan(1);
  });

  it("finds the street under the pointer, and nothing far from every street", () => {
    const e = new Engine(g, 1);
    const hit = streetAt(e, g.lon[300] / 1e6, g.lat[300] / 1e6)!;
    expect(hit.segments.some((s) => g.segA[s] === 300 || g.segB[s] === 300)).toBe(true);
    expect(streetAt(e, -90.9, 14.9)).toBeNull();
  });
});
