//! `join_room` — base, any wallet. Takes the next free seat and the stake; the
//! last seat filled makes the room Ready.

use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::TugError;
use crate::state::{Escrow, Profile, Room, RoomStatus};
use crate::utils::{deposit, init_profile};

#[derive(Accounts)]
pub struct JoinRoom<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    #[account(mut, seeds = [ESCROW_SEED, room.key().as_ref()], bump = escrow.bump)]
    pub escrow: Box<Account<'info, Escrow>>,
    #[account(
        init_if_needed,
        payer = player,
        space = 8 + Profile::INIT_SPACE,
        seeds = [PROFILE_SEED, player.key().as_ref()],
        bump
    )]
    pub profile: Box<Account<'info, Profile>>,
    pub system_program: Program<'info, System>,
}

impl JoinRoom<'_> {
    pub fn handler(ctx: Context<JoinRoom>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let player = ctx.accounts.player.key();
        let room = &mut ctx.accounts.room;
        require!(room.status == RoomStatus::Open as u8, TugError::NotOpen);
        require!(now <= room.fill_deadline, TugError::FillWindowClosed);
        require!(room.slot_of(&player).is_none(), TugError::AlreadyJoined);

        let slot = room.next_free_slot().ok_or(TugError::RoomFull)?;
        room.players[slot] = player;
        room.joined |= 1 << slot;
        if room.is_full() {
            room.status = RoomStatus::Ready as u8;
            room.ready_at = now;
        }
        let stake = room.stake;
        ctx.accounts.escrow.deposits += 1;

        init_profile(&mut ctx.accounts.profile, player, ctx.bumps.profile);
        deposit(
            &ctx.accounts.system_program,
            &ctx.accounts.player,
            &ctx.accounts.escrow.to_account_info(),
            stake,
        )
    }
}
