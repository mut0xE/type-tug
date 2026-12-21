//! Allowed room settings.

/// Rope length for a room. A round can move the rope up to `team_size` steps,
/// so bigger rooms need a longer rope.
pub fn rope_line_for(team_size: u8) -> i8 {
    4 + 2 * team_size as i8
}

/// 1v1, 2v2, 3v3 or 5v5.
pub fn valid_team_size(n: u8) -> bool {
    matches!(n, 1 | 2 | 3 | 5)
}

/// 1, 3 or 5 minutes.
pub fn valid_duration(secs: u16) -> bool {
    matches!(secs, 60 | 180 | 300)
}
