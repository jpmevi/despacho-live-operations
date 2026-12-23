import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { z } from "zod";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const sha256 = (v: string) => createHash("sha256").update(v).digest("base64url");
/** 192 bits of randomness: links and sessions cannot be guessed. */
export const newToken = () => randomBytes(24).toString("base64url");

const PRIVATE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
export const json = (body: unknown, init: ResponseInit = {}) =>
  Response.json(body, { ...init, headers: { ...PRIVATE, ...init.headers } });

/** Runs a handler and turns every failure into a short, safe answer. */
export async function answer(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, { status: e.status, headers: e.status === 429 ? { "Retry-After": "60" } : {} });
    console.error("request failed:", e instanceof Error ? e.message : "unknown");
    return json({ error: "unavailable" }, { status: 503 });
  }
}

/** Writes are accepted only from our own pages. */
export function requireSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let ok = false;
  try { ok = !!origin && new URL(origin).host === host; } catch { ok = false; }
  const site = req.headers.get("sec-fetch-site");
  if (!ok || (site && site !== "same-origin")) throw new HttpError(403, "origin");
}

export async function readBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  if (!req.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "type");
  const text = await req.text();
  if (text.length > 4_000) throw new HttpError(413, "size");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new HttpError(400, "invalid"); }
  const out = schema.safeParse(raw);
  if (!out.success) throw new HttpError(400, "invalid");
  return out.data;
}

/** Address of the visitor, hashed with the date so it cannot be followed over time. */
export function visitorKey(req: Request): string {
  const ip = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip") ?? "local";
  return sha256(`${new Date().toISOString().slice(0, 10)}|${ip}`).slice(0, 22);
}
