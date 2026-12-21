import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { SessionTokenManager } from "@magicblock-labs/gum-sdk";
import { BN } from "@coral-xyz/anchor";
import { baseConnection } from "./er";
import { PROGRAM_ID, SESSION_TOPUP_LAMPORTS, SESSION_TTL_SECS } from "./config";

/**
 * Session keys (SessionTokenV2): the wallet signs once to authorize a browser-held
 * key for this program only, until `validUntil`. The program checks authority,
 * signer, target program and expiry on every `submit_word`.
 *
 * The secret is a temporary hot key: kept in sessionStorage (cleared with the tab),
 * never logged, never sent anywhere.
 */
export type Session = { signer: Keypair; token: PublicKey; validUntil: number };

const storageKey = (wallet: PublicKey) => `tug-session:${wallet.toBase58()}`;

function sessionProgramId(): PublicKey {
  // Read-only manager just to reach the program id/coder; it never signs.
  const manager = new SessionTokenManager(dummyWallet(), baseConnection);
  return manager.program.programId;
}

export function sessionTokenPda(authority: PublicKey, signer: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("session_token_v2"), PROGRAM_ID.toBuffer(), signer.toBuffer(), authority.toBuffer()],
    sessionProgramId(),
  )[0];
}

export function loadSession(wallet: PublicKey): Session | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(storageKey(wallet));
  if (!raw) return null;
  const { secret, validUntil } = JSON.parse(raw) as { secret: number[]; validUntil: number };
  // Leave a margin so a transaction in flight does not cross the expiry.
  if (validUntil - 60 < Date.now() / 1000) return null;
  const signer = Keypair.fromSecretKey(Uint8Array.from(secret));
  return { signer, token: sessionTokenPda(wallet, signer.publicKey), validUntil };
}

/**
 * Builds the `create_session_v2` instruction. Put it in the same transaction as
 * `join_room`/`create_room` so the player approves exactly once. The session
 * signer must also sign that transaction.
 */
export async function newSessionIx(
  wallet: PublicKey,
): Promise<{ session: Session; ix: TransactionInstruction }> {
  const signer = Keypair.generate();
  const validUntil = Math.floor(Date.now() / 1000) + SESSION_TTL_SECS;
  const manager = new SessionTokenManager(dummyWallet(), baseConnection);
  const token = sessionTokenPda(wallet, signer.publicKey);
  const ix = await manager.program.methods
    .createSessionV2(true, new BN(validUntil), new BN(SESSION_TOPUP_LAMPORTS))
    .accountsPartial({
      sessionToken: token,
      sessionSigner: signer.publicKey,
      feePayer: wallet,
      authority: wallet,
      targetProgram: PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  return { session: { signer, token, validUntil }, ix };
}

export function saveSession(wallet: PublicKey, session: Session) {
  window.sessionStorage.setItem(
    storageKey(wallet),
    JSON.stringify({ secret: Array.from(session.signer.secretKey), validUntil: session.validUntil }),
  );
}

export function clearSession(wallet: PublicKey) {
  window.sessionStorage.removeItem(storageKey(wallet));
}

function dummyWallet() {
  const kp = Keypair.generate();
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T,>(tx: T) => tx,
    signAllTransactions: async <T,>(txs: T[]) => txs,
  };
}
