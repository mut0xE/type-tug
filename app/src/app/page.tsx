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

export default function Lobby() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const router = useRouter();
  const [teamSize, setTeamSize] = useState<number>(1);
  const [duration, setDuration] = useState<number>(60);
  const [stake, setStake] = useState("0.05");
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = () =>
      fetch("/api/rooms")
        .then((r) => r.json())
        .then((d) => setRooms(d.rooms ?? []))
        .catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  async function create() {
    if (!publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const roomId = new BN(Date.now());
      const sol = Number(stake);
      if (!Number.isFinite(sol) || sol <= 0 || sol > 10) throw new Error("Stake must be between 0 and 10 SOL");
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
        signers.length && "Session key created (no more wallet popups in matches).",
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
    <div className="space-y-10">
      <section className="space-y-2">
        <h1 className="text-3xl font-semibold">Typing tug-of-war</h1>
        <p className="text-zinc-400">
          Stake SOL, race to type the word, pull the rope. Words are drawn by verifiable randomness; the match
          runs on a MagicBlock Ephemeral Rollup and pays out on Solana.
        </p>
      </section>

      <section className="space-y-4 rounded-xl border border-zinc-800 p-5">
        <h2 className="text-lg font-medium">Create a room</h2>
        <Choice label="Mode" options={MODES} value={teamSize} onChange={setTeamSize} fmt={(n) => `${n}v${n}`} />
        <Choice label="Time" options={DURATIONS} value={duration} onChange={setDuration} fmt={(s) => `${s / 60} min`} />
        <label className="flex items-center gap-3">
          <span className="w-16 text-sm text-zinc-400">Stake</span>
          <input
            className="w-28 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono"
            value={stake}
            onChange={(e) => setStake(e.target.value)}
            inputMode="decimal"
          />
          <span className="text-sm text-zinc-400">SOL per player · refunded if not full in 5 min</span>
        </label>
        <button
          disabled={!publicKey || busy}
          onClick={create}
          className="rounded-md bg-team-a px-4 py-2 font-medium text-zinc-950 disabled:opacity-40"
        >
          {publicKey ? (busy ? "Creating…" : "Create and deposit") : "Connect a wallet"}
        </button>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Open rooms</h2>
        {rooms.length === 0 && <p className="text-sm text-zinc-500">No open rooms. Create one or paste a room link.</p>}
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {rooms.map((r) => (
            <li key={r.pubkey}>
              <Link href={`/room/${r.pubkey}`} className="flex items-center justify-between px-4 py-3 hover:bg-zinc-900">
                <span className="font-mono">
                  {r.team_size}v{r.team_size} · {r.duration_secs / 60} min
                </span>
                <span className="text-zinc-400">
                  {fmtStake(r.stake)} · {r.joined}/{r.team_size * 2}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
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
    <div className="flex items-center gap-3">
      <span className="w-16 text-sm text-zinc-400">{props.label}</span>
      {props.options.map((o) => (
        <button
          key={o}
          onClick={() => props.onChange(o)}
          className={`rounded-md border px-3 py-1 font-mono text-sm ${
            props.value === o ? "border-team-a text-team-a" : "border-zinc-700 text-zinc-300"
          }`}
        >
          {props.fmt(o)}
        </button>
      ))}
    </div>
  );
}
