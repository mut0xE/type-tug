//! `finalize` — ER, permissionless once the match is finished. Cancels the
//! crank, then commits and undelegates the room back to base.
//!
//! For 1v1 it also schedules the post-commit `settle_action`, which pays out on
//! base automatically. Team rooms (and any 1v1 whose action was dropped) settle
//! with `settle_direct`.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::anchor::commit;
use ephemeral_rollups_sdk::consts::EPHEMERAL_VAULT_ID;
use ephemeral_rollups_sdk::crank::hydra::ephemeral as hydra_cpi;
use ephemeral_rollups_sdk::ephem::{CallHandler, FoldableIntentBuilder, MagicIntentBundleBuilder};
use ephemeral_rollups_sdk::{ActionArgs, ShortAccountMeta};

use crate::constants::{HYDRA_EPHEMERAL_ID, ROOM_SEED};
use crate::errors::TugError;
use crate::state::{Room, RoomStatus};
use crate::utils::{escrow_pda, profile_pda};

#[commit]
#[derive(Accounts)]
pub struct Finalize<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    /// CHECK: the room's crank (checked against `room.crank`); may already be closed.
    #[account(mut)]
    pub crank: UncheckedAccount<'info>,
    /// CHECK: ephemeral vault used by Hydra.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: Hydra ephemeral program (CPI target).
    #[account(address = HYDRA_EPHEMERAL_ID)]
    pub hydra_program: UncheckedAccount<'info>,
    /// CHECK: destination program for the post-commit action.
    #[account(address = crate::ID)]
    pub program_id: UncheckedAccount<'info>,
}

impl Finalize<'_> {
    pub fn handler(ctx: Context<Finalize>) -> Result<()> {
        let room = &ctx.accounts.room;
        require!(
            room.status == RoomStatus::Finished as u8,
            TugError::NotFinished
        );
        let creator = room.creator;
        let id = room.room_id.to_le_bytes();
        let room_seeds: &[&[u8]] = &[ROOM_SEED, creator.as_ref(), &id, &[room.bump]];
        let room_info = ctx.accounts.room.to_account_info();

        // ── 1. Cancel the crank before the room leaves the ER (it writes the room) ──
        if room.crank != Pubkey::default() {
            require_keys_eq!(ctx.accounts.crank.key(), room.crank, TugError::WrongCrank);
            let crank = ctx.accounts.crank.to_account_info();
            if crank.owner == &HYDRA_EPHEMERAL_ID && !crank.data_is_empty() {
                hydra_cpi::cancel(
                    &room_info,
                    &crank,
                    &room_info,
                    &ctx.accounts.vault.to_account_info(),
                    &ctx.accounts.magic_program.to_account_info(),
                    &[room_seeds],
                )?;
            }
        }
        ctx.accounts.room.exit(&crate::ID)?;

        // ── 2. Commit + undelegate the room ──
        // The intent builder copies `is_signer` from each AccountInfo into the CPI
        // metas, and `invoke_signed` only signs metas already marked as signers. The
        // room PDA is the action's escrow authority, so flag it here or the magic
        // program rejects the intent with "missing required signature".
        let mut room_info = room_info;
        room_info.is_signer = true;

        let builder = MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[room_info.clone()]);

        // ── 3. 1v1 only: pay out on base right after the commit ──
        if ctx.accounts.room.team_size == 1 {
            let a = ctx.accounts.room.players[0];
            let b = ctx.accounts.room.players[1];
            let w = |k: Pubkey| ShortAccountMeta {
                pubkey: k.to_bytes().into(),
                is_writable: true,
            };
            let r = |k: Pubkey| ShortAccountMeta {
                pubkey: k.to_bytes().into(),
                is_writable: false,
            };
            let room_key = room_info.key();
            let action = CallHandler {
                destination_program: crate::ID,
                // Must match the `SettleAction` accounts order.
                accounts: vec![
                    r(room_key),
                    w(escrow_pda(&room_key)),
                    w(a),
                    w(b),
                    w(profile_pda(&a)),
                    w(profile_pda(&b)),
                ],
                args: ActionArgs::new(anchor_lang::InstructionData::data(
                    &crate::instruction::SettleAction {},
                )),
                // The room PDA is the escrow authority; `settle_action` pins it.
                escrow_authority: room_info.clone(),
                compute_units: 300_000,
            };
            builder
                .add_post_commit_actions([action])
                .build_and_invoke_signed(&[room_seeds])?;
        } else {
            builder.build_and_invoke_signed(&[room_seeds])?;
        }
        Ok(())
    }
}
