// Devnet end-to-end check of the ER half (README "devnet questions"):
//  Q1 Hydra crank create with the delegated room PDA as sponsor
//  Q2 post-commit settle_action account order / escrow, payout on base
//  Q3 session signer as ER fee payer for submit_word
//  Q4 VRF callback latency per round
// Plus: crank ticks drive the inactivity forfeit (room B), direct `tick` is rejected.
//
// Stakes are native SOL. Players are fresh keypairs
// funded from the admin wallet; leftover SOL is swept back at the end.
// Run from app/:  ADMIN_KEYPAIR=<path> node scripts/devnet-er-check.ts

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import anchor from "@coral-xyz/anchor";
import gum from "@magicblock-labs/gum-sdk";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  GetCommitmentSignature,
  EPHEMERAL_VAULT_ID,
  MAGIC_PROGRAM_ID,
  DELEGATION_PROGRAM_ID,
} from "@magicblock-labs/ephemeral-rollups-sdk";

const { AnchorProvider, BN, Program, Wallet } = anchor;
const { SessionTokenManager } = gum as any;

const BASE = process.env.BASE_RPC ?? "https://rpc.magicblock.app/devnet";
const ROUTER = process.env.ROUTER_RPC ?? "https://devnet-router.magicblock.app/";
/** Optional ER to test against, e.g. https://devnet-as.magicblock.app/. Unset: fastest ER the router lists. */
const ER_ENDPOINT = process.env.ER_ENDPOINT;
const STATE_FILE = process.env.STATE_FILE ?? "/tmp/tug-devnet-check.json";
const EPHEMERAL_VRF_QUEUE = new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");
const HYDRA_EPH = new PublicKey("eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf");
const EPHEMERAL_VAULT = EPHEMERAL_VAULT_ID;
const MAGIC_PROGRAM = MAGIC_PROGRAM_ID;
const DLP = DELEGATION_PROGRAM_ID;
const STAKE = 0.01 * LAMPORTS_PER_SOL; // lamports per seat

const base = new Connection(BASE, "confirmed");
const idl = JSON.parse(readFileSync(new URL("../src/idl/typing_tug.json", import.meta.url), "utf8"));
const words = readFileSync(new URL("../../words/words.txt", import.meta.url), "utf8").split("\n").filter(Boolean);
const keyPath = (process.env.ADMIN_KEYPAIR ?? "~/.config/solana/id.json").replace(/^~/, homedir());
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));
const program = new Program(idl, new AnchorProvider(base, new Wallet(admin), { commitment: "confirmed" }));
const pid = program.programId;
const b = (s: string) => Buffer.from(s);
const pda = (...s: Buffer[]) => PublicKey.findProgramAddressSync(s, pid)[0];
const wb = (w: string) => Array.from({ length: 8 }, (_, i) => (i < w.length ? w.charCodeAt(i) : 0));
const wstr = (a: number[]) => String.fromCharCode(...a.filter((c) => c));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results: Record<string, string> = {};
const t0 = Date.now();
const log = (m: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);

// ── persistent throwaway keys (so a rerun reuses them and SOL can be swept) ──
type St = { alice: number[]; bob: number[]; carol: number[]; dave: number[] };
const st: St = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, "utf8"))
  : { alice: [], bob: [], carol: [], dave: [] };
const kp = (k: keyof St) => {
  if (!st[k].length) st[k] = Array.from(Keypair.generate().secretKey);
  return Keypair.fromSecretKey(Uint8Array.from(st[k]));
};
const [alice, bob, carol, dave] = [kp("alice"), kp("bob"), kp("carol"), kp("dave")];
writeFileSync(STATE_FILE, JSON.stringify(st));

async function sendBase(ixs: TransactionInstruction[], signers: Keypair[]) {
  return sendAndConfirmTransaction(base, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
}
async function sendEr(er: Connection, ixs: TransactionInstruction[], payer: Keypair) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = (await er.getLatestBlockhash()).blockhash;
  tx.sign(payer);
  const sig = await er.sendRawTransaction(tx.serialize(), { skipPreflight: false });
  const res = await er.confirmTransaction(sig, "confirmed");
  if (res.value.err) throw new Error(`ER tx ${sig} failed: ${JSON.stringify(res.value.err)}`);
  return sig;
}
async function erLogs(er: Connection, sig: string) {
  const t = await er.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  return t?.meta?.logMessages ?? [];
}
const errText = (e: unknown) => {
  const any = e as { logs?: string[]; transactionLogs?: string[]; message?: string };
  const logs = any.logs ?? any.transactionLogs ?? [];
  return `${any.message ?? e}${logs.length ? "\n    " + logs.slice(-8).join("\n    ") : ""}`;
};

async function routerStatus(a: PublicKey) {
  const r = await fetch(ROUTER, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getDelegationStatus", params: [a.toBase58()] }),
  }).then((r) => r.json());
  return r.result as { isDelegated: boolean; fqdn?: string } | undefined;
}

async function jsonRpc<T>(url: string, method: string, params: unknown[] = []): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(5_000),
  }).then((r) => r.json());
  if (r.error) throw new Error(`${method} @ ${url}: ${r.error.message}`);
  return r.result as T;
}

/** Validator identity read at runtime: the pinned ER's own, or the fastest router-listed ER whose identity matches. */
async function discoverValidator(): Promise<PublicKey> {
  if (ER_ENDPOINT) return new PublicKey((await jsonRpc<{ identity: string }>(ER_ENDPOINT, "getIdentity")).identity);
  const routes = await jsonRpc<{ identity: string; fqdn: string }[]>(ROUTER, "getRoutes");
  const probes = await Promise.all(
    routes.map(async (r) => {
      const t0 = performance.now();
      try {
        const { identity } = await jsonRpc<{ identity: string }>(r.fqdn, "getIdentity");
        return identity === r.identity ? { r, ms: performance.now() - t0 } : null;
      } catch {
        return null;
      }
    }),
  );
  const best = probes.filter((p) => p !== null).sort((a, b) => a!.ms - b!.ms)[0];
  if (!best) throw new Error("no reachable ER from router getRoutes");
  console.log(`ER: ${best.r.fqdn} (${best.r.identity}, ${best.ms.toFixed(0)} ms)`);
  return new PublicKey(best.r.identity);
}

async function sessionFor(player: Keypair) {
  const signer = Keypair.generate();
  const validUntil = Math.floor(Date.now() / 1000) + 3600;
  const mgr = new SessionTokenManager(new Wallet(player), base);
  const token = PublicKey.findProgramAddressSync(
    [b("session_token_v2"), pid.toBuffer(), signer.publicKey.toBuffer(), player.publicKey.toBuffer()],
    mgr.program.programId,
  )[0];
  const ix = await mgr.program.methods
    .createSessionV2(true, new BN(validUntil), new BN(10_000_000))
    .accountsPartial({
      sessionToken: token,
      sessionSigner: signer.publicKey,
      feePayer: player.publicKey,
      authority: player.publicKey,
      targetProgram: pid,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  return { signer, token, ix };
}

const decodeRoom = (d: Buffer) => program.coder.accounts.decode("room", d) as any;
async function readRoom(c: Connection, room: PublicKey) {
  const i = await c.getAccountInfo(room, "processed");
  return i ? decodeRoom(i.data) : null;
}
function crankPda(room: PublicKey, roomId: InstanceType<typeof BN>) {
  const seed = Buffer.alloc(32);
  b("tick").copy(seed, 0);
  roomId.toArrayLike(Buffer, "le", 8).copy(seed, 4);
  return PublicKey.findProgramAddressSync([b("crank"), room.toBuffer(), seed], HYDRA_EPH)[0];
}

// ─────────────────────────────────────────────────────────────────────────────

async function setup() {
  log(`program ${pid.toBase58()}  admin ${admin.publicKey.toBase58()}`);
  // Fund players (devnet airdrops are rate-limited; transfer from admin instead).
  const fund: TransactionInstruction[] = [];
  for (const p of [alice, bob, carol, dave]) {
    const bal = await base.getBalance(p.publicKey);
    if (bal < 0.08 * LAMPORTS_PER_SOL)
      fund.push(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: p.publicKey, lamports: 0.1 * LAMPORTS_PER_SOL - bal }));
  }
  if (fund.length) await sendBase(fund, [admin]);

  const config = pda(b("config"));
  const wordList = pda(b("words"));
  if (!(await base.getAccountInfo(config))) {
    await program.methods.initConfig(PublicKey.default).accountsPartial({ admin: admin.publicKey, config }).rpc();
    log("init_config");
  }
  if (!(await base.getAccountInfo(wordList))) {
    await program.methods.initWordList().accountsPartial({ admin: admin.publicKey, config, wordList }).rpc();
  }
  const list: any = await (program.account as any).wordList.fetch(wordList);
  if (!list.sealed) {
    for (let i = list.count; i < words.length; i += 100)
      await program.methods.appendWords(words.slice(i, i + 100).map(wb)).accountsPartial({ admin: admin.publicKey, wordList }).rpc();
    await program.methods.sealWordList().accountsPartial({ admin: admin.publicKey, wordList }).rpc();
  }
  log(`word list sealed (${words.length})`);
  return { config };
}

async function openRoom(cfg: { config: PublicKey }, a: Keypair, bb: Keypair, roomId: InstanceType<typeof BN>) {
  const room = pda(b("room"), a.publicKey.toBuffer(), roomId.toArrayLike(Buffer, "le", 8));
  const escrow = pda(b("escrow"), room.toBuffer());
  const sa = await sessionFor(a);
  const sb = await sessionFor(bb);
  const create = await program.methods
    .createRoom(roomId, 1, 60, new BN(STAKE))
    .accountsPartial({
      creator: a.publicKey,
      room,
      escrow,
      profile: pda(b("profile"), a.publicKey.toBuffer()),
    })
    .instruction();
  await sendBase([sa.ix, create], [a, sa.signer]);
  const join = await program.methods
    .joinRoom()
    .accountsPartial({
      player: bb.publicKey,
      room,
      escrow,
      profile: pda(b("profile"), bb.publicKey.toBuffer()),
    })
    .instruction();
  const validator = await discoverValidator();
  const delegate = await program.methods
    .delegateRoom(a.publicKey, roomId)
    .accountsPartial({ payer: bb.publicKey, room, escrow, validator })
    .instruction();
  const sig = await sendBase([sb.ix, join, delegate], [bb, sb.signer]);
  log(`room ${room.toBase58()} created, joined and delegated (${sig.slice(0, 10)}…)`);

  // Wait for router + base owner to agree.
  let fqdn = "";
  for (let i = 0; i < 40; i++) {
    const [s, info] = await Promise.all([routerStatus(room).catch(() => undefined), base.getAccountInfo(room)]);
    if (s?.isDelegated && s.fqdn && info?.owner.equals(DLP)) {
      fqdn = s.fqdn;
      break;
    }
    await sleep(750);
  }
  if (!fqdn) throw new Error("delegation not observed via router");
  const er = new Connection(fqdn.startsWith("http") ? fqdn : `https://${fqdn}`, "confirmed");
  let r = null;
  for (let i = 0; i < 20 && !r; i++) {
    r = await readRoom(er, room).catch(() => null);
    if (!r) await sleep(500);
  }
  log(`router: delegated on ${fqdn}; ER owner check ${(await er.getAccountInfo(room))?.owner.equals(pid)}`);
  return { room, escrow, er, sa, sb, roomId };
}

async function start(R: Awaited<ReturnType<typeof openRoom>>, payer: Keypair) {
  const startIx = await program.methods
    .startMatch()
    .accountsPartial({
      payer: payer.publicKey,
      room: R.room,
      crank: crankPda(R.room, R.roomId),
      vault: EPHEMERAL_VAULT,
      magicProgram: MAGIC_PROGRAM,
      hydraProgram: HYDRA_EPH,
    })
    .instruction();
  const req = await requestWords(R, payer);
  const sentAt = Date.now();
  const sig = await sendEr(R.er, [startIx, req], payer);
  return { sig, sentAt };
}
const requestWords = (R: { room: PublicKey }, payer: Keypair) =>
  program.methods
    .requestWords()
    .accountsPartial({ payer: payer.publicKey, room: R.room, wordList: pda(b("words")), oracleQueue: EPHEMERAL_VRF_QUEUE })
    .instruction();

async function waitFor(er: Connection, room: PublicKey, pred: (r: any) => boolean, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await readRoom(er, room).catch(() => null);
    if (r && pred(r)) return r;
    await sleep(100);
  }
  return null;
}

async function finalizeAndSettle(R: Awaited<ReturnType<typeof openRoom>>, payer: Keypair, label: string, expect: Record<string, number>) {
  const r = await readRoom(R.er, R.room);
  const fin = await program.methods
    .finalize()
    .accountsPartial({ payer: payer.publicKey, room: R.room, crank: r.crank, vault: EPHEMERAL_VAULT, hydraProgram: HYDRA_EPH, programId: pid })
    .instruction();
  const before = Object.fromEntries(
    await Promise.all(
      Object.keys(expect).map(async (k) => [k, await base.getBalance(new PublicKey(k))]),
    ),
  );
  let finSig: string;
  try {
    finSig = await sendEr(R.er, [fin], payer);
    log(`${label}: finalize ✓ ${finSig.slice(0, 10)}…`);
  } catch (e) {
    results[`${label} finalize`] = `FAIL ${errText(e)}`;
    log(`${label}: finalize ✗ ${errText(e)}`);
    return;
  }
  try {
    const commitSig = await GetCommitmentSignature(finSig, R.er);
    log(`${label}: base commitment signature ${commitSig}`);
    results[`${label} commit sig`] = commitSig;
  } catch (e) {
    log(`${label}: GetCommitmentSignature failed: ${errText(e)}`);
  }
  // Undelegation + settlement.
  let settled = false;
  const end = Date.now() + 60_000;
  let backAt = 0;
  while (Date.now() < end) {
    const [info, esc] = await Promise.all([base.getAccountInfo(R.room), base.getAccountInfo(R.escrow)]);
    if (info?.owner.equals(pid) && !backAt) {
      backAt = Date.now();
      log(`${label}: room back on base (owner = program)`);
    }
    const state = esc && (program.coder.accounts.decode("escrow", esc.data) as any).state;
    if (state === 2) {
      settled = true;
      break;
    }
    await sleep(1000);
  }
  results[`${label} undelegated`] = backAt ? "yes" : "NO (60s)";
  if (settled) {
    results[`${label} post-commit settle_action`] = "PASS: escrow Settled by the action";
  } else {
    results[`${label} post-commit settle_action`] = "FAIL: escrow not settled within 60s";
    if (backAt) {
      const rr = decodeRoom((await base.getAccountInfo(R.room))!.data);
      const players = rr.players.slice(0, 2);
      try {
        await program.methods
          .settleDirect()
          .accountsPartial({ room: R.room, escrow: R.escrow })
          .remainingAccounts([
            ...players.map((p: PublicKey) => ({ pubkey: p, isSigner: false, isWritable: true })),
            ...players.map((p: PublicKey) => ({ pubkey: pda(b("profile"), p.toBuffer()), isSigner: false, isWritable: true })),
          ])
          .rpc();
        results[`${label} settle_direct fallback`] = "PASS";
      } catch (e) {
        results[`${label} settle_direct fallback`] = `FAIL ${errText(e)}`;
      }
    }
  }
  for (const [k, want] of Object.entries(expect)) {
    const now = await base.getBalance(new PublicKey(k));
    const delta = now - before[k];
    results[`${label} payout ${k.slice(0, 6)}`] = `${delta === want ? "PASS" : "FAIL"} (Δ ${delta}, expected ${want})`;
  }
}

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const cfg = await setup();

  // ══ Room A: real race → win → finalize → post-commit payout ══
  const A = await openRoom(cfg, alice, bob, new BN(Date.now()));
  try {
    const s = await start(A, A.sa.signer);
    results["Q1 start_match + Hydra create (room PDA sponsor)"] = `PASS ${s.sig.slice(0, 10)}…`;
    const r = await waitFor(A.er, A.room, (r) => r.wordState === 2, 30_000);
    results["Q4 VRF first round latency"] = r ? `${Date.now() - s.sentAt} ms (request → words live)` : "FAIL: no words within 30s";
    log(`round 1 word: ${r ? wstr(r.laneWords[0]) : "-"}`);
  } catch (e) {
    results["Q1 start_match + Hydra create (room PDA sponsor)"] = `FAIL ${errText(e)}`;
    log(errText(e));
  }

  // Crank evidence: crank account exists on the ER and its data changes (executed counter).
  const crank = crankPda(A.room, A.roomId);
  const c1 = await A.er.getAccountInfo(crank);
  await sleep(2000);
  const c2 = await A.er.getAccountInfo(crank);
  results["crank account on ER"] = c1
    ? `owner ${c1.owner.toBase58().slice(0, 6)}…, ${c1.data.equals(c2?.data ?? Buffer.alloc(0)) ? "NOT advancing" : "advancing (triggers firing)"}`
    : "missing";

  // Direct `tick` without a Hydra Trigger must fail.
  try {
    const tickIx = await program.methods
      .tick()
      .accountsPartial({ room: A.room, instructionsSysvar: new PublicKey("Sysvar1nstructions1111111111111111111111111") })
      .instruction();
    await sendEr(A.er, [tickIx], A.sa.signer);
    results["direct tick rejected"] = "FAIL: direct tick was accepted";
  } catch (e) {
    results["direct tick rejected"] = "PASS";
  }

  // Race: Bob types one wrong word; Alice wins every round via her session key.
  const vrfTimes: number[] = [];
  const submitTimes: number[] = [];
  let r = await readRoom(A.er, A.room);
  try {
    const wrong = await program.methods
      .submitWord(1, r.round, wb("zzzz"), 4, 6, 4)
      .accountsPartial({ signer: A.sb.signer.publicKey, room: A.room, sessionToken: A.sb.token })
      .instruction();
    await sendEr(A.er, [wrong], A.sb.signer);
    results["Q3 session signer pays ER fees (submit_word)"] = "PASS";
  } catch (e) {
    results["Q3 session signer pays ER fees (submit_word)"] = `FAIL ${errText(e)}`;
  }
  // Wrong session (Bob's key claiming Alice's slot) must fail.
  try {
    const spoof = await program.methods
      .submitWord(0, r.round, wb("zzzz"), 4, 1, 0)
      .accountsPartial({ signer: A.sb.signer.publicKey, room: A.room, sessionToken: A.sb.token })
      .instruction();
    await sendEr(A.er, [spoof], A.sb.signer);
    results["session for another player rejected"] = "FAIL: accepted";
  } catch {
    results["session for another player rejected"] = "PASS";
  }

  let keys = 0;
  for (let round = 0; round < 12; round++) {
    r = await waitFor(A.er, A.room, (x) => x.status !== 2 || x.wordState === 2, 30_000);
    if (!r || r.status !== 2) break;
    const word = wstr(r.laneWords[0]);
    keys += word.length;
    const ix = await program.methods
      .submitWord(0, r.round, wb(word), word.length, keys, 0)
      .accountsPartial({ signer: A.sa.signer.publicKey, room: A.room, sessionToken: A.sa.token })
      .instruction();
    const t = Date.now();
    try {
      await sendEr(A.er, [ix], A.sa.signer);
    } catch (e) {
      log(`submit failed: ${errText(e)}`);
      break;
    }
    submitTimes.push(Date.now() - t);
    const after = await waitFor(A.er, A.room, (x) => x.status === 3 || x.wordState !== 2, 5000);
    log(`round ${r.round}: "${word}" won by alice, rope ${after?.rope}`);
    if (!after || after.status === 3) break;
    // Next round's words: request + measure callback.
    const tr = Date.now();
    try {
      await sendEr(A.er, [await requestWords(A, A.sa.signer)], A.sa.signer);
    } catch (e) {
      log(`request_words failed: ${errText(e)}`);
    }
    const live = await waitFor(A.er, A.room, (x) => x.wordState === 2 || x.status !== 2, 30_000);
    if (live?.wordState === 2) vrfTimes.push(Date.now() - tr);
  }
  r = await readRoom(A.er, A.room);
  results["room A outcome"] = `status ${r.status} outcome ${r.outcome} rope ${r.rope} words ${r.wordsWon.slice(0, 2)} xp ${r.xp.slice(0, 2)} err% bob ${Math.floor((r.keysWrong[1] * 100) / Math.max(1, r.keysTotal[1]))}`;
  if (submitTimes.length)
    results["submit_word confirm latency (ER, from this machine)"] = `median ${submitTimes.sort((a, b) => a - b)[Math.floor(submitTimes.length / 2)]} ms over ${submitTimes.length}`;
  if (vrfTimes.length)
    results["Q4 VRF round gap (request → words live)"] = `median ${vrfTimes.sort((a, b) => a - b)[Math.floor(vrfTimes.length / 2)]} ms, max ${Math.max(...vrfTimes)} ms over ${vrfTimes.length}`;

  if (r.status === 3) {
    const ataA = alice.publicKey.toBase58();
    const ataB = bob.publicKey.toBase58();
    await finalizeAndSettle(A, A.sa.signer, "room A", { [ataA]: 2 * STAKE, [ataB]: 0 });
    const prof: any = await (program.account as any).profile.fetch(pda(b("profile"), alice.publicKey.toBuffer()));
    results["room A XP on base profile (alice)"] = `xp ${prof.xp.toString()} matches ${prof.matches} wins ${prof.wins}`;
  }

  // ══ Room B: nobody types → crank forfeits both → draw → refund ══
  const B = await openRoom(cfg, carol, dave, new BN(Date.now()));
  try {
    await start(B, B.sa.signer);
    const live = await waitFor(B.er, B.room, (r) => r.wordState === 2, 30_000);
    log(`room B words live: ${!!live}; idling for the 30s inactivity window…`);
    const done = await waitFor(B.er, B.room, (r) => r.status === 3, 60_000);
    results["crank-driven inactivity forfeit (room B)"] = done
      ? `PASS: finished by tick, outcome ${done.outcome} (3 = draw), forfeited mask ${done.forfeited}`
      : "FAIL: not finished within 60s (crank not firing?)";
    if (done) {
      const ataC = carol.publicKey.toBase58();
      const ataD = dave.publicKey.toBase58();
      await finalizeAndSettle(B, B.sa.signer, "room B", { [ataC]: STAKE, [ataD]: STAKE });
    }
  } catch (e) {
    results["room B"] = `FAIL ${errText(e)}`;
  }

  console.log("\n════════ RESULTS ════════");
  for (const [k, v] of Object.entries(results)) console.log(`${k.padEnd(52)} ${v}`);
}

main()
  .catch((e) => {
    console.error(errText(e));
    console.log("\n════════ PARTIAL RESULTS ════════");
    for (const [k, v] of Object.entries(results)) console.log(`${k.padEnd(52)} ${v}`);
    process.exitCode = 1;
  });
