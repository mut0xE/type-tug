"use client";

import { useEffect, useState } from "react";
import { explorerTxUrl, shortSig, subscribeTx, TxEntry } from "@/lib/txfeed";

const TOAST_MS = 10_000;
const ERROR_TOAST_MS = 20_000;
const MAX_TOASTS = 5;

/**
 * Bottom-right stack: every transaction pops up with a Solana Explorer link
 * (devnet for base, the ER RPC as a custom cluster for rollup txs). The
 * "Transactions" button keeps the full history for this tab. Entries marked ◆
 * are on-chain events this tab did not send (VRF, crank, validator, opponent).
 */
export function TxToasts() {
  const [all, setAll] = useState<TxEntry[]>([]);
  const [dismissed, setDismissed] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => subscribeTx(setAll), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const toasts = all
    .filter((e) => !dismissed.has(e.id) && now - e.at < (e.error ? ERROR_TOAST_MS : TOAST_MS))
    .slice(0, MAX_TOASTS);
  const failures = all.filter((e) => e.error).length;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
      {!open &&
        toasts
          .slice()
          .reverse()
          .map((e) => (
            <div key={e.id} className="pointer-events-auto w-full">
              <TxRow e={e} onClose={() => setDismissed((d) => new Set(d).add(e.id))} />
            </div>
          ))}

      {open && (
        <div className="pointer-events-auto max-h-[60vh] w-full space-y-1.5 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/95 p-2 shadow-2xl backdrop-blur">
          {all.length === 0 && <p className="p-2 text-xs text-zinc-500">No transactions yet.</p>}
          {all.map((e) => (
            <TxRow key={e.id} e={e} />
          ))}
        </div>
      )}

      <button
        onClick={() => setOpen((o) => !o)}
        className="pointer-events-auto rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 font-mono text-xs text-zinc-300 shadow-lg hover:bg-zinc-800"
      >
        {open ? "hide" : "transactions"} ({all.length}
        {failures > 0 && <span className="text-red-400"> · {failures} failed</span>})
      </button>
    </div>
  );
}

/**
 * ok = this tab's tx landed, event = seen on chain (done by someone else),
 * skipped = another client already did it, failed = real error.
 */
const ROW_STYLE = {
  ok: { border: "border-emerald-500/30", icon: "✓", iconColor: "text-emerald-400" },
  event: { border: "border-sky-500/30", icon: "◆", iconColor: "text-sky-400" },
  skipped: { border: "border-zinc-700", icon: "•", iconColor: "text-zinc-500" },
  failed: { border: "border-red-500/40", icon: "✗", iconColor: "text-red-400" },
};

function TxRow({ e, onClose }: { e: TxEntry; onClose?: () => void }) {
  const style = ROW_STYLE[e.error ? "failed" : e.skipped ? "skipped" : e.kind === "event" ? "event" : "ok"];
  return (
    <div className={`rounded-lg border bg-zinc-900 px-3 py-2 font-mono text-xs shadow-lg ${style.border}`}>
      <div className="flex items-center gap-2">
        <span className={style.iconColor}>{style.icon}</span>
        <span className="truncate text-zinc-100">{e.label}</span>
        <span
          className={`ml-auto shrink-0 rounded px-1.5 py-px text-[10px] uppercase ${
            e.layer === "er" ? "bg-team-a/15 text-team-a" : "bg-zinc-800 text-zinc-300"
          }`}
        >
          {e.layer === "er" ? "rollup" : "solana"}
        </span>
        <span className="shrink-0 text-zinc-500">{new Date(e.at).toLocaleTimeString()}</span>
        {onClose && (
          <button onClick={onClose} className="shrink-0 text-zinc-500 hover:text-zinc-200" aria-label="dismiss">
            ×
          </button>
        )}
      </div>
      {e.detail && <p className="mt-1 text-zinc-400">{e.detail}</p>}
      {e.sig && (
        <div className="mt-1 flex items-center gap-2">
          <a
            href={explorerTxUrl(e.sig, e.layer, e.rpc)}
            target="_blank"
            rel="noreferrer"
            className="text-sky-400 underline decoration-sky-400/40 hover:decoration-sky-400"
          >
            {shortSig(e.sig)} ↗
          </a>
          <button
            onClick={() => navigator.clipboard.writeText(e.sig!)}
            className="text-zinc-500 hover:text-zinc-200"
          >
            copy
          </button>
        </div>
      )}
      {e.error && <p className="mt-1 line-clamp-3 break-all text-red-300/90">{e.error}</p>}
      {e.skipped && <p className="mt-1 text-zinc-500">{e.skipped}</p>}
    </div>
  );
}
