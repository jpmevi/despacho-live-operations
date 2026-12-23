import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadGraph, type Graph, type GraphFile } from "@/core/graph.ts";

let graph: Promise<Graph> | undefined;

export function getGraph(): Promise<Graph> {
  graph ??= readFile(join(process.cwd(), "public/map/graph.json"), "utf8").then((t) => loadGraph(JSON.parse(t) as GraphFile));
  return graph;
}
