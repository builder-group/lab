//! The attribute registry the body spec fixes in section 8.3, its keys and colors. Callers ask here rather than keep
//! their own lists.
//!
//! The versions of Kioku's fenced blocks (section 9.2) aren't here: they move only with a migration of the workspace
//! format, so `kioku-format`'s version registry owns them, and this crate writes a fence's `@N` as an edit names it.

use crate::ast::Attr;

/// The registry's attribute keys, in the order a writer writes them. Other keys follow as written, then ids, then
/// classes.
pub const ATTRIBUTE_KEYS: &[&str] = &[
    "color",
    "background",
    "icon",
    "level",
    "ratio",
    "align",
    "width",
    "height",
    "show",
];

/// The colors the attributes `color` and `background` take. A database option's colors are the workspace format's.
pub const COLORS: &[&str] = &[
    "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red",
];

/// Attribute entries as a writer writes them: the registry's keys in its order, then other keys as they were,
/// then ids, then classes, without keys at their default, such as `ratio=1`, and a ratio without a trailing `.0`
#[must_use]
pub fn canonical_entries(entries: &[Attr]) -> Vec<Attr> {
    let rank = |entry: &Attr| match entry {
        Attr::Pair { key, .. } => ATTRIBUTE_KEYS
            .iter()
            .position(|k| k == key)
            .unwrap_or(ATTRIBUTE_KEYS.len()),
        Attr::Id { .. } => ATTRIBUTE_KEYS.len() + 1,
        Attr::Class { .. } => ATTRIBUTE_KEYS.len() + 2,
    };
    let mut out: Vec<Attr> = entries
        .iter()
        .filter_map(|entry| match entry {
            Attr::Pair { key, value } if key == "ratio" => match ratio(value) {
                Some(r) if r == "1" => None,
                Some(r) => Some(Attr::Pair {
                    key: key.clone(),
                    value: r,
                }),
                None => Some(entry.clone()),
            },
            _ => Some(entry.clone()),
        })
        .collect();
    out.sort_by_key(rank);
    out
}

/// A ratio's value as a writer writes it, `None` when it isn't a number above 0
fn ratio(value: &str) -> Option<String> {
    let number: f64 = value.parse().ok()?;
    if !(number.is_finite() && number > 0.0) {
        return None;
    }
    // Rust writes `2.0_f64` as `2` and `1.5` as `1.5`, with no exponent for the values a ratio has
    Some(format!("{number}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(key: &str, value: &str) -> Attr {
        Attr::Pair {
            key: key.into(),
            value: value.into(),
        }
    }

    #[test]
    fn orders_entries_by_the_registry_and_drops_defaults() {
        let entries = vec![
            Attr::Class {
                class: "wide".into(),
            },
            pair("acme-x", "1"),
            Attr::Id { id: "intro".into() },
            pair("width", "420"),
            pair("align", "left"),
            pair("icon", "🌱"),
            pair("color", "red"),
        ];
        assert_eq!(
            canonical_entries(&entries),
            vec![
                pair("color", "red"),
                pair("icon", "🌱"),
                pair("align", "left"),
                pair("width", "420"),
                pair("acme-x", "1"),
                Attr::Id { id: "intro".into() },
                Attr::Class {
                    class: "wide".into()
                },
            ]
        );
        assert_eq!(canonical_entries(&[pair("ratio", "1.0")]), vec![]);
        assert_eq!(
            canonical_entries(&[pair("ratio", "2.0")]),
            vec![pair("ratio", "2")]
        );
        assert_eq!(
            canonical_entries(&[pair("ratio", "1.50")]),
            vec![pair("ratio", "1.5")]
        );
        assert_eq!(
            canonical_entries(&[pair("ratio", "wide")]),
            vec![pair("ratio", "wide")]
        );
    }
}
