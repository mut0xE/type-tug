/**
 * Turns two consecutive views of a room into plain-language events, so the
 * activity feed also shows what other parties did on chain: the other player
 * joining, the VRF oracle answering, the Hydra crank ending the match, the
 * validator committing the room back to Solana, the escrow paying out.
 *
 * Pure: no network. `useRoom` calls it on every poll and reports each event once.
 */

import { fmtStake } from "./config";
import { shortAddr } from "./txfeed";
import {
  EscrowState,
  isJoined,
  joinedCount,
  laneOf,
  Outcome,
  playerCount,
  RoomState,
  RoomStatus,
  seatLabel,
  WordState,
  wordToString,
} from "./tug";

export type Layer = "base" | "er";

/** What the client sees in one poll. */
export type RoomSnapshot = { state: RoomState; layer: Layer; escrow: number | null };

export type RoomEvent = {
  /** Each key is reported at most once per page load. */
  key: string;
  label: string;
  layer: Layer;
  detail: string;
  /** The escrow's latest transaction is this event's signature (payouts). */
  escrowSig?: boolean;
  /**
   * Where the transaction behind the event lives: the room's history on this
   * layer, narrowed to these program instructions (any, if left out) and, when
   * set, to transactions that include this account.
   */
  tx?: { layer: Layer; ix?: string[]; account?: string };
};

const ropeText = (rope: number) => (rope > 0 ? `+${rope}` : `${rope}`);
const teamName = (team: number) => (team === Outcome.TeamA ? "Team A" : "Team B");

export function roomEvents(prev: RoomSnapshot, next: RoomSnapshot): RoomEvent[] {
  const p = prev.state;
  const r = next.state;
  const out: RoomEvent[] = [];

  // ── lobby (Solana) ──
  for (let s = 0; s < playerCount(r); s++) {
    if (isJoined(r, s) && !isJoined(p, s)) {
      out.push({
        key: `joined#${s}`,
        label: "player joined",
        layer: "base",
        tx: { layer: "base", ix: ["JoinRoom", "CreateRoom"], account: r.players[s].toBase58() },
        detail: `${shortAddr(r.players[s].toBase58())} took seat ${seatLabel(r, s)} and deposited ${fmtStake(
          r.stake.toNumber(),
        )} into the escrow (${joinedCount(r)}/${playerCount(r)}).`,
      });
    }
  }
  if (p.status === RoomStatus.Open && r.status === RoomStatus.Ready) {
    out.push({
      key: "ready",
      label: "room full",
      layer: "base",
      detail: "Every seat is filled and paid.",
      tx: { layer: "base", ix: ["JoinRoom"] },
    });
  }

  // ── handover to the rollup ──
  if (prev.layer === "base" && next.layer === "er" && r.status !== RoomStatus.Finished) {
    out.push({
      key: "delegated",
      label: "delegated to rollup",
      layer: "er",
      // The last seat's join transaction delegates the room, on Solana.
      tx: { layer: "base", ix: ["DelegateRoom"] },
      detail: "The room now runs on the Ephemeral Rollup. The stakes stay locked in the escrow on Solana.",
    });
  }

  // ── the match (rollup) ──
  if (p.status === RoomStatus.Ready && r.status === RoomStatus.Live) {
    out.push({
      key: "live",
      label: "match started",
      layer: "er",
      tx: { layer: "er", ix: ["StartMatch"] },
      detail: `Clock started (${r.durationSecs / 60} min). Hydra crank ${shortAddr(
        r.crank.toBase58(),
      )} created: it runs tick about every second to check the timer and idle players.`,
    });
  }
  const newRound = r.round !== p.round || p.wordState !== WordState.Active;
  if (r.wordState === WordState.Active && newRound) {
    const words = Array.from({ length: r.teamSize }, (_, lane) => `"${wordToString(r.laneWords[lane])}"`);
    out.push({
      key: `words#${r.round}`,
      label: `VRF words · round ${r.round}`,
      layer: "er",
      tx: { layer: "er", ix: ["ConsumeWords"] },
      detail: `MagicBlock's VRF oracle answered with verified randomness; drawn from the word list: ${words.join(", ")}.`,
    });
  }
  // Winning the last open lane bumps `round` in the same update, so compare
  // lane winners by the round they belong to, not by `round`.
  const round = lanesRound(r);
  if (round === lanesRound(p)) {
    for (let lane = 0; lane < r.teamSize; lane++) {
      if (r.laneWinner[lane] !== 0 && p.laneWinner[lane] === 0) {
        out.push({
          key: `lane#${round}#${lane}`,
          label: `lane ${lane + 1} won`,
          layer: "er",
          tx: { layer: "er", ix: ["SubmitWord"] },
          detail: `${teamName(r.laneWinner[lane])} took lane ${lane + 1} in round ${round}. Rope now ${ropeText(r.rope)}.`,
        });
      }
    }
  }
  for (let s = 0; s < playerCount(r); s++) {
    const bit = 1 << s;
    if (r.forfeited & bit && !(p.forfeited & bit)) {
      out.push({
        key: `forfeit#${s}`,
        label: "player forfeited",
        layer: "er",
        tx: { layer: "er", ix: ["Tick"] },
        detail: `${shortAddr(r.players[s].toBase58())} (seat ${seatLabel(r, s)}, lane ${
          laneOf(r, s) + 1
        }) was idle for 30 s; the Hydra crank marked them out.`,
      });
    }
  }
  if (p.status !== RoomStatus.Finished && r.status === RoomStatus.Finished) {
    out.push({
      key: "finished",
      label: "match over",
      layer: "er",
      detail: endReason(r),
      tx: { layer: "er", ix: ["SubmitWord", "Tick"] },
    });
  }

  // ── back to Solana ──
  if (prev.layer === "er" && next.layer === "base" && r.status === RoomStatus.Finished) {
    out.push({
      key: "undelegated",
      label: "undelegated to Solana",
      layer: "base",
      // The validator's commit + undelegate is the room's latest Solana transaction.
      tx: { layer: "base" },
      detail: "The validator committed the final room state to Solana and handed the room back to the program. The crank was cancelled by finalize.",
    });
  }
  if (prev.escrow === EscrowState.Locked && next.escrow === EscrowState.Settled) {
    out.push({ key: "settled", label: "paid out", layer: "base", detail: payoutText(r), escrowSig: true });
  }
  if (prev.escrow !== EscrowState.Refunded && next.escrow === EscrowState.Refunded) {
    out.push({
      key: "refunded",
      label: "refunded",
      layer: "base",
      detail: `The room never started: each depositor got ${fmtStake(r.stake.toNumber())} back from the escrow.`,
      escrowSig: true,
    });
  }
  return out;
}

/**
 * The round `laneWinner` refers to. Once every lane is decided the program asks
 * for the next round's words (`round + 1`) but keeps the winners until they arrive.
 */
function lanesRound(r: RoomState): number {
  return r.wordState === WordState.Active ? r.round : r.round - 1;
}

/** Why a finished room ended, and who won. */
function endReason(r: RoomState): string {
  const result = r.outcome === Outcome.Draw ? "draw, stakes refunded" : `${teamName(r.outcome)} wins`;
  const rope = ropeText(r.rope);
  if (r.startedAt.isZero()) return `Never started: aborted as a ${result}.`;
  if (Math.abs(r.rope) >= r.ropeLine) return `The rope reached the line (${rope}): ${result}.`;
  if (Date.now() / 1000 >= r.endsAt.toNumber() - 2) {
    return `Time up. The Hydra crank's tick decided it by the rope (${rope}): ${result}.`;
  }
  return `Idle players forfeited (Hydra crank tick), rope at ${rope}: ${result}.`;
}

/** Who the escrow paid, and through which path. */
function payoutText(r: RoomState): string {
  const how = r.teamSize === 1 ? "settle_action (automatic, right after the commit)" : "settle_direct";
  const stake = r.stake.toNumber();
  if (r.outcome === Outcome.Draw) {
    return `Draw: each player got ${fmtStake(stake)} back from the escrow via ${how}. XP saved to profiles.`;
  }
  const start = r.outcome === Outcome.TeamA ? 0 : r.teamSize;
  const winners = r.players.slice(start, start + r.teamSize).map((k) => shortAddr(k.toBase58()));
  // Pot = stake × 2n, split over n winners = 2 × stake each.
  return `${fmtStake(stake * 2)} paid to ${winners.join(", ")} from the escrow via ${how}. XP saved to profiles.`;
}
