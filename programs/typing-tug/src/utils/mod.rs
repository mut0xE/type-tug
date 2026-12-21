//! Helpers shared by several instructions.
//!
//! - `auth`       — who may act for a player (wallet or session key)
//! - `crank`      — Hydra crank rent
//! - `funds`      — moving SOL into and out of the escrow
//! - `pda`        — deriving escrow and profile addresses
//! - `profile`    — first-time profile setup
//! - `settlement` — paying out a finished room and recording XP

pub mod auth;
pub mod crank;
pub mod funds;
pub mod pda;
pub mod profile;
pub mod settlement;

pub use auth::*;
pub use crank::*;
pub use funds::*;
pub use pda::*;
pub use profile::*;
pub use settlement::*;
