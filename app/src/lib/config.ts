import { PublicKey } from "@solana/web3.js";
import idl from "@/idl/typing_tug.json";

/** Base layer RPC (Solana devnet through MagicBlock's RPC). */
export const BASE_RPC = process.env.NEXT_PUBLIC_BASE_RPC ?? "https://rpc.magicblock.app/devnet";
/** Router: tells us which ER a delegated account lives on (`getDelegationStatus`). */
export const ROUTER_RPC = process.env.NEXT_PUBLIC_ROUTER_RPC ?? "https://devnet-router.magicblock.app/";
/** Optional ER validator identity to pin rooms to one region (closest to your players). */
export const ER_VALIDATOR = process.env.NEXT_PUBLIC_ER_VALIDATOR
  ? new PublicKey(process.env.NEXT_PUBLIC_ER_VALIDATOR)
  : null;

/** Stakes are native SOL, stored on chain in lamports. */
export const STAKE_DECIMALS = 9;
export const STAKE_SYMBOL = "SOL";
/** Format a lamport amount for display, e.g. 0.05 SOL. */
export const fmtStake = (lamports: number) =>
  `${Number((lamports / 10 ** STAKE_DECIMALS).toFixed(4))} ${STAKE_SYMBOL}`;

export const PROGRAM_ID = new PublicKey(idl.address);

export const MODES = [1, 2, 3, 5] as const;
export const DURATIONS = [60, 180, 300] as const;

/** Session keys live this long; the wallet signs once per session. */
export const SESSION_TTL_SECS = 60 * 60;
/** One-time SOL top-up for the session signer (base-layer fees: settle, retries). */
export const SESSION_TOPUP_LAMPORTS = 10_000_000;
