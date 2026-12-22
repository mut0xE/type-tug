"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { GetCommitmentSignature } from "@magicblock-labs/ephemeral-rollups-sdk";
import { baseConnection, erConnectionFor } from "@/lib/er";
import { patchTx, reportEvent, reportTx } from "@/lib/txfeed";
import { findEventSig } from "@/lib/eventSig";
import { roomEvents, RoomSnapshot } from "@/lib/roomEvents";
import { loadSession, Session } from "@/lib/session";
import {
  decodeEscrow,
  decodeRoom,
  escrowPda,
  EscrowState,
  finalizeIx,
  requestWordsIx,
  RoomState,
  RoomStatus,
  ALREADY_DONE,
  AlreadyDone,
  sendWithKeypair,
  settleDirectIx,
  slotOf,
  startMatchIxs,
  WordState,
} from "@/lib/tug";

export type { Layer } from "@/lib/roomEvents";
import type { Layer } from "@/lib/roomEvents";

/**
 * Follows one room across layers. Before delegation and after undelegation the
 * room is read on base; while delegated it is read (and subscribed) on the ER the
 * router reports. Automated steps (start, word requests, finalize, settlement
 * fallback) are sent with the session key so nobody sees a wallet popup.
 *
 * Every player's browser runs the same automation, so whichever is first sends
 * each step; the other gets an "already done" note. Nobody clicks start_match.
 */
export function useRoom(room: PublicKey) {
  const { publicKey } = useWallet();
  const [state, setState] = useState<RoomState | null>(null);
  const [layer, setLayer] = useState<Layer>("base");
  const [escrowState, setEscrowState] = useState<number | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const er = useRef<Connection | null>(null);
  const inflight = useRef<Record<string, number>>({});
  const backOnBaseAt = useRef<number | null>(null);
  const lastSnapshot = useRef<RoomSnapshot | null>(null);
  const reported = useRef<Set<string>>(new Set());
  /** Signatures already linked to an event, per event kind ("lane", "words", …). */
  const usedSigs = useRef<Record<string, Set<string>>>({});

  const note = useCallback((m: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${m}`, ...l].slice(0, 30)), []);
  const session: Session | null = publicKey ? loadSession(publicKey) : null;
  const mySlot = state && publicKey ? slotOf(state, publicKey) : -1;

  // ── read loop: router decides the layer; ER gets a websocket subscription ──
  useEffect(() => {
    let alive = true;
    let sub: number | null = null;
    const apply = (data: Buffer, l: Layer) => alive && (setState(decodeRoom(data)), setLayer(l));

    async function poll() {
      try {
        const conn = await erConnectionFor(room).catch(() => null);
        if (conn) {
          if (er.current !== conn) {
            if (sub !== null && er.current) er.current.removeAccountChangeListener(sub);
            er.current = conn;
            sub = conn.onAccountChange(room, (info) => apply(info.data, "er"), { commitment: "processed" });
          }
          const info = await conn.getAccountInfo(room, "processed");
          if (info) apply(info.data, "er");
        } else {
          er.current = null;
          const info = await baseConnection.getAccountInfo(room);
          if (info) apply(info.data, "base");
        }
        const esc = await baseConnection.getAccountInfo(escrowPda(room));
        if (esc && alive) setEscrowState(decodeEscrow(esc.data).state);
      } catch (e) {
        if (alive) note(`read failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    poll();
    const t = setInterval(poll, 1000);
    return () => {
      alive = false;
      clearInterval(t);
      if (sub !== null && er.current) er.current.removeAccountChangeListener(sub);
    };
  }, [room, note]);

  /**
   * Send once per `key` per `cooldownMs`, signed by the session key. `label`
   * names the instructions in the feed, `detail` says what they do.
   */
  const fire = useCallback(
    async (
      key: string,
      conn: Connection,
      build: () => Promise<TransactionInstruction[]>,
      opts: { cooldownMs?: number; label?: string; detail?: string } = {},
    ) => {
      const { cooldownMs = 4000, label = key, detail } = opts;
      if (!session) return;
      const now = Date.now();
      if ((inflight.current[key] ?? 0) > now) return;
      inflight.current[key] = now + cooldownMs;
      try {
        // "request_words#3" → "request_words": codes are per step, not per round.
        const step = key.split("#")[0] as keyof typeof ALREADY_DONE;
        const sig = await sendWithKeypair(conn, await build(), session.signer, [], {
          label,
          detail,
          alreadyDoneCodes: ALREADY_DONE[step] ?? [],
        });
        note(`${label} ✓ ${sig.slice(0, 8)}…`);
        // finalize schedules commit + undelegate; the validator lands it on base.
        if (key === "finalize") {
          GetCommitmentSignature(sig, conn)
            .then((baseSig) => {
              reportTx({
                label: "commit + undelegate (by validator)",
                layer: "base",
                rpc: baseConnection.rpcEndpoint,
                sig: baseSig,
                detail: "The validator wrote the final room state to Solana and returned the room to the program.",
              });
              note(`commit+undelegate on base ✓ ${baseSig.slice(0, 8)}…`);
            })
            .catch((e) => note(`commit signature lookup failed: ${e instanceof Error ? e.message : e}`));
        }
      } catch (e) {
        if (e instanceof AlreadyDone) {
          note(`${label} · already done by the other player`);
          return;
        }
        note(`${label} ✗ ${e instanceof Error ? e.message.slice(0, 120) : e}`);
      }
    },
    [session, note],
  );

  // ── automation driven by state ──
  useEffect(() => {
    if (!state || !session || mySlot < 0) return;
    const payer = session.signer.publicKey;
    const now = Date.now() / 1000;

    if (layer === "er" && er.current) {
      const conn = er.current;
      if (state.status === RoomStatus.Ready) {
        fire("start_match", conn, () => startMatchIxs(payer, room, state), {
          label: "start_match + request_words",
          detail: `Starts the ${state.durationSecs / 60}-min clock, creates this room's Hydra crank (tick about every second) and asks the VRF oracle for round 1's words.`,
        });
      } else if (state.status === RoomStatus.Live) {
        const stale = state.wordState === WordState.Pending && now - state.wordRequestedAt.toNumber() > 10;
        if (state.wordState === WordState.NeedWords || stale) {
          fire(`request_words#${state.round}`, conn, async () => [await requestWordsIx(payer, room)], {
            cooldownMs: 3000,
            label: `request_words · round ${state.round}`,
            detail: `Asks MagicBlock's VRF oracle for verified randomness to draw round ${state.round}'s words.`,
          });
        }
      } else if (state.status === RoomStatus.Finished) {
        fire("finalize", conn, async () => [await finalizeIx(payer, room, state)], {
          cooldownMs: 8000,
          detail:
            "Cancels the Hydra crank and asks the validator to commit the room to Solana and undelegate it" +
            (state.teamSize === 1 ? ", then run settle_action to pay out." : "."),
        });
      }
    }

    // Back on base with a final outcome: the 1v1 post-commit action should have
    // paid out. If the escrow is still locked after a grace period (team rooms,
    // or an action that was dropped), settle directly. Idempotent on chain.
    if (layer === "base" && state.status === RoomStatus.Finished && escrowState === EscrowState.Locked) {
      backOnBaseAt.current ??= Date.now();
      const grace = state.teamSize === 1 ? 20_000 : 0;
      if (Date.now() - backOnBaseAt.current > grace) {
        fire("settle_direct", baseConnection, async () => [await settleDirectIx(room, state)], {
          cooldownMs: 15000,
          detail: "Pays the escrow out to the winners (or refunds a draw) and saves XP to every profile.",
        });
      }
    }
  }, [state, layer, escrowState, session, mySlot, room, fire]);

  // ── on-chain events done by others (opponent, VRF, crank, validator) ──
  useEffect(() => {
    if (!state) return;
    const next: RoomSnapshot = { state, layer, escrow: escrowState };
    const prev = lastSnapshot.current;
    lastSnapshot.current = next;
    // First view of the page: history before it is not replayed.
    if (!prev) return;
    for (const ev of roomEvents(prev, next)) {
      if (reported.current.has(ev.key)) continue;
      reported.current.add(ev.key);
      note(`◆ ${ev.label}: ${ev.detail}`);
      const rpc = ev.layer === "er" && er.current ? er.current.rpcEndpoint : baseConnection.rpcEndpoint;
      if (ev.tx) {
        // Show the event now; add its explorer link once the transaction is found.
        const conn = ev.tx.layer === "er" ? er.current : baseConnection;
        const id = reportEvent(ev.label, ev.layer, rpc, ev.detail);
        if (conn) {
          const group = ev.key.split("#")[0];
          findEventSig(conn, room, ev.tx, usedSigs.current[group] ?? new Set())
            .then((sig) => {
              if (!sig) return;
              (usedSigs.current[group] ??= new Set()).add(sig);
              // The link opens where the transaction lives, which can differ from the badge.
              patchTx(id, { sig, layer: ev.tx!.layer, rpc: conn.rpcEndpoint });
            })
            .catch(() => {});
        }
      } else if (ev.escrowSig) {
        // The payout/refund is the escrow's most recent transaction.
        baseConnection
          .getSignaturesForAddress(escrowPda(room), { limit: 1 })
          .then(([s]) => reportEvent(ev.label, ev.layer, rpc, ev.detail, s?.signature))
          .catch(() => reportEvent(ev.label, ev.layer, rpc, ev.detail));
      } else {
        reportEvent(ev.label, ev.layer, rpc, ev.detail);
      }
    }
  }, [state, layer, escrowState, room, note]);

  return { state, layer, escrowState, session, mySlot, er, log, note, fire };
}
