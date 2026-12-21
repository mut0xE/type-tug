//! The rope: every lane won pulls it one step toward the winning team.

use crate::state::{Outcome, Room, WordState};

use super::scoring::finish;

/// Who the rope favours right now: the side it leans to, or a draw at center.
/// Decides every match that ends without the rope reaching a line.
pub fn outcome_by_rope(room: &Room) -> Outcome {
    match room.rope {
        r if r < 0 => Outcome::TeamA,
        r if r > 0 => Outcome::TeamB,
        _ => Outcome::Draw,
    }
}

/// One step toward `team` (`Outcome::TeamA` pulls negative, `TeamB` positive).
pub(super) fn pull_rope(room: &mut Room, team: u8) {
    if team == Outcome::TeamA as u8 {
        room.rope = room.rope.saturating_sub(1);
    } else {
        room.rope = room.rope.saturating_add(1);
    }
}

/// After a lane is decided: end the match if the rope reached a line, otherwise
/// ask for the next round's words once every lane is decided.
pub(super) fn after_lane_decided(room: &mut Room, now: i64) {
    if room.rope <= -room.rope_line {
        finish(room, Outcome::TeamA);
        return;
    }
    if room.rope >= room.rope_line {
        finish(room, Outcome::TeamB);
        return;
    }
    let lanes = room.team_size as usize;
    if room.lane_winner[..lanes].iter().all(|&w| w != 0) {
        room.word_state = WordState::NeedWords as u8;
        room.round = room.round.saturating_add(1);
        room.word_requested_at = now;
    }
}
