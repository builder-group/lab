//! Page links: `[[garden-plan]]`, `[[ideas/garden-plan]]` or `[[Garden plan]]`, with an optional `#heading` or
//! `|label`. Relations store them in frontmatter and pages write them in text. Which page a link names is
//! `kioku_format::links`; this module finds and rewrites links in a file. Edits here change only the link text or
//! the one frontmatter property, so the rest of a file stays byte-identical. Page text is read through
//! `kioku_markdown`, so a link in code is text, here as in the index.

use kioku_format::names::{fold, strip_md};
use kioku_markdown::{walk, Block, BlockKind, Inline, InlineKind, Span};
use serde_json::Value;

/// The page a link names: its text up to `#` or `|`, without `.md`
pub fn target(inner: &str) -> &str {
    let end = inner.find(['#', '|']).unwrap_or(inner.len());
    let target = inner[..end].trim();
    return strip_md(target);
}

/// The link target when a whole value is one wikilink, like a relation in frontmatter
pub fn parse_value(text: &str) -> Option<&str> {
    let inner = text.trim().strip_prefix("[[")?.strip_suffix("]]")?;
    if inner.contains("]]") || inner.contains("[[") {
        return None;
    }
    let target = target(inner);
    return if target.is_empty() {
        None
    } else {
        Some(target)
    };
}

/// Link targets in a property value: one link or a list of them
pub fn in_value(value: &Value) -> Vec<String> {
    return match value {
        Value::String(text) => parse_value(text).map(String::from).into_iter().collect(),
        Value::Array(items) => items
            .iter()
            .filter_map(|item| item.as_str().and_then(parse_value).map(String::from))
            .collect(),
        _ => vec![],
    };
}

/// The last part of a target or path, which a file name matches
pub fn last_part(target: &str) -> &str {
    return target.rsplit('/').next().unwrap_or(target);
}

/// A target's last part as names compare, the key the index finds links by file name under
pub fn name_key(target: &str) -> String {
    return fold(last_part(target));
}

/// Whether a target names the page at `path` by its path: the whole path or an end of it after a `/`, without `.md`,
/// compared as names
pub fn names_by_path(target: &str, path: &str) -> bool {
    let (target, page) = (fold(target.trim_matches('/')), fold(strip_md(path)));
    return page == target || page.ends_with(&format!("/{target}"));
}

/// Rewrites every link whose target `rename` maps to a new one, keeping its `#heading` and `|label`. Links in the
/// frontmatter's values count, and in the body those `kioku_markdown` reads, so links in code, math and HTML stay
/// as written. `None` when nothing changed.
pub fn rewrite(text: &str, rename: impl Fn(&str) -> Option<String>) -> Option<String> {
    let document = kioku_markdown::parse(text);
    let mut found = Vec::new();
    if let Some(frontmatter) = &document.frontmatter {
        found.extend(scan(text, frontmatter.yaml, &[]));
    }
    for leaf in leaves(&document.blocks) {
        found.extend(leaf.links(text));
    }
    found.sort();
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for target in found {
        let Some(next) = rename(self::target(&text[target.0..target.1])) else {
            continue;
        };
        out.push_str(&text[copied..target.0]);
        out.push_str(&next);
        copied = target.1;
    }
    if copied == 0 {
        return None;
    }
    out.push_str(&text[copied..]);
    return Some(out);
}

/// `text` of the page at `page` with every link written as what it names, so two texts that differ only in how their
/// links name the same pages read the same: a page link's target as `named` gives it, and a link's or image's
/// relative destination, such as `[label](../plan.md)`, as the workspace path it reads as (`images::resolve`). Links
/// are read as `rewrite` reads them, so links in code, math and HTML stay text.
pub fn as_named(text: &str, page: &str, named: impl Fn(&str) -> String) -> String {
    let document = kioku_markdown::parse(text);
    let mut found: Vec<(usize, usize, String)> = Vec::new();
    let mut targets = Vec::new();
    if let Some(frontmatter) = &document.frontmatter {
        targets.extend(scan(text, frontmatter.yaml, &[]));
    }
    for leaf in leaves(&document.blocks) {
        targets.extend(leaf.links(text));
    }
    for (start, end) in targets {
        found.push((start, end, named(self::target(&text[start..end]))));
    }
    for (start, end) in super::images::destinations(text, &document.blocks) {
        if let Some(path) = super::images::resolve(page, &text[start..end]) {
            found.push((start, end, path));
        }
    }
    found.sort();
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for (start, end, name) in found {
        out.push_str(&text[copied..start]);
        out.push_str(&name);
        copied = end;
    }
    out.push_str(&text[copied..]);
    return out;
}

/// Text that holds inline Markdown: a paragraph, heading, title or table cell, with the page links the crate read
/// in it and the ranges of code, math and HTML in it.
///
/// Inline spans are the crate's least certain ones, so the link rewrite doesn't write at the link nodes' spans. It
/// scans the leaf's own text for `[[…]]` again, skips what lies in code, math or HTML, and keeps the links whose
/// targets are, in order, the ones the crate read there.
struct Leaf<'a> {
    span: Span,
    content: &'a [Inline],
}

impl Leaf<'_> {
    /// The target ranges of the leaf's links, from `[[` up to `#`, `|` or `]]`
    fn links(&self, text: &str) -> Vec<(usize, usize)> {
        let mut read = Vec::new();
        let mut skip = Vec::new();
        collect_inlines(self.content, &mut read, &mut skip);
        if read.is_empty() {
            return Vec::new();
        }
        let mut read = read.into_iter().peekable();
        let mut out = Vec::new();
        for target in scan(text, self.span, &skip) {
            let Some(expected) = read.peek() else {
                break;
            };
            if fold(self::target(&text[target.0..target.1])) == fold(expected) {
                out.push(target);
                read.next();
            }
        }
        return out;
    }
}

fn leaves(blocks: &[Block]) -> Vec<Leaf<'_>> {
    let mut out = Vec::new();
    for block in walk(blocks) {
        match &block.kind {
            BlockKind::Paragraph { content, .. } | BlockKind::Heading { content, .. } => {
                out.push(Leaf {
                    span: block.span,
                    content,
                })
            }
            BlockKind::Callout { title, .. } | BlockKind::Container { title, .. } => {
                if let Some(title) = title {
                    out.push(Leaf {
                        span: title.span,
                        content: &title.content,
                    });
                }
            }
            BlockKind::Table { rows, .. } => {
                for cell in rows.iter().flat_map(|row| &row.cells) {
                    out.push(Leaf {
                        span: cell.span,
                        content: &cell.content,
                    });
                }
            }
            _ => {}
        }
    }
    return out;
}

/// The page links' targets in `nodes`, in order, and the spans of code, math and HTML
fn collect_inlines(nodes: &[Inline], read: &mut Vec<String>, skip: &mut Vec<Span>) {
    for node in nodes {
        match &node.kind {
            InlineKind::WikiLink { target, .. } => read.push(target.clone()),
            InlineKind::Code { .. } | InlineKind::Math { .. } | InlineKind::Html { .. } => {
                skip.push(node.span)
            }
            InlineKind::Emph { children }
            | InlineKind::Strong { children }
            | InlineKind::Strike { children }
            | InlineKind::Underline { children }
            | InlineKind::Highlight { children }
            | InlineKind::Link { children, .. }
            | InlineKind::Image { children, .. }
            | InlineKind::Span { children, .. } => collect_inlines(children, read, skip),
            _ => {}
        }
    }
}

/// The target ranges of `[[…]]` in `span` of `text` on one line, outside `skip` and not after a backslash
fn scan(text: &str, span: Span, skip: &[Span]) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut at = span.start;
    while let Some(found) = text[at..span.end].find("[[") {
        let start = at + found;
        let inner_start = start + 2;
        let Some(length) = text[inner_start..span.end].find("]]") else {
            break;
        };
        let inner_end = inner_start + length;
        at = inner_end + 2;
        let inner = &text[inner_start..inner_end];
        let is_skipped = skip.iter().any(|s| s.start <= start && start < s.end);
        let backslashes = text[..start]
            .bytes()
            .rev()
            .take_while(|b| *b == b'\\')
            .count();
        if inner.contains('\n') || inner.contains("[[") || is_skipped || backslashes % 2 == 1 {
            continue;
        }
        let end = inner.find(['#', '|']).unwrap_or(inner.len());
        out.push((inner_start, inner_start + end));
    }
    return out;
}

/// Rewrites the `database:` of every ` ```kioku-view ` block in a page that `rename` maps to a new database name,
/// keeping each line's quotes and comment. Only the block's top-level key counts, and blocks are found by
/// `kioku_markdown`, also inside lists and quotes. `None` when nothing changed.
pub fn rewrite_view_databases(
    text: &str,
    rename: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    let document = kioku_markdown::parse(text);
    let sources = walk(&document.blocks).filter_map(|block| match &block.kind {
        BlockKind::FencedBlock {
            name, source, text, ..
        } if name == "view" => Some((*source, text)),
        _ => None,
    });
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for (source, yaml) in sources {
        // The source's lines are the YAML's with their containers' prefixes, `> ` or an item's indent
        let mut at = source.start;
        let mut tabs = TabKeys::default();
        for (line, yaml_line) in text[source.start..source.end]
            .split_inclusive('\n')
            .zip(yaml.split_inclusive('\n'))
        {
            let start = at;
            at += line.len();
            let content = line.trim_end_matches(['\n', '\r']);
            let key = yaml_line.trim_end_matches(['\n', '\r']);
            let Some(prefix) = content.strip_suffix(key) else {
                continue;
            };
            let next = if tabs.is_tab_key(key) {
                key_line(key, "database", false, rename)
            } else {
                key_line(key, "database", true, rename)
            };
            let Some(next) = next else {
                continue;
            };
            out.push_str(&text[copied..start + prefix.len()]);
            out.push_str(&next);
            copied = start + content.len();
        }
    }
    if copied == 0 {
        return None;
    }
    out.push_str(&text[copied..]);
    return Some(out);
}

/// Rewrites the top-level `keys` of every ` ```kioku-<name> ` block of `fences` whose value `rename` maps, keeping
/// each line's quotes and comment, as a bookmark's `image:` and `icon:` follow their page. Blocks are found by
/// `kioku_markdown`, also inside lists and quotes. `None` when nothing changed.
pub fn rewrite_fence_keys(
    text: &str,
    fences: &[&str],
    keys: &[&str],
    rename: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    let document = kioku_markdown::parse(text);
    let sources = walk(&document.blocks).filter_map(|block| match &block.kind {
        BlockKind::FencedBlock {
            name, source, text, ..
        } if fences.contains(&name.as_str()) => Some((*source, text)),
        _ => None,
    });
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for (source, yaml) in sources {
        let mut at = source.start;
        for (line, yaml_line) in text[source.start..source.end]
            .split_inclusive('\n')
            .zip(yaml.split_inclusive('\n'))
        {
            let start = at;
            at += line.len();
            let content = line.trim_end_matches(['\n', '\r']);
            let key = yaml_line.trim_end_matches(['\n', '\r']);
            let Some(prefix) = content.strip_suffix(key) else {
                continue;
            };
            let Some(next) = keys
                .iter()
                .find_map(|name| key_line(key, name, true, rename))
            else {
                continue;
            };
            out.push_str(&text[copied..start + prefix.len()]);
            out.push_str(&next);
            copied = start + content.len();
        }
    }
    if copied == 0 {
        return None;
    }
    out.push_str(&text[copied..]);
    return Some(out);
}

/// Which lines of a ` ```kioku-view ` block are a tab's own keys: those of the items of its top-level `tabs:` list,
/// at the items' indent, and not the keys nested deeper, such as a filter's
#[derive(Default)]
struct TabKeys {
    is_in_tabs: bool,
    /// The indent of the list's `-`, from its first item
    dash: Option<usize>,
}

impl TabKeys {
    fn is_tab_key(&mut self, line: &str) -> bool {
        let rest = line.trim_start_matches(' ');
        let indent = line.len() - rest.len();
        if indent == 0 && !rest.starts_with("- ") {
            self.is_in_tabs = rest.strip_prefix("tabs:").is_some_and(|after| {
                return after.trim().is_empty() || after.trim_start().starts_with('#');
            });
            self.dash = None;
            return false;
        }
        if !self.is_in_tabs {
            return false;
        }
        if rest.starts_with("- ") && self.dash.is_none() {
            self.dash = Some(indent);
        }
        let Some(dash) = self.dash else {
            return false;
        };
        return (indent == dash && rest.starts_with("- ")) || indent == dash + 2;
    }
}

/// Rewrites the values of `database:` lines in a `database.yaml` that `rename` maps to a new database name,
/// keeping each line's indent, quotes and comment. `None` when nothing changed.
pub fn rewrite_database_keys(
    text: &str,
    rename: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut changed = false;
    for line in text.split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        let ending = &line[content.len()..];
        let next = key_line(content, "database", false, rename);
        match next {
            Some(next) => {
                out.push_str(&next);
                out.push_str(ending);
                changed = true;
            }
            None => out.push_str(line),
        }
    }
    return changed.then_some(out);
}

/// Renames the templates `templates:` of a `database.yaml` names, its `default` and each repeat's `template`, and
/// an older top-level `default_template:`, from `from` to `to`, keeping each line's quotes and comment. `None` when
/// nothing changed.
pub fn rewrite_template_names(text: &str, from: &str, to: &str) -> Option<String> {
    let rename = |name: &str| (name == from).then(|| to.to_string());
    let mut out = String::with_capacity(text.len());
    let mut is_in_templates = false;
    let mut changed = false;
    for line in text.split_inclusive('\n') {
        let content = line.trim_end_matches(['\n', '\r']);
        let ending = &line[content.len()..];
        let is_top_level_key = !content.is_empty()
            && !content.starts_with([' ', '\t', '#', '-'])
            && content.contains(':');
        if is_top_level_key {
            is_in_templates = content.starts_with("templates:");
        }
        let next = if is_in_templates && !is_top_level_key {
            key_line(content, "default", false, &rename)
                .or_else(|| key_line(content, "template", false, &rename))
        } else {
            key_line(content, "default_template", true, &rename)
        };
        match next {
            Some(next) => {
                out.push_str(&next);
                out.push_str(ending);
                changed = true;
            }
            None => out.push_str(line),
        }
    }
    return changed.then_some(out);
}

/// One `<key>: <value>` line with the value renamed, or `None`. A top-level key starts the line; another may follow
/// indentation and a list item's `-`.
fn key_line(
    line: &str,
    key: &str,
    is_top_level: bool,
    rename: &dyn Fn(&str) -> Option<String>,
) -> Option<String> {
    let key = format!("{key}:");
    let at = line.find(&key)?;
    let lead = &line[..at];
    let is_key = if is_top_level {
        lead.is_empty()
    } else {
        let lead = lead.trim_start();
        lead.is_empty() || lead.trim_end() == "-"
    };
    if !is_key {
        return None;
    }
    let after = &line[at + key.len()..];
    if !after.is_empty() && !after.starts_with([' ', '\t']) {
        return None;
    }
    let value_start = after.len() - after.trim_start().len();
    let value_part = &after[value_start..];
    // The value up to its closing quote, or up to a comment
    let (value, quote, rest) = match value_part.chars().next() {
        Some(q @ ('"' | '\'')) => {
            let close = value_part[1..].find(q)? + 1;
            (&value_part[1..close], Some(q), &value_part[close + 1..])
        }
        _ => {
            let end = value_part.find(" #").unwrap_or(value_part.len());
            let value = value_part[..end].trim_end();
            (value, None, &value_part[value.len()..])
        }
    };
    if value.is_empty() {
        return None;
    }
    let next = rename(value)?;
    let is_plain = !next.contains(": ")
        && !next.contains(" #")
        && !next.starts_with(|c: char| "-?:,[]{}#&*!|>'\"%@`".contains(c));
    let written = match quote {
        Some('\'') => format!("'{}'", next.replace('\'', "''")),
        Some(_) => format!("\"{}\"", next.replace('\\', "\\\\").replace('"', "\\\"")),
        None if is_plain => next,
        None => format!("\"{}\"", next.replace('\\', "\\\\").replace('"', "\\\"")),
    };
    return Some(format!(
        "{lead}{key}{}{written}{rest}",
        &after[..value_start]
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to_body(target: &str) -> Option<String> {
        return (target == "Health").then(|| "Body".to_string());
    }

    #[test]
    fn texts_whose_links_name_the_same_pages_read_the_same() {
        let named = |target: &str| match fold(target).as_str() {
            "health" | "pillars/health" => "Pillars/Health.md".to_string(),
            other => format!("?{other}"),
        };
        let page = "Notes/Today.md";
        let as_named = |text: &str| as_named(text, page, named);
        let last = "---\nPillar: \"[[Health]]\"\n---\nSee [[Health#Sleep|sleep]] and [the plan](../Plan.md).\n";

        let same = "---\nPillar: \"[[Pillars/Health]]\"\n---\nSee [[pillars/health#Sleep|sleep]] and [the plan](./../Plan.md).\n";
        assert_eq!(as_named(same), as_named(last));
        // Another page, a changed label, and a link in code are changes
        for other in [
            last.replace("[[Health#", "[[Squat#"),
            last.replace("|sleep", "|rest"),
            last.replace("[the plan](../Plan.md)", "[the plan](../Goals.md)"),
            last.replace("See [[Health#Sleep|sleep]]", "See `[[Pillars/Health]]`"),
        ] {
            assert_ne!(as_named(&other), as_named(last), "{other}");
        }
    }

    #[test]
    fn reads_links_in_values() {
        assert_eq!(
            parse_value("[[Pillars/Health.md|Health]]"),
            Some("Pillars/Health")
        );
        assert_eq!(parse_value("see [[Health]]"), None);
        assert!(names_by_path("health", "pillars/health.md"));
        assert!(names_by_path("Pillars/Health", "ppv/pillars/health.md"));
        assert!(!names_by_path("areas/health", "pillars/health.md"));
        assert!(!names_by_path("alth", "pillars/health.md"));
    }

    #[test]
    fn rewrites_links_keeping_labels() {
        let text = "---\nPillar: \"[[Health]]\"\n---\nSee [[Health#Sleep]] and [[Health|my health]], not [[Wealth]].\n";
        assert_eq!(
            rewrite(text, to_body).unwrap(),
            "---\nPillar: \"[[Body]]\"\n---\nSee [[Body#Sleep]] and [[Body|my health]], not [[Wealth]].\n"
        );
        assert_eq!(rewrite(text, |_| None), None);
    }

    #[test]
    fn rewrites_links_at_every_depth_but_never_in_code() {
        let text = "# [[Health]]\n\n- > [!note] About [[health]]\n  > :::toggle **[[Health|Body]]** `[[Health]]`\n  > | [[Health]] | $[[Health]]$ |\n  > |---|---|\n  > :::\n\nIn `[[Health]]` code, \\[[Health]] escaped, ![[Health]] embedded\n\n```\n[[Health]]\n```\n\n    [[Health]]\n\n<div>[[Health]]</div>\n";
        assert_eq!(
            rewrite(text, |t| fold(t).eq("health").then(|| "Body".to_string())).unwrap(),
            "# [[Body]]\n\n- > [!note] About [[Body]]\n  > :::toggle **[[Body|Body]]** `[[Health]]`\n  > | [[Body]] | $[[Health]]$ |\n  > |---|---|\n  > :::\n\nIn `[[Health]]` code, \\[[Health]] escaped, ![[Body]] embedded\n\n```\n[[Health]]\n```\n\n    [[Health]]\n\n<div>[[Health]]</div>\n"
        );
        assert_eq!(
            rewrite("`[[Health]]`\n\n~~~\n[[Health]]\n~~~\n", to_body),
            None
        );
    }

    #[test]
    fn rewrites_database_keys_keeping_quotes_and_comments() {
        let rename = |name: &str| (name == "Pillars").then(|| "Life/Areas".to_string());
        let yaml = "properties:\n  - name: Pillar\n    type: relation\n    database: Pillars # the areas\n  - name: Also\n    database: 'Pillars'\n  - database: Other\n";
        assert_eq!(
            rewrite_database_keys(yaml, &rename).unwrap(),
            "properties:\n  - name: Pillar\n    type: relation\n    database: Life/Areas # the areas\n  - name: Also\n    database: 'Life/Areas'\n  - database: Other\n"
        );
    }

    #[test]
    fn renames_a_template_in_its_default_and_repeats_only() {
        let yaml = "default_template: Daily\nproperties:\n  - name: Date\n    type: date\n    default: Daily\ntemplates:\n  default: \"Daily\" # the usual\n  repeat:\n    - template: Daily\n      every: day\n    - template: Weekly\n      every: week\nviews: []\n";
        assert_eq!(
            rewrite_template_names(yaml, "Daily", "Morning").unwrap(),
            "default_template: Morning\nproperties:\n  - name: Date\n    type: date\n    default: Daily\ntemplates:\n  default: \"Morning\" # the usual\n  repeat:\n    - template: Morning\n      every: day\n    - template: Weekly\n      every: week\nviews: []\n"
        );
        assert_eq!(rewrite_template_names(yaml, "Other", "Morning"), None);
    }

    #[test]
    fn rewrites_the_database_of_view_blocks_in_lists_and_quotes() {
        let rename = |name: &str| (name == "Pillars").then(|| "Life/Areas".to_string());
        let page = "database: Pillars\n\n```kioku-view\ndatabase: Pillars\nfilter:\n  - property: Pillar\n    database: Pillars\n```\n\n- In a list\n\n  ```kioku-view\n  database: \"Pillars\" # areas\n  ```\n\n> ```kioku-view\n> database: Pillars\n> ```\n\n```yaml\ndatabase: Pillars\n```\n";
        assert_eq!(
            rewrite_view_databases(page, &rename).unwrap(),
            "database: Pillars\n\n```kioku-view\ndatabase: Life/Areas\nfilter:\n  - property: Pillar\n    database: Pillars\n```\n\n- In a list\n\n  ```kioku-view\n  database: \"Life/Areas\" # areas\n  ```\n\n> ```kioku-view\n> database: Life/Areas\n> ```\n\n```yaml\ndatabase: Pillars\n```\n"
        );
        assert_eq!(rewrite_view_databases("no views\n", &rename), None);
    }

    #[test]
    fn rewrites_the_database_of_each_tab_but_not_a_filter_s() {
        let rename = |name: &str| (name == "Pillars").then(|| "Life/Areas".to_string());
        let page = "```kioku-view\ndatabase: Pillars\ntabs:\n  - name: Active\n    database: Pillars\n    filter:\n      - property: Pillar\n        database: Pillars\n  - database: Pillars # all\n```\n";
        assert_eq!(
            rewrite_view_databases(page, &rename).unwrap(),
            "```kioku-view\ndatabase: Life/Areas\ntabs:\n  - name: Active\n    database: Life/Areas\n    filter:\n      - property: Pillar\n        database: Pillars\n  - database: Life/Areas # all\n```\n"
        );
    }
}
