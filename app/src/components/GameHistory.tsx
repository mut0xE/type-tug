"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import type { HistoryPlayer, HistoryRow } from "@/app/api/rooms/history/route";
import { fmtStake } from "@/lib/config";
import { shortAddr } from "@/lib/txfeed";

type Filter = "all" | "mine";
type Load = "loading" | "ok" | "error";

function ago(unix: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unix));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(unix * 1000).toLocaleDateString();
}

const winnerTeam = (g: HistoryRow): 0 | 1 | null => (g.result === "win_a" ? 0 : g.result === "win_b" ? 1 : null);

/** For a player in this game: "win" | "loss" | "draw" | "refund", or null when they did not play. */
function myResult(g: HistoryRow, me: string | null) {
  const p = me ? g.players.find((x) => x.key === me) : undefined;
  if (!p) return null;
  if (g.result === "refunded") return "refund" as const;
  if (g.result === "draw") return "draw" as const;
  return p.team === winnerTeam(g) ? ("win" as const) : ("loss" as const);
}

/**
 * Past matches read from the chain: every finished or refunded room, or only the
 * connected wallet's. `refreshKey` changing triggers a reload (e.g. this room ending).
 */
export function GameHistory({ current, refreshKey }: { current: string; refreshKey: unknown }) {
  const { publicKey } = useWallet();
  const me = publicKey?.toBase58() ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [games, setGames] = useState<HistoryRow[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const mine = filter === "mine" && me;

  useEffect(() => {
    if (filter === "mine" && !me) setFilter("all");
  }, [filter, me]);

  useEffect(() => {
    let alive = true;
    setLoad("loading");
    fetch(`/api/rooms/history${mine ? `?player=${me}` : ""}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!alive) return;
        if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
        setGames(d.games ?? []);
        setLoad("ok");
      })
      .catch(() => alive && setLoad("error"));
    return () => {
      alive = false;
    };
  }, [mine, me, tick, refreshKey]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b-2 border-ink bg-night-2 px-4 py-2.5">
        <div className="flex overflow-hidden rounded-md border-2 border-ink" role="radiogroup" aria-label="Filter games">
          {(["all", "mine"] as const).map((f) => (
            <button
              key={f}
              role="radio"
              aria-checked={filter === f}
              disabled={f === "mine" && !me}
              title={f === "mine" && !me ? "Connect a wallet to see your games" : undefined}
              onClick={() => setFilter(f)}
              className={`label-caps px-3 py-1 transition-colors first:border-r-2 first:border-ink disabled:cursor-not-allowed disabled:opacity-40 ${
                filter === f ? "bg-mustard text-ink" : "bg-night text-fg/70 hover:text-fg"
              }`}
            >
              {f === "all" ? "All games" : "My games"}
            </button>
          ))}
        </div>
        {mine && load === "ok" && <MyRecord games={games} me={me} />}
        <button
          onClick={() => setTick((t) => t + 1)}
          disabled={load === "loading"}
          aria-label="Refresh history"
          className="label-caps ml-auto flex items-center gap-1.5 text-fg/60 transition-colors hover:text-sun disabled:opacity-50"
        >
          <span className={load === "loading" ? "inline-block animate-spin" : ""}>↻</span>
          {load === "loading" ? "Loading" : "Refresh"}
        </button>
      </div>

      {load === "error" && (
        <p className="label-caps border-b-2 border-ink bg-loss px-4 py-2 text-white">Can&apos;t reach the RPC · try refresh</p>
      )}

      {games.length === 0 ? (
        <div className="stripes-soft flex min-h-44 flex-col items-center justify-center gap-2 p-8 text-center">
          <p className="font-display text-2xl text-fg/30 uppercase">
            {load === "loading" ? "Reading the chain…" : mine ? "No games yet" : "No finished games"}
          </p>
          {load !== "loading" && (
            <p className="text-sm text-fg/50">{mine ? "Your finished matches will show up here." : "Finished matches will show up here."}</p>
          )}
        </div>
      ) : (
        <ul className={`max-h-[32rem] divide-y-2 divide-white/10 overflow-y-auto transition-opacity ${load === "loading" ? "opacity-60" : ""}`}>
          {games.map((g) => (
            <GameRow
              key={g.pubkey}
              g={g}
              me={me}
              current={g.pubkey === current}
              open={open === g.pubkey}
              onToggle={() => setOpen((o) => (o === g.pubkey ? null : g.pubkey))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function MyRecord({ games, me }: { games: HistoryRow[]; me: string }) {
  let w = 0,
    l = 0,
    d = 0,
    xp = 0;
  for (const g of games) {
    const r = myResult(g, me);
    if (r === "win") w++;
    else if (r === "loss") l++;
    else if (r === "draw") d++;
    xp += g.players.find((p) => p.key === me)?.xp ?? 0;
  }
  const played = w + l + d;
  return (
    <div className="flex items-center gap-1.5">
      <RecordChip label="W" value={w} cls="bg-win text-white" />
      <RecordChip label="L" value={l} cls="bg-loss text-white" />
      <RecordChip label="D" value={d} cls="bg-cream text-fg" />
      {played > 0 && <span className="label-caps ml-1 text-fg/60">{Math.round((w / played) * 100)}% win</span>}
      {xp > 0 && <span className="label-caps ml-1 text-sun">+{xp} XP</span>}
    </div>
  );
}

function RecordChip({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <span className={`flex items-baseline gap-1 rounded border-2 border-ink px-1.5 py-px ${cls}`}>
      <span className="label-caps opacity-75">{label}</span>
      <span className="font-display text-sm tabular-nums">{value}</span>
    </span>
  );
}

const RESULT_TEXT: Record<HistoryRow["result"], string> = {
  win_a: "Team A wins",
  win_b: "Team B wins",
  draw: "Draw",
  refunded: "Refunded",
};

const BADGE: Record<HistoryRow["result"], string> = {
  win_a: "bg-team-a text-white",
  win_b: "bg-team-b text-white",
  draw: "bg-mustard text-ink",
  refunded: "bg-night-3 text-fg/70",
};

const MINE_TAG = {
  win: ["Won", "bg-win text-white"],
  loss: ["Lost", "bg-loss text-white"],
  draw: ["Draw", "bg-cream text-fg"],
  refund: ["Refunded", "bg-cream text-fg"],
} as const;

function GameRow(props: { g: HistoryRow; me: string | null; current: boolean; open: boolean; onToggle: () => void }) {
  const { g, me, current, open, onToggle } = props;
  const mr = myResult(g, me);
  const played = g.result !== "refunded";
  const pot = fmtStake(g.stake * g.team_size * 2);
  return (
    <li className={current ? "bg-mustard/10" : ""}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          onClick={onToggle}
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} players`}
          className="group flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span
            className={`flex h-11 w-12 shrink-0 items-center justify-center rounded-md border-2 border-ink font-display text-base shadow-[2px_2px_0_var(--color-ink)] ${BADGE[g.result]}`}
          >
            {g.team_size}v{g.team_size}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-display text-lg leading-tight uppercase">{RESULT_TEXT[g.result]}</span>
              {mr && (
                <span className={`label-caps rounded border-2 border-ink px-1.5 ${MINE_TAG[mr][1]}`}>{MINE_TAG[mr][0]}</span>
              )}
              {current && <span className="label-caps rounded bg-ink px-1.5 text-mustard">this room</span>}
            </span>
            <span className="label-caps mt-0.5 block truncate text-fg/50">
              {fmtStake(g.stake)} each · pot {pot} · {g.duration_secs / 60} min · {ago(g.ended_at)}
            </span>
          </span>
          {played && (
            <span className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
              <span className="font-display text-lg tabular-nums">
                <span className="text-team-a">{g.words[0]}</span>
                <span className="px-1 text-fg/30">–</span>
                <span className="text-team-b">{g.words[1]}</span>
              </span>
              <RopeBar rope={g.rope} line={g.rope_line} />
            </span>
          )}
          <span className={`shrink-0 text-xs text-fg/40 transition-transform group-hover:text-fg ${open ? "rotate-90" : ""}`}>▶</span>
        </button>
        {!current && (
          <Link href={`/room/${g.pubkey}`} className="btn btn-sm shrink-0 bg-cream">
            View
          </Link>
        )}
      </div>
      {open && <PlayersDetail g={g} me={me} />}
    </li>
  );
}

/** Final rope position: a marker on a track from Team A's line (left) to Team B's (right). */
function RopeBar({ rope, line }: { rope: number; line: number }) {
  // Negative rope pulls toward Team A.
  const pct = line ? Math.max(0, Math.min(100, 50 + (rope / line) * 50)) : 50;
  return (
    <span className="relative block h-2 w-24 rounded-full border-2 border-ink bg-night-2" title={`Rope ${rope > 0 ? "+" : ""}${rope} of ±${line}`}>
      <span className="absolute inset-y-0 left-1/2 w-px bg-fg/30" />
      <span
        className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-sun"
        style={{ left: `${pct}%` }}
      />
    </span>
  );
}

function PlayersDetail({ g, me }: { g: HistoryRow; me: string | null }) {
  const win = winnerTeam(g);
  return (
    <div className="pop-up-in grid gap-3 border-t-2 border-dashed border-white/10 bg-night-2 px-4 py-3 sm:grid-cols-2">
      {([0, 1] as const).map((t) => (
        <div key={t} className="overflow-hidden rounded-md border-2 border-ink">
          <div
            className={`flex items-center justify-between px-3 py-1 text-white ${t === 0 ? "bg-team-a" : "bg-team-b"}`}
          >
            <span className="font-display text-sm uppercase">
              Team {t === 0 ? "A" : "B"}
              {win === t && <span className="ml-2 rounded bg-sun px-1 text-xs text-ink">Winner</span>}
            </span>
            <span className="label-caps text-white/85">{g.words[t]} words</span>
          </div>
          <ul className="bg-night">
            {g.players
              .filter((p) => p.team === t)
              .map((p) => (
                <PlayerLine key={p.key} p={p} me={me} played={g.result !== "refunded"} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function PlayerLine({ p, me, played }: { p: HistoryPlayer; me: string | null; played: boolean }) {
  return (
    <li className={`flex items-center gap-2 px-3 py-1.5 font-mono text-xs ${p.key === me ? "bg-mustard/15" : ""}`}>
      <span className="truncate">{shortAddr(p.key)}</span>
      {p.key === me && <span className="label-caps rounded bg-ink px-1 text-mustard">you</span>}
      {p.forfeited && <span className="label-caps rounded bg-loss px-1 text-white">forfeit</span>}
      {played && (
        <span className="ml-auto flex items-center gap-3 tabular-nums">
          <span title="Words won">
            <span className="font-display text-sm">{p.words}</span> <span className="text-fg/40">w</span>
          </span>
          <span className="text-fg/60" title="Error rate">
            {p.err}% err
          </span>
          <span className="text-sun" title="XP earned">
            +{p.xp} xp
          </span>
        </span>
      )}
    </li>
  );
}
