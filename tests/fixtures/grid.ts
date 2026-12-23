import type { Overpass } from "../../scripts/build-map.ts";

/**
 * An abstract test city: a plain numbered lattice in the shape of an Overpass
 * reply. It is not Guatemala City and never ships; the app only uses real streets.
 */
export function gridCity(cols = 24, rows = 34, bbox: [number, number, number, number] = [-90.535, 14.58, -90.488, 14.648]): Overpass {
  const id = (c: number, r: number) => 1 + r * cols + c;
  const pos = (c: number, r: number) => ({
    lon: bbox[0] + 0.0008 + (c * (bbox[2] - bbox[0] - 0.0016)) / (cols - 1) + ((r * 7) % 5) * 0.00006,
    lat: bbox[1] + 0.0008 + (r * (bbox[3] - bbox[1] - 0.0016)) / (rows - 1) + ((c * 3) % 4) * 0.00005,
  });
  const elements: Overpass["elements"] = [];
  let way = 100_000;
  const kind = (i: number) => (i % 11 === 5 ? "primary" : i % 6 === 2 ? "secondary" : i % 3 === 0 ? "tertiary" : "residential");
  const street = (nodes: [number, number][], name: string, i: number) => {
    const oneway = i % 11 === 5 ? "no" : i % 4 === 1 ? "yes" : i % 4 === 3 ? "-1" : "no";
    elements.push({ type: "way", id: way++, nodes: nodes.map(([c, r]) => id(c, r)), geometry: nodes.map(([c, r]) => pos(c, r)), tags: { highway: kind(i), name, oneway } });
  };
  for (let c = 0; c < cols; c++) street(Array.from({ length: rows }, (_, r) => [c, r] as [number, number]), `Avenida ${c + 1}`, c);
  for (let r = 0; r < rows; r++) street(Array.from({ length: cols }, (_, c) => [c, r] as [number, number]), `Calle ${r + 1}`, r);
  [[6, 6], [17, 6], [6, 17], [17, 17], [6, 28], [17, 28]].forEach(([c, r], i) =>
    elements.push({ type: "node", id: 900_000 + i, ...pos(c, r), tags: { place: "suburb", name: `Zona ${i + 1}` } }));
  return { osm3s: { timestamp_osm_base: "2026-01-01T00:00:00Z" }, elements };
}
