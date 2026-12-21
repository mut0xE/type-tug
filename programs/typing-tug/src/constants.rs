//! Every fixed number and address the program uses, in one place.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::vrf::consts::program_identity_pubkey;

// ───────────────────────────── PDA seeds ─────────────────────────────

pub const CONFIG_SEED: &[u8] = b"config";
pub const WORDS_SEED: &[u8] = b"words";
pub const ROOM_SEED: &[u8] = b"room";
pub const ESCROW_SEED: &[u8] = b"escrow";
pub const PROFILE_SEED: &[u8] = b"profile";
/// First 4 bytes of a room's Hydra crank seed (followed by the room id).
pub const CRANK_SEED_PREFIX: &[u8] = b"tick";

// ───────────────────────────── Sizes ─────────────────────────────

pub const MAX_TEAM_SIZE: usize = 5;
pub const MAX_PLAYERS: usize = MAX_TEAM_SIZE * 2;
/// Longest word, in bytes. Shorter words are NUL padded.
pub const WORD_LEN: usize = 8;
pub const MAX_WORDS: usize = 1000;

// ───────────────────────────── Timing ─────────────────────────────

/// A room that has not filled within this window can be refunded.
pub const FILL_WINDOW_SECS: i64 = 300;
/// A full room that nobody delegated/started can be refunded after this extra grace.
pub const START_GRACE_SECS: i64 = 120;
/// A player with no accepted submission for this long forfeits.
pub const INACTIVITY_SECS: i64 = 30;
/// A pending VRF request older than this may be re-requested (the old one is superseded).
pub const VRF_RETRY_SECS: i64 = 10;
/// Hydra crank cadence on the ER. `tick` decides with `unix_timestamp`, so the
/// slot interval only sets how quickly timeouts are noticed. Tune on devnet.
pub const TICK_INTERVAL_SLOTS: u64 = 20;

// ───────────────────────────── Money and XP ─────────────────────────────

/// MVP risk cap: 10 SOL (in lamports) per seat.
pub const MAX_STAKE: u64 = 10_000_000_000;
pub const XP_PER_WORD: u32 = 10;
pub const XP_WIN_BONUS: u32 = 25;

// ───────────────────────────── External programs ─────────────────────────────

/// VRF requester identity for this program (scoped identity, SDK 0.18+).
pub const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);
/// `ActionArgs::new` default escrow index.
pub const ACTION_ESCROW_INDEX: u8 = 255;
/// Instructions sysvar.
pub const INSTRUCTIONS_SYSVAR_ID: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");
/// Hydra ephemeral (ER) program.
pub const HYDRA_EPHEMERAL_ID: Pubkey = pubkey!("eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf");

// ───────────────────────────── Hydra crank shape ─────────────────────────────

/// Bytes of the scheduled `tick` instruction: Anchor discriminator only.
pub const TICK_DATA_LEN: usize = 8;
/// Accounts of the scheduled `tick`: room (w) + instructions sysvar (r).
pub const TICK_METAS: usize = 2;
