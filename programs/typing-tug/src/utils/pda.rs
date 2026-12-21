use anchor_lang::prelude::*;

use crate::constants::{ESCROW_SEED, PROFILE_SEED};

/// `["escrow", room]`
pub fn escrow_pda(room: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[ESCROW_SEED, room.as_ref()], &crate::ID).0
}

/// `["profile", wallet]`
pub fn profile_pda(who: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[PROFILE_SEED, who.as_ref()], &crate::ID).0
}
