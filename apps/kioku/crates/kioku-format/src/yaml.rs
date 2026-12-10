//! YAML values as the format spec's "YAML values" reads and writes them, for a page's frontmatter, Kioku's YAML files
//! and the YAML of fenced blocks alike.
//!
//! - Reading: YAML 1.2 with the core schema, as JSON values, so `2026-12-04` stays text and `yes` stays a word
//!   ([`to_json`]), and a quoted value where a line is edited in place ([`quoted_scalar`]).
//! - Writing: a string on one line, plain where every YAML 1.1 and 1.2 reader reads it back as the same string, else
//!   in double quotes ([`string_scalar`]), or in the quotes of the value it replaces ([`string_scalar_in`]). Every
//!   Rust writer of a YAML scalar in Kioku asks these, so a string is never written plain where it reads as a number,
//!   a bool or null. A property's text with line endings is a block scalar ([`text_scalar`]).
//!
//! ```
//! use kioku_format::yaml;
//! use serde_json::json;
//!
//! assert_eq!(yaml::to_json("Due: 2026-12-04\nDone: yes\n").unwrap(), json!({ "Due": "2026-12-04", "Done": "yes" }));
//! assert_eq!(yaml::string_scalar("Garden plan", false), "Garden plan");
//! assert_eq!(yaml::string_scalar("Q1: plan", false), "\"Q1: plan\"");
//! assert_eq!(yaml::string_scalar("2026-11-30", false), "\"2026-11-30\"");
//! ```

use serde_json::{Number, Value};
use std::fmt;
/// A YAML mapping in the order it is written, as [`crate::database::write`] takes it
pub use yaml_rust2::yaml::Hash;
/// A YAML value as `yaml-rust2` reads it, keeping a mapping's order, as [`crate::database::write`] takes it
pub use yaml_rust2::Yaml;
use yaml_rust2::YamlLoader;

/// Text that doesn't read as YAML
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct YamlError {
    /// The 1-based line the reader stopped at
    pub line: usize,
    /// The 1-based column the reader stopped at
    pub column: usize,
    /// What the reader found there
    pub reason: String,
}

impl fmt::Display for YamlError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} at line {} column {}",
            self.reason, self.line, self.column
        )
    }
}

impl std::error::Error for YamlError {}

/// The first document of `text` as JSON, `null` for text without one. A real number JSON can't hold, such as `.nan`,
/// stays text, and a mapping's key that isn't text, a number or a bool is left out.
///
/// # Errors
///
/// [`YamlError`] when `text` doesn't read as YAML.
pub fn to_json(text: &str) -> Result<Value, YamlError> {
    Ok(first(text)?.map_or(Value::Null, value_json))
}

/// The first document of `text`, `None` for text without one
pub(crate) fn first(text: &str) -> Result<Option<Yaml>, YamlError> {
    let docs = YamlLoader::load_from_str(text).map_err(|error| YamlError {
        line: error.marker().line(),
        column: error.marker().col() + 1,
        reason: error.info().to_string(),
    })?;
    Ok(docs.into_iter().next())
}

/// The quoted scalar `text` starts with, as a line edited in place holds it: its string as YAML reads it, with `''`
/// and `\"` unescaped, and the length of its source with both quotes. `None` when `text` doesn't start with a quote
/// or doesn't close it.
///
/// ```
/// use kioku_format::yaml::quoted_scalar;
///
/// assert_eq!(quoted_scalar("'Bob''s' # a note"), Some(("Bob's".to_string(), 8)));
/// assert_eq!(quoted_scalar(r#""say \"hi\"""#), Some((r#"say "hi""#.to_string(), 12)));
/// assert_eq!(quoted_scalar("'open"), None);
/// ```
#[must_use]
pub fn quoted_scalar(text: &str) -> Option<(String, usize)> {
    let quote = text.chars().next().filter(|c| matches!(c, '\'' | '"'))?;
    let mut chars = text.char_indices().skip(1);
    let end = loop {
        let (at, c) = chars.next()?;
        if quote == '"' && c == '\\' {
            chars.next()?;
        } else if c == quote && quote == '\'' && text[at + 1..].starts_with('\'') {
            chars.next();
        } else if c == quote {
            break at + 1;
        }
    };
    match first(&text[..end]).ok()?? {
        Yaml::String(s) => Some((s, end)),
        _ => None,
    }
}

/// A scalar as the text it is written with, so a mapping's key or a name written plain as a number, `database: 2026`,
/// is that name. `None` for null, a list or a mapping.
#[must_use]
pub fn scalar_text(value: &Yaml) -> Option<String> {
    match value {
        Yaml::String(s) | Yaml::Real(s) => Some(s.clone()),
        Yaml::Integer(i) => Some(i.to_string()),
        Yaml::Boolean(b) => Some(b.to_string()),
        _ => None,
    }
}

/// A YAML value as JSON, see [`to_json`]
#[must_use]
pub fn value_json(value: Yaml) -> Value {
    match value {
        Yaml::String(s) => Value::String(s),
        Yaml::Integer(i) => Value::Number(i.into()),
        Yaml::Real(s) => s
            .parse::<f64>()
            .ok()
            .and_then(Number::from_f64)
            .map_or(Value::String(s), Value::Number),
        Yaml::Boolean(b) => Value::Bool(b),
        Yaml::Array(items) => Value::Array(items.into_iter().map(value_json).collect()),
        Yaml::Hash(hash) => Value::Object(
            hash.into_iter()
                .filter_map(|(k, v)| Some((scalar_text(&k)?, value_json(v))))
                .collect(),
        ),
        Yaml::Null | Yaml::Alias(_) | Yaml::BadValue => Value::Null,
    }
}

// MARK: - Writing

/// A string as YAML on one line, plain where every YAML 1.1 and 1.2 reader reads it back as the same string, else
/// double-quoted, by the format spec's "YAML values". `in_flow` is for an item of a flow list or mapping, where `,`,
/// `[`, `]`, `{` and `}` need quotes too. A date or a time of day reads as a timestamp in YAML 1.1, so it is quoted:
/// the writer of a date-typed value writes it plain on its own.
#[must_use]
pub fn string_scalar(text: &str, in_flow: bool) -> String {
    string_scalar_in(text, Quote::Plain, in_flow)
}

/// A string as YAML on one line in `quote`, the style of the value it replaces, so an edit keeps how a person wrote
/// it. Single quotes can't hold a control character, and plain only what [`string_scalar`] writes plain, so either
/// falls back to double quotes.
///
/// ```
/// use kioku_format::yaml::{string_scalar_in, Quote};
///
/// assert_eq!(string_scalar_in("Books", Quote::Single, false), "'Books'");
/// assert_eq!(string_scalar_in("2026", Quote::Plain, false), "\"2026\"");
/// ```
#[must_use]
pub fn string_scalar_in(text: &str, quote: Quote, in_flow: bool) -> String {
    scalar(
        &Value::String(text.to_string()),
        quote,
        in_flow,
        Dates::Quoted,
    )
}

/// A property's text as what follows its key and a space: with line endings a block scalar by the format spec's "YAML
/// values", whose lines go on below, indented but for the empty ones, else as [`string_scalar`]. Text a block scalar
/// can't hold, such as with a control character, is in double quotes.
///
/// ```
/// use kioku_format::yaml::text_scalar;
///
/// assert_eq!(text_scalar("Plan\n\nQ4"), "|-\n  Plan\n\n  Q4");
/// assert_eq!(text_scalar("Plan: Q4"), "\"Plan: Q4\"");
/// ```
#[must_use]
pub fn text_scalar(text: &str) -> String {
    block_scalar(text).unwrap_or_else(|| string_scalar(text, false))
}

/// [`text_scalar`] of text with line endings, `None` for other text or text a block scalar can't hold
pub(crate) fn block_scalar(text: &str) -> Option<String> {
    let is_held = |c: char| c == '\n' || !c.is_control() && !matches!(c, '\u{2028}' | '\u{2029}');
    if !text.contains('\n') || !text.chars().all(is_held) {
        return None;
    }
    let body = text.trim_end_matches('\n');
    let indent = match body.trim_start_matches('\n').starts_with(' ') {
        true => "2",
        false => "",
    };
    let chomp = match text.len() - body.len() {
        0 => "-",
        1 => "",
        _ => "+",
    };
    let mut written = format!("|{indent}{chomp}");
    for line in text.strip_suffix('\n').unwrap_or(text).split('\n') {
        written.push('\n');
        if !line.is_empty() {
            written.push_str("  ");
            written.push_str(line);
        }
    }
    let read = to_json(&format!("text: {written}\n")).ok()?;
    (read["text"].as_str() == Some(text)).then_some(written)
}

/// How a scalar is written: plain, in single quotes or in double quotes
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Quote {
    /// Without quotes, `Books`
    Plain,
    /// In single quotes, `'Books'`
    Single,
    /// In double quotes, `"Books"`
    Double,
}

/// How a string that YAML 1.1 reads as a timestamp, `2026-12-04`, is written
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Dates {
    /// Plain: the value of a property, which reads as a date by its value when it has no type
    Plain,
    /// Double-quoted: a value that is text
    Quoted,
}

/// A value as YAML on one line, in `quote` where a string can be written so. `in_flow` is for an item of a flow
/// list or mapping, where `,`, `[`, `]`, `{` and `}` need quotes.
pub(crate) fn scalar(value: &Value, quote: Quote, in_flow: bool, dates: Dates) -> String {
    match value {
        Value::String(s) => match quote {
            Quote::Double => double(s),
            Quote::Single if !s.contains(|c: char| c.is_control()) => {
                format!("'{}'", s.replace('\'', "''"))
            }
            _ if is_plain(s, in_flow, dates) => s.clone(),
            _ => double(s),
        },
        Value::Array(items) => format!(
            "[{}]",
            items
                .iter()
                .map(|item| scalar(item, Quote::Plain, true, dates))
                .collect::<Vec<_>>()
                .join(", ")
        ),
        Value::Object(map) if map.is_empty() => "{}".to_string(),
        Value::Object(map) => {
            // A date range reads `{ start, end }`, as the importer and people write it, and a property's type in
            // kioku.yaml `{ type, options }`
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            entries.sort_by_key(|(k, _)| {
                (
                    k.as_str() != "start",
                    k.as_str() != "end",
                    k.as_str() != "type",
                )
            });
            let entries: Vec<String> = entries
                .into_iter()
                .map(|(k, v)| {
                    format!(
                        "{}: {}",
                        key(k, Quote::Plain, true),
                        scalar(v, Quote::Plain, true, dates)
                    )
                })
                .collect();
            format!("{{ {} }}", entries.join(", "))
        }
        Value::Null => "null".to_string(),
        other => other.to_string(),
    }
}

/// A key as YAML, in `quote` where it was written so, else plain when that reads back as the same text
pub(crate) fn key(name: &str, quote: Quote, in_flow: bool) -> String {
    match quote {
        Quote::Double => double(name),
        Quote::Single if !name.contains(|c: char| c.is_control()) => {
            format!("'{}'", name.replace('\'', "''"))
        }
        _ if is_plain(name, in_flow, Dates::Quoted) => name.to_string(),
        _ => double(name),
    }
}

/// JSON's double-quoted string, which YAML reads the same
pub(crate) fn double(s: &str) -> String {
    Value::String(s.to_string()).to_string()
}

/// Whether `s` written plain reads back as the same string, not as another type or with other text
pub(crate) fn is_plain(s: &str, in_flow: bool, dates: Dates) -> bool {
    // YAML 1.1 also reads y, n, on and off as booleans, and = and << specially
    let reserved = [
        "true", "false", "null", "yes", "no", "on", "off", "y", "n", "~", "=", "<<",
    ];
    !s.is_empty()
        && s.trim() == s
        && !s.contains(|c: char| c.is_control() || matches!(c, '\u{85}' | '\u{2028}' | '\u{2029}'))
        && !s.contains(": ")
        && !s.contains(" #")
        && !s.ends_with(':')
        && !starts_with_indicator(s)
        && !(in_flow && s.contains(|c: char| ",[]{}".contains(c)))
        && !reserved.contains(&s.to_lowercase().as_str())
        && !reads_as_number(s)
        && (dates == Dates::Plain || !reads_as_timestamp(s))
}

/// Whether `s` starts with a character YAML may read as syntax there. `-`, `?` and `:` are syntax only before a
/// space, but a plain scalar starting with one is left to readers that disagree on it, so it is quoted too.
fn starts_with_indicator(s: &str) -> bool {
    s.starts_with(|c: char| "-?:,[]{}#&*!|>'\"%@`".contains(c))
}

/// Whether a YAML 1.1 or 1.2 reader would take `s`, written plain, as a number: `0x1F`, `0o17`, `017`,
/// `1_000`, `1e3`, `.inf`, `.NaN` or a base 60 number like `10:30`
fn reads_as_number(s: &str) -> bool {
    let body = s.strip_prefix(['+', '-']).unwrap_or(s);
    let lower = body.to_lowercase();
    if lower.starts_with("0x") || lower.starts_with("0o") || lower.starts_with("0b") {
        return lower.len() > 2
            && lower[2..]
                .chars()
                .all(|c| c.is_ascii_hexdigit() || c == '_');
    }
    if [".inf", ".nan"].contains(&lower.as_str()) {
        return true;
    }
    if body.replace('_', "").parse::<f64>().is_ok() {
        return true;
    }
    body.starts_with(|c: char| c.is_ascii_digit())
        && body.contains(':')
        && body
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, ':' | '.' | '_'))
}

/// Whether a YAML 1.1 reader would take `s`, written plain, as a timestamp: a day `2026-12-04`, or a day and a time
/// with seconds, `2026-12-04T10:30:00Z` or `2026-12-04 10:30:00`. A day and a time without seconds,
/// `2026-11-27T10:00`, is text there.
fn reads_as_timestamp(s: &str) -> bool {
    let b = s.as_bytes();
    let digits = |from: usize, min: usize, max: usize| -> Option<usize> {
        let n = b[from.min(b.len())..]
            .iter()
            .take(max)
            .take_while(|c| c.is_ascii_digit())
            .count();
        (n >= min).then_some(from + n)
    };
    let byte = |at: usize, c: u8| b.get(at) == Some(&c);
    // The day alone has two-digit months and days
    if b.len() == 10
        && digits(0, 4, 4) == Some(4)
        && byte(4, b'-')
        && digits(5, 2, 2) == Some(7)
        && byte(7, b'-')
    {
        return digits(8, 2, 2) == Some(10);
    }
    let day = || -> Option<usize> {
        let at = digits(0, 4, 4).filter(|&at| byte(at, b'-'))?;
        let at = digits(at + 1, 1, 2).filter(|&at| byte(at, b'-'))?;
        digits(at + 1, 1, 2)
    };
    let Some(mut at) = day() else {
        return false;
    };
    match b.get(at) {
        Some(b'T' | b't') => at += 1,
        Some(b' ' | b'\t') => {
            while matches!(b.get(at), Some(b' ' | b'\t')) {
                at += 1;
            }
        }
        _ => return false,
    }
    let time = || -> Option<usize> {
        let at = digits(at, 1, 2).filter(|&at| byte(at, b':'))?;
        let at = digits(at + 1, 2, 2).filter(|&at| byte(at, b':'))?;
        digits(at + 1, 2, 2)
    };
    let Some(mut at) = time() else {
        return false;
    };
    if byte(at, b'.') {
        at += 1;
        while b.get(at).is_some_and(u8::is_ascii_digit) {
            at += 1;
        }
    }
    let rest = &s[at..];
    let zone = rest.trim_start_matches([' ', '\t']);
    if rest.is_empty() || zone == "Z" {
        return true;
    }
    let Some(offset) = zone.strip_prefix(['+', '-']) else {
        return false;
    };
    let hours = offset.bytes().take_while(u8::is_ascii_digit).count();
    let minutes = &offset[hours..];
    (1..=2).contains(&hours)
        && (minutes.is_empty()
            || minutes
                .strip_prefix(':')
                .is_some_and(|m| m.len() == 2 && m.bytes().all(|c| c.is_ascii_digit())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_core_schema_as_json() {
        assert_eq!(
            to_json("a: 1.5\nb: .nan\nc: [x, ~]\nd: 2026-12-04\n").unwrap(),
            json!({ "a": 1.5, "b": ".nan", "c": ["x", null], "d": "2026-12-04" })
        );
        assert_eq!(to_json("").unwrap(), Value::Null);
        let error = to_json("a: [b\n").unwrap_err();
        assert_eq!(error.line, 2, "{error}");
    }

    #[test]
    fn strings_another_reader_would_take_as_another_type_are_quoted() {
        for text in [
            "0x1F",
            "0o17",
            "0b101",
            "01067",
            "1_000",
            "1e3",
            ".inf",
            "-.inf",
            ".NaN",
            "10:30",
            "y",
            "N",
            "On",
            "~",
            "",
            " padded",
            "- item",
            "? key",
            ": value",
            "#tag",
            "a: b",
            "line\u{2028}break",
            "2026-11-30",
            "2026-1-5 10:30:00",
            "2026-12-04T10:30:00Z",
            "2026-12-04 10:30:00.5 +01:00",
        ] {
            assert!(!is_plain(text, false, Dates::Quoted), "{text}");
            assert_eq!(string_scalar(text, false), double(text), "{text}");
        }
        for text in [
            "Done",
            "2026-W48",
            "2026-11-27T10:00",
            "2026-1-5",
            "v1.2",
            "0xford",
            "Room 101",
            "Café ☕",
            "Plans & Reviews/Daily",
        ] {
            assert!(is_plain(text, false, Dates::Quoted), "{text}");
        }
        // A property's date by its value stays plain
        assert!(is_plain("2026-11-30", false, Dates::Plain));
        assert_eq!(string_scalar("*Date", false), "\"*Date\"");
        assert_eq!(
            string_scalar("Line\n\"two\"", false),
            "\"Line\\n\\\"two\\\"\""
        );
        assert_eq!(string_scalar("b, c", false), "b, c");
        assert_eq!(string_scalar("b, c", true), "\"b, c\"");
        assert_eq!(
            scalar(&json!(["a", "b, c"]), Quote::Plain, false, Dates::Quoted),
            "[a, \"b, c\"]"
        );
    }

    #[test]
    fn text_with_line_endings_is_a_block_scalar_that_reads_back_or_else_quoted() {
        for (text, head) in [
            ("a\nb", "|-"),
            ("a\n\n  b: c # d\n---", "|-"),
            ("a\n", "|"),
            ("a\nb\n\n", "|+"),
            ("  a\nb", "|2-"),
            ("\n a", "|2-"),
        ] {
            let written = text_scalar(text);
            assert_eq!(written.lines().next(), Some(head), "{text:?}");
            assert_eq!(
                to_json(&format!("text: {written}\n")).unwrap(),
                json!({ "text": text })
            );
        }
        for text in ["a", "", "a\r\nb", "a\u{85}\nb", "\u{2028}\n", "a\n\tb\u{7}"] {
            assert_eq!(block_scalar(text), None, "{text:?}");
        }
    }

    #[test]
    fn a_string_that_reads_as_another_type_reads_back_as_text_in_every_style() {
        for text in [
            "2026", "true", "False", "null", "NULL", "~", "1e3", "0x1F", ".inf", "yes", "no", "1.5",
        ] {
            for quote in [Quote::Plain, Quote::Single, Quote::Double] {
                let written = string_scalar_in(text, quote, false);
                assert_eq!(
                    to_json(&format!("database: {written}\n")).unwrap(),
                    json!({ "database": text }),
                    "{text} as {written}"
                );
            }
            assert_eq!(string_scalar_in(text, Quote::Plain, false), double(text));
        }
        // A string that reads as itself keeps the style it replaces, but single quotes hold no control character
        assert_eq!(string_scalar_in("Books", Quote::Plain, false), "Books");
        assert_eq!(string_scalar_in("Books", Quote::Double, false), "\"Books\"");
        assert_eq!(string_scalar_in("it's", Quote::Single, false), "'it''s'");
        assert_eq!(string_scalar_in("a\tb", Quote::Single, false), "\"a\\tb\"");
    }
}
