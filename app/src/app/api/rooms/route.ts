import { NextResponse } from "next/server";
import { utils } from "@coral-xyz/anchor";
import { baseConnection } from "@/lib/er";
import { decodeRoom, joinedCount, RoomStatus } from "@/lib/tug";
import { PROGRAM_ID } from "@/lib/config";
import idl from "@/idl/typing_tug.json";

export type RoomRow = {
  pubkey: string;
  creator: string;
  team_size: number;
  duration_secs: number;
  stake: number;
  joined: number;
  fill_deadline: number;
};

const ROOM_DISCRIMINATOR = utils.bytes.bs58.encode(
  Buffer.from(idl.accounts.find((a) => a.name === "Room")!.discriminator),
);

/** GET: open, unexpired rooms for the lobby, read straight from the program's accounts. */
export async function GET() {
  try {
    const accounts = await baseConnection.getProgramAccounts(PROGRAM_ID, {
      filters: [{ memcmp: { offset: 0, bytes: ROOM_DISCRIMINATOR } }],
    });
    const now = Date.now() / 1000;
    const rooms: RoomRow[] = [];
    for (const { pubkey, account } of accounts) {
      let r;
      try {
        r = decodeRoom(account.data);
      } catch {
        continue;
      }
      if (r.status !== RoomStatus.Open || r.fillDeadline.toNumber() <= now) continue;
      rooms.push({
        pubkey: pubkey.toBase58(),
        creator: r.creator.toBase58(),
        team_size: r.teamSize,
        duration_secs: r.durationSecs,
        stake: r.stake.toNumber(),
        joined: joinedCount(r),
        fill_deadline: r.fillDeadline.toNumber(),
      });
    }
    rooms.sort((a, b) => b.fill_deadline - a.fill_deadline);
    return NextResponse.json({ rooms: rooms.slice(0, 50) });
  } catch (e) {
    return NextResponse.json({ rooms: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
