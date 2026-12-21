//! `request_words` — ER, any signer pays (the ephemeral VRF queue is fee-exempt).
//! Asks the VRF oracle for the next round's randomness; the oracle answers with
//! `consume_words`.
//!
//! A no-op unless the room needs words or the previous request is stale. A stale
//! request is superseded (new `vrf_request_id`) so a late callback for it is ignored.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::vrf;
use ephemeral_rollups_sdk::vrf::{
    self as mb_vrf,
    instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
    types::SerializableAccountMeta,
};

use crate::constants::*;
use crate::state::{Room, RoomStatus, WordList, WordState};

#[vrf]
#[derive(Accounts)]
pub struct RequestWords<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    #[account(seeds = [WORDS_SEED], bump)]
    pub word_list: AccountLoader<'info, WordList>,
    /// CHECK: must be the delegated (ephemeral) VRF queue: this runs on the ER.
    #[account(
        mut,
        constraint = oracle_queue.key() == mb_vrf::consts::DEFAULT_EPHEMERAL_QUEUE
            || oracle_queue.key() == mb_vrf::consts::DEFAULT_EPHEMERAL_TEST_QUEUE
    )]
    pub oracle_queue: UncheckedAccount<'info>,
}

impl RequestWords<'_> {
    pub fn handler(ctx: Context<RequestWords>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let room = &mut ctx.accounts.room;

        // ── 1. Only when words are needed, or the last request went unanswered ──
        let stale_pending = room.word_state == WordState::Pending as u8
            && now - room.word_requested_at > VRF_RETRY_SECS;
        if room.status != RoomStatus::Live as u8
            || !(room.word_state == WordState::NeedWords as u8 || stale_pending)
        {
            return Ok(());
        }
        room.vrf_request_id = room.vrf_request_id.wrapping_add(1);
        room.word_state = WordState::Pending as u8;
        room.word_requested_at = now;
        let request_id = room.vrf_request_id;

        // ── 2. Unique caller seed: room id, round, request id, time ──
        let mut caller_seed = [0u8; 32];
        caller_seed[..8].copy_from_slice(&room.room_id.to_le_bytes());
        caller_seed[8..12].copy_from_slice(&room.round.to_le_bytes());
        caller_seed[12..20].copy_from_slice(&request_id.to_le_bytes());
        caller_seed[20..28].copy_from_slice(&now.to_le_bytes());
        room.exit(&crate::ID)?;

        // ── 3. Request randomness; the callback is `consume_words(room, word_list)` ──
        let params = RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: crate::ID,
            callback_discriminator: crate::instruction::ConsumeWords::DISCRIMINATOR.to_vec(),
            caller_seed,
            accounts_metas: Some(vec![
                SerializableAccountMeta {
                    pubkey: ctx.accounts.room.key(),
                    is_signer: false,
                    is_writable: true,
                },
                SerializableAccountMeta {
                    pubkey: ctx.accounts.word_list.key(),
                    is_signer: false,
                    is_writable: false,
                },
            ]),
            callback_args: Some(request_id.to_le_bytes().to_vec()),
            ..Default::default()
        };
        let ix = create_request_randomness_ix_const(params, PROGRAM_IDENTITY);
        ctx.accounts
            .invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }
}
