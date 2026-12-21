use hydra_api::state::{crank_account_size, region_len_for};

use crate::constants::{TICK_DATA_LEN, TICK_METAS};

/// Ephemeral rent for one room's Hydra crank account. The creator pre-funds the
/// room with this at creation; the room sponsors the crank once delegated.
pub fn crank_rent_lamports() -> u64 {
    ephemeral_rollups_sdk::ephemeral_accounts::rent(crank_account_size(region_len_for(
        TICK_METAS,
        TICK_DATA_LEN,
    )) as u32)
}
