import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import { GROUND, INK, PAPER } from "./theme.ts";

const is = (k: string): ExpressionSpecification => ["==", ["get", "k"], k];
/** Street widths in pixels by class at zoom 12, 15 and 18. */
const WIDTH: [number, number, number][] = [[2.6, 9, 34], [2.2, 8, 30], [1.6, 6.5, 26], [1, 5, 22], [0.35, 3.4, 18]];
const width = (extra: number): ExpressionSpecification => {
  const at = (i: number): ExpressionSpecification => ["match", ["get", "c"], 0, WIDTH[0][i] + extra, 1, WIDTH[1][i] + extra, 2, WIDTH[2][i] + extra, 3, WIDTH[3][i] + extra, WIDTH[4][i] + extra];
  return ["interpolate", ["exponential", 1.5], ["zoom"], 12, at(0), 15, at(1), 18, at(2)];
};

/**
 * A printed transit plan: pale ground, white streets, flat parks and ravines.
 * Everything comes from one file, so the map asks no other server for anything.
 */
export function mapStyle(): StyleSpecification {
  const font = ["Overpass"];
  return {
    version: 8,
    sources: {
      city: {
        type: "geojson", data: `/map/base.json?v=${process.env.MAP_VERSION}`, maxzoom: 15, tolerance: 0.3,
        attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>',
      },
    },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": GROUND } },
      { id: "airport", type: "fill", source: "city", filter: is("airport"), paint: { "fill-color": "#dadfdb" } },
      { id: "park", type: "fill", source: "city", filter: is("park"), paint: { "fill-color": "#cfddc6" } },
      { id: "wood", type: "fill", source: "city", filter: is("wood"), paint: { "fill-color": "#c3d3bd" } },
      { id: "water", type: "fill", source: "city", filter: is("water"), paint: { "fill-color": "#b4ccd6" } },
      { id: "river", type: "line", source: "city", filter: is("river"), paint: { "line-color": "#b4ccd6", "line-width": 1.5 } },
      { id: "runway", type: "line", source: "city", filter: is("runway"), paint: { "line-color": "#c6cdc8", "line-width": ["interpolate", ["exponential", 2], ["zoom"], 12, 6, 16, 60] } },
      { id: "road-edge", type: "line", source: "city", filter: ["all", is("road"), ["<", ["get", "c"], 4]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#b9c2ba", "line-width": width(1.6) } },
      { id: "street-edge", type: "line", source: "city", minzoom: 14, filter: ["all", is("road"), ["==", ["get", "c"], 4]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#cbd2cb", "line-width": width(1.2) } },
      { id: "street", type: "line", source: "city", filter: ["all", is("road"), ["==", ["get", "c"], 4]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PAPER, "line-width": width(0.5) } },
      { id: "road", type: "line", source: "city", filter: ["all", is("road"), ["<", ["get", "c"], 4]], layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["-", ["get", "c"]] }, paint: { "line-color": PAPER, "line-width": width(0) } },
      {
        id: "road-name", type: "symbol", source: "city", minzoom: 13, filter: ["all", is("road"), ["has", "name"], ["<", ["get", "c"], 3]],
        layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": font, "text-size": ["interpolate", ["linear"], ["zoom"], 13, 10.5, 17, 14], "symbol-spacing": 420, "text-max-angle": 28 },
        paint: { "text-color": "#56615b", "text-halo-color": PAPER, "text-halo-width": 1.6 },
      },
      {
        id: "street-name", type: "symbol", source: "city", minzoom: 15, filter: ["all", is("road"), ["has", "name"], [">=", ["get", "c"], 3]],
        layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": font, "text-size": 11.5, "symbol-spacing": 320, "text-max-angle": 28 },
        paint: { "text-color": "#6a756f", "text-halo-color": PAPER, "text-halo-width": 1.5 },
      },
      {
        id: "zone", type: "symbol", source: "city", maxzoom: 15.5, filter: is("zone"),
        layout: { "text-field": ["get", "name"], "text-font": font, "text-size": ["interpolate", ["linear"], ["zoom"], 12, 12, 15, 19], "text-padding": 12 },
        paint: { "text-color": INK, "text-opacity": 0.62, "text-halo-color": GROUND, "text-halo-width": 2 },
      },
    ],
  };
}
