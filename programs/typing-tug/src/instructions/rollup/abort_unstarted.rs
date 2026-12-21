//! `abort_unstarted` — ER, permissionless escape hatch. A delegated room that
//! was never started is ended as a draw so `finalize` can refund everyone.

use anchor_lang::prelude::*;

use crate::constants::{ROOM_SEED, START_GRACE_SECS};
use crate::errors::TugError;
use crate::game;
use crate::state::{Outcome, Room, RoomStatus};

#[derive(Accounts)]
pub struct AbortUnstarted<'info> {
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
}

impl AbortUnstarted<'_> {
    pub fn handler(ctx: Context<AbortUnstarted>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let room = &mut ctx.accounts.room;
        require!(room.status == RoomStatus::Ready as u8, TugError::NotReady);
        require!(
            now > room.ready_at + START_GRACE_SECS,
            TugError::RefundTooEarly
        );
        game::finish(room, Outcome::Draw);
        Ok(())
    }
}
