//! `refund_unfilled` — base, permissionless. Refunds every depositor when the
//! room did not fill in time, or filled but was never delegated.
//!
//! `remaining_accounts`: each joined player's wallet (writable), in slot order.

use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::TugError;
use crate::state::{Escrow, EscrowState, Room, RoomStatus};
use crate::utils::{check_player_wallet, pay_out};

#[derive(Accounts)]
pub struct RefundUnfilled<'info> {
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    #[account(mut, seeds = [ESCROW_SEED, room.key().as_ref()], bump = escrow.bump)]
    pub escrow: Box<Account<'info, Escrow>>,
}

impl RefundUnfilled<'_> {
    pub fn handler<'info>(ctx: Context<'info, RefundUnfilled<'info>>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let room = &mut ctx.accounts.room;

        // Open past the fill deadline, or Ready but never started after the grace period.
        let allowed = (room.status == RoomStatus::Open as u8 && now > room.fill_deadline)
            || (room.status == RoomStatus::Ready as u8
                && now > room.ready_at.max(room.fill_deadline) + START_GRACE_SECS);
        require!(allowed, TugError::RefundTooEarly);
        require!(
            ctx.accounts.escrow.state == EscrowState::Open as u8,
            TugError::BadEscrowState
        );

        let slots: Vec<usize> = (0..room.player_count())
            .filter(|&i| room.joined & (1 << i) != 0)
            .collect();
        require!(
            ctx.remaining_accounts.len() == slots.len(),
            TugError::AccountMismatch
        );
        let escrow_info = ctx.accounts.escrow.to_account_info();
        for (wallet, &slot) in ctx.remaining_accounts.iter().zip(slots.iter()) {
            check_player_wallet(wallet, &room.players[slot])?;
            pay_out(&escrow_info, wallet, room.stake)?;
        }
        room.status = RoomStatus::Refunded as u8;
        ctx.accounts.escrow.state = EscrowState::Refunded as u8;
        Ok(())
    }
}
