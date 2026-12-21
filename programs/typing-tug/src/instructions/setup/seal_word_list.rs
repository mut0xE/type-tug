//! `seal_word_list` — base, word list admin. Freezes the list so matches can
//! draw from it. Uses `EditWordList` (defined in `append_words.rs`).

use anchor_lang::prelude::*;

use crate::errors::TugError;
use crate::instructions::setup::EditWordList;

impl EditWordList<'_> {
    pub fn seal_word_list(ctx: Context<EditWordList>) -> Result<()> {
        let mut list = ctx.accounts.word_list.load_mut()?;
        require!(list.count > 0, TugError::WordListNotReady);
        list.sealed = 1;
        Ok(())
    }
}
