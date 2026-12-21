use anchor_lang::prelude::*;

use crate::state::Profile;

/// Fills in a profile the first time it is created (`init_if_needed`); a
/// returning player's profile is left as is.
pub fn init_profile(profile: &mut Profile, who: Pubkey, bump: u8) {
    if profile.authority == Pubkey::default() {
        profile.authority = who;
        profile.bump = bump;
    }
}
