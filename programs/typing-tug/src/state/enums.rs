//! State machines. Stored as `u8` in accounts; compare with `X as u8`.

/// Lifecycle of a `Room`.
#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum RoomStatus {
    /// Accepting deposits on base.
    Open = 0,
    /// Full; waiting for delegation / start.
    Ready = 1,
    /// Match running on the ER.
    Live = 2,
    /// Outcome decided on the ER; waiting for finalize (commit + undelegate).
    Finished = 3,
    /// Refunded on base before the match started.
    Refunded = 4,
}

/// Where the current round's words are.
#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum WordState {
    /// No words requested yet.
    Idle = 0,
    /// VRF request in flight for `round`.
    Pending = 1,
    /// Words for `round` are live; lanes are racing.
    Active = 2,
    /// Every lane of `round` is decided; the next request may be sent.
    NeedWords = 3,
}

/// Who won. Also used per lane in `Room::lane_winner` (0 = undecided).
#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Outcome {
    Undecided = 0,
    TeamA = 1,
    TeamB = 2,
    Draw = 3,
}

/// Lifecycle of an `Escrow`.
#[repr(u8)]
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum EscrowState {
    Open = 0,
    /// Room delegated; deposits locked until settlement.
    Locked = 1,
    Settled = 2,
    Refunded = 3,
}
