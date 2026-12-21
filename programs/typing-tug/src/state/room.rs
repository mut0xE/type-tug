use anchor_lang::prelude::*;

use crate::constants::{MAX_PLAYERS, MAX_TEAM_SIZE, WORD_LEN};
use crate::state::Outcome;

/// One match, at PDA `["room", creator, room_id]`. Created on base, delegated to
/// the ER for the match, committed back with the outcome. Kept well under the
/// 10,240-byte commit limit.
///
/// Field order is the on-chain layout: do not reorder.
#[account]
#[derive(InitSpace)]
pub struct Room {
    // ── identity and settings ──
    pub bump: u8,
    pub room_id: u64,
    pub creator: Pubkey,
    /// Lamports per seat.
    pub stake: u64,
    pub team_size: u8,
    pub duration_secs: u16,
    /// `RoomStatus`.
    pub status: u8,

    // ── seats ──
    /// Slot layout: team A = 0..team_size, team B = team_size..2*team_size.
    /// Lane i is players[i] vs players[team_size + i].
    pub players: [Pubkey; MAX_PLAYERS],
    /// Bitmask of filled slots.
    pub joined: u16,

    // ── clock (unix seconds) ──
    pub created_at: i64,
    pub fill_deadline: i64,
    pub ready_at: i64,
    pub started_at: i64,
    pub ends_at: i64,

    // ── rope ──
    /// Negative = pulled toward team A, positive = toward team B.
    pub rope: i8,
    /// Reaching ±rope_line ends the match at once.
    pub rope_line: i8,

    // ── current round ──
    pub round: u32,
    /// `WordState`.
    pub word_state: u8,
    pub vrf_request_id: u64,
    pub word_requested_at: i64,
    pub round_started_at: i64,
    pub lane_words: [[u8; WORD_LEN]; MAX_TEAM_SIZE],
    /// 0 = undecided, 1 = team A, 2 = team B.
    pub lane_winner: [u8; MAX_TEAM_SIZE],

    // ── per-player stats (by slot) ──
    pub words_won: [u16; MAX_PLAYERS],
    /// Client-reported keystroke counters (cumulative). Only XP depends on them.
    pub keys_total: [u32; MAX_PLAYERS],
    pub keys_wrong: [u32; MAX_PLAYERS],
    pub last_active: [i64; MAX_PLAYERS],
    /// Bitmask of slots that timed out.
    pub forfeited: u16,
    pub xp: [u32; MAX_PLAYERS],

    // ── result and crank ──
    /// `Outcome`.
    pub outcome: u8,
    pub crank: Pubkey,
    pub crank_seed: [u8; 32],
}

impl Room {
    pub fn player_count(&self) -> usize {
        self.team_size as usize * 2
    }

    pub fn is_full(&self) -> bool {
        self.joined.count_ones() as usize == self.player_count()
    }

    pub fn slot_of(&self, who: &Pubkey) -> Option<usize> {
        (0..self.player_count()).find(|&i| self.joined & (1 << i) != 0 && self.players[i] == *who)
    }

    /// Fill order A0, B0, A1, B1, ... so both teams grow evenly.
    pub fn next_free_slot(&self) -> Option<usize> {
        let n = self.team_size as usize;
        (0..n)
            .flat_map(|i| [i, n + i])
            .find(|&s| self.joined & (1 << s) == 0)
    }

    /// `Outcome::TeamA` or `Outcome::TeamB`, as `u8`.
    pub fn team_of(&self, slot: usize) -> u8 {
        if slot < self.team_size as usize {
            Outcome::TeamA as u8
        } else {
            Outcome::TeamB as u8
        }
    }

    pub fn lane_of(&self, slot: usize) -> usize {
        slot % self.team_size as usize
    }
}
