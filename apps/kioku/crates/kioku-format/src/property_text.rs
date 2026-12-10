//! A text property's value, by the format spec's "Text with mentions": plain text, in which date mentions and page
//! links are read as a body's are, and every other character is itself.
//!
//! ```
//! use kioku_format::property_text::words;
//! use kioku_format::title::Days;
//!
//! assert_eq!(words("Call *Ana* on @2026-12-03", Days::Written, |_| None), "Call *Ana* on 2026-12-03");
//! ```

use crate::frontmatter::Refusal;
use crate::inline::{self, Days};
use kioku_markdown::{parse_plain, serialize_plain, EditInline, Inline};

/// The inline nodes of the value `written`: text, date mentions and page links
#[must_use]
pub fn parts(written: &str) -> Vec<Inline> {
    parse_plain(written)
}

/// The value holding `content`, as the window's editor holds it: text, date mentions and page links
///
/// ```
/// use kioku_format::property_text::write;
///
/// let content: Vec<kioku_markdown::EditInline> = serde_json::from_str(
///     r#"[{"type": "text", "text": "Due "}, {"type": "date", "start": "2026-12-03", "end": null}]"#,
/// )
/// .unwrap();
/// assert_eq!(write(&content).unwrap(), "Due @2026-12-03");
/// ```
///
/// # Errors
///
/// [`Refusal::Unsafe`] for a node the value doesn't hold, such as emphasis, or one that can't be written so that it
/// reads back as itself. A mention right beside a letter isn't one: a space goes between them.
pub fn write(content: &[EditInline]) -> Result<String, Refusal> {
    inline::write(content, serialize_plain, parts)
}

/// The value holding another tool's inline content, such as a Notion text's: its text, date mentions and page links as
/// they are, and every other form, such as bold or code, as its text
///
/// ```
/// use kioku_format::property_text::written_from;
///
/// let content: Vec<kioku_markdown::EditInline> = serde_json::from_str(
///     r#"[{"type": "strong", "children": [{"type": "text", "text": "Due "}]}, {"type": "date", "start": "2026-12-03", "end": null}]"#,
/// )
/// .unwrap();
/// assert_eq!(written_from(&content).unwrap(), "Due @2026-12-03");
/// ```
///
/// # Errors
///
/// [`Refusal::Unsafe`] for content that can't be written so that it reads back as itself.
pub fn written_from(content: &[EditInline]) -> Result<String, Refusal> {
    write(&inline::held(content, "\n"))
}

/// The value holding `text` as it is, escaped where it would read as a mention or a link
///
/// ```
/// use kioku_format::property_text::escaped;
///
/// assert_eq!(escaped("*Draft* of [[Trip]]"), r"*Draft* of \[[Trip]]");
/// ```
#[must_use]
pub fn escaped(text: &str) -> String {
    serialize_plain(&[inline::text(text)]).unwrap_or_else(|_| text.to_string())
}

/// What the value `written` reads as, as a title's words do, see [`crate::title::words`]
pub fn words(written: &str, days: Days, link_title: impl Fn(&str) -> Option<String>) -> String {
    inline::words(&parts(written), days, link_title)
}

/// The targets of the page links in the value `written`
#[must_use]
pub fn link_targets(written: &str) -> Vec<String> {
    inline::link_targets(&parts(written))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_is_plain_text_with_mentions_and_links() {
        let read = |text: &str| words(text, Days::Written, |_| None);
        for text in [
            r"C:\temp *not* _this_",
            "ana@example.com",
            "[[",
            "@ana",
            "a [1] b",
        ] {
            assert_eq!(read(text), text);
        }
        assert_eq!(
            read("See [[van/wiring]] by @2026-12-03"),
            "See van/wiring by 2026-12-03"
        );
        assert_eq!(
            read(r"\[[Trip]] and \@2026-12-03"),
            "[[Trip]] and @2026-12-03"
        );
        assert_eq!(
            link_targets(r"[[van/wiring#Fuses|it]], \[[Trip]] and [[ana]]"),
            ["van/wiring", "ana"]
        );
    }

    #[test]
    fn a_mention_beside_a_letter_gets_a_space() {
        let content: Vec<EditInline> = serde_json::from_str(
            r#"[{"type": "text", "text": "On"}, {"type": "date", "start": "2026-12-03", "end": null},
                {"type": "text", "text": "."}]"#,
        )
        .unwrap();
        assert_eq!(write(&content).unwrap(), "On @2026-12-03.");
    }
}
