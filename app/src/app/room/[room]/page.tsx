"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useRoom } from "@/components/useRoom";
import { fmtStake } from "@/lib/config";
import { loadSession, newSessionIx, saveSession } from "@/lib/session";
import {
  abortUnstartedIx,
  delegateRoomIx,
  errorPct,
  EscrowState,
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
import { baseConnection } from "@/lib/er";
import { trackWalletTx } from "@/lib/txfeed";

const short = (k: PublicKey) => `${k.toBase58().slice(0, 4)}…${k.toBase58().slice(-4)}`;

export default function RoomPage({ params }: { params: Promise<{ room: string }> }) {
  const { room: roomParam } = use(params);
  const room = useMemo(() => new PublicKey(roomParam), [roomParam]);
  const { state, layer, escrowState, mySlot, log } = useRoom(room);

  if (!state) return <p className="text-zinc-400">Loading room…</p>;
  return (
    <div className="space-y-6">
      <RoomHeader r={state} layer={layer} />
      {(state.status === RoomStatus.Open || state.status === RoomStatus.Ready) && (
        <Lobby room={room} r={state} layer={layer} mySlot={mySlot} escrowState={escrowState} />
      )}
      {state.status === RoomStatus.Live && <Match room={room} r={state} mySlot={mySlot} />}
      {(state.status === RoomStatus.Finished || state.status === RoomStatus.Refunded) && (
        <EndScreen r={state} mySlot={mySlot} escrowState={escrowState} layer={layer} />
      )}
      <details className="text-xs text-zinc-500">
        <summary>activity</summary>
        <ul className="mt-2 space-y-1 font-mono">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
      </details>
    </div>
  );
}

function RoomHeader({ r, layer }: { r: RoomState; layer: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <h1 className="font-mono text-2xl">
        {r.teamSize}v{r.teamSize} · {r.durationSecs / 60} min · {fmtStake(r.stake.toNumber())}
      </h1>
      <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300">
        {layer === "er" ? "ephemeral rollup" : "solana"}
      </span>
    </div>
  );
}

function Lobby(props: { room: PublicKey; r: RoomState; layer: string; mySlot: number; escrowState: number | null }) {
  const { room, r, layer, mySlot } = props;
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const now = Date.now() / 1000;
  const n = playerCount(r);
  const joined = joinedCount(r);
  const refundable =
    layer === "base" &&
    ((r.status === RoomStatus.Open && now > r.fillDeadline.toNumber()) ||
      (r.status === RoomStatus.Ready && now > Math.max(r.readyAt.toNumber(), r.fillDeadline.toNumber()) + 120));
  const abortable = layer === "er" && r.status === RoomStatus.Ready && now > r.readyAt.toNumber() + 120;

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

  return (
    <section className="space-y-4">
      <Teams r={r} mySlot={mySlot} />
      <p className="text-sm text-zinc-400">
        {r.status === RoomStatus.Open
          ? `${joined}/${n} joined · fills by ${new Date(r.fillDeadline.toNumber() * 1000).toLocaleTimeString()}`
          : layer === "er"
            ? "Room is on the rollup. Starting…"
            : "Room is full. Delegating to the rollup…"}
      </p>
      {r.status === RoomStatus.Open && mySlot < 0 && (
        <button
          onClick={join}
          disabled={!publicKey || busy}
          className="rounded-md bg-team-b px-4 py-2 font-medium text-zinc-950 disabled:opacity-40"
        >
          {busy ? "Joining…" : `Join and deposit ${fmtStake(r.stake.toNumber())}`}
        </button>
      )}
      {r.status === RoomStatus.Ready && layer === "base" && mySlot >= 0 && (
        <button onClick={retryDelegate} className="rounded-md border border-zinc-700 px-3 py-1 text-sm">
          Delegate room
        </button>
      )}
      {refundable && (
        <button onClick={refund} className="rounded-md border border-zinc-700 px-3 py-1 text-sm">
          Refund everyone
        </button>
      )}
      {abortable && (
        <button onClick={abort} className="rounded-md border border-zinc-700 px-3 py-1 text-sm">
          Cancel unstarted match (refund)
        </button>
      )}
      {err && <p className="text-sm text-red-400">{err}</p>}
    </section>
  );
}

function Teams({ r, mySlot }: { r: RoomState; mySlot: number }) {
  const n = r.teamSize;
  return (
    <div className="grid grid-cols-2 gap-4">
      {[0, 1].map((t) => (
        <ul key={t} className={`rounded-lg border p-3 ${t === 0 ? "border-team-a/40" : "border-team-b/40"}`}>
          <li className={`mb-2 text-sm ${t === 0 ? "text-team-a" : "text-team-b"}`}>Team {t === 0 ? "A" : "B"}</li>
          {Array.from({ length: n }, (_, i) => t * n + i).map((slot) => (
            <li key={slot} className="font-mono text-sm">
              lane {i(slot, n)} · {isJoined(r, slot) ? short(r.players[slot]) : "—"}
              {slot === mySlot && <span className="text-zinc-500"> (you)</span>}
              {(r.forfeited & (1 << slot)) !== 0 && <span className="text-red-400"> forfeited</span>}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
const i = (slot: number, n: number) => (slot % n) + 1;

function Rope({ r }: { r: RoomState }) {
  // rope < 0 pulls toward team A (left).
  const pct = 50 + (r.rope / r.ropeLine) * 50;
  return (
    <div className="space-y-1">
      <div className="relative h-3 rounded-full bg-zinc-800">
        <div className="absolute inset-y-0 left-0 w-1 bg-team-a" />
        <div className="absolute inset-y-0 right-0 w-1 bg-team-b" />
        <div className="absolute inset-y-0 left-1/2 w-px bg-zinc-600" />
        <div
          className="absolute -top-1.5 h-6 w-6 -translate-x-1/2 rounded-full border-2 border-zinc-100 bg-zinc-900 transition-all duration-200"
          style={{ left: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between font-mono text-xs text-zinc-500">
        <span className="text-team-a">A line</span>
        <span>rope {r.rope > 0 ? `+${r.rope}` : r.rope}</span>
        <span className="text-team-b">B line</span>
      </div>
    </div>
  );
}

function Match({ room, r, mySlot }: { room: PublicKey; r: RoomState; mySlot: number }) {
  const { publicKey } = useWallet();
  const session = publicKey ? loadSession(publicKey) : null;
  const [typed, setTyped] = useState("");
  const keys = useRef({ total: 0, wrong: 0, sinceSubmit: 0 });
  const [, force] = useState(0);
  const [clock, setClock] = useState(Date.now() / 1000);
  const erConn = useRef<import("@solana/web3.js").Connection | null>(null);
  const lane = mySlot >= 0 ? laneOf(r, mySlot) : -1;
  const word = lane >= 0 ? wordToString(r.laneWords[lane]) : "";
  const laneDone = lane >= 0 && r.laneWinner[lane] !== 0;
  const active = r.wordState === WordState.Active && !laneDone;

  useEffect(() => setTyped(""), [r.round, word]);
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
    if (!word.startsWith(next)) keys.current.wrong += 1;
    force((x) => x + 1);
    // First correct reaches the rollup first: submit the moment it matches.
    if (next === word) submit(next);
  }

  const left = Math.max(0, Math.ceil(r.endsAt.toNumber() - clock));
  return (
    <section className="space-y-6">
      <div className="flex justify-between font-mono text-sm text-zinc-400">
        <span>round {r.round}</span>
        <span>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      </div>
      <Rope r={r} />
      <div className="space-y-3 rounded-xl border border-zinc-800 p-6 text-center">
        {mySlot < 0 ? (
          <p className="text-zinc-400">Spectating</p>
        ) : r.wordState !== WordState.Active ? (
          <p className="text-zinc-400">Drawing words (VRF)…</p>
        ) : laneDone ? (
          <p className={r.laneWinner[lane] === teamOf(r, mySlot) ? "text-emerald-400" : "text-red-400"}>
            {r.laneWinner[lane] === teamOf(r, mySlot) ? "Lane won" : "Lane lost"} · waiting for other lanes
          </p>
        ) : (
          <>
            <p className="font-mono text-4xl tracking-widest">
              {word.split("").map((c, i) => (
                <span key={i} className={i < typed.length ? (typed[i] === c ? "text-emerald-400" : "text-red-400") : ""}>
                  {c}
                </span>
              ))}
            </p>
            <input
              autoFocus
              value={typed}
              onKeyDown={onKey}
              onChange={(e) => setTyped(e.target.value.toLowerCase())}
              className="w-64 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-center font-mono text-xl outline-none focus:border-team-a"
              spellCheck={false}
              autoComplete="off"
            />
          </>
        )}
        {mySlot >= 0 && (
          <p className="font-mono text-xs text-zinc-500">
            your error rate {errorPct(keys.current.total, keys.current.wrong)}% ({keys.current.wrong}/{keys.current.total})
          </p>
        )}
      </div>
      <Scoreboard r={r} mySlot={mySlot} />
    </section>
  );
}

function Scoreboard({ r, mySlot }: { r: RoomState; mySlot: number }) {
  return (
    <table className="w-full font-mono text-sm">
      <thead className="text-zinc-500">
        <tr>
          <th className="text-left">player</th>
          <th>lane</th>
          <th>words</th>
          <th>error rate</th>
          {r.status === RoomStatus.Finished && <th>XP</th>}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: playerCount(r) }, (_, s) => s).map((s) => (
          <tr key={s} className={teamOf(r, s) === Outcome.TeamA ? "text-team-a" : "text-team-b"}>
            <td>
              {short(r.players[s])}
              {s === mySlot && " (you)"}
            </td>
            <td className="text-center">{laneOf(r, s) + 1}</td>
            <td className="text-center">{r.wordsWon[s]}</td>
            <td className="text-center">{errorPct(r.keysTotal[s], r.keysWrong[s])}%</td>
            {r.status === RoomStatus.Finished && <td className="text-center">{r.xp[s]}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function EndScreen(props: { r: RoomState; mySlot: number; escrowState: number | null; layer: string }) {
  const { r, mySlot, escrowState, layer } = props;
  if (r.status === RoomStatus.Refunded) return <p className="text-zinc-300">Room did not fill. Stakes refunded.</p>;
  const title =
    r.outcome === Outcome.Draw
      ? "Draw: rope at center, stakes refunded"
      : `Team ${r.outcome === Outcome.TeamA ? "A" : "B"} wins`;
  const settlement =
    escrowState === EscrowState.Settled
      ? "Paid out on Solana ✓"
      : layer === "er"
        ? "Committing result to Solana…"
        : "Settling payout…";
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {mySlot >= 0 && r.outcome !== Outcome.Draw && (
        <p className={teamOf(r, mySlot) === r.outcome ? "text-emerald-400" : "text-zinc-400"}>
          {teamOf(r, mySlot) === r.outcome
            ? `You win ${fmtStake(r.stake.toNumber() * 2)}`
            : "You lost this one"}
        </p>
      )}
      <Rope r={r} />
      <Scoreboard r={r} mySlot={mySlot} />
      <p className="text-sm text-zinc-400">{settlement}</p>
    </section>
  );
}
