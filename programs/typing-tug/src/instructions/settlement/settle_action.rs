//! `settle_action` — base, post-commit Magic Action scheduled by `finalize`
//! (1v1 only). Only the delegation program can sign `escrow`, and `escrow_auth`
//! must be this room's PDA, so nobody can call it directly.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::action;

use crate::constants::{ACTION_ESCROW_INDEX, ESCROW_SEED};
use crate::errors::TugError;
use crate::state::Escrow;
use crate::utils::settle;

#[action]
#[derive(Accounts)]
pub struct SettleAction<'info> {
    /// CHECK: committed room; owner and contents are validated in `settle`.
    pub room: UncheckedAccount<'info>,
    #[account(mut, seeds = [ESCROW_SEED, room.key().as_ref()], bump = escrow_state.bump)]
    pub escrow_state: Box<Account<'info, Escrow>>,
    /// CHECK: validated in `settle` (= room player A's wallet).
    #[account(mut)]
    pub player_a: UncheckedAccount<'info>,
    /// CHECK: validated in `settle` (= room player B's wallet).
    #[account(mut)]
    pub player_b: UncheckedAccount<'info>,
    /// CHECK: validated in `settle` (profile PDA of player A).
    #[account(mut)]
    pub profile_a: UncheckedAccount<'info>,
    /// CHECK: validated in `settle` (profile PDA of player B).
    #[account(mut)]
    pub profile_b: UncheckedAccount<'info>,
    /// CHECK: program that scheduled the action.
    #[account(address = crate::ID @ TugError::Unauthorized)]
    pub source_program: UncheckedAccount<'info>,
    /// CHECK: must be this room's PDA: only actions this program scheduled for this
    /// room can drive the payout.
    #[account(address = room.key() @ TugError::Unauthorized)]
    pub escrow_auth: UncheckedAccount<'info>,
    /// CHECK: only the delegation program can sign for this PDA, so `signer` proves
    /// the call arrived through the real post-commit path.
    #[account(
        signer @ TugError::Unauthorized,
        address = ephemeral_rollups_sdk::pda::ephemeral_balance_pda_from_payer(
            &escrow_auth.key(),
            ACTION_ESCROW_INDEX,
        ) @ TugError::Unauthorized,
    )]
    pub escrow: UncheckedAccount<'info>,
}

impl SettleAction<'_> {
    pub fn handler(ctx: Context<SettleAction>) -> Result<()> {
        let a = &ctx.accounts;
        let wallets = [a.player_a.to_account_info(), a.player_b.to_account_info()];
        let profiles = [a.profile_a.to_account_info(), a.profile_b.to_account_info()];
        settle(
            &a.room.to_account_info(),
            &mut ctx.accounts.escrow_state,
            &wallets,
            &profiles,
            false, // the room may still be owned by the delegation program here
        )
    }
}
