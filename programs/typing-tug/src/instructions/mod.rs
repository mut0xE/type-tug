//! One file per instruction: its accounts struct and its handler.
//!
//! | Folder        | Runs on | Instructions                                                  |
//! |---------------|---------|---------------------------------------------------------------|
//! | `setup`       | base    | init_config, init_word_list, append_words, seal_word_list     |
//! | `lobby`       | base    | create_room, join_room, refund_unfilled, delegate_room        |
//! | `rollup`      | ER      | start_match, request_words, consume_words, submit_word, tick, |
//! |               |         | abort_unstarted, finalize                                     |
//! | `settlement`  | base    | settle_action, settle_direct                                  |
//!
//! Every accounts struct is re-exported at the crate root, where Anchor's
//! `#[program]` macro expects it.

pub mod lobby;
pub mod rollup;
pub mod settlement;
pub mod setup;

pub use lobby::*;
pub use rollup::*;
pub use settlement::*;
pub use setup::*;
