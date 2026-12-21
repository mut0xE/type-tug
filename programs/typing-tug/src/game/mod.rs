//! Pure match rules. No accounts, no clock: every function takes `now`, so the
//! rules are unit-tested off-chain and behave identically on the ER.
//!
//! - `settings` — which room sizes and durations are allowed, rope length
//! - `round`    — drawing words, submitting a word, winning a lane
//! - `rope`     — moving the rope and deciding who it favours
//! - `timer`    — the crank: match clock and inactivity forfeits
//! - `scoring`  — ending the match, XP and payouts

mod rope;
mod round;
mod scoring;
mod settings;
mod timer;

#[cfg(test)]
mod tests;

pub use rope::outcome_by_rope;
pub use round::{pick_lane_words, start_round, submit, SubmitResult, Submission};
pub use scoring::{compute_xp, error_pct, finish, payouts};
pub use settings::{rope_line_for, valid_duration, valid_team_size};
pub use timer::tick;
