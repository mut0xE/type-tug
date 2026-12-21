use anchor_lang::prelude::*;

#[error_code]
pub enum TugError {
    #[msg("Team size must be 1, 2, 3 or 5")]
    BadTeamSize,
    #[msg("Match duration must be 60, 180 or 300 seconds")]
    BadDuration,
    #[msg("Stake must be > 0 and within the MVP cap")]
    BadStake,
    #[msg("Stake mint is not the configured mint")]
    WrongMint,
    #[msg("Room is not open for joining")]
    NotOpen,
    #[msg("Room is full")]
    RoomFull,
    #[msg("Already joined this room")]
    AlreadyJoined,
    #[msg("Fill window has closed")]
    FillWindowClosed,
    #[msg("Room is not ready")]
    NotReady,
    #[msg("Refund not allowed yet")]
    RefundTooEarly,
    #[msg("Match is not live")]
    NotLive,
    #[msg("Match time is over")]
    MatchOver,
    #[msg("Player has forfeited")]
    Forfeited,
    #[msg("Lane already won this round")]
    LaneTaken,
    #[msg("Match is not finished")]
    NotFinished,
    #[msg("Signer is not this player or a valid session for them")]
    Unauthorized,
    #[msg("Word list is sealed or full")]
    WordListLocked,
    #[msg("Word list is empty or not sealed")]
    WordListNotReady,
    #[msg("Invalid word (1-8 lowercase ASCII letters)")]
    BadWord,
    #[msg("Escrow is not in the expected state")]
    BadEscrowState,
    #[msg("Accounts do not match the room's players")]
    AccountMismatch,
    #[msg("Room account is not in a settleable state")]
    RoomNotSettleable,
    #[msg("Crank account does not match")]
    WrongCrank,
    #[msg("Arithmetic overflow")]
    Overflow,
}
