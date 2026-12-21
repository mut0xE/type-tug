//! Typing tug-of-war: SOL-staked typing races on a MagicBlock Ephemeral Rollup.
//!
//! Two teams stake SOL into an escrow, then race to type words drawn by VRF.
//! Each lane won pulls the rope one step; the team the rope favours when it
//! reaches a line, or when the match ends, takes the pot. A rope at center is a
//! draw and everyone is refunded.
//!
//! Life of a room:
//!
//! ```text
//!  base:  create_room → join_room… → delegate_room
//!  ER:    start_match → request_words ⇄ consume_words → submit_word… / tick…
//!         → finalize (commit + undelegate)
//!  base:  settle_action (1v1, automatic) or settle_direct (teams)
//! ```
//!
//! Source layout:
//!
//! - `constants`     — seeds, limits, timings, external program ids
//! - `errors`        — `TugError`
//! - `state/`        — account layouts (`Room`, `Escrow`, `Profile`, …)
//! - `game/`         — pure match rules, unit-tested off-chain
//! - `utils/`        — helpers shared by instructions (auth, funds, settlement)
//! - `instructions/` — one file per instruction: accounts struct + handler
//!
//! This file only routes each instruction to its handler.

#![allow(unexpected_cfgs)]

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::ephemeral;

pub mod constants;
pub mod errors;
pub mod game;
pub mod instructions;
pub mod state;
pub mod utils;

// Anchor's `#[program]` macro needs the accounts structs at the crate root.
pub use instructions::*;

use constants::WORD_LEN;

declare_id!("Ho4rMhBLzgX1ZgJxsk1E2cfoHLqPEhcor3qUkeBQemoo");

#[ephemeral]
#[program]
pub mod typing_tug {
    use super::*;

    // ─────────────────────── Base layer: setup (admin) ───────────────────────

    /// Creates the config PDA; the signer becomes admin.
    pub fn init_config(ctx: Context<InitConfig>, stake_mint: Pubkey) -> Result<()> {
        InitConfig::handler(ctx, stake_mint)
    }

    /// Creates the empty word list. Config admin only.
    pub fn init_word_list(ctx: Context<InitWordList>) -> Result<()> {
        InitWordList::handler(ctx)
    }

    /// Append words in chunks (each 1-8 lowercase ASCII letters, NUL padded).
    pub fn append_words(ctx: Context<EditWordList>, words: Vec<[u8; WORD_LEN]>) -> Result<()> {
        EditWordList::append_words(ctx, words)
    }

    /// Freezes the word list so matches can draw from it.
    pub fn seal_word_list(ctx: Context<EditWordList>) -> Result<()> {
        EditWordList::seal_word_list(ctx)
    }

    // ─────────────────────── Base layer: lobby + escrow ───────────────────────

    /// Opens a room and takes the creator's seat and stake.
    pub fn create_room(
        ctx: Context<CreateRoom>,
        room_id: u64,
        team_size: u8,
        duration_secs: u16,
        stake: u64,
    ) -> Result<()> {
        CreateRoom::handler(ctx, room_id, team_size, duration_secs, stake)
    }

    /// Takes the next free seat and the stake; the last seat makes the room Ready.
    pub fn join_room(ctx: Context<JoinRoom>) -> Result<()> {
        JoinRoom::handler(ctx)
    }

    /// Permissionless. Refunds every depositor when the room did not fill in time,
    /// or filled but was never delegated. `remaining_accounts`: each joined player's
    /// wallet (writable), in slot order.
    pub fn refund_unfilled<'info>(ctx: Context<'info, RefundUnfilled<'info>>) -> Result<()> {
        RefundUnfilled::handler(ctx)
    }

    /// Base layer. Locks the escrow and delegates the full room to the ER.
    /// Pass `validator` to pin a region (pick the one closest to the players).
    pub fn delegate_room(ctx: Context<DelegateRoom>, creator: Pubkey, room_id: u64) -> Result<()> {
        DelegateRoom::handler(ctx, creator, room_id)
    }

    // ─────────────────────── Ephemeral Rollup: the match ───────────────────────

    /// ER. Any signer. Starts the clock and the Hydra crank; the client sends
    /// `request_words` in the same transaction.
    pub fn start_match(ctx: Context<StartMatch>) -> Result<()> {
        StartMatch::handler(ctx)
    }

    /// ER. Any signer pays (the ephemeral VRF queue is fee-exempt). A no-op unless
    /// the room needs words or the previous request is stale; a stale request is
    /// superseded so a late callback for it is ignored.
    pub fn request_words(ctx: Context<RequestWords>) -> Result<()> {
        RequestWords::handler(ctx)
    }

    /// ER. VRF callback (scoped identity enforced by `#[vrf_callback]`). Applies only
    /// to the current request; late or duplicate fulfillments are ignored.
    pub fn consume_words(
        ctx: Context<ConsumeWords>,
        randomness: [u8; 32],
        request_id: u64,
    ) -> Result<()> {
        ConsumeWords::handler(ctx, randomness, request_id)
    }

    /// ER. Signed by the player's wallet or by their session key (SessionTokenV2).
    /// The client auto-submits when the typed text equals the word, and on each
    /// Enter/space so keystroke counters and activity stay current.
    pub fn submit_word(
        ctx: Context<SubmitWord>,
        slot: u8,
        round: u32,
        typed: [u8; WORD_LEN],
        typed_len: u8,
        keys_total: u32,
        keys_wrong: u32,
    ) -> Result<()> {
        SubmitWord::handler(ctx, slot, round, typed, typed_len, keys_total, keys_wrong)
    }

    /// ER. Scheduled by the room's Hydra crank only (`require_hydra_crank`, position 0).
    pub fn tick(ctx: Context<Tick>) -> Result<()> {
        Tick::handler(ctx)
    }

    /// ER. Permissionless escape hatch: a delegated room that was never started is
    /// ended as a draw so `finalize` can refund everyone.
    pub fn abort_unstarted(ctx: Context<AbortUnstarted>) -> Result<()> {
        AbortUnstarted::handler(ctx)
    }

    /// ER. Permissionless once the match is finished. Cancels the crank, then
    /// commits and undelegates the room. For 1v1 it also schedules the post-commit
    /// `settle_action` that pays out on base automatically. Team rooms (and any
    /// 1v1 whose action was dropped) settle with `settle_direct`.
    pub fn finalize(ctx: Context<Finalize>) -> Result<()> {
        Finalize::handler(ctx)
    }

    // ─────────────────────── Base layer: settlement ───────────────────────

    /// Base. Post-commit Magic Action (1v1). Only the delegation program can sign
    /// `escrow`, and `escrow_auth` must be this room's PDA.
    pub fn settle_action(ctx: Context<SettleAction>) -> Result<()> {
        SettleAction::handler(ctx)
    }

    /// Base. Permissionless reconciliation / team settlement, once the room is back
    /// on base (undelegated) with a final outcome. `remaining_accounts`: every
    /// player's wallet in slot order, then every player's profile in slot order.
    pub fn settle_direct<'info>(ctx: Context<'info, SettleDirect<'info>>) -> Result<()> {
        SettleDirect::handler(ctx)
    }
}
