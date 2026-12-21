//! `consume_words` — ER, VRF callback only (scoped identity enforced by
//! `#[vrf_callback]`). Turns the randomness into one word per lane and starts
//! the round. Applies only to the current request; late or duplicate
//! fulfillments are ignored.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::vrf_callback;

use crate::constants::WORDS_SEED;
use crate::errors::TugError;
use crate::game;
use crate::state::{Room, RoomStatus, WordList, WordState};

#[vrf_callback]
#[derive(Accounts)]
pub struct ConsumeWords<'info> {
    #[account(mut)]
    pub room: Box<Account<'info, Room>>,
    #[account(seeds = [WORDS_SEED], bump)]
    pub word_list: AccountLoader<'info, WordList>,
}

impl ConsumeWords<'_> {
    pub fn handler(ctx: Context<ConsumeWords>, randomness: [u8; 32], request_id: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let list = ctx.accounts.word_list.load()?;
        require!(
            list.sealed == 1 && list.count > 0,
            TugError::WordListNotReady
        );

        let room = &mut ctx.accounts.room;
        if room.status != RoomStatus::Live as u8
            || room.word_state != WordState::Pending as u8
            || room.vrf_request_id != request_id
        {
            msg!(
                "ignored superseded/duplicate VRF fulfillment {}",
                request_id
            );
            return Ok(());
        }

        let words = game::pick_lane_words(
            &randomness,
            &list.words,
            list.count as usize,
            room.team_size as usize,
        );
        game::start_round(room, words, now);
        Ok(())
    }
}
