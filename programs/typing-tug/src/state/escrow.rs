use anchor_lang::prelude::*;

/// Holds the staked SOL itself (lamports above its rent reserve), at PDA
/// `["escrow", room]`. Never delegated, so the money never leaves base.
#[account]
#[derive(InitSpace)]
pub struct Escrow {
    pub room: Pubkey,
    /// Lamports per seat.
    pub stake: u64,
    /// `EscrowState`.
    pub state: u8,
    pub deposits: u8,
    pub bump: u8,
}
