import type { Dict, Lang } from "@/i18n.ts";
import { hhmm, money } from "@/i18n.ts";
import type { Order } from "@/core/engine.ts";
import { MINUTE } from "@/core/time.ts";
import { clientName, courierName, orderCode, unit } from "@/core/people.ts";
import type { Snapshot } from "./city.ts";
import { byZone, figures, matches, orderState } from "./derive.ts";

/** Text that starts like a formula is stored with a leading apostrophe, so Excel never runs it. */
export const safeText = (v: string) => (/^[\s]*[=+\-@\t\r]/.test(v) ? `'${v}` : v);

/** Times of the simulated day as real Excel dates. Cells hold wall-clock time without a zone. */
const stamp = (t: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) + Math.round(t / 1000) * 1000);
};

export function reportRows(s: Pick<Snapshot, "orders" | "couriers" | "info" | "seed" | "filter">, t: Dict) {
  return s.orders.filter((o): o is Order => !!o && matches(o, s.filter)).map((o) => ({
    code: orderCode(o.id), client: clientName(s.seed, o.id), shop: s.info!.merchants[o.merchant].name, zone: s.info!.zones[o.zone],
    courier: o.courier >= 0 ? `${unit(o.courier)} ${courierName(s.seed, o.courier)}` : "", status: t.status[orderState(o, s)],
    created: o.createdAt, promised: o.promisedAt, done: o.status === "delivered" ? o.deliveredAt : null,
    minutes: o.status === "delivered" ? Math.round((o.deliveredAt - o.createdAt) / 6_000) / 10 : null,
    late: o.status === "delivered" ? Math.max(0, Math.round((o.deliveredAt - o.promisedAt) / 6_000) / 10) : null,
    items: o.items, total: o.total / 100,
  }));
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function buildXlsx(s: Snapshot, now: number, t: Dict): Promise<Blob> {
  const { default: write } = await import("write-excel-file/universal-single-thread");
  const f = figures(s.orders.filter((o) => matches(o, s.filter)));
  const head = (value: string) => ({ value, fontWeight: "bold" as const, backgroundColor: "#0B5D3B", textColor: "#FFFFFF" });
  const text = (value: string) => ({ value: safeText(value), type: String });
  const time = (v: number | null) => (v === null ? null : { value: stamp(v), type: Date, format: "yyyy-mm-dd hh:mm" });
  const number = (v: number | null, format?: string) => (v === null ? null : { value: v, type: Number, ...(format && { format }) });
  const orders = [
    [t.order, t.report.client, t.report.shop, t.report.zone, t.courier, t.report.status, t.report.created, t.promised, t.arrived, t.report.minutes, t.report.late, t.report.items, "Total (GTQ)"].map(head),
    ...reportRows(s, t).map((r) => [text(r.code), text(r.client), text(r.shop), text(r.zone), text(r.courier), text(r.status), time(r.created), time(r.promised), time(r.done), number(r.minutes, "0.0"), number(r.late, "0.0"), number(r.items), number(r.total, "#,##0.00")]),
  ];
  const zones = byZone(s.orders.filter((o) => matches(o, s.filter)), s.info!.zones);
  const summary = [
    [head("Despacho"), head("")],
    [text(t.simulated), null],
    [text(t.day.export), time(now)],
    [text(t.report.delivered), number(f.delivered)],
    [text(t.report.onTime), number(f.onTime)],
    [text(t.lateDone), number(f.late)],
    [text(t.report.rate), number(f.delivered ? f.onTime / f.delivered : 0, "0.0%")],
    [text(`${t.average} (${t.min})`), number(Math.round(f.averageMs / 6_000) / 10, "0.0")],
    [text(`${t.sales} (GTQ)`), number(f.sales / 100, "#,##0.00")],
    [head(t.day.byZone), head("")],
    ...zones.map((z) => [text(s.info!.zones[z.zone]), number(z.n)]),
  ];
  return write([
    { data: summary, sheet: t.tabs.day, columns: [{ width: 44 }, { width: 20 }] },
    { data: orders, sheet: t.tabs.orders, columns: [9, 14, 24, 14, 20, 20, 17, 17, 17, 8, 16, 11, 13].map((width) => ({ width })), stickyRowsCount: 1 },
  ] as never).toBlob();
}

export async function buildPdf(s: Snapshot, now: number, t: Dict, lang: Lang): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(`Despacho, ${t.day.export}`);
  doc.setLanguage(lang);
  const [font, bold] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
  const ink = rgb(0.086, 0.125, 0.165);
  const grey = rgb(0.35, 0.4, 0.37);
  const red = rgb(0.77, 0.16, 0.11);
  const W = 595;
  const H = 842;
  const M = 42;
  let page = doc.addPage([W, H]);
  // The built-in PDF fonts only know Western European letters.
  const clean = (v: string) => v.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
  const put = (v: string, x: number, y: number, size = 9, f = font, color = ink) => page.drawText(clean(v), { x, y, size, font: f, color });
  page.drawRectangle({ x: 0, y: H - 84, width: W, height: 84, color: rgb(0.043, 0.365, 0.231) });
  put("Despacho", M, H - 44, 22, bold, rgb(1, 1, 1));
  put(`${t.day.export}, ${new Intl.DateTimeFormat(lang === "es" ? "es-GT" : "en-US", { dateStyle: "long", timeZone: "UTC" }).format(stamp(now))}, ${hhmm(now)}`, M, H - 64, 10, font, rgb(1, 1, 1));
  put(t.simulated, M, H - 104, 9, font, grey);

  const f = figures(s.orders.filter((o) => matches(o, s.filter)));
  const cells: [string, string][] = [
    [t.report.onTime, `${f.onTime} ${t.of} ${f.delivered}`], [t.lateDone, String(f.late)],
    [t.average, `${Math.round(f.averageMs / MINUTE)} ${t.min}`], [t.sales, money(f.sales, lang)],
  ];
  cells.forEach(([k, v], i) => { put(k, M + i * 128, H - 132, 9, font, grey); put(v, M + i * 128, H - 152, 16, bold); });

  let y = H - 186;
  put(t.day.byZone, M, y, 11, bold);
  const zones = byZone(s.orders.filter((o) => matches(o, s.filter)), s.info!.zones).slice(0, 10);
  const most = Math.max(1, ...zones.map((z) => z.n));
  for (const z of zones) {
    y -= 16;
    put(s.info!.zones[z.zone].slice(0, 22), M, y);
    page.drawRectangle({ x: M + 120, y: y - 1, width: (z.n / most) * 320, height: 9, color: rgb(0.043, 0.361, 0.678) });
    put(String(z.n), M + 126 + (z.n / most) * 320, y, 9, bold);
  }
  y -= 34;
  const cols: [string, number][] = [[t.order, 0], [t.from, 48], [t.report.zone, 182], [t.courier, 252], [t.promised, 350], [t.arrived, 410], [`+${t.min}`, 460], ["Total", 488]];
  const header = () => { cols.forEach(([c, x]) => put(c, M + x, y, 8, bold, grey)); y -= 5; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: grey }); y -= 12; };
  header();
  for (const r of reportRows(s, t)) {
    if (y < 46) { page = doc.addPage([W, H]); y = H - 50; header(); }
    const late = (r.late ?? 0) > 0;
    const row = [r.code, r.shop.slice(0, 27), r.zone.slice(0, 13), r.courier.slice(0, 19), hhmm(r.promised), r.done === null ? r.status.slice(0, 9) : hhmm(r.done), late ? `+${Math.max(1, Math.floor(r.late!))}` : "", r.total.toFixed(2)];
    row.forEach((v, i) => put(v, M + cols[i][1], y, 8, i === 0 ? bold : font, late && (i === 5 || i === 6) ? red : ink));
    y -= 12.5;
  }
  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(clean(`${t.simulatedShort}   ${i + 1}/${pages.length}`), { x: M, y: 24, size: 8, font, color: grey }));
  return new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" });
}

export async function exportDay(kind: "xlsx" | "pdf", s: Snapshot, now: number, t: Dict, lang: Lang) {
  const blob = kind === "xlsx" ? await buildXlsx(s, now, t) : await buildPdf(s, now, t, lang);
  download(blob, `despacho-${stamp(now).toISOString().slice(0, 10)}.${kind}`);
}
