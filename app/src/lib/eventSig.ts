import type { Connection, PublicKey } from "@solana/web3.js";

/**
 * Finds the transaction behind an on-chain event seen by polling the room:
 * the newest successful transaction on the room account whose logs show one of
 * the given program instructions (Anchor logs "Instruction: SubmitWord"), and
 * that includes `account` when set. `skip` holds signatures already given to an
 * earlier event of the same kind, so two quick lane wins get their own links.
 *
 * The rollup can index a transaction a moment after the account changed, so
 * this retries a few times before giving up.
 */
export async function findEventSig(
  conn: Connection,
  room: PublicKey,
  want: { ix?: string[]; account?: string },
  skip: Set<string>,
): Promise<string | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    const sigs = await conn.getSignaturesForAddress(room, { limit: 20 }).catch(() => []);
    for (const s of sigs) {
      if (s.err || skip.has(s.signature)) continue;
      if (!want.ix && !want.account) return s.signature;
      if (await matches(conn, s.signature, want)) return s.signature;
    }
  }
  return null;
}

type Seen = { logs: string[]; keys: string[] };
// Busy rooms repeat the same recent signatures (crank ticks) on every lookup.
const cache = new Map<string, Seen>();

async function matches(conn: Connection, sig: string, want: { ix?: string[]; account?: string }) {
  let seen = cache.get(sig);
  if (!seen) {
    const tx = await rawTransaction(conn, sig);
    if (!tx) return false;
    seen = tx;
    if (cache.size > 300) cache.delete(cache.keys().next().value!);
    cache.set(sig, seen);
  }
  if (want.account && !seen.keys.includes(want.account)) return false;
  if (want.ix && !want.ix.some((name) => seen.logs.some((l) => l.endsWith(`Instruction: ${name}`)))) return false;
  return true;
}

/**
 * getTransaction over plain JSON-RPC. web3.js 1.x refuses newer transaction
 * versions (some wallets send v1), and only the logs and account keys are needed.
 */
async function rawTransaction(conn: Connection, sig: string): Promise<Seen | null> {
  try {
    const res = await fetch(conn.rpcEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }],
      }),
    }).then((r) => r.json());
    const tx = res?.result;
    if (!tx) return null;
    const loaded = tx.meta?.loadedAddresses ?? {};
    return {
      logs: tx.meta?.logMessages ?? [],
      keys: [...(tx.transaction?.message?.accountKeys ?? []), ...(loaded.writable ?? []), ...(loaded.readonly ?? [])],
    };
  } catch {
    return null;
  }
}
