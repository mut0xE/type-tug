//! `settle_direct` — base, permissionless. Team settlement, or reconciliation of
//! a 1v1 whose post-commit action was dropped. The room must be back on base
//! (undelegated) with a final outcome.
//!
//! `remaining_accounts`: every player's wallet in slot order, then every
//! player's profile in slot order.

use anchor_lang::prelude::*;

use crate::constants::ESCROW_SEED;
use crate::errors::TugError;
use crate::state::Escrow;
use crate::utils::settle;

#[derive(Accounts)]
pub struct SettleDirect<'info> {
    /// CHECK: must be back on base (owned by this program); validated in `settle`.
    pub room: UncheckedAccount<'info>,
    #[account(mut, seeds = [ESCROW_SEED, room.key().as_ref()], bump = escrow.bump)]
    pub escrow: Box<Account<'info, Escrow>>,
}

impl SettleDirect<'_> {
    pub fn handler<'info>(ctx: Context<'info, SettleDirect<'info>>) -> Result<()> {
        let rem = ctx.remaining_accounts;
        require!(rem.len() % 2 == 0, TugError::AccountMismatch);
        let (wallets, profiles) = rem.split_at(rem.len() / 2);
        settle(
            &ctx.accounts.room.to_account_info(),
            &mut ctx.accounts.escrow,
            wallets,
            profiles,
            true,
        )
    }
}
