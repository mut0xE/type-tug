use anchor_lang::prelude::*;
use session_keys::SessionTokenV2;

use crate::errors::TugError;

/// Accepts the player's own wallet, or a session key backed by a SessionTokenV2
/// that binds (authority = player, signer = session key, target = this program)
/// and has not expired. Session keys let players type without wallet popups.
pub fn authorize_player(
    player: &Pubkey,
    signer: &Signer,
    session_token: Option<&Account<SessionTokenV2>>,
    now: i64,
) -> Result<()> {
    if signer.key() == *player {
        return Ok(());
    }
    let token = session_token.ok_or(TugError::Unauthorized)?;
    let (expected, _) = Pubkey::find_program_address(
        &[
            SessionTokenV2::SEED_PREFIX.as_bytes(),
            crate::ID.as_ref(),
            signer.key().as_ref(),
            player.as_ref(),
        ],
        &session_keys::ID,
    );
    require_keys_eq!(token.key(), expected, TugError::Unauthorized);
    require_keys_eq!(token.authority, *player, TugError::Unauthorized);
    require_keys_eq!(token.session_signer, signer.key(), TugError::Unauthorized);
    require_keys_eq!(token.target_program, crate::ID, TugError::Unauthorized);
    require!(now < token.valid_until, TugError::Unauthorized);
    Ok(())
}

/// The passed account must be this player's wallet, and writable (it receives SOL).
pub fn check_player_wallet(ai: &AccountInfo, player: &Pubkey) -> Result<()> {
    require_keys_eq!(ai.key(), *player, TugError::AccountMismatch);
    require!(ai.is_writable, TugError::AccountMismatch);
    Ok(())
}
