//! `delegate_room` — base, any signer. Locks the escrow and delegates the full
//! room to the ER. Pass `validator` to pin a region (pick the one closest to
//! the players).

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::delegate;
use ephemeral_rollups_sdk::cpi::DelegateConfig;

use crate::constants::*;
use crate::errors::TugError;
use crate::state::{Escrow, EscrowState, Room, RoomStatus};

#[delegate]
#[derive(Accounts)]
#[instruction(creator: Pubkey, room_id: u64)]
pub struct DelegateRoom<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: the room PDA to delegate; status is checked in the handler.
    #[account(mut, del, seeds = [ROOM_SEED, creator.as_ref(), &room_id.to_le_bytes()], bump)]
    pub room: UncheckedAccount<'info>,
    #[account(mut, seeds = [ESCROW_SEED, room.key().as_ref()], bump = escrow.bump)]
    pub escrow: Box<Account<'info, Escrow>>,
    /// CHECK: optional ER validator identity to pin the region.
    pub validator: Option<UncheckedAccount<'info>>,
}

impl DelegateRoom<'_> {
    pub fn handler(ctx: Context<DelegateRoom>, creator: Pubkey, room_id: u64) -> Result<()> {
        // The room is unchecked (the delegate macro needs it raw): decode to check status.
        {
            let data = ctx.accounts.room.try_borrow_data()?;
            let room = Room::try_deserialize(&mut &data[..])?;
            require!(room.status == RoomStatus::Ready as u8, TugError::NotReady);
        }
        require!(
            ctx.accounts.escrow.state == EscrowState::Open as u8,
            TugError::BadEscrowState
        );
        ctx.accounts.escrow.state = EscrowState::Locked as u8;

        let id = room_id.to_le_bytes();
        ctx.accounts.delegate_room(
            &ctx.accounts.payer,
            &[ROOM_SEED, creator.as_ref(), &id],
            DelegateConfig {
                validator: ctx.accounts.validator.as_ref().map(|v| v.key()),
                ..Default::default()
            },
        )?;
        Ok(())
    }
}
