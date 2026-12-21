//! End of match: the outcome, each player's XP, and who gets paid what.
//!
//! Money follows the outcome only. XP uses self-reported keystrokes, so it
//! never decides who is paid.

use anchor_lang::prelude::*;

use crate::constants::{MAX_PLAYERS, XP_PER_WORD, XP_WIN_BONUS};
use crate::errors::TugError;
use crate::state::{Outcome, Room, RoomStatus};

/// Ends the match with `outcome` and computes everyone's XP. Runs once: later
/// calls are ignored.
pub fn finish(room: &mut Room, outcome: Outcome) {
    if room.status == RoomStatus::Finished as u8 {
        return;
    }
    room.status = RoomStatus::Finished as u8;
    room.outcome = outcome as u8;
    for slot in 0..room.player_count() {
        let won = room.team_of(slot) == outcome as u8;
        room.xp[slot] = compute_xp(
            room.words_won[slot],
            room.keys_total[slot],
            room.keys_wrong[slot],
            won,
        );
    }
}

/// Percentage of wrong keystrokes, 0–100.
pub fn error_pct(total: u32, wrong: u32) -> u32 {
    if total == 0 {
        0
    } else {
        (wrong.min(total) as u64 * 100 / total as u64) as u32
    }
}

/// Words earn XP; accuracy scales a bonus of the same size; winning adds a flat bonus.
pub fn compute_xp(words_won: u16, total: u32, wrong: u32, won: bool) -> u32 {
    let base = words_won as u32 * XP_PER_WORD;
    let accuracy_bonus = base * (100 - error_pct(total, wrong)) / 100;
    base + accuracy_bonus + if won { XP_WIN_BONUS } else { 0 }
}

/// Amount each player receives at settlement, by slot.
/// Draw: everyone gets their stake back. Win: the winning team splits the pot.
pub fn payouts(room: &Room) -> Result<[u64; MAX_PLAYERS]> {
    let mut out = [0u64; MAX_PLAYERS];
    let n = room.team_size as usize;
    let pot = room
        .stake
        .checked_mul(2 * n as u64)
        .ok_or(TugError::Overflow)?;
    match room.outcome {
        x if x == Outcome::Draw as u8 => {
            for v in out.iter_mut().take(2 * n) {
                *v = room.stake;
            }
        }
        x if x == Outcome::TeamA as u8 || x == Outcome::TeamB as u8 => {
            // Each winner gets an equal share; pot = 2n * stake divides evenly by n.
            let share = pot / n as u64;
            let start = if x == Outcome::TeamA as u8 { 0 } else { n };
            for v in out.iter_mut().skip(start).take(n) {
                *v = share;
            }
        }
        _ => return err!(TugError::NotFinished),
    }
    Ok(out)
}
