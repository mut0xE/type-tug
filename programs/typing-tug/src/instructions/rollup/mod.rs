//! Ephemeral Rollup: the match itself, then handing the room back to base.
//!
//! start_match ─► request_words ─► consume_words (VRF) ─► submit_word ... ─┐
//!                      ▲                                                   │
//!                      └──────────── next round ◄──────────────────────────┤
//! tick (Hydra crank, every few slots): timer + inactivity ─► Finished      │
//! abort_unstarted: delegated but never started ─► Finished (draw)          │
//! finalize: Finished ─► commit + undelegate (+ settle_action for 1v1) ◄────┘

pub mod abort_unstarted;
pub mod consume_words;
pub mod finalize;
pub mod request_words;
pub mod start_match;
pub mod submit_word;
pub mod tick;

pub use abort_unstarted::*;
pub use consume_words::*;
pub use finalize::*;
pub use request_words::*;
pub use start_match::*;
pub use submit_word::*;
pub use tick::*;
