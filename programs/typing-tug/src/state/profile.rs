use anchor_lang::prelude::*;

/// A wallet's lifetime stats, at PDA `["profile", wallet]`. Created on first
/// create/join, updated at settlement.
#[account]
#[derive(InitSpace)]
pub struct Profile {
    pub authority: Pubkey,
    pub xp: u64,
    pub matches: u32,
    pub wins: u32,
    pub words_won: u32,
    pub bump: u8,
}
