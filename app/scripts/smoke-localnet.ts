// Base-layer smoke test against solana-test-validator (no ER needed):
// init config + word list, create a 1v1 room, join it, check Ready + escrow.
// See README "Local smoke test". Node 24 runs this .ts file directly.

import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import anchor from "@coral-xyz/anchor";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";

const { AnchorProvider, BN, Program, Wallet } = anchor;
const rpc = process.env.RPC ?? "http://127.0.0.1:8899";
const connection = new Connection(rpc, "confirmed");
const idl = JSON.parse(readFileSync(new URL("../src/idl/typing_tug.json", import.meta.url), "utf8"));
const words = readFileSync(new URL("../../words/words.txt", import.meta.url), "utf8").split("\n").filter(Boolean);

const admin = Keypair.generate();
const alice = Keypair.generate();
const bob = Keypair.generate();
const programFor = (kp: Keypair) =>
  new Program(idl, new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" }));
const pid = new PublicKey(idl.address);
const pda = (...s: Buffer[]) => PublicKey.findProgramAddressSync(s, pid)[0];
const b = (s: string) => Buffer.from(s);
const wb = (w: string) => Array.from({ length: 8 }, (_, i) => (i < w.length ? w.charCodeAt(i) : 0));

async function airdrop(k: PublicKey) {
  const sig = await connection.requestAirdrop(k, 5 * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, "confirmed");
}

async function main() {
  await Promise.all([admin, alice, bob].map((k) => airdrop(k.publicKey)));
  const STAKE = 0.1 * LAMPORTS_PER_SOL; // native SOL stake (lamports)
  // Lamports held in escrow above its rent reserve = staked SOL.
  const staked = async (escrow: PublicKey) => {
    const info = (await connection.getAccountInfo(escrow))!;
    return info.lamports - (await connection.getMinimumBalanceForRentExemption(info.data.length));
  };

  const ap = programFor(admin);
  const config = pda(b("config"));
  const wordList = pda(b("words"));
  await ap.methods.initConfig(PublicKey.default).accountsPartial({ admin: admin.publicKey, config }).rpc();
  await ap.methods.initWordList().accountsPartial({ admin: admin.publicKey, config, wordList }).rpc();
  for (let i = 0; i < words.length; i += 100) {
    await ap.methods.appendWords(words.slice(i, i + 100).map(wb)).accountsPartial({ admin: admin.publicKey, wordList }).rpc();
  }
  await ap.methods.sealWordList().accountsPartial({ admin: admin.publicKey, wordList }).rpc();
  const list = await (ap.account as any).wordList.fetch(wordList);
  assert.equal(list.count, words.length);
  assert.equal(list.sealed, 1);
  console.log(`✓ word list: ${list.count} words sealed`);

  // Non-admin cannot append.
  await assert.rejects(
    programFor(alice).methods.appendWords([wb("cheat")]).accountsPartial({ admin: alice.publicKey, wordList }).rpc(),
  );
  console.log("✓ non-admin append rejected");

  // Alice creates a 1v1, 60s room.
  const roomId = new BN(42);
  const room = pda(b("room"), alice.publicKey.toBuffer(), roomId.toArrayLike(Buffer, "le", 8));
  const escrow = pda(b("escrow"), room.toBuffer());
  await programFor(alice)
    .methods.createRoom(roomId, 1, 60, new BN(STAKE))
    .accountsPartial({
      creator: alice.publicKey,
      room,
      escrow,
      profile: pda(b("profile"), alice.publicKey.toBuffer()),
    })
    .rpc();
  let r = await (ap.account as any).room.fetch(room);
  assert.equal(r.status, 0);
  assert.equal(await staked(escrow), STAKE);
  console.log(`✓ room created, escrow holds ${STAKE}, rope line ${r.ropeLine}`);

  // Bad params are rejected.
  await assert.rejects(
    programFor(alice)
      .methods.createRoom(new BN(43), 4, 60, new BN(STAKE))
      .accountsPartial({
        creator: alice.publicKey,
        room: pda(b("room"), alice.publicKey.toBuffer(), new BN(43).toArrayLike(Buffer, "le", 8)),
        profile: pda(b("profile"), alice.publicKey.toBuffer()),
      })
      .rpc(),
  );
  console.log("✓ 4v4 rejected (modes are 1, 2, 3, 5)");

  // Early refund is rejected.
  await assert.rejects(
    ap.methods
      .refundUnfilled()
      .accountsPartial({ room, escrow })
      .remainingAccounts([{ pubkey: alice.publicKey, isSigner: false, isWritable: true }])
      .rpc(),
  );
  console.log("✓ refund before the fill deadline rejected");

  // Bob joins: room becomes Ready, vault holds both stakes.
  await programFor(bob)
    .methods.joinRoom()
    .accountsPartial({
      player: bob.publicKey,
      room,
      escrow,
      profile: pda(b("profile"), bob.publicKey.toBuffer()),
    })
    .rpc();
  r = await (ap.account as any).room.fetch(room);
  assert.equal(r.status, 1);
  assert.equal(r.players[1].toBase58(), bob.publicKey.toBase58());
  assert.equal(await staked(escrow), 2 * STAKE);
  console.log("✓ bob joined: room Ready, escrow holds 2 stakes");

  // Joining a full room fails.
  await assert.rejects(
    programFor(admin)
      .methods.joinRoom()
      .accountsPartial({
        player: admin.publicKey,
        room,
        escrow,
        profile: pda(b("profile"), admin.publicKey.toBuffer()),
      })
      .rpc(),
  );
  console.log("✓ third player rejected");

  // Settling an unfinished room fails (direct path).
  await assert.rejects(
    ap.methods.settleDirect().accountsPartial({ room, escrow }).rpc(),
  );
  console.log("✓ settle on an unfinished room rejected");

  const roomSize = (await connection.getAccountInfo(room))!.data.length;
  assert.ok(roomSize < 10_240);
  console.log(`✓ room account is ${roomSize} bytes (< 10,240 commit limit)`);

  // Delegation (needs the delegation program: start the validator with
  // --clone-upgradeable-program DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh --url devnet).
  const DLP = new PublicKey("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh");
  if (await connection.getAccountInfo(DLP)) {
    await programFor(bob)
      .methods.delegateRoom(alice.publicKey, roomId)
      .accountsPartial({ payer: bob.publicKey, room, escrow, validator: null })
      .rpc();
    const info = await connection.getAccountInfo(room);
    assert.ok(info!.owner.equals(DLP));
    const e = await (ap.account as any).escrow.fetch(escrow);
    assert.equal(e.state, 1);
    console.log("✓ room delegated (base owner = delegation program), escrow Locked");
    // A delegated room cannot be refunded or re-delegated from base.
    await assert.rejects(
      ap.methods
        .refundUnfilled()
        .accountsPartial({ room, escrow })
        .remainingAccounts([])
        .rpc(),
    );
    console.log("✓ refund of a delegated room rejected");
  } else {
    console.log("- delegation program not loaded: skipped delegate_room");
  }
  console.log("\nbase-layer smoke test passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
