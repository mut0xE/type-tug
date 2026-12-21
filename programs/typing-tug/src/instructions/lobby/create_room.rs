//! `create_room` — base, any wallet. Opens a room, takes the creator's seat
//! (slot 0) and stake, and pre-funds the room for its Hydra crank.

use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

use crate::constants::*;
use crate::errors::TugError;
use crate::game;
use crate::state::{Escrow, EscrowState, Profile, Room, RoomStatus};
use crate::utils::{crank_rent_lamports, deposit, init_profile};

#[derive(Accounts)]
#[instruction(room_id: u64)]
pub struct CreateRoom<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        init,
        payer = creator,
        space = 8 + Room::INIT_SPACE,
        seeds = [ROOM_SEED, creator.key().as_ref(), &room_id.to_le_bytes()],
        bump
    )]
    pub room: Box<Account<'info, Room>>,
    #[account(
        init,
        payer = creator,
        space = 8 + Escrow::INIT_SPACE,
        seeds = [ESCROW_SEED, room.key().as_ref()],
        bump
    )]
    pub escrow: Box<Account<'info, Escrow>>,
    #[account(
        init_if_needed,
        payer = creator,
        space = 8 + Profile::INIT_SPACE,
        seeds = [PROFILE_SEED, creator.key().as_ref()],
        bump
    )]
    pub profile: Box<Account<'info, Profile>>,
    pub system_program: Program<'info, System>,
}

impl CreateRoom<'_> {
    pub fn handler(
        ctx: Context<CreateRoom>,
        room_id: u64,
        team_size: u8,
        duration_secs: u16,
        stake: u64,
    ) -> Result<()> {
        require!(game::valid_team_size(team_size), TugError::BadTeamSize);
        require!(game::valid_duration(duration_secs), TugError::BadDuration);
        require!(stake > 0 && stake <= MAX_STAKE, TugError::BadStake);
        let now = Clock::get()?.unix_timestamp;

        // Pre-fund the room PDA for the Hydra crank's ephemeral rent: the room is the
        // crank sponsor once delegated.
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.creator.to_account_info(),
                    to: ctx.accounts.room.to_account_info(),
                },
            ),
            crank_rent_lamports(),
        )?;

        // Room: settings, and the creator in slot 0.
        let room_key = ctx.accounts.room.key();
        let room = &mut ctx.accounts.room;
        room.bump = ctx.bumps.room;
        room.room_id = room_id;
        room.creator = ctx.accounts.creator.key();
        room.stake = stake;
        room.team_size = team_size;
        room.duration_secs = duration_secs;
        room.status = RoomStatus::Open as u8;
        room.created_at = now;
        room.fill_deadline = now + FILL_WINDOW_SECS;
        room.rope_line = game::rope_line_for(team_size);
        room.players[0] = ctx.accounts.creator.key();
        room.joined = 1;

        // Escrow: open, holding the creator's deposit.
        let escrow = &mut ctx.accounts.escrow;
        escrow.room = room_key;
        escrow.stake = stake;
        escrow.state = EscrowState::Open as u8;
        escrow.deposits = 1;
        escrow.bump = ctx.bumps.escrow;

        init_profile(
            &mut ctx.accounts.profile,
            ctx.accounts.creator.key(),
            ctx.bumps.profile,
        );
        deposit(
            &ctx.accounts.system_program,
            &ctx.accounts.creator,
            &ctx.accounts.escrow.to_account_info(),
            stake,
        )
    }
}
