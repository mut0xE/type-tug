use anchor_lang::prelude::*;

use crate::errors::TugError;
use crate::game;
use crate::state::{Escrow, EscrowState, Profile, Room, RoomStatus};
use crate::utils::{check_player_wallet, pay_out, profile_pda};

/// Pays out a finished room and records XP/wins on each player's profile.
/// Shared by `settle_action` (automatic, 1v1) and `settle_direct` (manual, teams).
///
/// Idempotent through `escrow.state`: the second caller fails with
/// `BadEscrowState` and moves nothing.
///
/// `wallets` and `profiles` are every player's wallet and profile, in slot order.
pub fn settle<'info>(
    room_info: &AccountInfo<'info>,
    escrow: &mut Box<Account<'info, Escrow>>,
    wallets: &[AccountInfo<'info>],
    profiles: &[AccountInfo<'info>],
    require_undelegated: bool,
) -> Result<()> {
    // ── 1. The room is this escrow's room, finished, and its escrow still locked ──
    require_keys_eq!(room_info.key(), escrow.room, TugError::AccountMismatch);
    // During the post-commit action the room may still be owned by the delegation
    // program; its data is the committed ER state either way. The direct path
    // requires the room to be fully back on base.
    let owner_ok = room_info.owner == &crate::ID
        || (!require_undelegated && room_info.owner == &ephemeral_rollups_sdk::id());
    require!(owner_ok, TugError::RoomNotSettleable);
    let room = Room::try_deserialize(&mut &room_info.try_borrow_data()?[..])?;
    require!(
        room.status == RoomStatus::Finished as u8,
        TugError::RoomNotSettleable
    );
    require!(
        escrow.state == EscrowState::Locked as u8,
        TugError::BadEscrowState
    );

    let n = room.player_count();
    require!(
        wallets.len() == n && profiles.len() == n,
        TugError::AccountMismatch
    );
    let amounts = game::payouts(&room)?;
    let escrow_info = escrow.to_account_info();

    for slot in 0..n {
        let player = room.players[slot];

        // ── 2. Pay this player (losers get 0 but must still be passed) ──
        if amounts[slot] > 0 {
            check_player_wallet(&wallets[slot], &player)?;
            pay_out(&escrow_info, &wallets[slot], amounts[slot])?;
        } else {
            require_keys_eq!(wallets[slot].key(), player, TugError::AccountMismatch);
        }

        // ── 3. Record XP, match, words and win on their profile ──
        let profile_info = &profiles[slot];
        require_keys_eq!(
            profile_info.key(),
            profile_pda(&player),
            TugError::AccountMismatch
        );
        require_keys_eq!(*profile_info.owner, crate::ID, TugError::AccountMismatch);
        require!(profile_info.is_writable, TugError::AccountMismatch);
        let mut profile = Profile::try_deserialize(&mut &profile_info.try_borrow_data()?[..])?;
        profile.xp = profile.xp.saturating_add(room.xp[slot] as u64);
        profile.matches = profile.matches.saturating_add(1);
        profile.words_won = profile
            .words_won
            .saturating_add(room.words_won[slot] as u32);
        if room.team_of(slot) == room.outcome {
            profile.wins = profile.wins.saturating_add(1);
        }
        profile.try_serialize(&mut &mut profile_info.try_borrow_mut_data()?[..])?;
    }

    // ── 4. Close the books ──
    escrow.state = EscrowState::Settled as u8;
    Ok(())
}
