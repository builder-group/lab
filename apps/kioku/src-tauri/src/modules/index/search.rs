//! Full-text search over the pages the index holds.

use super::sql;
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::HashMap;

// Marks around matched words in search snippets, characters no page contains
const MATCH_START: &str = "\u{2}";
const MATCH_END: &str = "\u{3}";

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub title: String,
    /// The page's text around the match, or else the property values with it, one per line, with matched words between
    /// `\u{2}` and `\u{3}`. Empty for a match in the title alone.
    pub snippet: String,
    /// Whether the page matches only some of the words, found since none matched them all
    pub partial: bool,
}

/// `text` as a full-text query of `page_text`: each word matches as a prefix, so results show while typing, and every
/// word must match. Empty for text without words.
pub fn match_terms(text: &str) -> String {
    return text
        .split_whitespace()
        .map(|word| format!("\"{}\"*", word.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ");
}

/// Full-text search over titles, headings, property values and page text, best matches first: a word in the title
/// counts most, then in a heading, a property and the text. When no page has every word, the pages with most of them
/// come instead, as Notion lists its best matches, marked `partial`.
pub fn search(conn: &Connection, text: &str, limit: u32) -> Result<Vec<SearchHit>, String> {
    let terms = match_terms(text);
    if terms.is_empty() {
        return Ok(vec![]);
    }
    let mut statement = conn
        .prepare(
            "SELECT pages.path, pages.title, snippet(page_text, 3, ?2, ?3, '…', 12),
                    snippet(page_text, 2, ?2, ?3, '…', 12)
             FROM page_text JOIN pages ON pages.id = page_text.rowid
             WHERE page_text MATCH ?1
             ORDER BY bm25(page_text, 10.0, 5.0, 3.0, 1.0) LIMIT ?4",
        )
        .map_err(sql)?;
    let hits = statement
        .query_map(params![terms, MATCH_START, MATCH_END, limit], |r| {
            return Ok(SearchHit {
                path: r.get(0)?,
                title: r.get(1)?,
                snippet: snippet(r.get(2)?, &r.get::<_, String>(3)?),
                partial: false,
            });
        })
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    if !hits.is_empty() {
        return Ok(hits);
    }
    return partial_search(conn, text, limit);
}

/// The pages matching some of `text`'s words, most words first, then by `bm25` as `search` ranks. Each word matches
/// as a prefix, and a plural's `s` is left off, so "cables" finds "cable". Empty for one word, which `search` found
/// nothing for already.
fn partial_search(conn: &Connection, text: &str, limit: u32) -> Result<Vec<SearchHit>, String> {
    let words: Vec<String> = text
        .split_whitespace()
        .map(|word| {
            let stem = match word.strip_suffix('s') {
                Some(stem) if stem.chars().count() >= 3 && !stem.ends_with('s') => stem,
                _ => word,
            };
            return format!("\"{}\"*", stem.replace('"', "\"\""));
        })
        .collect();
    if words.len() < 2 {
        return Ok(Vec::new());
    }
    // How many of the words each page has, by its row
    let mut counts: HashMap<i64, usize> = HashMap::new();
    let mut statement = conn
        .prepare("SELECT rowid FROM page_text WHERE page_text MATCH ?1")
        .map_err(sql)?;
    for word in &words {
        let rows = statement
            .query_map(params![word], |r| r.get::<_, i64>(0))
            .map_err(sql)?;
        for row in rows {
            *counts.entry(row.map_err(sql)?).or_default() += 1;
        }
    }
    let mut statement = conn
        .prepare(
            "SELECT page_text.rowid, pages.path, pages.title, snippet(page_text, 3, ?2, ?3, '…', 12),
                    snippet(page_text, 2, ?2, ?3, '…', 12)
             FROM page_text JOIN pages ON pages.id = page_text.rowid
             WHERE page_text MATCH ?1
             ORDER BY bm25(page_text, 10.0, 5.0, 3.0, 1.0)",
        )
        .map_err(sql)?;
    let mut ranked = statement
        .query_map(params![words.join(" OR "), MATCH_START, MATCH_END], |r| {
            let hit = SearchHit {
                path: r.get(1)?,
                title: r.get(2)?,
                snippet: snippet(r.get(3)?, &r.get::<_, String>(4)?),
                partial: true,
            };
            return Ok((r.get::<_, i64>(0)?, hit));
        })
        .map_err(sql)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(sql)?;
    // Stable, so pages with as many words keep `bm25`'s order
    ranked.sort_by_key(|(row, _)| std::cmp::Reverse(counts.get(row).copied().unwrap_or(0)));
    return Ok(ranked
        .into_iter()
        .take(limit as usize)
        .map(|(_, hit)| hit)
        .collect());
}

/// The snippet of a page's text when it has a match, or else the lines of its properties' that have one, since a
/// page's values say nothing in a row: `true 4 Done`.
fn snippet(body: String, properties: &str) -> String {
    if body.contains(MATCH_START) {
        return body;
    }
    return properties
        .lines()
        .filter(|value| value.contains(MATCH_START))
        .collect::<Vec<_>>()
        .join("\n");
}
