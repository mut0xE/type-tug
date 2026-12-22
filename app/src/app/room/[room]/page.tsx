"use client";

import { use, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useRoom } from "@/components/useRoom";
import { Arena, type ArenaPhase } from "@/components/Arena";
import { fmtStake } from "@/lib/config";
import { loadSession, newSessionIx, saveSession } from "@/lib/session";
import {
  abortUnstartedIx,
  delegateRoomIx,
  errorPct,
  EscrowState,
  escrowPda,
  isJoined,
  joinedCount,
  joinRoomIx,
  nextFreeSlot,
  laneOf,
  Outcome,
  playerCount,
  refundIx,
  RoomState,
  RoomStatus,
  seatLabel,
  sendWithKeypair,
  submitWordIx,
  teamOf,
  WordState,
  wordToString,
} from "@/lib/tug";
import Link from "next/link";
import { baseConnection } from "@/lib/er";
import { duckMusic, play, setMusic } from "@/lib/sfx";
import { explorerAddressUrl, explorerTxUrl, trackWalletTx } from "@/lib/txfeed";

const short = (k: PublicKey) => `${k.toBase58().slice(0, 4)}…${k.toBase58().slice(-4)}`;

export default function RoomPage({ params }: { params: Promise<{ room: string }> }) {
  const { room: roomParam } = use(params);
  const room = useMemo(() => new PublicKey(roomParam), [roomParam]);
  const { state, layer, escrowState, mySlot, log } = useRoom(room);
  useMatchSounds(state, mySlot);

  if (!state)
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="panel flex items-center gap-3 px-5 py-3 font-display text-xl uppercase">
          <span className="live-dot" />
          Loading room…
        </p>
      </div>
    );
  return (
    <div className="space-y-6">
      <RoomHeader room={room} r={state} layer={layer} />
      {(state.status === RoomStatus.Open || state.status === RoomStatus.Ready) && (
        <Lobby room={room} r={state} layer={layer} mySlot={mySlot} escrowState={escrowState} />
      )}
      {state.status === RoomStatus.Live && <Match room={room} r={state} mySlot={mySlot} />}
      {(state.status === RoomStatus.Finished || state.status === RoomStatus.Refunded) && (
        <EndScreen room={room} r={state} mySlot={mySlot} escrowState={escrowState} layer={layer} />
      )}
      <BroadcastLog log={log} />
    </div>
  );
}

const LOG_OPEN_KEY = "tug:broadcast-log-open";

/** Below the match: this page's broadcast log, collapsed by default; the choice is remembered. */
function BroadcastLog({ log }: { log: string[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(localStorage.getItem(LOG_OPEN_KEY) === "1");
  }, []);
  const toggle = () =>
    setOpen((o) => {
      localStorage.setItem(LOG_OPEN_KEY, o ? "0" : "1");
      return !o;
    });

  return (
    <section className="panel overflow-hidden p-0">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="broadcast-log"
        className="flex w-full items-center gap-3 bg-ink px-4 py-2.5 text-left transition-colors hover:bg-night-2"
      >
        <span className="label-caps shrink-0 text-fg">Broadcast log · {log.length}</span>
        {/* While closed, the newest line still shows. */}
        <span className={`min-w-0 flex-1 truncate font-mono text-xs text-fg/45 transition-opacity ${open ? "opacity-0" : ""}`}>
          {log[0] ?? ""}
        </span>
        <span className="label-caps shrink-0 text-fg/55">{open ? "Hide" : "Show"}</span>
        <svg
          viewBox="0 0 12 12"
          className={`h-3 w-3 shrink-0 text-sun transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden
        >
          <path d="M2 4 L6 8 L10 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div
        id="broadcast-log"
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="min-h-0 overflow-hidden">
          <ul className="max-h-64 space-y-1 overflow-y-auto border-t-2 border-ink bg-night-2 px-4 py-3 font-mono text-xs text-fg/70">
            {log.length === 0 && <li className="text-fg/40">Nothing yet.</li>}
            {log.map((l, i) => (
              <li key={i}>
                <span className="text-sun">›</span> {l}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

const STATUS_LABEL: Record<number, string> = {
  [RoomStatus.Open]: "Filling",
  [RoomStatus.Ready]: "Ready",
  [RoomStatus.Live]: "Live",
  [RoomStatus.Finished]: "Final",
  [RoomStatus.Refunded]: "Refunded",
};

function RoomHeader({ room, r, layer }: { room: PublicKey; r: RoomState; layer: string }) {
  const live = r.status === RoomStatus.Live;
  const [info, setInfo] = useState(false);
  return (
    <div className="relative flex items-center justify-between gap-3">
      <Link href="/play" className="label-caps inline-flex items-center gap-1.5 text-fg/60 transition-colors hover:text-sun">
        <span className="text-base leading-none">←</span> All rooms
      </Link>
      <div className="flex items-center gap-2">
        <span className="label-caps flex items-center gap-2 rounded border-2 border-ink bg-ink px-2 py-1 text-fg">
          {live && <span className="live-dot" />}
          {STATUS_LABEL[r.status] ?? "—"}
        </span>
        <span
          className={`label-caps rounded border-2 border-ink px-2 py-1 ${
            layer === "er" ? "bg-sky text-white" : "bg-mustard text-fg"
          }`}
        >
          {layer === "er" ? "◆ Ephemeral rollup" : "● Solana"}
        </span>
        <button
          onClick={() => setInfo((o) => !o)}
          aria-expanded={info}
          aria-label="Room details"
          className={`flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink font-display text-base transition-colors ${
            info ? "bg-sun text-ink" : "bg-cream text-fg hover:bg-night-3"
          }`}
        >
          i
        </button>
      </div>
      {info && <RoomInfo room={room} r={r} layer={layer} onClose={() => setInfo(false)} />}
    </div>
  );
}

function RoomInfo({ room, r, layer, onClose }: { room: PublicKey; r: RoomState; layer: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(t) && !t.closest("[aria-label='Room details']")) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const escrow = escrowPda(room);
  const rows: [string, ReactNode][] = [
    ["Room", <AddrLink key="r" addr={room.toBase58()} />],
    ["Escrow", <AddrLink key="e" addr={escrow.toBase58()} />],
    ["Players", `${joinedCount(r)}/${playerCount(r)} seated · ${r.teamSize} per team`],
    ["Stake", `${fmtStake(r.stake.toNumber())} each · winner team takes ${fmtStake(r.stake.toNumber() * playerCount(r))}`],
    ["Clock", `${r.durationSecs / 60} min; rope position decides it if no one crosses a line`],
    [
      "Running on",
      layer === "er"
        ? "MagicBlock Ephemeral Rollup: every keystroke submit is a gasless rollup tx"
        : "Solana devnet: joins, escrow and payouts",
    ],
  ];
  return (
    <div
      ref={ref}
      className="panel pop-up-in absolute top-full right-0 z-30 mt-2 w-[28rem] max-w-[calc(100vw-2rem)] space-y-2 p-4 text-sm"
    >
      <div className="grid grid-cols-4 overflow-hidden rounded-lg border-2 border-ink bg-night-2">
        <HeaderCell label="Mode" value={`${r.teamSize}v${r.teamSize}`} />
        <HeaderCell label="Clock" value={`${r.durationSecs / 60} min`} />
        <HeaderCell label="Stake" value={fmtStake(r.stake.toNumber())} />
        <HeaderCell label="Pot" value={fmtStake(r.stake.toNumber() * playerCount(r))} />
      </div>
      <div className="label-caps pt-2 text-fg/50">Room details</div>
      <dl className="space-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[5.5rem_1fr] gap-2">
            <dt className="label-caps pt-0.5 text-fg/50">{k}</dt>
            <dd className="text-fg/85">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function AddrLink({ addr }: { addr: string }) {
  return (
    <span className="flex items-center gap-2 font-mono text-xs">
      <a href={explorerAddressUrl(addr)} target="_blank" rel="noreferrer" className="text-sky underline underline-offset-2 hover:text-sun">
        {addr.slice(0, 6)}…{addr.slice(-6)} ↗
      </a>
      <button onClick={() => navigator.clipboard.writeText(addr)} className="text-fg/50 uppercase hover:text-fg">
        copy
      </button>
    </span>
  );
}

function HeaderCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-l-2 border-ink/60 px-3 py-2 first:border-l-0">
      <div className="label-caps text-fg/50">{label}</div>
      <div className="font-display text-base leading-tight whitespace-nowrap uppercase">{value}</div>
    </div>
  );
}

/* ---------------- arena + HUD ---------------- */

function arenaPhase(r: RoomState): ArenaPhase {
  if (r.status === RoomStatus.Live) return "live";
  if (r.status === RoomStatus.Finished || r.status === RoomStatus.Refunded) return "final";
  return "waiting";
}

function RoomArena(props: { r: RoomState; mySlot: number; center?: ReactNode; tug?: number; slip?: number }) {
  const { r, mySlot, center } = props;
  const n = r.teamSize;
  const slots = Array.from({ length: playerCount(r) }, (_, s) => ({
    // Addresses collide at 3v3 and up; use seat tags there.
    label: !isJoined(r, s) ? "" : n >= 3 ? seatLabel(r, s) : short(r.players[s]),
    joined: isJoined(r, s),
    you: s === mySlot,
    forfeited: (r.forfeited & (1 << s)) !== 0,
  }));
  const teamWords = (t: number) =>
    Array.from({ length: n }, (_, k) => r.wordsWon[t * n + k] ?? 0).reduce((a, b) => a + b, 0);
  const seated = (t: number) => Array.from({ length: n }, (_, k) => isJoined(r, t * n + k)).filter(Boolean).length;
  const showScore = r.status === RoomStatus.Live || r.status === RoomStatus.Finished;
  return (
    <section className="panel overflow-hidden p-0">
      <Arena
        teamSize={n}
        slots={slots}
        rope={r.ropeLine ? r.rope / r.ropeLine : 0}
        phase={arenaPhase(r)}
        winner={r.outcome}
        tug={props.tug}
        slip={props.slip}
        overlay={
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-5">
            <TeamChip team={0} won={r.status === RoomStatus.Finished && r.outcome === Outcome.TeamA} sub={showScore ? `${teamWords(0)} words` : `${seated(0)}/${n} seated`} />
            <div className="flex flex-col items-center gap-2">{center}</div>
            <TeamChip team={1} won={r.status === RoomStatus.Finished && r.outcome === Outcome.TeamB} sub={showScore ? `${teamWords(1)} words` : `${seated(1)}/${n} seated`} />
          </div>
        }
      />
    </section>
  );
}

function TeamChip({ team, sub, won }: { team: 0 | 1; sub: string; won?: boolean }) {
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border-[3px] px-2 py-1 text-white shadow-[0_3px_0_var(--color-ink)] sm:px-4 sm:py-1.5 sm:shadow-[0_4px_0_var(--color-ink)] ${
        team === 0 ? "bg-team-a" : "flex-row-reverse bg-team-b"
      } ${won ? "pop-in border-sun" : "border-ink"}`}
    >
      {won && <span className="rounded bg-sun px-1.5 font-display text-xs text-ink uppercase sm:text-sm">Winner</span>}
      <span className="font-display text-xs uppercase sm:text-xl">Team {team === 0 ? "A" : "B"}</span>
      <span className="label-caps hidden text-white/85 sm:inline">{sub}</span>
    </div>
  );
}

function HudChip({ children, tone = "ink" }: { children: ReactNode; tone?: "ink" | "red" | "cream" }) {
  const c = tone === "red" ? "bg-loss text-white" : tone === "cream" ? "bg-cream text-fg" : "bg-ink text-fg";
  return (
    <div className={`flex items-center gap-2 rounded-xl border-[3px] border-ink px-2 py-0.5 text-sm shadow-[0_3px_0_var(--color-ink)] sm:px-4 sm:py-1.5 sm:text-base sm:shadow-[0_4px_0_var(--color-ink)] ${c}`}>
      {children}
    </div>
  );
}

/** Start and result jingles, only for transitions seen live (not on page load). */
function useMatchSounds(r: RoomState | null, mySlot: number) {
  const prev = useRef<{ status: number; joined: number; rope: number; wordState: number } | null>(null);
  const status = r?.status;
  useEffect(() => {
    if (status === RoomStatus.Live) setMusic("match");
    else if (status === RoomStatus.Open || status === RoomStatus.Ready) setMusic("lobby");
    else setMusic("off");
  }, [status]);
  useEffect(() => () => setMusic("off"), []);
  useEffect(() => {
    if (!r) return;
    const p = prev.current;
    const joined = joinedCount(r);
    prev.current = { status: r.status, joined, rope: r.rope, wordState: r.wordState };
    if (!p) return;
    if (joined > p.joined && r.status !== RoomStatus.Live) play("join");

    // Rope one step from a line after it moved.
    if (r.status === RoomStatus.Live && p.status === RoomStatus.Live && r.rope !== p.rope) {
      const myTeam = mySlot >= 0 ? teamOf(r, mySlot) : null;
      // One step from a line: warn the side about to lose, rally the side about to win.
      if (r.ropeLine - Math.abs(r.rope) === 1 && r.rope !== 0) {
        const leaningA = r.rope < 0;
        const forUs = myTeam !== null && leaningA === (myTeam === Outcome.TeamA);
        play(myTeam === null || forUs ? "matchPoint" : "danger");
      }
    }
    // Every lane decided: the VRF draws the next words.
    if (r.status === RoomStatus.Live && p.wordState === WordState.Active && r.wordState !== WordState.Active)
      setTimeout(() => play("shuffle"), 500);

    if (p.status === r.status) return;
    if (r.status === RoomStatus.Live) {
      duckMusic(1.2);
      play("start");
    }
    if (r.status === RoomStatus.Finished && p.status === RoomStatus.Live) {
      const happy = r.outcome !== Outcome.Draw && (mySlot < 0 || teamOf(r, mySlot) === r.outcome);
      play(r.outcome === Outcome.Draw ? "draw" : happy ? "win" : "lose");
    }
  }, [r, mySlot]);
}

/* ---------------- waiting room ---------------- */

function Lobby(props: { room: PublicKey; r: RoomState; layer: string; mySlot: number; escrowState: number | null }) {
  const { room, r, layer, mySlot } = props;
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const now = nowMs / 1000;
  const n = playerCount(r);
  const joined = joinedCount(r);
  const refundable =
    layer === "base" &&
    ((r.status === RoomStatus.Open && now > r.fillDeadline.toNumber()) ||
      (r.status === RoomStatus.Ready && now > Math.max(r.readyAt.toNumber(), r.fillDeadline.toNumber()) + 120));
  const abortable = layer === "er" && r.status === RoomStatus.Ready && now > r.readyAt.toNumber() + 120;
  const fillLeft = Math.max(0, Math.floor(r.fillDeadline.toNumber() - now));
  const expired = r.status === RoomStatus.Open && fillLeft === 0;

  async function join() {
    if (!publicKey) return;
    setBusy(true);
    setErr(null);
    try {
      const tx = new Transaction();
      const signers: Keypair[] = [];
      let session = loadSession(publicKey);
      if (!session) {
        const fresh = await newSessionIx(publicKey);
        tx.add(fresh.ix);
        signers.push(fresh.session.signer);
        session = fresh.session;
      }
      tx.add(await joinRoomIx(publicKey, room));
      // The last seat also delegates the room to the ER in the same transaction.
      const delegating = joined + 1 === n;
      if (delegating) tx.add(await delegateRoomIx(publicKey, room, r));
      const label = ["join_room", delegating && "delegate_room", signers.length && "session key"]
        .filter(Boolean)
        .join(" + ");
      const slot = nextFreeSlot(r);
      const seat = slot === null ? "" : ` seat ${seatLabel(r, slot)}`;
      const detail = [
        signers.length && "Session key created.",
        `Joined${seat} and deposited ${fmtStake(r.stake.toNumber())} into the escrow (${joined + 1}/${n} seats).`,
        delegating && "Room full: escrow locked on Solana and room delegated to the Ephemeral Rollup.",
      ]
        .filter(Boolean)
        .join(" ");
      await trackWalletTx(label, connection, () => sendTransaction(tx, connection, { signers }), detail);
      saveSession(publicKey, session);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function retryDelegate() {
    if (!publicKey) return;
    const tx = new Transaction().add(await delegateRoomIx(publicKey, room, r));
    await trackWalletTx("delegate_room", connection, () => sendTransaction(tx, connection),
      "Escrow locked on Solana and room delegated to the Ephemeral Rollup.").catch((e) =>
      setErr(String(e)),
    );
  }

  async function refund() {
    const s = publicKey && loadSession(publicKey);
    if (!s) return;
    await sendWithKeypair(baseConnection, [await refundIx(room, r)], s.signer, [], {
      label: "refund_unfilled",
      detail: `Room never started: every deposit (${fmtStake(r.stake.toNumber())} each) returned from the escrow.`,
    }).catch((e) => setErr(String(e)));
  }

  async function abort() {
    const s = publicKey && loadSession(publicKey);
    const { erConnectionFor } = await import("@/lib/er");
    const conn = await erConnectionFor(room);
    if (!s || !conn) return;
    await sendWithKeypair(conn, [await abortUnstartedIx(s.signer.publicKey, room)], s.signer, [], {
      label: "abort_unstarted",
      detail: "Delegated room never started: ended as a draw so finalize can refund everyone.",
    }).catch((e) =>
      setErr(String(e)),
    );
  }

  const centerChip =
    r.status === RoomStatus.Open ? (
      expired ? (
        <HudChip tone="red">
          <span className="font-display text-lg uppercase">Fill time over</span>
        </HudChip>
      ) : (
        <HudChip>
          <span className="label-caps text-fg/60">Closes</span>
          <span className="font-display text-xl tabular-nums">
            {Math.floor(fillLeft / 60)}:{String(fillLeft % 60).padStart(2, "0")}
          </span>
        </HudChip>
      )
    ) : (
      <HudChip tone="cream">
        <span className="live-dot" />
        <span className="font-display text-lg uppercase">Get ready</span>
      </HudChip>
    );

  return (
    <section className="space-y-5">
      <RoomArena r={r} mySlot={mySlot} center={centerChip} />
      <div className="panel flex flex-wrap items-center gap-4 p-4">
        <div className="flex-1">
          <div className="label-caps text-fg/50">Status</div>
          <p className="font-display text-xl uppercase">
            {r.status === RoomStatus.Open
              ? expired
                ? "Room did not fill"
                : `Waiting for players · ${joined}/${n}`
              : layer === "er"
                ? "On the rollup · starting"
                : "Room full · delegating"}
          </p>
          <p className="text-sm text-fg/60">
            {r.status === RoomStatus.Open
              ? expired
                ? "Anyone can now return every deposit."
                : mySlot >= 0
                  ? "Share this page's link with your opponent."
                  : `Take a seat to play. Stake ${fmtStake(r.stake.toNumber())}.`
              : "The match starts automatically once the room reaches the rollup."}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {r.status === RoomStatus.Open && mySlot < 0 && !expired && (
            <button onClick={join} disabled={!publicKey || busy} className="btn bg-sun text-white">
              {!publicKey ? "Connect a wallet" : busy ? "Joining…" : `Join · ${fmtStake(r.stake.toNumber())}`}
            </button>
          )}
          {r.status === RoomStatus.Open && mySlot >= 0 && !expired && (
            <button onClick={() => navigator.clipboard.writeText(window.location.href)} className="btn btn-sm bg-cream">
              Copy room link
            </button>
          )}
          {r.status === RoomStatus.Ready && layer === "base" && mySlot >= 0 && (
            <button onClick={retryDelegate} className="btn btn-sm bg-cream">
              Delegate room
            </button>
          )}
          {refundable && (
            <button onClick={refund} className="btn btn-sm bg-mustard">
              Refund everyone
            </button>
          )}
          {abortable && (
            <button onClick={abort} className="btn btn-sm bg-cream">
              Cancel match (refund)
            </button>
          )}
        </div>
      </div>
      {err && (
        <p className="shake rounded-md border-2 border-ink bg-loss px-3 py-2 font-mono text-sm break-words text-white">
          {err}
        </p>
      )}
    </section>
  );
}

/* ---------------- live match ---------------- */

function Match({ room, r, mySlot }: { room: PublicKey; r: RoomState; mySlot: number }) {
  const { publicKey } = useWallet();
  const session = publicKey ? loadSession(publicKey) : null;
  const [typed, setTyped] = useState("");
  const keys = useRef({ total: 0, wrong: 0, sinceSubmit: 0 });
  const [tug, setTug] = useState(0);
  const [slip, setSlip] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  // Arena and word box together on screen as the match starts.
  useEffect(() => {
    sectionRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);
  const [, force] = useState(0);
  const [clock, setClock] = useState(Date.now() / 1000);
  const erConn = useRef<import("@solana/web3.js").Connection | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lane = mySlot >= 0 ? laneOf(r, mySlot) : -1;
  const word = lane >= 0 ? wordToString(r.laneWords[lane]) : "";
  const laneDone = lane >= 0 && r.laneWinner[lane] !== 0;
  const active = r.wordState === WordState.Active && !laneDone;

  useEffect(() => setTyped(""), [r.round, word]);
  useEffect(() => {
    if (active && word) play("newWord");
  }, [active, word, r.round]);
  const laneResult = lane >= 0 ? r.laneWinner[lane] : 0;
  const firstResult = useRef(true);
  useEffect(() => {
    if (firstResult.current) return void (firstResult.current = false);
    if (laneResult !== 0) play(laneResult === teamOf(r, mySlot) ? "laneWin" : "laneLost");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laneResult]);
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now() / 1000), 250);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    import("@/lib/er").then(({ erConnectionFor }) => erConnectionFor(room).then((c) => (erConn.current = c)));
  }, [room]);

  async function submit(text: string) {
    if (!session || !erConn.current || mySlot < 0) return;
    keys.current.sinceSubmit = 0;
    const ix = await submitWordIx({
      signer: session.signer.publicKey,
      room,
      sessionToken: session.token,
      slot: mySlot,
      round: r.round,
      typed: text,
      keysTotal: keys.current.total,
      keysWrong: keys.current.wrong,
    });
    const label = text === word ? `submit_word "${text}" ✓match` : `submit_word "${text}"`;
    sendWithKeypair(erConn.current, [ix], session.signer, [], {
      label,
      detail: text === word ? `Typed the round ${r.round} word: wins the lane if first.` : undefined,
    }).catch(() => {});
  }

  // Heartbeat: keep counters fresh on chain while typing a long word.
  useEffect(() => {
    const t = setInterval(() => {
      if (keys.current.sinceSubmit > 0 && active) submit(typed);
    }, 8000);
    return () => clearInterval(t);
  });

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!active) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      submit(typed);
      return;
    }
    if (e.key.length !== 1) return;
    const next = typed + e.key.toLowerCase();
    keys.current.total += 1;
    keys.current.sinceSubmit += 1;
    if (!word.startsWith(next)) {
      keys.current.wrong += 1;
      setSlip((x) => x + 1);
      play("miss");
    } else {
      setTug((x) => x + 1);
      play("key");
    }
    force((x) => x + 1);
    // First correct reaches the rollup first: submit the moment it matches.
    if (next === word) submit(next);
  }

  const left = Math.max(0, Math.ceil(r.endsAt.toNumber() - clock));
  useEffect(() => {
    if (left > 0 && left <= 10) play("tick");
  }, [left]);
  const myTeam = mySlot >= 0 ? teamOf(r, mySlot) : null;
  const myErr = errorPct(keys.current.total, keys.current.wrong);
  const elapsedMin = Math.max(1 / 60, (clock - r.startedAt.toNumber()) / 60);
  const myWords = mySlot >= 0 ? r.wordsWon[mySlot] : 0;

  return (
    <section ref={sectionRef} className="scroll-mt-4 space-y-4">
      <div className="space-y-2">
      <RoomArena
        r={r}
        mySlot={mySlot}
        tug={tug}
        slip={slip}
        center={
          <>
            <HudChip tone={left <= 10 ? "red" : "ink"}>
              <span className="label-caps opacity-60">⏱</span>
              <span className="font-display text-base tabular-nums sm:text-2xl">
                {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
              </span>
            </HudChip>
            <span className="label-caps hidden rounded border-2 border-ink bg-cream px-2 py-0.5 text-fg sm:inline">Round {r.round}</span>
          </>
        }
      />

      <div className="panel overflow-hidden" onClick={() => inputRef.current?.focus()}>
        <div
          className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b-2 border-ink px-4 py-2 text-white ${
            myTeam === null ? "bg-ink" : myTeam === Outcome.TeamA ? "bg-team-a" : "bg-team-b"
          }`}
        >
          <span className="font-display text-base uppercase">
            {mySlot < 0 ? "Spectator cam" : `Lane ${lane + 1} · type to pull`}
          </span>
          {mySlot >= 0 && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <MiniStat label="won" value={String(myWords)} />
              <MiniStat label="wpm" value={(myWords / elapsedMin).toFixed(1)} />
              <MiniStat label="acc" value={`${100 - myErr}%`} bad={myErr > 20} />
              <MiniStat label="miss" value={String(keys.current.wrong)} />
            </div>
          )}
        </div>
        <div className="stripes-soft flex min-h-40 flex-col items-center justify-center gap-4 bg-night-2 px-6 py-5 text-center">
          {mySlot < 0 ? (
            <p className="font-display text-3xl text-fg/30 uppercase">Spectating</p>
          ) : r.wordState !== WordState.Active ? (
            <p className="flex items-center gap-3 font-display text-2xl text-fg/50 uppercase">
              <span className="live-dot" />
              Drawing words (VRF)…
            </p>
          ) : laneDone ? (
            <p
              className={`pop-in rounded-md border-2 border-ink px-5 py-2 font-display text-3xl text-white uppercase shadow-[4px_4px_0_var(--color-ink)] ${
                r.laneWinner[lane] === myTeam ? "bg-win" : "bg-loss"
              }`}
            >
              {r.laneWinner[lane] === myTeam ? "Lane won!" : "Lane lost"}
              <span className="label-caps block text-white/80">waiting for other lanes</span>
            </p>
          ) : (
            <>
              <p className="flex flex-wrap justify-center gap-1.5 sm:gap-2">
                {word.split("").map((c, i) => {
                  const st = i < typed.length ? (typed[i] === c ? "ok" : "bad") : i === typed.length ? "next" : "todo";
                  return (
                    <span
                      key={i}
                      className={`flex h-12 w-10 items-center justify-center rounded-md border-2 border-ink font-display text-3xl uppercase transition-transform sm:h-16 sm:w-14 sm:text-4xl ${
                        st === "ok"
                          ? "translate-y-0.5 bg-win text-white"
                          : st === "bad"
                            ? "shake bg-loss text-white shadow-[3px_3px_0_var(--color-ink)]"
                            : st === "next"
                              ? "-translate-y-1 bg-mustard shadow-[4px_4px_0_var(--color-ink)]"
                              : "bg-cream shadow-[3px_3px_0_var(--color-ink)]"
                      }`}
                    >
                      {c}
                    </span>
                  );
                })}
              </p>
              <input
                ref={inputRef}
                autoFocus
                value={typed}
                onKeyDown={onKey}
                onChange={(e) => setTyped(e.target.value.toLowerCase())}
                className="w-72 rounded-md border-2 border-ink bg-ink px-4 py-2 text-center font-mono text-2xl tracking-[0.3em] text-mustard shadow-[3px_3px_0_var(--color-ink)] outline-none placeholder:text-fg/25 focus:shadow-[3px_3px_0_var(--color-sky)]"
                placeholder="type…"
                spellCheck={false}
                autoComplete="off"
              />
              <p className="label-caps text-fg/40">Enter or space submits · an exact match sends instantly</p>
            </>
          )}
        </div>
      </div>
      </div>
      <Scoreboard r={r} mySlot={mySlot} />
    </section>
  );
}

function MiniStat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <span className="flex items-baseline gap-1 rounded-md border-2 border-ink bg-ink/40 px-2 py-0.5">
      <span className="label-caps text-white/60">{label}</span>
      <span className={`font-display text-base tabular-nums ${bad ? "text-mustard" : ""}`}>{value}</span>
    </span>
  );
}

function Scoreboard({ r, mySlot }: { r: RoomState; mySlot: number }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TeamBoard r={r} mySlot={mySlot} team={0} />
      <TeamBoard r={r} mySlot={mySlot} team={1} />
    </div>
  );
}

/** One card per team: its players with words, error rate and (at the end) XP. */
function TeamBoard({ r, mySlot, team }: { r: RoomState; mySlot: number; team: 0 | 1 }) {
  const finished = r.status === RoomStatus.Finished;
  const n = r.teamSize;
  const seats = Array.from({ length: n }, (_, k) => team * n + k);
  const words = seats.reduce((a, s) => a + (r.wordsWon[s] ?? 0), 0);
  const won = finished && r.outcome === (team === 0 ? Outcome.TeamA : Outcome.TeamB);
  const cols = finished ? "grid-cols-[1fr_3.5rem_3.5rem_3.5rem]" : "grid-cols-[1fr_3.5rem_3.5rem]";
  return (
    <div className={`panel overflow-hidden p-0 ${won ? "ring-4 ring-sun/60" : ""}`}>
      <div className={`flex items-center justify-between border-b-2 border-ink px-4 py-2 text-white ${team === 0 ? "bg-team-a" : "bg-team-b"}`}>
        <span className="font-display text-lg uppercase">
          Team {team === 0 ? "A" : "B"}
          {won && <span className="ml-2 rounded bg-sun px-1.5 text-sm text-ink">Winner</span>}
        </span>
        <span className="label-caps text-white/85">{words} words</span>
      </div>
      <div className={`label-caps grid ${cols} gap-2 px-4 pt-2 pb-1 text-fg/45`}>
        <span>Player</span>
        <span className="text-center">Words</span>
        <span className="text-center">Err</span>
        {finished && <span className="text-center">XP</span>}
      </div>
      <ul className="pb-1">
        {seats.map((s) => (
          <li
            key={s}
            className={`grid ${cols} items-center gap-2 px-4 py-2 font-mono text-sm ${s === mySlot ? "bg-mustard/15" : ""}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{isJoined(r, s) ? short(r.players[s]) : "open seat"}</span>
              {n > 1 && <span className="label-caps text-fg/40">L{laneOf(r, s) + 1}</span>}
              {s === mySlot && <span className="label-caps rounded bg-ink px-1.5 text-mustard">you</span>}
              {(r.forfeited & (1 << s)) !== 0 && <span className="label-caps rounded bg-loss px-1 text-white">forfeit</span>}
            </span>
            <span className="text-center font-display text-lg">{r.wordsWon[s]}</span>
            <span className="text-center text-fg/70">{errorPct(r.keysTotal[s], r.keysWrong[s])}%</span>
            {finished && <span className="text-center font-display text-lg text-sun">{r.xp[s]}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- end ---------------- */

function EndScreen(props: { room: PublicKey; r: RoomState; mySlot: number; escrowState: number | null; layer: string }) {
  const { room, r, mySlot, escrowState, layer } = props;
  const settled = escrowState === EscrowState.Settled || escrowState === EscrowState.Refunded;
  const payoutSig = usePayoutSig(room, settled);

  if (r.status === RoomStatus.Refunded)
    return (
      <section className="space-y-4">
        <RoomArena r={r} mySlot={mySlot} />
        <ResultCard
          tone="bg-mustard"
          kicker="No match"
          title="Stakes refunded"
          sub="The room never started. Every deposit went back from the escrow."
          sig={payoutSig}
          settledLabel="Refunded on Solana"
          settled={settled}
        />
      </section>
    );

  const draw = r.outcome === Outcome.Draw;
  const winTeam = r.outcome === Outcome.TeamA ? "A" : "B";
  const won = mySlot >= 0 && !draw && teamOf(r, mySlot) === r.outcome;
  const pot = fmtStake(r.stake.toNumber() * playerCount(r));
  return (
    <section className="space-y-4">
      <RoomArena r={r} mySlot={mySlot} />
      <ResultCard
        tone={draw ? "bg-mustard" : r.outcome === Outcome.TeamA ? "bg-team-a" : "bg-team-b"}
        kicker={draw ? "Draw" : `Team ${winTeam} wins`}
        title={
          draw
            ? "Rope at centre"
            : mySlot < 0
              ? `Team ${winTeam} takes ${pot}`
              : won
                ? `You win ${pot}`
                : "You lost this one"
        }
        titleClass={won ? "text-win" : undefined}
        sub={draw ? "Stakes refunded to everyone." : undefined}
        sig={payoutSig}
        settled={settled}
        settledLabel={draw ? "Refunded on Solana" : "Paid out on Solana"}
        pending={layer === "er" ? "Committing result to Solana…" : "Settling payout…"}
      />
      <Scoreboard r={r} mySlot={mySlot} />
    </section>
  );
}

/** Once the escrow is settled, its latest signature is the payout (or refund). */
function usePayoutSig(room: PublicKey, settled: boolean): string | null {
  const [sig, setSig] = useState<string | null>(null);
  useEffect(() => {
    if (!settled) return;
    let stop = false;
    baseConnection
      .getSignaturesForAddress(escrowPda(room), { limit: 1 })
      .then(([s]) => !stop && s && setSig(s.signature))
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [room, settled]);
  return sig;
}

function ResultCard(props: {
  tone: string;
  kicker: string;
  title: string;
  titleClass?: string;
  sub?: string;
  sig: string | null;
  settled: boolean;
  settledLabel: string;
  pending?: string;
}) {
  return (
    <div className="panel flex flex-wrap items-stretch overflow-hidden p-0">
      <div className={`w-3 shrink-0 border-r-2 border-ink ${props.tone}`} />
      <div className="min-w-0 flex-1 px-5 py-4">
        <div className="label-caps text-fg/50">{props.kicker}</div>
        <p className={`banner-in font-display text-3xl uppercase ${props.titleClass ?? ""}`}>{props.title}</p>
        {props.sub && <p className="text-sm text-fg/60">{props.sub}</p>}
      </div>
      <div className="flex flex-col items-end justify-center gap-1.5 px-5 py-4">
        {props.settled && props.sig ? (
          <a
            href={explorerTxUrl(props.sig, "base", baseConnection.rpcEndpoint)}
            target="_blank"
            rel="noreferrer"
            title="View on Solana Explorer"
            className="label-caps flex items-center gap-2 rounded border-2 border-ink bg-win px-3 py-1.5 text-white transition hover:brightness-110"
          >
            {props.settledLabel} ✓ <span aria-hidden>↗</span>
          </a>
        ) : (
          <span
            className={`label-caps flex items-center gap-2 rounded border-2 border-ink px-3 py-1.5 ${
              props.settled ? "bg-win text-white" : "bg-cream text-fg"
            }`}
          >
            {!props.settled && <span className="live-dot" />}
            {props.settled ? `${props.settledLabel} ✓` : props.pending}
          </span>
        )}
      </div>
    </div>
  );
}
