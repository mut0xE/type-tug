use anchor_lang::prelude::*;

use crate::constants::{MAX_WORDS, WORD_LEN};

/// ~1,000 words of at most 8 ASCII letters, NUL padded, at PDA `["words"]`.
/// Lives on base and is never delegated: the ER clones it read-only for the VRF callback.
#[account(zero_copy)]
pub struct WordList {
    pub admin: Pubkey,
    pub count: u16,
    /// 1 once the admin seals it; no more words can be appended.
    pub sealed: u8,
    pub _pad: [u8; 5],
    pub words: [[u8; WORD_LEN]; MAX_WORDS],
}

impl WordList {
    pub const SPACE: usize = 8 + 32 + 2 + 1 + 5 + WORD_LEN * MAX_WORDS;
}
