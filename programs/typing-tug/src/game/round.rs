//! A round: the VRF draws one word per lane, and the first player in each lane
//! to type it exactly wins the lane.

use anchor_lang::prelude::*;

use crate::constants::{MAX_TEAM_SIZE, WORD_LEN};
use crate::errors::TugError;
use crate::state::{Room, RoomStatus, WordState};

use super::rope::{after_lane_decided, pull_rope};
use super::timer::concede_forfeited_lanes;

/// Pick one word per lane from 4-byte windows of the VRF output.
pub fn pick_lane_words(
    randomness: &[u8; 32],
    words: &[[u8; WORD_LEN]],
    count: usize,
    lanes: usize,
) -> [[u8; WORD_LEN]; MAX_TEAM_SIZE] {
    let mut out = [[0u8; WORD_LEN]; MAX_TEAM_SIZE];
    for (lane, slot) in out.iter_mut().enumerate().take(lanes) {
        let b = &randomness[lane * 4..lane * 4 + 4];
        let r = u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize;
        *slot = words[r % count];
    }
    out
}

/// Called from the VRF callback once words for the current request arrive.
pub fn start_round(room: &mut Room, lane_words: [[u8; WORD_LEN]; MAX_TEAM_SIZE], now: i64) {
    room.lane_words = lane_words;
    room.lane_winner = [0; MAX_TEAM_SIZE];
    room.word_state = WordState::Active as u8;
    room.round_started_at = now;
    // Waiting for randomness is not the players' fault: restart their inactivity clocks.
    for i in 0..room.player_count() {
        room.last_active[i] = now;
    }
    // A lane whose player already forfeited goes straight to the opponent.
    concede_forfeited_lanes(room, now);
}

#[derive(Debug, PartialEq, Eq)]
pub enum SubmitResult {
    /// Counters updated; the word was wrong or not yet live.
    Recorded,
    /// This submission won the lane.
    LaneWon,
}

/// What a player sent: the typed text plus their running keystroke counters.
pub struct Submission {
    pub slot: usize,
    pub round: u32,
    pub typed: [u8; WORD_LEN],
    pub typed_len: u8,
    pub keys_total: u32,
    pub keys_wrong: u32,
}

/// Records a submission and, if it is the first exact match in its lane this
/// round, wins the lane and pulls the rope.
pub fn submit(room: &mut Room, s: &Submission, now: i64) -> Result<SubmitResult> {
    require!(room.status == RoomStatus::Live as u8, TugError::NotLive);
    require!(now < room.ends_at, TugError::MatchOver);
    require!(room.forfeited & (1 << s.slot) == 0, TugError::Forfeited);

    // Keystroke counters are self-reported and cumulative: only accept growth,
    // and never more wrong keys than keys.
    let total = s.keys_total.max(room.keys_total[s.slot]);
    let wrong = s.keys_wrong.max(room.keys_wrong[s.slot]).min(total);
    room.keys_total[s.slot] = total;
    room.keys_wrong[s.slot] = wrong;
    room.last_active[s.slot] = now;

    if room.word_state != WordState::Active as u8 || s.round != room.round {
        return Ok(SubmitResult::Recorded);
    }
    let lane = room.lane_of(s.slot);
    if room.lane_winner[lane] != 0 {
        // Lost the race for this lane (or already won it): counters still count.
        return Ok(SubmitResult::Recorded);
    }
    if !word_matches(&room.lane_words[lane], &s.typed, s.typed_len) {
        return Ok(SubmitResult::Recorded);
    }

    let team = room.team_of(s.slot);
    room.lane_winner[lane] = team;
    room.words_won[s.slot] = room.words_won[s.slot].saturating_add(1);
    pull_rope(room, team);
    after_lane_decided(room, now);
    Ok(SubmitResult::LaneWon)
}

/// Exact match: same length and same letters (a prefix does not count).
fn word_matches(expected: &[u8; WORD_LEN], typed: &[u8; WORD_LEN], typed_len: u8) -> bool {
    let len = expected.iter().position(|&c| c == 0).unwrap_or(WORD_LEN);
    typed_len as usize == len && expected[..len] == typed[..len]
}
