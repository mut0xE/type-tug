"use client";

import { useEffect, useRef, useState } from "react";
import { explorerTxUrl, shortSig, subscribeTx, TxEntry } from "@/lib/txfeed";

/** How long the pill glows after a new transaction lands. */
const GLOW_MS = 1600;

/**
 * One pill in the bottom-right corner. Each new transaction makes it glow
 * (red for a failure) and bumps its count; nothing pops over the game. Click
 * it to open the full history for this tab, with Solana Explorer links
 * (devnet for base, the ER RPC as a custom cluster for rollup txs). Entries
 * marked ◆ are on-chain events this tab did not send (VRF, crank, validator,
 * opponent).
 */
export function TxToasts() {
  const [all, setAll] = useState<TxEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [seenId, setSeenId] = useState(0);
  const [glow, setGlow] = useState<null | "ok" | "fail">(null);
  const lastId = useRef(0);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeTx(setAll), []);

  // Glow on every new entry.
  useEffect(() => {
    const newest = all[0];
    if (!newest || newest.id === lastId.current) return;
    const fresh = all.filter((e) => e.id > lastId.current);
    lastId.current = newest.id;
    setGlow(fresh.some((e) => e.error) ? "fail" : "ok");
    const t = setTimeout(() => setGlow(null), GLOW_MS);
    return () => clearTimeout(t);
  }, [all]);

  // Opening marks everything as seen; close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    setSeenId(all[0]?.id ?? 0);
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, all]);

  const unseen = open ? 0 : all.filter((e) => e.id > seenId).length;
  const failures = all.filter((e) => e.error).length;
  const newest = all[0];

  return (
    <div ref={root} className="fixed right-4 bottom-4 z-50 flex flex-col items-end gap-2">
      {open && (
        <div className="panel pop-up-in mb-1 flex max-h-[65vh] w-[27rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0">
          <div className="flex items-center justify-between border-b-2 border-ink bg-ink px-3 py-2">
            <span className="font-display text-base uppercase">Transactions · {all.length}</span>
            {failures > 0 && <span className="label-caps text-loss">{failures} failed</span>}
            <button onClick={() => setOpen(false)} className="text-xl leading-none text-fg/60 hover:text-fg" aria-label="close">
              ×
            </button>
          </div>
          <div className="tx-scroll space-y-1.5 overflow-y-auto p-2">
            {all.length === 0 && <p className="label-caps p-2 text-fg/50">No transactions yet.</p>}
            {all.map((e) => (
              <TxRow key={e.id} e={e} />
            ))}
          </div>
        </div>
      )}

      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`flex items-center gap-2.5 rounded-full border-[3px] border-ink bg-cream py-1 pr-1 pl-3.5 shadow-[0_4px_0_var(--color-ink)] transition-transform hover:-translate-y-0.5 ${
          glow === "fail" ? "tx-glow-fail" : glow ? "tx-glow" : ""
        }`}
      >
        <span
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
            glow === "fail" ? "bg-loss" : glow || unseen ? "bg-sun" : failures ? "bg-loss" : "bg-win"
          }`}
        />
        <span className="hidden max-w-44 truncate font-display text-sm sm:inline">
          {glow && newest ? newest.label : "Transactions"}
        </span>
        <span
          key={all.length}
          className={`count-bump min-w-8 rounded-full px-2.5 py-1 text-center font-display text-sm tabular-nums ${
            unseen ? "bg-sun text-ink" : "bg-ink text-sun"
          }`}
          title={unseen ? `${unseen} new` : undefined}
        >
          {all.length}
        </span>
      </button>
    </div>
  );
}

/**
 * ok = this tab's tx landed, event = seen on chain (done by someone else),
 * skipped = another client already did it, failed = real error.
 */
const ROW_STYLE = {
  ok: { border: "bg-win", icon: "✓", iconColor: "text-fg" },
  event: { border: "bg-team-a", icon: "◆", iconColor: "text-fg" },
  skipped: { border: "bg-cream-2", icon: "•", iconColor: "text-fg/60" },
  failed: { border: "bg-loss", icon: "✗", iconColor: "text-fg" },
};

function TxRow({ e }: { e: TxEntry }) {
  const kind = e.error ? "failed" : e.skipped ? "skipped" : e.kind === "event" ? "event" : "ok";
  const style = ROW_STYLE[kind];
  return (
    <div className="flex gap-3 rounded-lg bg-cream/70 px-3 py-2.5 text-xs text-fg">
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-ink text-[10px] font-bold ${style.border} ${style.iconColor}`}
      >
        {style.icon}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <span className="font-mono font-bold break-words">{e.label}</span>
          <span className="shrink-0 font-mono text-[11px] text-fg/45">{new Date(e.at).toLocaleTimeString()}</span>
        </div>
        {e.detail && <p className="leading-relaxed font-medium text-fg/65">{e.detail}</p>}
        {e.error && <p className="line-clamp-3 font-mono break-all text-loss">{e.error}</p>}
        {e.skipped && <p className="text-fg/50">{e.skipped}</p>}
        <div className="flex items-center gap-3 pt-0.5">
          <span
            className={`rounded px-1.5 py-px font-mono text-[10px] font-bold uppercase ${
              e.layer === "er" ? "bg-team-a text-white" : "bg-mustard text-ink"
            }`}
          >
            {e.layer === "er" ? "rollup" : "solana"}
          </span>
          {e.sig && (
            <>
              <a
                href={explorerTxUrl(e.sig, e.layer, e.rpc)}
                target="_blank"
                rel="noreferrer"
                className="font-mono font-bold text-sky underline decoration-2 underline-offset-2 hover:text-sun"
              >
                {shortSig(e.sig)} ↗
              </a>
              <button
                onClick={() => navigator.clipboard.writeText(e.sig!)}
                className="font-mono text-[10px] text-fg/45 uppercase hover:text-fg"
              >
                copy
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
