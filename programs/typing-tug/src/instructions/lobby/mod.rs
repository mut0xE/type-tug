//! Base layer: filling a room, holding stakes in escrow, and handing the room
//! to the Ephemeral Rollup.
//!
//! Open --join--> Ready --delegate--> (ER)    Open/Ready --timeout--> Refunded

pub mod create_room;
pub mod delegate_room;
pub mod join_room;
pub mod refund_unfilled;

pub use create_room::*;
pub use delegate_room::*;
pub use join_room::*;
pub use refund_unfilled::*;
