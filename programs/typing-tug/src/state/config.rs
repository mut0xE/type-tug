use anchor_lang::prelude::*;

/// Program-wide settings. One per program, at PDA `["config"]`.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    /// Unused since stakes moved to native SOL; kept so the existing account still decodes.
    pub stake_mint: Pubkey,
    pub bump: u8,
}
