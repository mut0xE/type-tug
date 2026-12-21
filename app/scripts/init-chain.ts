// One-time base-layer setup: Config, WordList upload, seal. Stakes are native SOL.
// Run from app/:  npm run init-chain   (Node 24 runs this .ts file directly)
// Idempotent: skips steps already done on chain.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

const { AnchorProvider, Program, Wallet } = anchor;

const idl = JSON.parse(readFileSync(new URL("../src/idl/typing_tug.json", import.meta.url), "utf8"));
const words = readFileSync(new URL("../../words/words.txt", import.meta.url), "utf8")
  .split("\n")
  .map((w) => w.trim())
  .filter(Boolean);

const rpc = process.env.NEXT_PUBLIC_BASE_RPC ?? "https://rpc.magicblock.app/devnet";
const keyPath = (process.env.ADMIN_KEYPAIR ?? "~/.config/solana/id.json").replace(/^~/, homedir());
const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(keyPath, "utf8"))));

const connection = new Connection(rpc, "confirmed");
const provider = new AnchorProvider(connection, new Wallet(admin), { commitment: "confirmed" });
const program = new Program(idl, provider);
const pda = (s: string) => PublicKey.findProgramAddressSync([Buffer.from(s)], program.programId)[0];
const config = pda("config");
const wordList = pda("words");

const toBytes = (w: string) => {
  if (!/^[a-z]{1,8}$/.test(w)) throw new Error(`bad word: ${w}`);
  const out = new Array(8).fill(0);
  for (let i = 0; i < w.length; i++) out[i] = w.charCodeAt(i);
  return out;
};

async function main() {
  console.log(`program ${program.programId.toBase58()} on ${rpc}\nadmin ${admin.publicKey.toBase58()}`);

  if (!(await connection.getAccountInfo(config))) {
    const sig = await program.methods.initConfig(PublicKey.default).accountsPartial({ admin: admin.publicKey, config }).rpc();
    console.log(`init_config ${sig}`);
  } else console.log("config exists");

  if (!(await connection.getAccountInfo(wordList))) {
    const sig = await program.methods
      .initWordList()
      .accountsPartial({ admin: admin.publicKey, config, wordList })
      .rpc();
    console.log(`init_word_list ${sig}`);
  }

  // Resume from the on-chain count.
  const list = await (program.account as any).wordList.fetch(wordList);
  if (list.sealed) return console.log(`word list sealed with ${list.count} words`);
  const CHUNK = 100;
  for (let start = list.count as number; start < words.length; start += CHUNK) {
    const chunk = words.slice(start, start + CHUNK).map(toBytes);
    const sig = await program.methods
      .appendWords(chunk)
      .accountsPartial({ admin: admin.publicKey, wordList })
      .rpc();
    console.log(`append_words ${start}..${start + chunk.length} ${sig}`);
  }
  const sig = await program.methods.sealWordList().accountsPartial({ admin: admin.publicKey, wordList }).rpc();
  console.log(`seal_word_list ${sig}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
