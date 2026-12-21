//! `init_config` — base, once. Creates the config PDA; the signer becomes admin.

use anchor_lang::prelude::*;

use crate::constants::CONFIG_SEED;
use crate::state::Config;

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

impl InitConfig<'_> {
    pub fn handler(ctx: Context<InitConfig>, stake_mint: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.stake_mint = stake_mint;
        c.bump = ctx.bumps.config;
        Ok(())
    }
}
