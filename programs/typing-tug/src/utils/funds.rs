use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

/// Native SOL deposit: player wallet -> escrow PDA (program-owned, holds the pot).
pub fn deposit<'info>(
    system_program: &Program<'info, System>,
    from: &Signer<'info>,
    escrow: &AccountInfo<'info>,
    amount: u64,
) -> Result<()> {
    transfer(
        CpiContext::new(
            system_program.key(),
            Transfer {
                from: from.to_account_info(),
                to: escrow.clone(),
            },
        ),
        amount,
    )
}

/// Pays lamports out of the program-owned escrow. The escrow keeps its rent
/// reserve: payouts never exceed the deposits.
pub fn pay_out<'info>(escrow: &AccountInfo<'info>, to: &AccountInfo<'info>, amount: u64) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    escrow.sub_lamports(amount)?;
    to.add_lamports(amount)?;
    Ok(())
}
