//! On-chain accounts, and the enums stored in them as `u8`.
//!
//! | Account    | Lives on            | Holds                                   |
//! |------------|---------------------|-----------------------------------------|
//! | `Config`   | base                | admin key                               |
//! | `WordList` | base (ER clones it) | the word pool the VRF draws from        |
//! | `Room`     | base → ER → base    | players, rope, rounds, stats, outcome   |
//! | `Escrow`   | base                | the staked SOL                          |
//! | `Profile`  | base                | lifetime XP, matches, wins per wallet   |

pub mod config;
pub mod enums;
pub mod escrow;
pub mod profile;
pub mod room;
pub mod word_list;

pub use config::*;
pub use enums::*;
pub use escrow::*;
pub use profile::*;
pub use room::*;
pub use word_list::*;
