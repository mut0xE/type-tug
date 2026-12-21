import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  PublicKey,
  Signer,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID } from "@magicblock-labs/ephemeral-rollups-sdk";
import idl from "@/idl/typing_tug.json";
import type { TypingTug } from "@/idl/typing_tug";
import { baseConnection, pickValidator } from "./er";
import { layerOf, reportTx } from "./txfeed";
import { PROGRAM_ID } from "./config";

export const HYDRA_EPHEMERAL_ID = new PublicKey("eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf");
/** Delegated VRF queue: requests made on the ER must use it. */
export const EPHEMERAL_VRF_QUEUE = new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");
export const WORD_LEN = 8;

// ─── enums mirrored from programs/typing-tug/src/state.rs ───
export const RoomStatus = { Open: 0, Ready: 1, Live: 2, Finished: 3, Refunded: 4 } as const;
export const WordState = { Idle: 0, Pending: 1, Active: 2, NeedWords: 3 } as const;
export const Outcome = { Undecided: 0, TeamA: 1, TeamB: 2, Draw: 3 } as const;
export const EscrowState = { Open: 0, Locked: 1, Settled: 2, Refunded: 3 } as const;

/** Instruction builder only: it never signs, so a throwaway wallet is fine. */
export function tugProgram(connection: Connection = baseConnection): Program<TypingTug> {
  const kp = Keypair.generate();
  const wallet = {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T,>(tx: T) => tx,
    signAllTransactions: async <T,>(txs: T[]) => txs,
  };
  return new Program(idl as TypingTug, new AnchorProvider(connection, wallet, {}));
}

// ─── PDAs ───
const seed = (s: string) => Buffer.from(s);
const pda = (seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, PROGRAM_ID)[0];
export const configPda = () => pda([seed("config")]);
export const wordsPda = () => pda([seed("words")]);
export const roomPda = (creator: PublicKey, roomId: BN) =>
  pda([seed("room"), creator.toBuffer(), roomId.toArrayLike(Buffer, "le", 8)]);
export const escrowPda = (room: PublicKey) => pda([seed("escrow"), room.toBuffer()]);
export const profilePda = (who: PublicKey) => pda([seed("profile"), who.toBuffer()]);

/** Mirrors `start_match`: seed = "tick" ++ room_id (LE) ++ zeros; PDA = [b"crank", room, seed]. */
export function crankPda(room: PublicKey, roomId: BN): PublicKey {
  const crankSeed = Buffer.alloc(32);
  Buffer.from("tick").copy(crankSeed, 0);
  roomId.toArrayLike(Buffer, "le", 8).copy(crankSeed, 4);
  return PublicKey.findProgramAddressSync([seed("crank"), room.toBuffer(), crankSeed], HYDRA_EPHEMERAL_ID)[0];
}

// ─── decoded state ───
export type RoomState = {
  roomId: BN;
  creator: PublicKey;
  stake: BN;
  teamSize: number;
  durationSecs: number;
  status: number;
  players: PublicKey[];
  joined: number;
  fillDeadline: BN;
  readyAt: BN;
  startedAt: BN;
  endsAt: BN;
  rope: number;
  ropeLine: number;
  round: number;
  wordState: number;
  wordRequestedAt: BN;
  laneWords: number[][];
  laneWinner: number[];
  wordsWon: number[];
  keysTotal: number[];
  keysWrong: number[];
  forfeited: number;
  xp: number[];
  outcome: number;
  crank: PublicKey;
};

export function decodeRoom(data: Buffer): RoomState {
  return tugProgram().coder.accounts.decode("room", data) as unknown as RoomState;
}

export function decodeEscrow(data: Buffer): { state: number; stake: BN; deposits: number } {
  return tugProgram().coder.accounts.decode("escrow", data);
}

export const wordToString = (bytes: number[]) =>
  String.fromCharCode(...bytes.filter((b) => b !== 0));

export function wordToBytes(s: string): number[] {
  const out = new Array(WORD_LEN).fill(0);
  for (let i = 0; i < Math.min(s.length, WORD_LEN); i++) out[i] = s.charCodeAt(i);
  return out;
}

export const playerCount = (r: RoomState) => r.teamSize * 2;
export const isJoined = (r: RoomState, slot: number) => (r.joined & (1 << slot)) !== 0;
export const slotOf = (r: RoomState, who: PublicKey) =>
  r.players.findIndex((p, i) => i < playerCount(r) && isJoined(r, i) && p.equals(who));
export const teamOf = (r: RoomState, slot: number) => (slot < r.teamSize ? Outcome.TeamA : Outcome.TeamB);
export const laneOf = (r: RoomState, slot: number) => slot % r.teamSize;
/** Seat name for display: team letter + lane number, e.g. "A1", "B2". */
export const seatLabel = (r: RoomState, slot: number) =>
  `${slot < r.teamSize ? "A" : "B"}${laneOf(r, slot) + 1}`;
/** Next seat a joiner gets: A1, B1, A2, B2, ... (mirrors `Room::next_free_slot`). */
export function nextFreeSlot(r: RoomState): number | null {
  for (let i = 0; i < r.teamSize; i++) {
    for (const s of [i, r.teamSize + i]) if (!isJoined(r, s)) return s;
  }
  return null;
}
export const joinedCount = (r: RoomState) =>
  Array.from({ length: playerCount(r) }, (_, i) => isJoined(r, i)).filter(Boolean).length;
export const errorPct = (total: number, wrong: number) =>
  total === 0 ? 0 : Math.floor((Math.min(wrong, total) * 100) / total);

// ─── base-layer instructions (wallet signs) ───

export async function createRoomIx(
  creator: PublicKey,
  roomId: BN,
  teamSize: number,
  durationSecs: number,
  stake: BN,
): Promise<TransactionInstruction> {
  const room = roomPda(creator, roomId);
  return tugProgram()
    .methods.createRoom(roomId, teamSize, durationSecs, stake)
    .accountsPartial({
      creator,
      room,
      escrow: escrowPda(room),
      profile: profilePda(creator),
    })
    .instruction();
}

export async function joinRoomIx(player: PublicKey, room: PublicKey) {
  return tugProgram()
    .methods.joinRoom()
    .accountsPartial({
      player,
      room,
      escrow: escrowPda(room),
      profile: profilePda(player),
    })
    .instruction();
}

/** Base layer. Locks escrow and delegates the room to the ER picked at runtime (see `pickValidator`). */
export async function delegateRoomIx(payer: PublicKey, room: PublicKey, r: Pick<RoomState, "creator" | "roomId">) {
  return tugProgram()
    .methods.delegateRoom(r.creator, r.roomId)
    .accountsPartial({
      payer,
      room,
      escrow: escrowPda(room),
      validator: await pickValidator(),
    })
    .instruction();
}

/** Base layer, permissionless. Refund depositors of a room that never started. */
export async function refundIx(room: PublicKey, r: RoomState) {
  const wallets = r.players
    .map((p, i) => ({ p, i }))
    .filter(({ i }) => i < playerCount(r) && isJoined(r, i))
    .map(({ p }) => ({ pubkey: p, isSigner: false, isWritable: true }));
  return tugProgram()
    .methods.refundUnfilled()
    .accountsPartial({ room, escrow: escrowPda(room) })
    .remainingAccounts(wallets)
    .instruction();
}

/** Base layer, permissionless. Pays out and writes XP once the room is back on base. */
export async function settleDirectIx(room: PublicKey, r: RoomState) {
  const players = r.players.slice(0, playerCount(r));
  const wallets = players.map((p) => ({ pubkey: p, isSigner: false, isWritable: true }));
  const profiles = players.map((p) => ({ pubkey: profilePda(p), isSigner: false, isWritable: true }));
  return tugProgram()
    .methods.settleDirect()
    .accountsPartial({ room, escrow: escrowPda(room) })
    .remainingAccounts([...wallets, ...profiles])
    .instruction();
}

// ─── ER instructions (session key signs; no wallet popup) ───

export async function startMatchIxs(payer: PublicKey, room: PublicKey, r: RoomState) {
  const program = tugProgram();
  const start = await program.methods
    .startMatch()
    .accountsPartial({
      payer,
      room,
      crank: crankPda(room, r.roomId),
      vault: EPHEMERAL_VAULT_ID,
      magicProgram: MAGIC_PROGRAM_ID,
      hydraProgram: HYDRA_EPHEMERAL_ID,
    })
    .instruction();
  return [start, await requestWordsIx(payer, room)];
}

export async function requestWordsIx(payer: PublicKey, room: PublicKey) {
  return tugProgram()
    .methods.requestWords()
    .accountsPartial({ payer, room, wordList: wordsPda(), oracleQueue: EPHEMERAL_VRF_QUEUE })
    .instruction();
}

export async function submitWordIx(args: {
  signer: PublicKey;
  room: PublicKey;
  sessionToken: PublicKey | null;
  slot: number;
  round: number;
  typed: string;
  keysTotal: number;
  keysWrong: number;
}) {
  return tugProgram()
    .methods.submitWord(
      args.slot,
      args.round,
      wordToBytes(args.typed),
      Math.min(args.typed.length, 255),
      args.keysTotal,
      args.keysWrong,
    )
    .accountsPartial({ signer: args.signer, room: args.room, sessionToken: args.sessionToken })
    .instruction();
}

export async function finalizeIx(payer: PublicKey, room: PublicKey, r: RoomState) {
  return tugProgram()
    .methods.finalize()
    .accountsPartial({
      payer,
      room,
      crank: r.crank.equals(PublicKey.default) ? crankPda(room, r.roomId) : r.crank,
      vault: EPHEMERAL_VAULT_ID,
      hydraProgram: HYDRA_EPHEMERAL_ID,
      programId: PROGRAM_ID,
    })
    .instruction();
}

export async function abortUnstartedIx(payer: PublicKey, room: PublicKey) {
  return tugProgram().methods.abortUnstarted().accountsPartial({ payer, room }).instruction();
}

// ─── sending ───

/**
 * Thrown instead of a failure when the program rejected a step only because
 * another client (usually the opponent's browser) already did it.
 */
export class AlreadyDone extends Error {}

/** The custom program error code in a simulation message or on-chain error, if any. */
export function customErrorCode(err: string): number | null {
  const hex = err.match(/custom program error: 0x([0-9a-f]+)/i);
  if (hex) return parseInt(hex[1], 16);
  const dec = err.match(/"Custom":(\d+)/);
  return dec ? Number(dec[1]) : null;
}

/**
 * Error codes that mean "this step was already done by someone else". Every
 * player's browser automates the same steps, so the slower one gets these.
 */
export const ALREADY_DONE = {
  /** TugError::NotReady: the room is already Live. */
  start_match: [6008],
  /** Anchor AccountOwnedByWrongProgram: the room is already committed/undelegating. */
  finalize: [3007],
  /** TugError::BadEscrowState: the escrow is already settled. */
  settle_direct: [6019],
} satisfies Record<string, number[]>;

/**
 * Send with a local keypair (the session signer) as fee payer. Preflight stays
 * on: on the ER, skipPreflight would only hide the execution error.
 *
 * `label` names the instructions, `detail` says what they do in plain words.
 * If the program rejects it with one of `alreadyDoneCodes`, it is reported as
 * skipped and `AlreadyDone` is thrown instead of a failure.
 */
export async function sendWithKeypair(
  connection: Connection,
  ixs: TransactionInstruction[],
  feePayer: Signer,
  extraSigners: Signer[] = [],
  opts: { label?: string; detail?: string; alreadyDoneCodes?: number[] } = {},
): Promise<string> {
  const { label = "tx", detail, alreadyDoneCodes = [] } = opts;
  const layer = layerOf(connection);
  const rpc = connection.rpcEndpoint;
  let sig: string | undefined;
  let error: string;
  try {
    const tx = new Transaction().add(...ixs);
    tx.feePayer = feePayer.publicKey;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx.sign(feePayer, ...extraSigners);
    sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false });
    const res = await connection.confirmTransaction(sig, "confirmed");
    if (!res.value.err) {
      reportTx({ label, layer, rpc, sig, detail });
      return sig;
    }
    error = JSON.stringify(res.value.err);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const code = customErrorCode(error);
  if (code !== null && alreadyDoneCodes.includes(code)) {
    reportTx({ label, layer, rpc, sig, detail, skipped: "already done by the other player" });
    throw new AlreadyDone(`${label} already done by the other player`);
  }
  reportTx({ label, layer, rpc, sig, detail, error });
  throw new Error(sig ? `${label} failed on chain: ${error}` : error);
}
