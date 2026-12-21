//! Unit tests for the match rules. Run with `cargo test -p typing-tug`.

use anchor_lang::prelude::*;

use super::*;
use crate::constants::*;
use crate::state::*;

fn w(s: &str) -> [u8; WORD_LEN] {
    let mut out = [0u8; WORD_LEN];
    out[..s.len()].copy_from_slice(s.as_bytes());
    out
}

fn live_room(team_size: u8) -> Room {
    let n = team_size as usize;
    let mut room = Room {
        bump: 0,
        room_id: 1,
        creator: Pubkey::default(),
        stake: 1_000_000,
        team_size,
        duration_secs: 60,
        status: RoomStatus::Live as u8,
        players: [Pubkey::default(); MAX_PLAYERS],
        joined: 0,
        created_at: 0,
        fill_deadline: 0,
        ready_at: 0,
        started_at: 0,
        ends_at: 60,
        rope: 0,
        rope_line: rope_line_for(team_size),
        round: 1,
        word_state: WordState::Idle as u8,
        vrf_request_id: 0,
        word_requested_at: 0,
        round_started_at: 0,
        lane_words: [[0; WORD_LEN]; MAX_TEAM_SIZE],
        lane_winner: [0; MAX_TEAM_SIZE],
        words_won: [0; MAX_PLAYERS],
        keys_total: [0; MAX_PLAYERS],
        keys_wrong: [0; MAX_PLAYERS],
        last_active: [0; MAX_PLAYERS],
        forfeited: 0,
        xp: [0; MAX_PLAYERS],
        outcome: 0,
        crank: Pubkey::default(),
        crank_seed: [0; 32],
    };
    for i in 0..2 * n {
        room.players[i] = Pubkey::new_unique();
        room.joined |= 1 << i;
    }
    room
}

fn sub(slot: usize, round: u32, word: &str, total: u32, wrong: u32) -> Submission {
    Submission {
        slot,
        round,
        typed: w(word),
        typed_len: word.len() as u8,
        keys_total: total,
        keys_wrong: wrong,
    }
}

fn words(room: &mut Room, list: &[&str], now: i64) {
    let mut lw = [[0u8; WORD_LEN]; MAX_TEAM_SIZE];
    for (i, s) in list.iter().enumerate() {
        lw[i] = w(s);
    }
    start_round(room, lw, now);
}

#[test]
fn first_correct_wins_the_lane_and_moves_rope() {
    let mut room = live_room(1);
    words(&mut room, &["apple"], 1);
    assert_eq!(
        submit(&mut room, &sub(0, 1, "appel", 5, 2), 2).unwrap(),
        SubmitResult::Recorded
    );
    assert_eq!(
        submit(&mut room, &sub(1, 1, "apple", 5, 0), 2).unwrap(),
        SubmitResult::LaneWon
    );
    assert_eq!(room.rope, 1);
    assert_eq!(room.word_state, WordState::NeedWords as u8);
    assert_eq!(room.round, 2);
    // Late correct answer for the old round is only recorded.
    assert_eq!(
        submit(&mut room, &sub(0, 1, "apple", 10, 2), 3).unwrap(),
        SubmitResult::Recorded
    );
}

#[test]
fn prefix_of_word_does_not_win() {
    let mut room = live_room(1);
    words(&mut room, &["apple"], 1);
    assert_eq!(
        submit(&mut room, &sub(0, 1, "app", 3, 0), 2).unwrap(),
        SubmitResult::Recorded
    );
}

#[test]
fn rope_crossing_line_finishes_match() {
    let mut room = live_room(1);
    for r in 1..=rope_line_for(1) as u32 {
        room.round = r;
        words(&mut room, &["cat"], r as i64);
        submit(&mut room, &sub(0, r, "cat", r * 3, 0), r as i64).unwrap();
    }
    assert_eq!(room.status, RoomStatus::Finished as u8);
    assert_eq!(room.outcome, Outcome::TeamA as u8);
    assert!(room.xp[0] > room.xp[1]);
}

#[test]
fn keystroke_counters_are_monotonic_and_bounded() {
    let mut room = live_room(1);
    words(&mut room, &["dog"], 1);
    submit(&mut room, &sub(0, 1, "x", 10, 4), 2).unwrap();
    submit(&mut room, &sub(0, 1, "y", 3, 50), 2).unwrap();
    assert_eq!(room.keys_total[0], 10);
    assert_eq!(room.keys_wrong[0], 10);
}

#[test]
fn timer_end_decides_by_rope_side_and_center_is_draw() {
    let mut room = live_room(1);
    tick(&mut room, 60);
    assert_eq!(room.outcome, Outcome::Draw as u8);
    let mut room = live_room(1);
    room.rope = 2;
    tick(&mut room, 61);
    assert_eq!(room.outcome, Outcome::TeamB as u8);
}

#[test]
fn inactive_player_forfeits_in_1v1() {
    let mut room = live_room(1);
    words(&mut room, &["sun"], 0);
    submit(&mut room, &sub(0, 1, "s", 1, 0), 20).unwrap();
    tick(&mut room, 31);
    assert_eq!(room.status, RoomStatus::Finished as u8);
    assert_eq!(room.outcome, Outcome::TeamA as u8);
}

#[test]
fn inactivity_not_counted_while_waiting_for_words() {
    let mut room = live_room(1);
    room.word_state = WordState::Pending as u8;
    tick(&mut room, 45);
    assert_eq!(room.status, RoomStatus::Live as u8);
}

#[test]
fn team_lanes_and_forfeit_concession() {
    let mut room = live_room(2);
    words(&mut room, &["red", "blue"], 0);
    // A0 (slot 0) beats B0 (slot 2) on lane 0.
    submit(&mut room, &sub(0, 1, "red", 3, 0), 5).unwrap();
    assert_eq!(room.lane_winner[0], Outcome::TeamA as u8);
    // B1 (slot 3) stays active; A1 (slot 1) goes idle and forfeits: lane 1 goes to B.
    submit(&mut room, &sub(3, 1, "bl", 2, 0), 25).unwrap();
    submit(&mut room, &sub(0, 1, "r", 4, 0), 25).unwrap();
    submit(&mut room, &sub(2, 1, "r", 1, 0), 25).unwrap();
    tick(&mut room, 31);
    assert_eq!(room.lane_winner[1], Outcome::TeamB as u8);
    assert_eq!(room.status, RoomStatus::Live as u8);
    assert_eq!(room.rope, 0);
    assert_eq!(room.word_state, WordState::NeedWords as u8);
}

#[test]
fn decided_lane_players_are_not_timed_out() {
    let mut room = live_room(2);
    words(&mut room, &["red", "blue"], 0);
    submit(&mut room, &sub(0, 1, "red", 3, 0), 1).unwrap();
    // Lane 1 keeps racing; lane-0 players (slots 0 and 2) sit idle.
    submit(&mut room, &sub(1, 1, "bl", 2, 0), 30).unwrap();
    submit(&mut room, &sub(3, 1, "bl", 2, 0), 30).unwrap();
    tick(&mut room, 40);
    assert_eq!(room.forfeited, 0);
    assert_eq!(room.status, RoomStatus::Live as u8);
}

#[test]
fn payouts_split_pot_and_refund_draws() {
    let mut room = live_room(2);
    finish(&mut room, Outcome::TeamB);
    let p = payouts(&room).unwrap();
    assert_eq!(p[..4], [0, 0, 2_000_000, 2_000_000]);
    assert_eq!(p.iter().sum::<u64>(), 4 * room.stake);
    let mut room = live_room(1);
    finish(&mut room, Outcome::Draw);
    assert_eq!(payouts(&room).unwrap()[..2], [1_000_000, 1_000_000]);
}

#[test]
fn xp_rewards_accuracy() {
    assert_eq!(compute_xp(3, 100, 0, false), 60);
    assert_eq!(compute_xp(3, 100, 50, false), 45);
    assert_eq!(compute_xp(3, 100, 100, true), 55);
    assert_eq!(compute_xp(0, 0, 0, true), 25);
}

#[test]
fn fill_order_alternates_teams() {
    let mut room = live_room(2);
    room.joined = 0;
    let mut order = vec![];
    while let Some(s) = room.next_free_slot() {
        order.push(s);
        room.joined |= 1 << s;
    }
    assert_eq!(order, vec![0, 2, 1, 3]);
}

/// Regression: both players idle out in the same tick while the rope leans to B.
/// B was ahead, so B wins and is paid; it used to be called a draw and refunded.
#[test]
fn both_idle_at_once_rope_decides() {
    let mut room = live_room(1);
    for r in 1..=2u32 {
        room.round = r;
        words(&mut room, &["cat"], r as i64);
        submit(&mut room, &sub(1, r, "cat", r * 3, 0), r as i64).unwrap();
    }
    assert_eq!(room.rope, 2);
    // Round 3 starts at t=10 and nobody types: both clocks run out together.
    room.round = 3;
    words(&mut room, &["dog"], 10);
    tick(&mut room, 41);
    assert_eq!(room.status, RoomStatus::Finished as u8);
    assert_eq!(room.outcome, Outcome::TeamB as u8);
    assert_eq!(payouts(&room).unwrap()[..2], [0, 2_000_000]);
}

/// Both idle out with the rope at center: still a draw, stakes refunded.
#[test]
fn both_idle_at_center_is_draw() {
    let mut room = live_room(1);
    words(&mut room, &["sun"], 0);
    tick(&mut room, 31);
    assert_eq!(room.outcome, Outcome::Draw as u8);
    assert_eq!(payouts(&room).unwrap()[..2], [1_000_000, 1_000_000]);
}
