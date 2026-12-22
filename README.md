# Typing Tug

A staked typing tug-of-war on Solana, powered by MagicBlock Ephemeral Rollups.

Players open a room, stake SOL into an on-chain escrow and race to type words
picked by verifiable randomness. Every word won pulls a shared rope one step
toward your team. The match runs on an Ephemeral Rollup for real-time speed;
the result is committed back to Solana, where the escrow pays the winners and
XP is written to on-chain profiles.

| | |
| --- | --- |
| Program ID | [`Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo`](https://explorer.solana.com/address/Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo?cluster=devnet) |
| Network | Solana devnet |
| Modes | 1v1, 2v2, 3v3, 5v5 |
| Match length | 1, 3 or 5 minutes |
| Stake | Native SOL, up to 10 SOL per seat |

## How it works

1. **Create or join.** A player creates a room and deposits the stake into the
   room's escrow PDA. Others join and deposit the same amount.
2. **Delegate.** When the last seat fills, the `Room` account is delegated to an
   Ephemeral Rollup in the same transaction. The escrow stays on Solana.
3. **Play.** On the rollup, VRF draws one word per lane each round. Typing a word
   correctly sends `submit_word`, signed by a browser session key, so there are no
   wallet popups during the match. Each lane win moves the rope.
4. **Keep time.** A Hydra crank calls `tick` about every second to run the match
   clock and forfeit players idle for 30 seconds. No server is involved.
5. **Settle.** `finalize` commits the final room state back to Solana and
   undelegates it. The escrow pays the winning team (or refunds on a draw) and
   each player's profile gains XP.

Rooms that never fill within 5 minutes can be refunded by anyone.

## Architecture

The match runs on an Ephemeral Rollup while the stakes, word list and XP
stay on Solana. See [docs/architecture.md](docs/architecture.md) for the
diagrams, the match lifecycle, instructions, accounts and the MagicBlock
features used.

## Project structure

```
programs/typing-tug/     Anchor program
  src/game/              pure match rules, unit tested
  src/instructions/      setup, lobby, rollup, settlement
  src/state/             account definitions
  src/utils/             auth, funds, PDAs, settlement
app/                     Next.js 16 client (Tailwind 4, TypeScript)
  src/app/               pages and API routes (lobby, history)
  src/components/        arena, room hooks, UI
  src/lib/               connections, decoders, session keys
  scripts/               one-time chain setup
words/words.txt          the word list
```

The client has no database. The lobby and match history read `Room` accounts
directly from the program.

## Getting started

Requirements: Rust, Solana CLI 3+, Anchor CLI 1.1.2, Node 24.

### Program

```bash
anchor build
cargo test -p typing-tug
anchor deploy --provider.cluster devnet
```

### Client

```bash
cd app
cp .env.example .env.local
npm install
npm run sync-idl      # after every anchor build
npm run init-chain    # one time: config and word list
npm run dev           # http://localhost:3000
```

Players only need devnet SOL: the stake plus a small amount for fees and the
session key top-up.

### Environment

All variables are optional and default to devnet.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_BASE_RPC` | Solana RPC endpoint |
| `NEXT_PUBLIC_ROUTER_RPC` | MagicBlock router endpoint |
| `NEXT_PUBLIC_ER_ENDPOINT` | Pin rooms to one rollup region. Empty picks the fastest. |
| `ADMIN_KEYPAIR` | Used by `init-chain` only. Never set it in a deployment. |
