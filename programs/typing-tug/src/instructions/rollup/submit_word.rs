//! `submit_word` — ER, signed by the player's wallet or their session key
//! (SessionTokenV2). The client auto-submits when the typed text equals the
//! word, and on each Enter/space so keystroke counters and activity stay current.

use anchor_lang::prelude::*;
use session_keys::SessionTokenV2;

use crate::constants::{ROOM_SEED, WORD_LEN};
use crate::errors::TugError;
use crate::game;
use crate::state::Room;
use crate::utils::authorize_player;

#[derive(Accounts)]
pub struct SubmitWord<'info> {
    /// Player wallet or their session key.
    pub signer: Signer<'info>,
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    /// Required when `signer` is a session key.
    pub session_token: Option<Account<'info, SessionTokenV2>>,
}

impl SubmitWord<'_> {
    pub fn handler(
        ctx: Context<SubmitWord>,
        slot: u8,
        round: u32,
        typed: [u8; WORD_LEN],
        typed_len: u8,
        keys_total: u32,
        keys_wrong: u32,
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let slot = slot as usize;
        let room = &mut ctx.accounts.room;
        require!(slot < room.player_count(), TugError::Unauthorized);
        authorize_player(
            &room.players[slot],
            &ctx.accounts.signer,
            ctx.accounts.session_token.as_ref(),
            now,
        )?;
        require!(typed_len as usize <= WORD_LEN, TugError::BadWord);

        game::submit(
            room,
            &game::Submission {
                slot,
                round,
                typed,
                typed_len,
                keys_total,
                keys_wrong,
            },
            now,
        )?;
        Ok(())
    }
}
