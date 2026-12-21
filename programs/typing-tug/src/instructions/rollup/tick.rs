//! `tick` — ER, the room's Hydra crank only (`require_hydra_crank`, position 0).
//! Ends the match when time is up, and forfeits idle players. Rules live in
//! `game::tick`.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::crank::hydra::require_hydra_crank;

use crate::constants::{INSTRUCTIONS_SYSVAR_ID, ROOM_SEED};
use crate::game;
use crate::state::Room;

#[derive(Accounts)]
pub struct Tick<'info> {
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    /// CHECK: instructions sysvar, read by `require_hydra_crank`.
    #[account(address = INSTRUCTIONS_SYSVAR_ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
}

impl Tick<'_> {
    pub fn handler(ctx: Context<Tick>) -> Result<()> {
        let room = &mut ctx.accounts.room;
        require_hydra_crank(
            &ctx.accounts.instructions_sysvar.to_account_info(),
            &room.crank,
            0,
        )?;
        game::tick(room, Clock::get()?.unix_timestamp);
        Ok(())
    }
}
