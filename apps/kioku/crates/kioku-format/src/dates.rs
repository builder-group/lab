//! A date property's value as a row stores it, by the format spec's section 7.2: a day `2026-11-30`, a day and time
//! `2026-11-30T09:30`, or a range `{ start, end }` of either. Every writer of a date value, an app's editor or an
//! importer, writes it through [`DateValue::to_json`], and every reader reads it through [`from_json`].
//!
//! ```
//! use kioku_format::dates::{self, DateValue};
//! use serde_json::json;
//!
//! let range = dates::from_json(&json!({ "start": "2026-11-30", "end": "2026-12-02T18:00" })).unwrap();
//! assert!(range.has_time);
//! assert_eq!(range.to_json(), json!({ "start": "2026-11-30T00:00", "end": "2026-12-02T18:00" }));
//! assert_eq!(dates::parse_text("2026-11-30").unwrap().to_json(), json!("2026-11-30"));
//! ```

use chrono::{NaiveDate, NaiveDateTime, NaiveTime};
use serde_json::Value;

/// A date value: a day, a day and a time, or a range of either
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DateValue {
    /// The day, or the range's first day, with its time
    pub start: NaiveDateTime,
    /// A range's end
    pub end: Option<NaiveDateTime>,
    /// False for a whole day, so the value is written without a time
    pub has_time: bool,
}

impl DateValue {
    /// A whole day
    #[must_use]
    pub fn day(date: NaiveDate) -> DateValue {
        DateValue {
            start: date.and_time(NaiveTime::MIN),
            end: None,
            has_time: false,
        }
    }

    /// The days the value covers, both ends included
    #[must_use]
    pub fn days(self) -> (NaiveDate, NaiveDate) {
        let start = self.start.date();
        (start, self.end.map_or(start, |e| e.date()).max(start))
    }

    /// As a row stores it: `2026-11-30`, `2026-11-30T09:30` or a `{ start, end }` range, both ends with a time when
    /// either has one
    #[must_use]
    pub fn to_json(self) -> Value {
        let text = |d: NaiveDateTime| {
            if self.has_time {
                d.format("%Y-%m-%dT%H:%M").to_string()
            } else {
                d.format("%Y-%m-%d").to_string()
            }
        };
        match self.end {
            Some(end) => serde_json::json!({ "start": text(self.start), "end": text(end) }),
            None => Value::String(text(self.start)),
        }
    }
}

/// A day or a day and a time as a row stores it, also with seconds or a space before the time, as other tools write
#[must_use]
pub fn parse_text(text: &str) -> Option<DateValue> {
    let text = text.trim();
    if let Ok(date) = NaiveDate::parse_from_str(text, "%Y-%m-%d") {
        return Some(DateValue::day(date));
    }
    ["%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M"]
        .iter()
        .find_map(|format| NaiveDateTime::parse_from_str(text, format).ok())
        .map(|start| DateValue {
            start,
            end: None,
            has_time: true,
        })
}

/// A date property's value: a date, or a `{ start, end }` range
#[must_use]
pub fn from_json(value: &Value) -> Option<DateValue> {
    match value {
        Value::String(text) => parse_text(text),
        Value::Object(range) => {
            let start = parse_text(range.get("start")?.as_str()?)?;
            let end = range
                .get("end")
                .and_then(Value::as_str)
                .and_then(parse_text);
            Some(DateValue {
                end: end.map(|e| e.start),
                has_time: start.has_time || end.is_some_and(|e| e.has_time),
                ..start
            })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_stored_value_reads_back_as_written() {
        for value in [
            json!("2026-11-30"),
            json!("2026-11-30T09:30"),
            json!({ "start": "2026-11-30", "end": "2026-12-02" }),
        ] {
            assert_eq!(from_json(&value).unwrap().to_json(), value);
        }
        assert_eq!(
            parse_text("2026-11-30T09:30:15").unwrap().to_json(),
            json!("2026-11-30T09:30")
        );
        assert_eq!(from_json(&json!("next week")), None);
    }
}
