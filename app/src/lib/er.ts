import { Connection, PublicKey } from "@solana/web3.js";
import { DELEGATION_PROGRAM_ID } from "@magicblock-labs/ephemeral-rollups-sdk";
import { BASE_RPC, ROUTER_RPC } from "./config";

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

export async function getDelegationStatus(account: PublicKey): Promise<DelegationStatus> {
  const res = await fetch(ROUTER_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getDelegationStatus", params: [account.toBase58()] }),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.result as DelegationStatus;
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
