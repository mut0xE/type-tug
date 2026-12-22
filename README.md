# Staked typing tug-of-war (MagicBlock Ephemeral Rollups, Solana)

Players open a room (1v1, 2v2, 3v3, 5v5; 1, 3 or 5 minutes), stake SOL into an
on-chain escrow and race to type words drawn by MagicBlock VRF. Each lane win pulls
a shared rope one step. The match runs on an Ephemeral Rollup (ER); the result is
committed back to Solana, where the escrow pays the winners and XP is written to
on-chain profiles.

The idea brief (problem, fit, risks, first steps) is in [docs/IDEA.md](docs/IDEA.md).

```
programs/typing-tug/   Anchor 1.1.2 program (Rust), ephemeral-rollups-sdk 0.18.2
  src/lib.rs           routes each instruction to its handler
  src/constants.rs     seeds, limits, timings, external program ids
  src/errors.rs        TugError
  src/state/           one file per account (Room, Escrow, Profile, ...)
  src/game/            pure match rules (unit-tested, no accounts/clock)
  src/utils/           shared helpers: auth, funds, PDAs, settlement
  src/instructions/    one file per instruction (accounts struct + handler)
    setup/             init_config, init_word_list, append_words, seal_word_list
    lobby/             create_room, join_room, refund_unfilled, delegate_room
    rollup/            start_match, request_words, consume_words, submit_word,
                       tick, abort_unstarted, finalize   (run on the ER)
    settlement/        settle_action, settle_direct
app/                   Next.js 16 + Tailwind 4 + TypeScript client
  src/lib/er.ts        dual connections + router discovery
  src/lib/tug.ts       PDAs, decoders, instruction builders
  src/lib/session.ts   session keys (SessionTokenV2)
  src/components/useRoom.ts   follows the room across base ↔ ER, automates steps
  src/app/api/rooms    lobby list (open rooms read from chain)
  scripts/             init-chain.ts (config + word list), smoke-localnet.ts
words/words.txt        1,000 words, 3–8 lowercase letters
```

## Architecture

**Decision.** Use a public ER + session keys + VRF (ephemeral queue) + a Hydra crank
for the match loop; keep custody (escrow vault), the word list and XP profiles on
Solana; settle with one `commit_and_undelegate` per match plus a post-commit Magic
Action that pays out, with a permissionless direct settlement as the fallback.

### MagicBlock features used

| Feature | Used for | Why |
| --- | --- | --- |
| Delegation / undelegation | The `Room` account only, from full room to final result | Hundreds of writes per match at ER latency; one commit at the end |
| ER connection beside base | `start_match`, `request_words`, `submit_word`, `tick`, `finalize` go to the router-reported ER; everything else to base | Delegated accounts are only writable on the ER |
| Session keys (SessionTokenV2) | `submit_word` and automated steps signed by a browser key | One wallet approval per session; no popups per word |
| VRF (`DEFAULT_EPHEMERAL_QUEUE`) | One request per round, one word per lane | Neither players nor the room creator choose the words; the delegated queue is fee-exempt |
| Hydra crank (ER) | `tick` every 20 ER slots: match timer and 30 s inactivity forfeit | Timeouts need no server and no player signature; `require_hydra_crank` rejects anyone else |
| Magic Action (post-commit) | `settle_action` pays the 1v1 winner and writes XP on base | Payout happens in the same intent as the commit |

**Not used, and why.** *Private ER / PER*: nothing in the match is secret; every
player must see the word, and hiding it in a TEE would not stop a bot that is a
permitted reader. *Private Payments API*: stakes and payouts are meant to be public
and auditable; nothing needs shielding. *Ephemeral SPL tokens*: the SOL stake never moves
during the match, only at settlement, so it stays in a plain base-layer escrow PDA.
*Base-layer Hydra cranks* for the 5-minute fill refund: the base Hydra program has
not been redeployed with the payer-bound PDA (see the skill notes), so
`refund_unfilled` is a permissionless instruction any client (or keeper) calls.

### Accounts

| Account | Seeds | Created on | Delegated | Role |
| --- | --- | --- | --- | --- |
| `Config` | `config` | base | no | admin, accepted stake mint |
| `WordList` (zero-copy, 8 KB) | `words` | base | no | read-only on the ER via clone |
| `Room` (818 B) | `room, creator, room_id` | base | **yes**, full → finished | players, rope, rounds, words, stats, XP |
| `Escrow` | `escrow, room` | base | no | custody state: Open → Locked → Settled / Refunded |
| vault (SPL token account) | `vault, room` | base | no | holds stakes; authority = `Escrow` PDA |
| `Profile` | `profile, wallet` | base | no | lifetime XP, matches, wins, words |
| Hydra crank | `crank, room, "tick"‖room_id` (Hydra ephemeral) | ER | n/a (ER-only) | schedules `tick`; sponsored by the room PDA |
| SessionTokenV2 | session-keys program | base | no | read on the ER via clone |

### Transaction routing

| Flow | Signer | Sent to | Notes |
| --- | --- | --- | --- |
| `create_room` (+ `create_session_v2`) | wallet + session key | base | deposits stake, pre-funds room for crank rent |
| `join_room` (+ `delegate_room` if last seat) | wallet + session key | base | last seat delegates in the same tx |
| `refund_unfilled` | anyone | base | Open past the 5-minute deadline, or full but never delegated (+2 min) |
| `start_match` + `request_words` | session key | ER | creates the crank, starts the clock |
| `consume_words` | VRF oracle (`#[vrf_callback]`) | ER | ignores superseded or duplicate fulfillments |
| `submit_word` | session key or wallet | ER | auto-sent when the typed text equals the word |
| `tick` | Hydra cranker | ER | idempotent; no-op once finished |
| `abort_unstarted` | anyone | ER | delegated but never started (+2 min) → draw → refund |
| `finalize` | anyone (session key) | ER | cancels the crank, `commit_and_undelegate` + `settle_action` (1v1) |
| `settle_action` | delegation program (post-commit) | base | escrow signer + `escrow_auth` = room PDA |
| `settle_direct` | anyone | base | room must be back on base; used for teams and as recovery |

Both settlement paths call one function and are idempotent through `Escrow.state`.

## Run it

Prerequisites: Rust, Solana CLI ≥ 3, Anchor CLI 1.1.2, Node 24.

```bash
# 1. Program
anchor build
cargo test -p typing-tug            # 13 rule tests
anchor deploy --provider.cluster devnet

# 2. Client
cd app
cp .env.example .env.local          # optional RPC / validator overrides
npm install
npm run sync-idl                    # after every anchor build
npm run init-chain                  # Config + upload and seal the word list
npm run dev                         # http://localhost:3000
```

Players need only devnet SOL: the stake itself plus fees, rent and the session
top-up. Stakes are native SOL held by the room's escrow PDA. Rooms are
delegated to the ER with the lowest round trip among those the router lists
(`getRoutes`), checked against each ER's own `getIdentity`. To pin rooms to one
region, set `NEXT_PUBLIC_ER_ENDPOINT` (e.g. `https://devnet-as.magicblock.app/`);
its validator identity is still read at runtime, never hardcoded. The client never hardcodes an
ER: it asks the router (`getDelegationStatus`) and uses the returned `fqdn`.

### Local smoke test (base layer)

```bash
solana-test-validator --reset \
  --url https://api.devnet.solana.com \
  --clone-upgradeable-program DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh \
  --bpf-program Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo target/deploy/typing_tug.so
cd app && npm run smoke-localnet
```

This covers the word list, create/join, escrow custody, rejected inputs and
`delegate_room` against the real delegation program. It cannot cover anything that
runs on the ER.

### Deploy (Vercel)

The client is a plain Next.js app with no database: the lobby and history
routes read Room accounts straight from the program.

1. Import the repo and set **Root Directory** to `app`.
2. Node 24.x (from `engines` in `app/package.json`).
3. Environment variables are optional; unset, they fall back to the devnet
   defaults: `NEXT_PUBLIC_BASE_RPC`, `NEXT_PUBLIC_ROUTER_RPC`,
   `NEXT_PUBLIC_ER_ENDPOINT`. Never add `ADMIN_KEYPAIR`: it is for
   `scripts/init-chain.ts` only.

## Status: what is verified and what is not

| Part | State |
| --- | --- |
| Match rules (`game/`): lanes, rope, timer, forfeits, XP, payouts | unit-tested |
| Program builds for SBF (no stack warnings), IDL generated | verified |
| Base flows: config, words, create, join, escrow, refund guard, delegate | localnet-tested |
| Next.js app: typecheck + production build | verified |
| `start_match` (Hydra create, room PDA as sponsor) | **compiled, not run on an ER** |
| `request_words` / `consume_words` (ephemeral VRF queue) | **compiled, not run on an ER** |
| `submit_word` with a session token on the ER | **compiled, not run on an ER** |
| `tick` via the public cranker + `require_hydra_crank` | **compiled, not run on an ER** |
| `finalize` → commit + undelegate + `settle_action` | **compiled, not run on an ER** |
| Full match from the browser | **not run** |

Devnet questions to answer first (each can fail closed, none can pay twice):
1. Does Hydra `create` accept the delegated room PDA as sponsor with the lamports pre-funded in `create_room`?
2. Does the post-commit action deliver accounts as `[…metas, source_program, escrow_auth, escrow]` (as the skill documents), and does the room-PDA escrow need a funded balance?
3. Can a session signer with no ER-side balance pay ER fees?
4. VRF callback latency per round: it sets the gap between words.

## Stubs and next steps

- **MagicSVM tests** for the ER lifecycle (delegate → start → VRF callback → crank `Trigger` → finalize → action): the fastest way to answer the devnet questions above.
- **Stuck-funds recovery**: if the ER stalls mid-match, the Delegation Program's `RequestUndelegation` / `UndelegateWithRollbackAfterTimeout` need a CPI wrapper in this program (SDK 0.18 has builders, no wrapper). Not implemented.
- **Teams** pay out through `settle_direct`, which the client sends automatically; the post-commit action is 1v1 only, because an action's accounts are fixed.
- **Session revoke UI** (`revoke_session_v2`) and expiry handling in the room screen.
- **Anti-bot policy** (see docs/IDEA.md): the money mode is not safe for public matchmaking yet.
- **Delegation cost**: each match pays one delegation deposit (≈0.003 SOL, paid by the player whose join fills the room). Decide who sponsors it.
