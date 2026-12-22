import { PublicKey } from "@solana/web3.js";
import { utils } from "@coral-xyz/anchor";
import { baseConnection } from "./er";
import { decodeRoom, RoomState } from "./tug";
import { PROGRAM_ID } from "./config";
import idl from "@/idl/typing_tug.json";

const ROOM_DISCRIMINATOR = utils.bytes.bs58.encode(
  Buffer.from(idl.accounts.find((a) => a.name === "Room")!.discriminator),
);

/** Every Room account the program owns on base, decoded. Undecodable ones are skipped. */
export async function scanRooms(): Promise<{ pubkey: PublicKey; r: RoomState }[]> {
  const accounts = await baseConnection.getProgramAccounts(PROGRAM_ID, {
    filters: [{ memcmp: { offset: 0, bytes: ROOM_DISCRIMINATOR } }],
  });
  const out: { pubkey: PublicKey; r: RoomState }[] = [];
  for (const { pubkey, account } of accounts) {
    try {
      out.push({ pubkey, r: decodeRoom(account.data) });
    } catch {}
  }
  return out;
}
