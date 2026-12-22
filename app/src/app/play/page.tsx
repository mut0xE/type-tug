"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BN } from "@coral-xyz/anchor";
import { Keypair, Transaction } from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { DURATIONS, MODES, STAKE_DECIMALS, fmtStake } from "@/lib/config";
import { createRoomIx, roomPda } from "@/lib/tug";
import { loadSession, newSessionIx, saveSession } from "@/lib/session";
import type { RoomRow } from "@/app/api/rooms/route";
import { shortAddr, trackWalletTx } from "@/lib/txfeed";
import { GameHistory } from "@/components/GameHistory";
import { setMusic } from "@/lib/sfx";

export default function Play() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const router = useRouter();
  const [teamSize, setTeamSize] = useState<number>(1);
  const [duration, setDuration] = useState<number>(60);
  const [stake, setStake] = useState("0.05");
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [roomsState, setRoomsState] = useState<"loading" | "ok" | "error">(
    "loading",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [tab, setTab] = useState<"open" | "history">("open");

  useEffect(() => {
    setMusic("lobby");
    return () => setMusic("off");
  }, []);

  useEffect(() => {
    let alive = true;
    // Keep the last good list when one poll fails: a single RPC hiccup must not
    // blank the lobby.
    const load = () =>
      fetch("/api/rooms", { cache: "no-store" })
        .then(async (r) => {
          const d = await r.json();
          if (!alive) return;
          if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
          setRooms(d.rooms ?? []);
          setRoomsState("ok");
        })
        .catch(() => alive && setRoomsState("error"));
    load();
    const t = setInterval(load, 4000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);
  const openRooms = rooms.filter((r) => r.fill_deadline > now);

  async function create() {
    if (!publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const roomId = new BN(Date.now());
      const sol = Number(stake);
      if (!Number.isFinite(sol) || sol <= 0 || sol > 10)
        throw new Error("Stake must be between 0 and 10 SOL");
      const units = new BN(Math.round(sol * 10 ** STAKE_DECIMALS));
      const tx = new Transaction();
      const signers: Keypair[] = [];
      // One wallet approval: create the session key and the room together.
      let session = loadSession(publicKey);
      if (!session) {
        const fresh = await newSessionIx(publicKey);
        tx.add(fresh.ix);
        signers.push(fresh.session.signer);
        session = fresh.session;
      }
      tx.add(await createRoomIx(publicKey, roomId, teamSize, duration, units));
      const room = roomPda(publicKey, roomId);
      const detail = [
        signers.length &&
          "Session key created (no more wallet popups in matches).",
        `Room ${shortAddr(room.toBase58())} created (${teamSize}v${teamSize}, ${duration / 60} min).`,
        `You took seat A1 and deposited ${fmtStake(units.toNumber())} into the escrow.`,
        "Room pre-funded for its Hydra crank rent.",
      ]
        .filter(Boolean)
        .join(" ");
      await trackWalletTx(
        signers.length ? "create_room + session key" : "create_room",
        connection,
        () => sendTransaction(tx, connection, { signers }),
        detail,
      );
      saveSession(publicKey, session);
      router.push(`/room/${room.toBase58()}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <Link
            href="/"
            className="label-caps inline-flex items-center gap-1.5 text-fg/60 transition-colors hover:text-sun"
          >
            <span className="text-base leading-none">←</span> Home
          </Link>
          <h1 className="headline mt-2 text-4xl uppercase sm:text-5xl">
            Pick a <span className="text-gold">match</span>
          </h1>
        </div>
        <p className="max-w-sm text-sm text-dim">
          Open your own room or jump into one that&apos;s filling up.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <section className="panel overflow-hidden">
          <PanelHead title="Open a room" tag="New match" color="bg-mustard" />
          <div className="space-y-5 p-5">
            <Choice
              label="Mode"
              options={MODES}
              value={teamSize}
              onChange={setTeamSize}
              fmt={(n) => `${n}v${n}`}
            />
            <Choice
              label="Time"
              options={DURATIONS}
              value={duration}
              onChange={setDuration}
              fmt={(s) => `${s / 60} min`}
            />
            <label className="block space-y-2">
              <span className="label-caps text-fg/60">Stake per player</span>
              <div className="flex items-stretch">
                <input
                  className="w-36 rounded-l-md border-2 border-r-0 border-ink bg-night-2 px-3 py-2 font-display text-2xl text-fg outline-none focus:bg-night"
                  value={stake}
                  onChange={(e) => setStake(e.target.value)}
                  inputMode="decimal"
                />
                <span className="flex items-center rounded-r-md border-2 border-ink bg-ink px-3 font-display text-lg text-mustard">
                  SOL
                </span>
              </div>
              <span className="block text-sm text-fg/60">
                Refunded if the room is not full in 5 min.
              </span>
            </label>
            <div className="flex items-center justify-between gap-4 border-t-2 border-dashed border-white/10 pt-5">
              <div>
                <div className="label-caps text-fg/50">Winner pot</div>
                <div className="font-display text-xl">
                  {potLabel(stake, teamSize)}
                </div>
              </div>
              <button
                disabled={!publicKey || busy}
                onClick={create}
                className="btn bg-sun text-white"
              >
                {publicKey
                  ? busy
                    ? "Creating…"
                    : "Create + deposit"
                  : "Connect a wallet"}
              </button>
            </div>
            {error && <ErrorBox msg={error} />}
          </div>
        </section>

        <section className="panel flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b-[3px] border-ink bg-sky px-5 py-3 text-white">
            <div
              role="tablist"
              aria-label="Rooms"
              className="flex gap-1 rounded-lg border-2 border-ink bg-night-2 p-1"
            >
              {(["open", "history"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3 py-1 font-display text-lg tracking-wide uppercase transition-colors ${
                    tab === t
                      ? "bg-mustard text-ink shadow-[0_2px_0_var(--color-ink)]"
                      : "text-fg/60 hover:text-fg"
                  }`}
                >
                  {t === "open" ? "Open rooms" : "History"}
                </button>
              ))}
            </div>
            {tab === "open" && (
              <span className="label-caps rounded-lg border-2 border-ink bg-night-2 px-2 py-0.5 text-fg">
                {roomsState === "loading"
                  ? "loading…"
                  : `${openRooms.length} open`}
              </span>
            )}
          </div>
          {tab === "history" ? (
            <GameHistory current="" refreshKey={null} />
          ) : (
            <>
              {roomsState === "error" && (
                <p className="label-caps border-b-2 border-ink bg-loss px-4 py-2 text-white">
                  Can&apos;t reach the RPC · retrying
                </p>
              )}
              {openRooms.length === 0 ? (
                <div className="stripes-soft flex min-h-56 flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                  <p className="font-display text-2xl text-fg/30 uppercase">
                    {roomsState === "loading"
                      ? "Scanning the arena…"
                      : "No open rooms"}
                  </p>
                  <p className="text-sm text-fg/50">
                    Open a room on the left, or paste a room link.
                  </p>
                </div>
              ) : (
                <ul className="divide-y-2 divide-white/10">
                  {openRooms.map((r) => {
                    const seats = r.team_size * 2;
                    const left = Math.max(0, Math.floor(r.fill_deadline - now));
                    return (
                      <li key={r.pubkey}>
                        <Link
                          href={`/room/${r.pubkey}`}
                          className="group flex items-center gap-4 px-4 py-3 hover:bg-white/5"
                        >
                          <span className="flex h-12 w-14 shrink-0 items-center justify-center rounded-md border-2 border-ink bg-sky font-display text-lg text-white shadow-[2px_2px_0_var(--color-ink)]">
                            {r.team_size}v{r.team_size}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span className="font-display text-lg">
                                {fmtStake(r.stake)}
                              </span>
                              <span className="label-caps text-fg/50">
                                {r.duration_secs / 60} min · by{" "}
                                {shortAddr(r.creator)}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-1">
                              {Array.from({ length: seats }, (_, i) => (
                                <span
                                  key={i}
                                  className={`h-2.5 w-5 rounded-sm border-2 border-ink ${
                                    i < r.joined
                                      ? i % 2 === 0
                                        ? "bg-team-a"
                                        : "bg-team-b"
                                      : "bg-night-2"
                                  }`}
                                />
                              ))}
                              <span className="label-caps ml-2 text-fg/60">
                                {r.joined}/{seats} · closes{" "}
                                {Math.floor(left / 60)}:
                                {String(left % 60).padStart(2, "0")}
                              </span>
                            </div>
                          </div>
                          <span className="btn btn-sm bg-mustard group-hover:bg-sun group-hover:text-white">
                            Join →
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function potLabel(stake: string, teamSize: number) {
  const sol = Number(stake);
  if (!Number.isFinite(sol) || sol <= 0) return "—";
  return `${+(sol * teamSize * 2).toFixed(4)} SOL`;
}

function PanelHead(props: { title: string; tag: string; color: string }) {
  return (
    <div
      className={`flex items-center justify-between border-b-[3px] border-ink px-5 py-3 ${props.color}`}
    >
      <h2 className="font-display text-2xl tracking-wide uppercase">
        {props.title}
      </h2>
      <span className="label-caps rounded-lg border-2 border-ink bg-night-2 px-2 py-0.5 text-fg">
        {props.tag}
      </span>
    </div>
  );
}

function ErrorBox({ msg }: { msg: string }) {
  return (
    <p className="shake rounded-md border-2 border-ink bg-loss px-3 py-2 font-mono text-sm break-words text-white">
      {msg}
    </p>
  );
}

function Choice<T extends number>(props: {
  label: string;
  options: readonly T[];
  value: number;
  onChange: (v: T) => void;
  fmt: (v: T) => string;
}) {
  return (
    <div className="space-y-2">
      <span className="label-caps block text-fg/60">{props.label}</span>
      <div className="flex flex-wrap gap-2">
        {props.options.map((o) => (
          <button
            key={o}
            onClick={() => props.onChange(o)}
            aria-pressed={props.value === o}
            className="chip uppercase"
          >
            {props.fmt(o)}
          </button>
        ))}
      </div>
    </div>
  );
}
