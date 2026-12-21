//! `append_words` — base, word list admin. Adds a chunk of words while the list
//! is unsealed. Each word is 1-8 lowercase ASCII letters, NUL padded.
//!
//! `EditWordList` is also the accounts struct of `seal_word_list`.

use anchor_lang::prelude::*;

use crate::constants::{MAX_WORDS, WORDS_SEED, WORD_LEN};
use crate::errors::TugError;
use crate::state::WordList;

#[derive(Accounts)]
pub struct EditWordList<'info> {
    #[account(address = word_list.load()?.admin @ TugError::Unauthorized)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [WORDS_SEED], bump)]
    pub word_list: AccountLoader<'info, WordList>,
}

impl EditWordList<'_> {
    pub fn append_words(ctx: Context<EditWordList>, words: Vec<[u8; WORD_LEN]>) -> Result<()> {
        let mut list = ctx.accounts.word_list.load_mut()?;
        require!(list.sealed == 0, TugError::WordListLocked);
        let start = list.count as usize;
        require!(start + words.len() <= MAX_WORDS, TugError::WordListLocked);
        for (i, w) in words.iter().enumerate() {
            require!(is_valid_word(w), TugError::BadWord);
            list.words[start + i] = *w;
        }
        list.count = (start + words.len()) as u16;
        Ok(())
    }
}

/// At least one lowercase letter, then only NUL padding.
fn is_valid_word(w: &[u8; WORD_LEN]) -> bool {
    let len = w.iter().position(|&c| c == 0).unwrap_or(WORD_LEN);
    len > 0 && w[..len].iter().all(|c| c.is_ascii_lowercase()) && w[len..].iter().all(|&c| c == 0)
}
