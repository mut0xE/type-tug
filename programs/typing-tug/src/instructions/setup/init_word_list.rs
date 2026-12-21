//! `init_word_list` — base, config admin. Creates the empty word list PDA.

use anchor_lang::prelude::*;

use crate::constants::{CONFIG_SEED, WORDS_SEED};
use crate::errors::TugError;
use crate::state::{Config, WordList};

#[derive(Accounts)]
pub struct InitWordList<'info> {
    #[account(mut, address = config.admin @ TugError::Unauthorized)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(init, payer = admin, space = WordList::SPACE, seeds = [WORDS_SEED], bump)]
    pub word_list: AccountLoader<'info, WordList>,
    pub system_program: Program<'info, System>,
}

impl InitWordList<'_> {
    pub fn handler(ctx: Context<InitWordList>) -> Result<()> {
        let mut list = ctx.accounts.word_list.load_init()?;
        list.admin = ctx.accounts.admin.key();
        Ok(())
    }
}
