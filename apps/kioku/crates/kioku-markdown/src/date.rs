//! Date mentions, `@` and an ISO 8601 day: `@2026-12-02`, `@2026-12-02T09:30`, or a range
//! `@2026-11-23/2026-11-29` whose ends may have times. A template's `@{{date:iso}}` is a mention too. The `@` must
//! start a word, and the mention must end one, so `me@2026-12-02.com` stays text, as do days that don't exist.

/// The template variable a mention can hold instead of a day, `@{{date:iso}}`: the day a page is made from the template
pub const TEMPLATE_TODAY: &str = "{{date:iso}}";

/// What follows the `@` of a mention from `start` to `end`: the day alone when there is no end or it is the same, and
/// `TEMPLATE_TODAY` without a start
pub(crate) fn mention_value(start: Option<&str>, end: Option<&str>) -> String {
    match (start, end) {
        (None, None) => TEMPLATE_TODAY.to_string(),
        (None, Some(end)) => format!("{TEMPLATE_TODAY}/{end}"),
        (Some(start), Some(end)) if end != start => format!("{start}/{end}"),
        (Some(start), _) => start.to_string(),
    }
}

pub(crate) struct Mention {
    /// The length of the mention, `@` included
    pub len: usize,
    pub value: String,
    pub start: Option<String>,
    pub end: Option<String>,
}

/// The mention starting at the `@` at `at` in `text`, when `before` (the character before it, if any) lets a word
/// start there
pub(crate) fn mention_at(text: &str, at: usize, before: Option<char>) -> Option<Mention> {
    if before
        .is_some_and(|c| c.is_alphanumeric() || matches!(c, '_' | '@' | '.' | '/' | '-' | '\\'))
    {
        return None;
    }
    let rest = text.get(at + 1..)?;
    if let Some(after) = rest.strip_prefix(TEMPLATE_TODAY) {
        return ends_word(after).then(|| Mention {
            len: 1 + TEMPLATE_TODAY.len(),
            value: TEMPLATE_TODAY.to_string(),
            start: None,
            end: None,
        });
    }
    let first = day(rest)?;
    let mut len = first;
    let mut end = None;
    if rest.as_bytes().get(first) == Some(&b'/') {
        let second = day(&rest[first + 1..])?;
        end = Some(rest[first + 1..first + 1 + second].to_string());
        len = first + 1 + second;
    }
    ends_word(&rest[len..]).then(|| Mention {
        len: 1 + len,
        value: rest[..len].to_string(),
        start: Some(rest[..first].to_string()),
        end,
    })
}

/// Nothing after the mention that would continue a word, a path or a time: not a letter, digit, `_`, `/`, `:`
/// or `-`, and not `.` followed by a letter or digit
fn ends_word(after: &str) -> bool {
    let mut chars = after.chars();
    match chars.next() {
        None => true,
        Some(c) if c.is_alphanumeric() || matches!(c, '_' | '/' | ':' | '-') => false,
        Some('.') => !chars
            .next()
            .is_some_and(|c| c.is_alphanumeric() || c == '_'),
        Some(_) => true,
    }
}

/// The length of `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM` at the start of `text`, when it names a real day and time
fn day(text: &str) -> Option<usize> {
    let b = text.as_bytes();
    let digits = |range: std::ops::Range<usize>| -> Option<u32> {
        let part = b.get(range)?;
        part.iter()
            .all(u8::is_ascii_digit)
            .then(|| part.iter().fold(0, |n, d| n * 10 + u32::from(d - b'0')))
    };
    let year = digits(0..4)?;
    if b.get(4) != Some(&b'-') || b.get(7) != Some(&b'-') {
        return None;
    }
    let month = digits(5..7)?;
    let day = digits(8..10)?;
    if !(1..=12).contains(&month) || day == 0 || day > days_in_month(year, month) {
        return None;
    }
    if b.get(10) == Some(&b'T') {
        let hour = digits(11..13);
        let minute = digits(14..16);
        if let (Some(hour), Some(minute), Some(b':')) = (hour, minute, b.get(13)) {
            if hour < 24 && minute < 60 {
                return Some(16);
            }
        }
        return None;
    }
    Some(10)
}

fn days_in_month(year: u32, month: u32) -> u32 {
    match month {
        2 if year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400)) => {
            29
        }
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn value(text: &str, before: Option<char>) -> Option<String> {
        mention_at(text, 0, before).map(|m| m.value)
    }

    #[test]
    fn reads_days_times_and_ranges() {
        assert_eq!(value("@2026-12-02", None).as_deref(), Some("2026-12-02"));
        assert_eq!(
            value("@2026-12-02T09:30 next", None).as_deref(),
            Some("2026-12-02T09:30")
        );
        assert_eq!(
            value("@2026-11-23/2026-11-29.", None).as_deref(),
            Some("2026-11-23/2026-11-29")
        );
        assert_eq!(
            value("@2028-02-29", Some(' ')).as_deref(),
            Some("2028-02-29")
        );
        assert_eq!(
            value("@{{date:iso}}", Some('(')).as_deref(),
            Some("{{date:iso}}")
        );
        let range = mention_at("@2026-11-23T08:00/2026-11-29", 0, None).unwrap();
        assert_eq!(range.start.as_deref(), Some("2026-11-23T08:00"));
        assert_eq!(range.end.as_deref(), Some("2026-11-29"));
    }

    #[test]
    fn leaves_text_that_isnt_a_mention() {
        for (text, before) in [
            ("@2026-12-02.com", None),
            ("@2026-12-02", Some('e')),
            ("@2026-12-02", Some('\\')),
            ("@2026-02-30", None),
            ("@2026", None),
            ("@2026-12-02T25:00", None),
            ("@2026-12-02T09", None),
            ("@2026-12-02x", None),
            ("@2026-12-02/2026", None),
            ("@2026-12-02:", None),
        ] {
            assert_eq!(value(text, before), None, "{text:?} after {before:?}");
        }
    }
}
