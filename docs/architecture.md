# Architecture

How Typing Tug splits work between Solana and a MagicBlock Ephemeral Rollup.

Program ID: [`Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo`](https://explorer.solana.com/address/Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo?cluster=devnet) (devnet)

## Overview

```mermaid
flowchart TB
    subgraph Client["Browser"]
        direction LR
        W["Wallet"]
        S["Session key"]
    end

    subgraph Base["Solana devnet"]
        direction TB
        P["Typing Tug program"]
        E["Escrow PDA<br/>SOL stakes"]
        PR["Profiles<br/>XP"]
        P --> E
        P --> PR
    end

    subgraph ER["Ephemeral Rollup"]
        direction TB
        R["Room<br/>delegated"]
        V["VRF"]
        H["Hydra crank"]
        V -->|"words"| R
        H -->|"tick"| R
    end

    W -->|"create / join, stake SOL"| Base
    S -->|"submit_word"| ER
    Base <-->|"delegate / commit"| ER
```

## Match lifecycle

```mermaid
sequenceDiagram
    participant A as Players
    participant B as Solana (base)
    participant C as Ephemeral Rollup
    participant V as VRF / Hydra

    A->>B: create_room / join_room (stake SOL)
    B->>C: last seat: delegate_room
    A->>C: start_match
    C->>V: create crank, request words
    loop Every round
        V-->>C: consume_words (one word per lane)
        A->>C: submit_word (session key)
        V-->>C: tick (clock, idle forfeits)
    end
    A->>C: finalize
    C->>B: commit + undelegate room
    B->>A: settle: payout from escrow, XP to profiles
```

## Program

Anchor 1.1.2, `ephemeral-rollups-sdk` 0.18.2.

| Group | Instructions | Runs on |
| --- | --- | --- |
| Setup | `init_config`, `init_word_list`, `append_words`, `seal_word_list` | Solana |
| Lobby | `create_room`, `join_room`, `delegate_room`, `refund_unfilled` | Solana |
| Match | `start_match`, `request_words`, `consume_words`, `submit_word`, `tick`, `abort_unstarted`, `finalize` | Ephemeral Rollup |
| Settlement | `settle_action`, `settle_direct` | Solana |

1v1 rooms settle automatically through a post-commit Magic Action
(`settle_action`). Team rooms, and any 1v1 whose action was dropped, settle
with the permissionless `settle_direct`, which the client sends for you. Both
paths share one function and cannot pay twice.

## Accounts

| Account | Seeds | Delegated | Holds |
| --- | --- | --- | --- |
| `Config` | `config` | no | admin |
| `WordList` | `words` | no | 1,000 words, 3 to 8 letters |
| `Room` | `room, creator, room_id` | yes, during the match | players, rope, rounds, stats |
| `Escrow` | `escrow, room` | no | the staked SOL |
| `Profile` | `profile, wallet` | no | lifetime XP, matches, wins |

## MagicBlock features

| Feature | Used for |
| --- | --- |
| Delegation | Moves the `Room` to the rollup for the match, then back |
| Router | Finds which rollup a room lives on; nothing is hardcoded |
| Session keys | One wallet approval per session instead of one per word |
| VRF | Fair word draws that no player or creator controls |
| Hydra crank | Match timer and idle forfeits without a server |
| Magic Action | Pays out on Solana right after the commit (1v1) |
