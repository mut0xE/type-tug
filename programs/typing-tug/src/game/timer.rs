//! The Hydra crank's job: end the match when time runs out, and forfeit
//! players who stop typing.

use crate::constants::INACTIVITY_SECS;
use crate::state::{Outcome, Room, RoomStatus, WordState};

use super::rope::{after_lane_decided, outcome_by_rope, pull_rope};
use super::scoring::finish;

/// Crank body: match timer and inactivity forfeits. Idempotent; a no-op once finished.
pub fn tick(room: &mut Room, now: i64) {
    if room.status != RoomStatus::Live as u8 {
        return;
    }

    // Time is up: the rope decides.
    if now >= room.ends_at {
        finish(room, outcome_by_rope(room));
        return;
    }

    // Only count inactivity while there is a word to type.
    if room.word_state != WordState::Active as u8 {
        return;
    }
    mark_inactive_players(room, now);

    let n = room.team_size as usize;
    let team_a_out = (0..n).all(|i| room.forfeited & (1 << i) != 0);
    let team_b_out = (n..2 * n).all(|i| room.forfeited & (1 << i) != 0);
    match (team_a_out, team_b_out) {
        // Both teams stopped typing: whoever the rope favours still wins. Only a
        // rope at center is a draw (same rule as the timer running out).
        (true, true) => finish(room, outcome_by_rope(room)),
        (true, false) => finish(room, Outcome::TeamB),
        (false, true) => finish(room, Outcome::TeamA),
        (false, false) => concede_forfeited_lanes(room, now),
    }
}

/// Forfeits every player who still has a word to type and has been idle longer
/// than `INACTIVITY_SECS`.
fn mark_inactive_players(room: &mut Room, now: i64) {
    for slot in 0..room.player_count() {
        // A player whose lane is already decided this round has nothing to type.
        if room.lane_winner[room.lane_of(slot)] != 0 {
            continue;
        }
        if room.forfeited & (1 << slot) == 0 && now - room.last_active[slot] > INACTIVITY_SECS {
            room.forfeited |= 1 << slot;
        }
    }
}

/// A forfeited player's lane goes to the opponent (if the opponent is still in).
pub(super) fn concede_forfeited_lanes(room: &mut Room, now: i64) {
    if room.word_state != WordState::Active as u8 || room.status != RoomStatus::Live as u8 {
        return;
    }
    let n = room.team_size as usize;
    for lane in 0..n {
        if room.lane_winner[lane] != 0 {
            continue;
        }
        let a_out = room.forfeited & (1 << lane) != 0;
        let b_out = room.forfeited & (1 << (n + lane)) != 0;
        let winner = match (a_out, b_out) {
            (true, false) => Outcome::TeamB as u8,
            (false, true) => Outcome::TeamA as u8,
            _ => continue,
        };
        room.lane_winner[lane] = winner;
        pull_rope(room, winner);
        after_lane_decided(room, now);
        // The concession may have ended the match or the round.
        if room.status != RoomStatus::Live as u8 || room.word_state != WordState::Active as u8 {
            return;
        }
    }
}
