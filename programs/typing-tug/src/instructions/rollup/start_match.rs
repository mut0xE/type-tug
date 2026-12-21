//! `start_match` — ER, any signer. Starts the clock and creates the room's
//! Hydra crank, which calls `tick` every `TICK_INTERVAL_SLOTS`. The client
//! sends `request_words` in the same transaction.

use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID};
use ephemeral_rollups_sdk::crank::hydra::{ephemeral as hydra_cpi, find_ephemeral_crank_pda, CreateArgs};
use hydra_api::instruction::{SchedMeta, ScheduledIx};

use crate::constants::*;
use crate::errors::TugError;
use crate::state::{Room, RoomStatus, WordState};

#[derive(Accounts)]
pub struct StartMatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [ROOM_SEED, room.creator.as_ref(), &room.room_id.to_le_bytes()], bump = room.bump)]
    pub room: Box<Account<'info, Room>>,
    /// CHECK: sponsor-bound Hydra crank PDA, verified in the handler.
    #[account(mut)]
    pub crank: UncheckedAccount<'info>,
    /// CHECK: ephemeral vault used by Hydra for ER rent.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: Magic program.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
    /// CHECK: Hydra ephemeral program (CPI target).
    #[account(address = HYDRA_EPHEMERAL_ID)]
    pub hydra_program: UncheckedAccount<'info>,
}

impl StartMatch<'_> {
    pub fn handler(ctx: Context<StartMatch>) -> Result<()> {
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;
        let room_key = ctx.accounts.room.key();
        let creator = ctx.accounts.room.creator;
        let id = ctx.accounts.room.room_id.to_le_bytes();
        let bump = ctx.accounts.room.bump;
        require!(
            ctx.accounts.room.status == RoomStatus::Ready as u8,
            TugError::NotReady
        );

        // ── 1. Check the crank address: sponsor-bound PDA, seed = "tick" + room id ──
        // The room PDA sponsors the crank and is its cancel authority.
        let mut crank_seed = [0u8; 32];
        crank_seed[..4].copy_from_slice(CRANK_SEED_PREFIX);
        crank_seed[4..12].copy_from_slice(&id);
        let (expected, _) = find_ephemeral_crank_pda(&room_key.to_bytes(), &crank_seed);
        require_keys_eq!(
            ctx.accounts.crank.key(),
            Pubkey::new_from_array(expected.to_bytes()),
            TugError::WrongCrank
        );

        // ── 2. Go live: start the clock and ask for round 1's words ──
        let room = &mut ctx.accounts.room;
        room.status = RoomStatus::Live as u8;
        room.started_at = now;
        room.ends_at = now + room.duration_secs as i64;
        room.round = 1;
        room.word_state = WordState::NeedWords as u8;
        room.word_requested_at = now;
        for i in 0..room.player_count() {
            room.last_active[i] = now;
        }
        room.crank = ctx.accounts.crank.key();
        room.crank_seed = crank_seed;
        // Hydra reads the sponsor's lamports/data during the CPI: flush state first.
        room.exit(&crate::ID)?;

        // ── 3. Schedule `tick(room, instructions_sysvar)` on the crank ──
        let tick_data = anchor_lang::InstructionData::data(&crate::instruction::Tick {});
        let metas = [
            SchedMeta::writable(room_key.to_bytes()),
            SchedMeta::readonly(INSTRUCTIONS_SYSVAR_ID.to_bytes()),
        ];
        // Enough iterations to outlast the longest match with a wide margin.
        let iterations = (room.duration_secs as u64 + 120) * 25;
        hydra_cpi::create(
            &ctx.accounts.room.to_account_info(),
            &ctx.accounts.crank.to_account_info(),
            &ctx.accounts.vault.to_account_info(),
            &ctx.accounts.magic_program.to_account_info(),
            &CreateArgs {
                seed: crank_seed,
                authority: room_key.to_bytes(),
                start_slot: clock.slot + TICK_INTERVAL_SLOTS,
                interval_slots: TICK_INTERVAL_SLOTS,
                remaining: iterations,
                priority_tip: 0,
                cu_limit: 0,
                scheduled: &[ScheduledIx {
                    program_id: crate::ID.to_bytes(),
                    metas: &metas,
                    data: &tick_data,
                }],
            },
            &[&[ROOM_SEED, creator.as_ref(), &id, &[bump]]],
        )?;
        Ok(())
    }
}
