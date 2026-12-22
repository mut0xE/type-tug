import { Connection } from "@solana/web3.js";
import { BASE_RPC } from "./config";

/**
 * Every transaction the app sends (wallet or session key, base or ER) is reported
 * here so the UI can show it with an explorer link. Module-level store: the
 * toast stack subscribes, senders just call `reportTx`.
 */
export type TxLayer = "base" | "er";
export type TxEntry = {
  id: number;
  at: number;
  label: string;
  layer: TxLayer;
  /** RPC the tx went to; ER txs are only visible on explorer through it. */
  rpc: string;
  sig?: string;
  error?: string;
  /** Rejected only because another client already did this step (not a failure). */
  skipped?: string;
  /** Plain-language summary of what the transaction or event did. */
  detail?: string;
  /** "tx" = sent by this tab; "event" = seen on chain, done by someone else
   *  (the other player, the VRF oracle, the Hydra crank, the validator). */
  kind?: "tx" | "event";
};

const listeners = new Set<(all: TxEntry[]) => void>();
let entries: TxEntry[] = [];
let nextId = 1;
const MAX = 200;

export function subscribeTx(fn: (all: TxEntry[]) => void): () => void {
  listeners.add(fn);
  fn(entries);
  return () => listeners.delete(fn);
}

export function reportTx(e: Omit<TxEntry, "id" | "at">): number {
  const id = nextId++;
  entries = [{ ...e, id, at: Date.now() }, ...entries].slice(0, MAX);
  listeners.forEach((fn) => fn(entries));
  return id;
}

/** Fill in a reported entry later, e.g. once an event's signature is found. */
export function patchTx(id: number, patch: Partial<Omit<TxEntry, "id" | "at">>): void {
  if (!entries.some((e) => e.id === id)) return;
  entries = entries.map((e) => (e.id === id ? { ...e, ...patch } : e));
  listeners.forEach((fn) => fn(entries));
}

/** Record something that happened on chain without this tab sending it. Returns its entry id. */
export function reportEvent(label: string, layer: TxLayer, rpc: string, detail: string, sig?: string): number {
  return reportTx({ label, layer, rpc, detail, sig, kind: "event" });
}

/** Classify a connection: anything that is not the base RPC is an ER. */
export function layerOf(conn: Connection): TxLayer {
  return conn.rpcEndpoint === BASE_RPC ? "base" : "er";
}

/**
 * Solana Explorer link. Base txs use the devnet cluster; ER txs only exist on the
 * rollup, so explorer must be pointed at the ER RPC as a custom cluster.
 */
export function explorerTxUrl(sig: string, layer: TxLayer, rpc: string): string {
  if (layer === "base") return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
  return `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent(rpc)}`;
}

export function explorerAddressUrl(addr: string): string {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}

export const shortSig = (s: string) => `${s.slice(0, 6)}…${s.slice(-6)}`;
/** Short wallet/account form, e.g. 3SoM…4c5Q. */
export const shortAddr = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

/**
 * Wrap a wallet-adapter send (base layer): reports the signature, or the error
 * if the wallet or the chain rejects it, then rethrows.
 */
export async function trackWalletTx(
  label: string,
  connection: Connection,
  send: () => Promise<string>,
  detail?: string,
): Promise<string> {
  const rpc = connection.rpcEndpoint;
  const layer = layerOf(connection);
  let sig: string | undefined;
  try {
    sig = await send();
    const res = await connection.confirmTransaction(sig, "confirmed");
    if (res.value.err) throw new Error(JSON.stringify(res.value.err));
    reportTx({ label, layer, rpc, sig, detail });
    return sig;
  } catch (e) {
    reportTx({ label, layer, rpc, sig, detail, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
