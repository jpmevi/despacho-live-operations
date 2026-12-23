"use client";
import { useEffect, useRef, useState } from "react";
import { orderCode } from "@/core/people.ts";
import { useCity, useUi } from "./context.ts";
import { Cross } from "./icons.tsx";

export function Share() {
  const { city, t, lang } = useUi();
  const s = useCity();
  const dialog = useRef<HTMLDialogElement>(null);
  const share = s.share;
  const [qr, setQr] = useState<{ size: number; d: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const url = share?.token ? `${location.origin}${lang === "en" ? "/en" : ""}/t/${share.token}` : "";

  useEffect(() => {
    const el = dialog.current;
    if (share && !el?.open) el?.showModal();
    if (!share && el?.open) el.close();
  }, [share]);
  useEffect(() => {
    if (!url) return;
    let on = true;
    void import("uqr").then(({ encode }) => {
      const { data, size } = encode(url, { ecc: "M", border: 2 });
      let d = "";
      data.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x} ${y}h1v1h-1z`; }));
      if (on) setQr({ size, d });
    });
    return () => { on = false; setQr(null); setCopied(false); };
  }, [url]);

  return (
    <dialog ref={dialog} className="share" onClose={() => city.set({ share: null })} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }} aria-labelledby="share-title">
      {share && (
        <div>
          <header><h2 id="share-title">{t.shareTitle}</h2><button className="icon" aria-label={t.closeDialog} onClick={() => dialog.current?.close()}><Cross /></button></header>
          <p>{orderCode(share.order)}. {t.shareText}</p>
          {share.error ? <p className="note" role="alert">{s.net === "local" || s.net === "offline" ? t.shareOffline : t.shareLimit}</p> : (
            <>
              <div className="qr">{qr && <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR" shapeRendering="crispEdges"><path d={qr.d} fill="currentColor" /></svg>}</div>
              <div className="row">
                <button className="tool strong" disabled={!url} onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))}>{copied ? t.copied : t.copy}</button>
                <a className="tool" href={url || undefined} target="_blank" rel="noopener">{t.open}</a>
              </div>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}
