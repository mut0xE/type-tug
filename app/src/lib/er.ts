import { Connection, PublicKey } from "@solana/web3.js";
import { DELEGATION_PROGRAM_ID } from "@magicblock-labs/ephemeral-rollups-sdk";
import { BASE_RPC, ER_ENDPOINT, ROUTER_RPC } from "./config";

/**
 * Dual connections. Base: init, join, delegate, refund, settle.
 * ER (discovered per room through the router): start, words, submit, finalize.
 */
export const baseConnection = new Connection(BASE_RPC, "confirmed");

export type DelegationStatus = {
  isDelegated: boolean;
  fqdn?: string;
  delegationRecord?: { authority: string; owner: string; delegationSlot: number; lamports: number };
};

async function rpc<T>(url: string, method: string, params: unknown[] = [], timeoutMs = 5_000): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.result as T;
}

export const getDelegationStatus = (account: PublicKey) =>
  rpc<DelegationStatus>(ROUTER_RPC, "getDelegationStatus", [account.toBase58()]);

/** An ER the router knows about. */
export type ErRoute = { identity: string; fqdn: string; countryCode?: string; blockTimeMs?: number };

/** Every ER the router can route to, with its validator identity. */
export const getRoutes = () => rpc<ErRoute[]>(ROUTER_RPC, "getRoutes");

/** Validator identity of one ER endpoint, asked from the endpoint itself. */
export async function getErIdentity(fqdn: string): Promise<PublicKey> {
  const { identity } = await rpc<{ identity: string }>(fqdn, "getIdentity");
  return new PublicKey(identity);
}

/** Round-trip time to an ER, and its identity as it reports it. */
async function probe(route: ErRoute): Promise<{ route: ErRoute; ms: number } | null> {
  const t0 = performance.now();
  try {
    const id = await getErIdentity(route.fqdn);
    // Skip an ER that does not report the identity the router advertises for it.
    return id.toBase58() === route.identity ? { route, ms: performance.now() - t0 } : null;
  } catch {
    return null;
  }
}

let validatorPick: Promise<PublicKey | null> | null = null;

/**
 * Validator to delegate rooms to, discovered at runtime (never hardcoded):
 * - NEXT_PUBLIC_ER_ENDPOINT set: that endpoint's own identity.
 * - otherwise: the router's ER with the lowest round trip from this client.
 * Null if discovery fails; the delegation program then uses its default validator.
 * Cached per page load; a failed lookup is retried on the next call.
 */
export function pickValidator(): Promise<PublicKey | null> {
  validatorPick ??= (async () => {
    if (ER_ENDPOINT) return getErIdentity(ER_ENDPOINT);
    const results = await Promise.all((await getRoutes()).map(probe));
    const live = results.filter((r): r is NonNullable<typeof r> => r !== null).sort((a, b) => a.ms - b.ms);
    return live.length ? new PublicKey(live[0].route.identity) : null;
  })().catch((e) => {
    console.warn("ER validator discovery failed; using the delegation program default", e);
    validatorPick = null;
    return null;
  });
  return validatorPick;
}

const erCache = new Map<string, Connection>();

/** Connection to the ER that currently holds `account`, or null if it is not delegated. */
export async function erConnectionFor(account: PublicKey): Promise<Connection | null> {
  const status = await getDelegationStatus(account);
  if (!status.isDelegated || !status.fqdn) return null;
  const http = status.fqdn.startsWith("http") ? status.fqdn : `https://${status.fqdn}`;
  let conn = erCache.get(http);
  if (!conn) {
    conn = new Connection(http, {
      commitment: "confirmed",
      wsEndpoint: http.replace(/^http/, "ws"),
    });
    erCache.set(http, conn);
  }
  return conn;
}

/**
 * Poll until the router, base owner and (if delegated) the ER agree on the
 * expected state. Delegation and undelegation propagate asynchronously.
 */
export async function waitForDelegation(
  account: PublicKey,
  wantDelegated: boolean,
  timeoutMs = 30_000,
): Promise<Connection | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [status, baseInfo] = await Promise.all([
      getDelegationStatus(account).catch(() => null),
      baseConnection.getAccountInfo(account),
    ]);
    const baseDelegated = !!baseInfo?.owner.equals(DELEGATION_PROGRAM_ID);
    if (status && status.isDelegated === wantDelegated && baseDelegated === wantDelegated) {
      return wantDelegated ? erConnectionFor(account) : null;
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`timed out waiting for ${account.toBase58()} delegated=${wantDelegated}`);
}
