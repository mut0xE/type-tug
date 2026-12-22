import { NextResponse, type NextRequest } from "next/server";
import { errorPct, isJoined, Outcome, playerCount, RoomStatus } from "@/lib/tug";
import { scanRooms } from "@/lib/roomScan";

export type HistoryPlayer = {
  key: string;
  team: 0 | 1;
  words: number;
  err: number;
  xp: number;
  forfeited: boolean;
};

export type HistoryRow = {
  pubkey: string;
  team_size: number;
  duration_secs: number;
  stake: number;
  result: "win_a" | "win_b" | "draw" | "refunded";
  rope: number;
  rope_line: number;
  words: [number, number];
  players: HistoryPlayer[];
  /** Unix seconds; the scheduled end for played matches (early finishes are not recorded on chain). */
  ended_at: number;
};

const LIMIT = 40;

/**
 * GET: finished and refunded rooms, newest first. `?player=<pubkey>` keeps only
 * rooms that player sat in. Finished rooms are undelegated, so base holds their
 * final state.
 */
export async function GET(req: NextRequest) {
  const player = req.nextUrl.searchParams.get("player");
  try {
    const now = Date.now() / 1000;
    const rows: HistoryRow[] = [];
    for (const { pubkey, r } of await scanRooms()) {
      if (r.status !== RoomStatus.Finished && r.status !== RoomStatus.Refunded) continue;
      const players: HistoryPlayer[] = [];
      for (let s = 0; s < playerCount(r); s++) {
        if (!isJoined(r, s)) continue;
        players.push({
          key: r.players[s].toBase58(),
          team: s < r.teamSize ? 0 : 1,
          words: r.wordsWon[s] ?? 0,
          err: errorPct(r.keysTotal[s] ?? 0, r.keysWrong[s] ?? 0),
          xp: r.xp[s] ?? 0,
          forfeited: (r.forfeited & (1 << s)) !== 0,
        });
      }
      if (player && !players.some((p) => p.key === player)) continue;
      const played = r.status === RoomStatus.Finished && !r.startedAt.isZero();
      const result =
        r.status === RoomStatus.Refunded
          ? "refunded"
          : r.outcome === Outcome.TeamA
            ? "win_a"
            : r.outcome === Outcome.TeamB
              ? "win_b"
              : "draw";
      const sum = (t: 0 | 1) => players.filter((p) => p.team === t).reduce((a, p) => a + p.words, 0);
      rows.push({
        pubkey: pubkey.toBase58(),
        team_size: r.teamSize,
        duration_secs: r.durationSecs,
        stake: r.stake.toNumber(),
        result,
        rope: r.rope,
        rope_line: r.ropeLine,
        words: [sum(0), sum(1)],
        players,
        ended_at: Math.min(now, played ? r.endsAt.toNumber() : Math.max(r.readyAt.toNumber(), r.fillDeadline.toNumber())),
      });
    }
    rows.sort((a, b) => b.ended_at - a.ended_at);
    return NextResponse.json({ games: rows.slice(0, LIMIT) });
  } catch (e) {
    return NextResponse.json({ games: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
