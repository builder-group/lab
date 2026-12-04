//! Block anchors' ids by the body spec's section 8.4, the one place a new id is made: for the app's ops, the importers
//! and agents' checks alike. An id comes from a block's words, `^read-my-commitment`, is unique in its page compared
//! without case, and never changes once written, so a link or an embed naming it, `[[life/commitment#^read-my-commitment]]`,
//! keeps naming its block. Which block holds an id is `kioku_markdown::anchored`'s.
//!
//! ```
//! use kioku_format::anchors::{id_for, new_id, of_link};
//!
//! assert_eq!(id_for("Read my commitment every morning", "paragraph"), "read-my-commitment");
//! assert_eq!(id_for("Ça va? Très bien", "paragraph"), "ca-va-tres");
//! assert_eq!(id_for("日本語", "callout"), "callout");
//! assert_eq!(new_id("Fuses", "heading", &["FUSES".to_string(), "fuses-2".to_string()]), "fuses-3");
//! assert_eq!(of_link("van/wiring#^fuses|the fuses"), Some("fuses"));
//! assert_eq!(of_link("van/wiring#Fuses"), None);
//! ```

use crate::versions::Family;
use kioku_markdown::{anchor_ids, anchor_words, is_anchor_id, Block, Document};
use unicode_general_category::{get_general_category, GeneralCategory};
use unicode_normalization::UnicodeNormalization;

/// How many of a block's words an id keeps
const WORDS: usize = 3;

/// The most bytes an id has, cut at a word's end where it can
const LENGTH: usize = 40;

/// The id a block with `words`, of the kind `kind`, starts from: its words decomposed and lowercased, ASCII letters
/// and digits kept and every other run a `-`, its first three words, cut at 40 characters; `kind` when that leaves
/// nothing. `kind` is an id itself, such as `paragraph` or `view`.
#[must_use]
pub fn id_for(words: &str, kind: &str) -> String {
    let mut kept: Vec<String> = Vec::new();
    let mut word = String::new();
    for c in words.nfd() {
        // The accent decomposition split off a letter, `é` as `e` and its mark, belongs to the word
        if get_general_category(c) == GeneralCategory::NonspacingMark {
            continue;
        }
        let c = c.to_ascii_lowercase();
        if c.is_ascii_alphanumeric() {
            word.push(c);
        } else if !word.is_empty() {
            kept.push(std::mem::take(&mut word));
            if kept.len() == WORDS {
                break;
            }
        }
    }
    if !word.is_empty() && kept.len() < WORDS {
        kept.push(word);
    }
    let mut id = String::new();
    for word in kept {
        let next = if id.is_empty() {
            word
        } else {
            format!("{id}-{word}")
        };
        if next.len() > LENGTH {
            if id.is_empty() {
                id = next[..LENGTH].to_string();
            }
            break;
        }
        id = next;
    }
    if id.is_empty() {
        return kind.to_string();
    }
    id
}

/// The id a new anchor gets in a page that has the ids `taken`: `id_for`, with `-2`, `-3` and so on when the page has
/// it, compared without case
#[must_use]
pub fn new_id(words: &str, kind: &str, taken: &[String]) -> String {
    free(&id_for(words, kind), taken)
}

/// `id` in a page that has the ids `taken`: itself, or with `-2`, `-3` and so on when the page has it, compared
/// without case, as a new anchor and one moved into the page get
#[must_use]
pub fn free(id: &str, taken: &[String]) -> String {
    let is_taken = |id: &str| taken.iter().any(|t| same(t, id));
    if !is_taken(id) {
        return id.to_string();
    }
    (2..)
        .map(|n| format!("{id}-{n}"))
        .find(|id| !is_taken(id))
        .unwrap_or_else(|| id.to_string())
}

/// The id a new anchor of `block` gets in `document`, the page holding it
#[must_use]
pub fn new_id_of(block: &Block, document: &Document) -> String {
    let (words, kind) = words_of(block);
    new_id(&words, &kind, &anchor_ids(document))
}

/// What a new anchor of `block` is made from, its words and its kind, by `kioku_markdown::anchor_words`, with a
/// view's words its first tab's name or the saved view it names
#[must_use]
pub fn words_of(block: &Block) -> (String, String) {
    anchor_words(block, &settings_words)
}

/// The words of a fenced block's settings: a view's first tab's `name`, or its `view`
fn settings_words(family: &str, yaml: &str) -> Option<String> {
    if Family::of_fence(family) != Some(Family::View) {
        return None;
    }
    let settings = crate::yaml::to_json(yaml).ok()?;
    settings["tabs"][0]["name"]
        .as_str()
        .or_else(|| settings["view"].as_str())
        .map(str::to_string)
}

/// Whether two ids are the same, which compares them without case
#[must_use]
pub fn same(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

/// The anchor a link names, its text between `[[` and `]]`: `fuses` for `van/wiring#^fuses|label`, `None` for a link
/// to a page or a heading
#[must_use]
pub fn of_link(inner: &str) -> Option<&str> {
    let (_, heading) = inner.split_once('#')?;
    let heading = heading.split('|').next().unwrap_or(heading).trim();
    heading.strip_prefix('^').filter(|id| is_anchor_id(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_id_is_the_first_three_words_folded_to_ascii() {
        assert_eq!(
            id_for("Don't  bridge — a fuse", "paragraph"),
            "don-t-bridge"
        );
        assert_eq!(id_for("  Week 49: review  ", "heading"), "week-49-review");
        assert_eq!(id_for("Größe", "paragraph"), "gro-e");
        assert_eq!(id_for("🙂", "callout"), "callout");
        assert_eq!(id_for("", "view"), "view");
        let long = "Donaudampfschifffahrtsgesellschaftskapitänsmütze und mehr";
        assert_eq!(id_for(long, "paragraph").len(), 40);
        assert_eq!(
            id_for("Pneumonoultramicroscopic silicovolcanoconiosis", "p"),
            "pneumonoultramicroscopic"
        );
    }

    #[test]
    fn a_new_id_skips_those_the_page_has() {
        let document = kioku_markdown::parse("Fuses ^fuses\n\nFuses\n");
        assert_eq!(new_id_of(&document.blocks[1], &document), "fuses-2");
        assert_eq!(new_id_of(&document.blocks[0], &document), "fuses-2");
    }

    #[test]
    fn a_view_s_words_are_its_first_tab_s_name_or_its_saved_view() {
        let words = |text: &str| words_of(&kioku_markdown::parse(text).blocks[0]);
        let tabs = ":::synced\n\n```kioku-view@1\ndatabase: notes\ntabs:\n  - name: \"Inbox: new\"\n  - name: Pinned\n```\n\n:::\n";
        assert_eq!(words(tabs), ("Inbox: new".into(), "synced".into()));
        let saved = "```kioku-view@1\ndatabase: notes\nview: Active\n```\n";
        assert_eq!(words(saved), ("Active".into(), "view".into()));
        let bare = "```kioku-view@1\ndatabase: notes\n```\n";
        assert_eq!(words(bare), (String::new(), "view".into()));
    }
}
