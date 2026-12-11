//! Moments as Kioku's records and the window keep them: whole units since 1970, and a day as `YYYY-MM-DD`

use super::KiokuError;
use chrono::NaiveDate;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// A moment in seconds since 1970, 0 for one before
pub fn secs(at: SystemTime) -> i64 {
    return since_1970(at).as_secs() as i64;
}

/// A moment in milliseconds since 1970, 0 for one before
pub fn millis(at: SystemTime) -> i64 {
    return since_1970(at).as_millis() as i64;
}

/// A moment in nanoseconds since 1970, 0 for one before
pub fn nanos(at: SystemTime) -> i64 {
    return since_1970(at).as_nanos() as i64;
}

/// The day the window sends, `YYYY-MM-DD`
pub fn day(text: &str) -> Result<NaiveDate, KiokuError> {
    return NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .map_err(|_| KiokuError::invalid(format!("{text} isn't a day, YYYY-MM-DD")));
}

fn since_1970(at: SystemTime) -> Duration {
    return at.duration_since(UNIX_EPOCH).unwrap_or_default();
}
