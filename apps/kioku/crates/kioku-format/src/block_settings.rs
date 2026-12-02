//! The settings of a Kioku fenced block configured by YAML, such as a bookmark's or an embed's: its body, a YAML
//! mapping by the page body spec's "Fenced blocks". They are read as text, and changed line by line as frontmatter
//! is, every other byte kept, each value written by the format spec's "YAML values" as text. A key new to a body goes
//! where the block's spec lists it, before keys Kioku doesn't know.
//!
//! ```
//! use kioku_format::block_settings;
//!
//! let body = "url: https://example.com # the site\nmine: kept\n";
//! let changed = block_settings::with(body, "bookmark", &[("caption", Some("2026-12-04")), ("title", Some("Tides"))]).unwrap();
//! assert_eq!(changed, "url: https://example.com # the site\ntitle: Tides\ncaption: \"2026-12-04\"\nmine: kept\n");
//! assert_eq!(block_settings::read(&changed)["caption"], "2026-12-04");
//! ```

use crate::frontmatter::{self, Refusal};
use crate::yaml;
use serde_json::Value;
use std::collections::BTreeMap;

/// A bookmark's fence, ` ```kioku-bookmark `
pub const BOOKMARK: &str = "bookmark";

/// An embed's fence, ` ```kioku-embed `
pub const EMBED: &str = "embed";

/// The blocks whose body is settings
pub const BLOCKS: [&str; 2] = [BOOKMARK, EMBED];

/// The link a bookmark or an embed shows
pub const URL_KEY: &str = "url";

/// The text under a bookmark or an embed
pub const CAPTION_KEY: &str = "caption";

/// The keys whose values are files beside the page, written as YAML links are: a bookmark's image and icon, and an
/// embed's poster
pub const FILE_KEYS: [&str; 2] = ["image", "icon"];

/// The keys of a block's body in the order its spec lists them, the page body spec's section 10; none for a block
/// whose body isn't settings
#[must_use]
pub fn keys(name: &str) -> &'static [&'static str] {
    match name {
        BOOKMARK => &[
            URL_KEY,
            "title",
            "description",
            "image",
            "icon",
            CAPTION_KEY,
        ],
        EMBED => &[URL_KEY, "title", "image", CAPTION_KEY],
        _ => &[],
    }
}

/// A body's settings: its top-level keys with text or number values, as their text. A body that doesn't read as a
/// mapping has none, so its block shows its empty state rather than failing.
#[must_use]
pub fn read(body: &str) -> BTreeMap<String, String> {
    let Ok(Value::Object(map)) = yaml::to_json(body) else {
        return BTreeMap::new();
    };
    map.into_iter()
        .filter_map(|(key, value)| match value {
            Value::String(text) => Some((key, text)),
            Value::Number(number) => Some((key, number.to_string())),
            _ => None,
        })
        .collect()
}

/// `body` of the block `name` with `change` made: a key with a value set, one with `None` or `""` removed. A body
/// that doesn't read as a mapping is written anew with the change.
///
/// # Errors
///
/// [`Refusal::Unsafe`] when the change wouldn't read back as meant, such as of a key whose value spans lines this
/// writer doesn't take apart.
pub fn with(body: &str, name: &str, change: &[(&str, Option<&str>)]) -> Result<String, Refusal> {
    let change: Vec<(&str, Option<Value>)> = change
        .iter()
        .map(|(key, value)| {
            let value = value.filter(|v| !v.is_empty());
            (*key, value.map(|v| Value::String(v.to_string())))
        })
        .collect();
    match frontmatter::set_mapping(body, &change, keys(name)) {
        Err(Refusal::Unreadable) => frontmatter::set_mapping("", &change, keys(name)),
        written => written,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_block_has_its_keys_and_every_file_key_is_one_of_them() {
        for name in BLOCKS {
            assert!(keys(name).contains(&URL_KEY), "{name}");
            assert!(keys(name).contains(&CAPTION_KEY), "{name}");
        }
        for key in FILE_KEYS {
            assert!(BLOCKS.iter().any(|name| keys(name).contains(&key)), "{key}");
        }
        assert!(keys("view").is_empty());
    }

    #[test]
    fn reads_text_and_numbers_and_nothing_from_what_isnt_a_mapping() {
        let read = read("url: https://example.com\ntitle: \"A: b\"\nheight: 400\nlive: true\n");
        assert_eq!(read["url"], "https://example.com");
        assert_eq!(read["title"], "A: b");
        assert_eq!(read["height"], "400");
        assert!(!read.contains_key("live"));
        assert!(super::read("- a\n- b\n").is_empty());
        assert!(super::read("url: [unclosed\n").is_empty());
        assert!(super::read("").is_empty());
    }

    #[test]
    fn quotes_what_yaml_1_1_reads_as_another_type() {
        for value in ["yes", "on", "No", "2026-12-04", "10:30", "400", "null", "~"] {
            let written = with("", "bookmark", &[("caption", Some(value))]).unwrap();
            assert_eq!(written, format!("caption: \"{value}\"\n"), "{value}");
            assert_eq!(read(&written)["caption"], value);
        }
        assert_eq!(
            with("", "bookmark", &[("title", Some("Tide tables: a guide"))]).unwrap(),
            "title: \"Tide tables: a guide\"\n"
        );
    }

    #[test]
    fn writes_new_keys_in_the_blocks_order_before_unknown_keys_keeping_every_other_byte() {
        let body = "caption:   old  # mine\nmine: {a: 1}\nurl: 'https://example.com'\n";
        let written = with(
            body,
            "bookmark",
            &[("title", Some("Tides")), ("image", Some("x.png"))],
        )
        .unwrap();
        assert_eq!(
            written,
            "caption:   old  # mine\nmine: {a: 1}\nurl: 'https://example.com'\ntitle: Tides\nimage: x.png\n"
        );
        let written = with(
            "url: https://example.com\nmine: kept\n",
            "embed",
            &[("caption", Some("Seen")), ("title", Some("A film"))],
        )
        .unwrap();
        assert_eq!(
            written,
            "url: https://example.com\ntitle: A film\ncaption: Seen\nmine: kept\n"
        );
    }

    #[test]
    fn changes_a_value_in_its_own_form_and_removes_a_cleared_key() {
        let body = "url: 'https://a.example' # first\ntitle: Old\ncaption: Gone\n";
        let written = with(
            body,
            "bookmark",
            &[
                ("url", Some("https://b.example")),
                ("title", Some("")),
                ("caption", None),
            ],
        )
        .unwrap();
        assert_eq!(written, "url: 'https://b.example' # first\n");
    }

    #[test]
    fn writes_a_body_that_isnt_a_mapping_anew() {
        assert_eq!(
            with("- a\n", "bookmark", &[("url", Some("https://example.com"))]).unwrap(),
            "url: https://example.com\n"
        );
        assert_eq!(
            with("url: x", "embed", &[("caption", Some("c"))]).unwrap(),
            "url: x\ncaption: c\n"
        );
    }
}
