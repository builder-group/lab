//! What the index keeps of one page, read from its text, and writing it to the tables or taking it out of them

use super::{created, in_words, sql, Stamp};
use crate::environment::log;
use kioku_format::database;
use kioku_format::frontmatter;
use kioku_format::links;
use kioku_format::names::{self, fold, stem_of};
use kioku_format::property_text;
use kioku_format::title::{self, aliases, Days};
use kioku_format::views::is_view_block;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{Map, Value};

pub(super) fn upsert_page(
    conn: &Connection,
    path: &str,
    text: &str,
    stamp: Stamp,
) -> Result<(), String> {
    return write_page(conn, &PageEntry::read(path, text, stamp));
}

/// What the index keeps of a page, worked out from its text alone, so a big refresh reads many pages at once and
/// only the writes take turns
pub(super) struct PageEntry {
    path: String,
    stamp: Stamp,
    folder: String,
    /// The title's words, its links read alone until `relink` reads them as their pages' titles
    title: String,
    /// The title as `title:` holds it
    written: String,
    key: String,
    name: String,
    aliases: Vec<String>,
    /// The frontmatter as JSON
    properties: String,
    /// The frontmatter as JSON with its texts in words, see `in_words`, their links read alone until `relink` reads
    /// them as their pages' titles
    words: Option<String>,
    /// When its `created:` says it was made, in nanoseconds
    created: Option<i64>,
    property_text: String,
    /// Headings and toggle headings in page order, which search reads
    headings: Vec<String>,
    body_text: String,
    /// Wikilinks with the property they are in, `None` for the page's text
    links: Vec<(Option<String>, String)>,
    /// Date mentions by their first and last day
    dates: Vec<(String, String)>,
    /// Block anchors' ids, lowercased
    anchors: Vec<String>,
    /// Embed blocks' targets and anchors' ids, lowercased
    embeds: Vec<(String, Option<String>)>,
    /// The databases its view blocks name, as names compare
    views: Vec<String>,
}

impl PageEntry {
    /// The entry of the page at `path` with `text`. A page the Markdown engine fails on is indexed by its title
    /// alone, so one page can't stop search or leave a whole batch of pages out.
    pub(super) fn read(path: &str, text: &str, stamp: Stamp) -> PageEntry {
        let parsed = std::panic::catch_unwind(|| PageEntry::parsed(path, text, stamp));
        return parsed.unwrap_or_else(|_| {
            log::note(format_args!(
                "Kioku's Markdown engine failed on {path}, so the index has only its title"
            ));
            return PageEntry::titled(path, stamp);
        });
    }

    fn titled(path: &str, stamp: Stamp) -> PageEntry {
        let title = stem_of(path);
        return PageEntry {
            path: path.to_string(),
            stamp,
            folder: names::parent(path).to_string(),
            title: title.to_string(),
            written: title::escaped(title),
            key: fold(title),
            name: fold(stem_of(path)),
            aliases: Vec::new(),
            properties: "{}".to_string(),
            words: None,
            created: None,
            property_text: String::new(),
            headings: Vec::new(),
            body_text: String::new(),
            links: Vec::new(),
            dates: Vec::new(),
            anchors: Vec::new(),
            embeds: Vec::new(),
            views: Vec::new(),
        };
    }

    fn parsed(path: &str, text: &str, stamp: Stamp) -> PageEntry {
        #[cfg(test)]
        if text.contains(tests::PARSE_PANICS) {
            panic!("A page the Markdown engine fails on");
        }
        let (properties, body) = frontmatter::parse(text);
        // The body through the Markdown engine, so links, headings and dates in code don't count
        let document = kioku_markdown::parse(body);
        let written = title::of(&properties, &document, path).written;
        let title = title::words_alone(&written, Days::Written);
        let facts = kioku_markdown::extract(&document);
        let mut page_links: Vec<(Option<String>, String)> = Vec::new();
        for (name, value) in &properties {
            if name == title::TITLE_KEY {
                continue;
            }
            // Among a text's words or alone, and as a list's items
            let targets = match value {
                Value::String(text) => property_text::link_targets(text)
                    .iter()
                    .map(|target| links::target(target).to_string())
                    .collect(),
                _ => links::in_value(value),
            };
            for target in targets {
                page_links.push((Some(name.clone()), target));
            }
        }
        // A title's links are the page's own, as its text's are
        for target in title::link_targets(&written) {
            page_links.push((None, links::target(&target).to_string()));
        }
        for link in &facts.links {
            let target = links::target(&link.target);
            if !target.is_empty() {
                page_links.push((None, target.to_string()));
            }
        }
        let dates = facts
            .dates
            .iter()
            .filter_map(|date| {
                // A template's `@{{date}}` has no day until a page is made from it
                let start = date.start.as_deref().and_then(day_of)?;
                let end = date.end.as_deref().and_then(day_of).unwrap_or(start);
                return Some((start.to_string(), end.to_string()));
            })
            .collect();
        let words = in_words(&properties, |_| None);
        return PageEntry {
            path: path.to_string(),
            stamp,
            folder: names::parent(path).to_string(),
            key: fold(&title),
            name: fold(stem_of(path)),
            aliases: aliases(&properties)
                .iter()
                .map(|alias| fold(alias))
                .collect(),
            title,
            written,
            property_text: property_text(words.as_ref().unwrap_or(&properties)),
            words: words.map(|words| Value::Object(words).to_string()),
            created: created::recorded(&properties),
            properties: Value::Object(properties).to_string(),
            headings: kioku_markdown::outline(&document)
                .into_iter()
                .map(|heading| heading.text)
                .collect(),
            body_text: kioku_markdown::search_text(&document),
            links: page_links,
            dates,
            anchors: kioku_markdown::anchor_ids(&document)
                .iter()
                .map(|id| id.to_ascii_lowercase())
                .collect(),
            embeds: kioku_markdown::embeds(&document)
                .into_iter()
                .map(|embed| {
                    let target = links::target(&embed.target).to_string();
                    return (target, embed.anchor.map(|id| id.to_ascii_lowercase()));
                })
                .filter(|(target, _)| !target.is_empty())
                .collect(),
            views: kioku_markdown::walk(&document.blocks)
                .filter_map(|block| match &block.kind {
                    kioku_markdown::BlockKind::FencedBlock { name, text, .. }
                        if is_view_block(name) =>
                    {
                        Some(database::view_block_databases(text))
                    }
                    _ => None,
                })
                .flatten()
                .map(|name| fold(name.trim_matches('/')))
                .collect(),
        };
    }
}

pub(super) fn write_page(conn: &Connection, page: &PageEntry) -> Result<(), String> {
    let PageEntry {
        path,
        stamp,
        folder,
        title,
        written,
        key,
        name,
        properties: json,
        words,
        created,
        ..
    } = page;
    let existing: Option<i64> = conn
        .prepare_cached("SELECT id FROM pages WHERE path = ?1")
        .and_then(|mut s| s.query_row(params![path], |r| r.get(0)).optional())
        .map_err(sql)?;
    let id = match existing {
        Some(id) => {
            conn.prepare_cached(
                "UPDATE pages SET folder = ?2, title = ?3, properties = ?4, modified = ?5, changed = ?6,
                 size = ?7, key = ?8, name = ?9, written = ?10, created = ?11, words = ?12 WHERE id = ?1",
            )
            .and_then(|mut s| {
                s.execute(params![
                    id, folder, title, json, stamp.0, stamp.1, stamp.2, key, name, written, created, words
                ])
            })
            .map_err(sql)?;
            // By rowid, since full-text tables can only look up rows quickly that way
            conn.prepare_cached("DELETE FROM page_text WHERE rowid = ?1")
                .and_then(|mut s| s.execute(params![id]))
                .map_err(sql)?;
            id
        }
        None => {
            conn.prepare_cached(
                "INSERT INTO pages (path, folder, title, properties, modified, changed, size, key, name, written, created, words)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            )
            .and_then(|mut s| {
                s.execute(params![
                    path, folder, title, json, stamp.0, stamp.1, stamp.2, key, name, written, created, words
                ])
            })
            .map_err(sql)?;
            conn.last_insert_rowid()
        }
    };
    conn.prepare_cached(
        "INSERT INTO page_text (rowid, title, headings, properties, body) VALUES (?1, ?2, ?3, ?4, ?5)",
    )
    .and_then(|mut s| {
        s.execute(params![
            id,
            title,
            page.headings.join("\n"),
            page.property_text,
            page.body_text
        ])
    })
    .map_err(sql)?;
    for table in PAGE_FACTS {
        conn.prepare_cached(&format!("DELETE FROM {table} WHERE source = ?1"))
            .and_then(|mut s| s.execute(params![id]))
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached(
            "INSERT INTO links (source, property, target, key, name) VALUES (?1, ?2, ?3, ?4, ?5)",
        )
        .map_err(sql)?;
    for (property, target) in &page.links {
        insert
            .execute(params![
                id,
                property,
                target,
                fold(target),
                fold(kioku_format::names::name_of(target))
            ])
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO aliases (source, key) VALUES (?1, ?2)")
        .map_err(sql)?;
    for alias in &page.aliases {
        insert.execute(params![id, alias]).map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO dates (source, start, end) VALUES (?1, ?2, ?3)")
        .map_err(sql)?;
    for (start, end) in &page.dates {
        insert.execute(params![id, start, end]).map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO anchors (source, key) VALUES (?1, ?2)")
        .map_err(sql)?;
    for key in &page.anchors {
        insert.execute(params![id, key]).map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached(
            "INSERT INTO embeds (source, target, key, name, anchor) VALUES (?1, ?2, ?3, ?4, ?5)",
        )
        .map_err(sql)?;
    for (target, anchor) in &page.embeds {
        insert
            .execute(params![
                id,
                target,
                fold(target),
                fold(kioku_format::names::name_of(target)),
                anchor
            ])
            .map_err(sql)?;
    }
    let mut insert = conn
        .prepare_cached("INSERT INTO views (source, key) VALUES (?1, ?2)")
        .map_err(sql)?;
    for key in &page.views {
        insert.execute(params![id, key]).map_err(sql)?;
    }
    return Ok(());
}

// Tables of what a page holds, by the page's id as `source`
const PAGE_FACTS: [&str; 6] = ["links", "dates", "aliases", "anchors", "embeds", "views"];

/// The `YYYY-MM-DD` a mention's start or end begins with
fn day_of(value: &str) -> Option<&str> {
    return value.get(..10);
}

pub(super) fn delete_page(conn: &Connection, path: &str) -> Result<(), String> {
    for table in PAGE_FACTS {
        conn.execute(
            &format!("DELETE FROM {table} WHERE source = (SELECT id FROM pages WHERE path = ?1)"),
            params![path],
        )
        .map_err(sql)?;
    }
    conn.execute(
        "DELETE FROM page_text WHERE rowid = (SELECT id FROM pages WHERE path = ?1)",
        params![path],
    )
    .map_err(sql)?;
    conn.execute("DELETE FROM pages WHERE path = ?1", params![path])
        .map_err(sql)?;
    conn.execute("DELETE FROM created WHERE path = ?1", params![path])
        .map_err(sql)?;
    return Ok(());
}

/// Property values as words for search and its snippets, one per line: lists by item, page links by their text.
/// `properties` has its texts in words, see `in_words`.
pub(super) fn property_text(properties: &Map<String, Value>) -> String {
    let mut words = Vec::new();
    for value in properties.values() {
        push_value_text(value, &mut words);
    }
    return words.join("\n");
}

fn push_value_text(value: &Value, words: &mut Vec<String>) {
    match value {
        Value::Null => {}
        Value::String(s) => words.push(link_text(s)),
        Value::Array(items) => items.iter().for_each(|item| push_value_text(item, words)),
        Value::Object(map) => map.values().for_each(|item| push_value_text(item, words)),
        other => words.push(other.to_string()),
    }
}

/// `[[Folder/Page|label]]` as `label`, `[[Folder/Page]]` as `Page`, other text as it is
fn link_text(text: &str) -> String {
    let Some(inner) = text
        .trim()
        .strip_prefix("[[")
        .and_then(|rest| rest.strip_suffix("]]"))
    else {
        return text.to_string();
    };
    if let Some((_, label)) = inner.split_once('|') {
        return label.to_string();
    }
    let target = inner.split('#').next().unwrap_or(inner);
    return target.rsplit('/').next().unwrap_or(target).to_string();
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use serde_json::json;

    /// Text that makes the Markdown engine panic in tests, as a bug in it would on some page
    pub const PARSE_PANICS: &str = "\u{0}panic in tests\u{0}";

    #[test]
    fn property_text_reads_lists_and_page_links_as_words() {
        let properties = json!({
            "Tags": ["Fitness", "Outdoors"],
            "Goals": ["[[Goal Outcomes/Sub-four marathon]]", "[[Squat 100 kg|Squat]]"],
            "Hours": 6,
            "Done": null
        });
        assert_eq!(
            property_text(properties.as_object().unwrap()),
            "Sub-four marathon\nSquat\n6\nFitness\nOutdoors"
        );
    }
}
