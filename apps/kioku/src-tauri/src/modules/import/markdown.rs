//! Notion's Markdown: the title line, the property block of a row page, and links. Links between
//! exported pages become wikilinks, links to attachments point at their copies, and a database link on
//! its own line, which is how Notion exports inline databases and linked views, becomes a
//! ` ```kioku-view ` block. Everything else is kept as written.

use std::collections::HashSet;

pub struct SplitPage<'a> {
    /// The `# Title` line's text
    pub title: Option<String>,
    /// The paragraph after the title, which holds a row's properties
    pub first_paragraph: Vec<&'a str>,
    /// The text after the title, including the first paragraph
    pub body: &'a str,
    /// The text after the first paragraph
    pub after_first_paragraph: &'a str,
}

pub fn split_page(text: &str) -> SplitPage<'_> {
    let (title, body) = match text.strip_prefix("# ") {
        Some(rest) => {
            let (line, after) = rest.split_once('\n').unwrap_or((rest, ""));
            (Some(line.trim().to_string()), after)
        }
        None => (None, text),
    };
    let body = body.strip_prefix('\n').unwrap_or(body);
    let mut first_paragraph = Vec::new();
    let mut offset = 0;
    for line in body.split_inclusive('\n') {
        if line.trim().is_empty() {
            break;
        }
        first_paragraph.push(line.trim_end_matches(['\n', '\r']));
        offset += line.len();
    }
    let after = &body[offset..];
    let after = after.trim_start_matches(['\n', '\r']);
    return SplitPage {
        title,
        first_paragraph,
        body,
        after_first_paragraph: after,
    };
}

/// The property name of a `Name: value` line, when it can be one
pub fn property_key(line: &str) -> Option<&str> {
    let (key, _) = line
        .split_once(": ")
        .or_else(|| line.strip_suffix(':').map(|k| (k, "")))?;
    let looks_like_markdown = key.is_empty()
        || key.starts_with(['#', '>', '|', '!', '[', '`', ' ', '\t'])
        || key.starts_with("- ")
        || key.starts_with("* ")
        || key.starts_with("+ ")
        || key.chars().count() > 100
        || key.contains("](");
    return if looks_like_markdown { None } else { Some(key) };
}

/// A row's properties from its first paragraph, when its first line starts with a known property name.
/// Lines that don't look like `Name: value` continue the value before them, since text values can span
/// lines. `None` when the paragraph is page text.
pub fn parse_properties(lines: &[&str], known: &HashSet<String>) -> Option<Vec<(String, String)>> {
    let first_key = property_key(lines.first()?)?;
    if !known.contains(first_key) {
        return None;
    }
    let mut out: Vec<(String, String)> = Vec::new();
    for line in lines {
        match property_key(line) {
            Some(key) => {
                let value = line[key.len()..].trim_start_matches(':').trim();
                out.push((key.to_string(), value.to_string()));
            }
            None => {
                if let Some((_, value)) = out.last_mut() {
                    value.push('\n');
                    value.push_str(line.trim_end());
                }
            }
        }
    }
    return Some(out);
}

// MARK: - Links

pub enum Target {
    /// A page in the workspace, by wikilink target, and its title
    Page {
        target: String,
        title: String,
    },
    /// A page the export links to but doesn't contain
    Missing,
    /// A database folder in the workspace
    Database {
        folder: String,
    },
    /// A linked view of a database that isn't in the export
    MissingDatabase,
    /// A copied attachment, as a URL relative to the page
    Asset {
        url: String,
    },
    Keep,
}

/// Property names a Notion linked view filtered and sorted by, as its export lists them
#[derive(Debug, Default, Clone, PartialEq)]
pub struct ViewNote {
    pub filters: Vec<String>,
    /// Property and whether the order is descending
    pub sorts: Vec<(String, bool)>,
}

#[derive(Debug, Default, Clone)]
pub struct BodyStats {
    pub links: usize,
    pub missing: usize,
    /// Linked views of databases that aren't in the export, left out
    pub missing_views: usize,
    pub views: usize,
    pub assets: usize,
    /// Notion toggles restored from the bullets its export writes them as, see `toggles.rs`
    pub toggles: usize,
    /// Toggles left as bullets, since the write guard refused their page with them restored
    pub kept_toggles: usize,
}

pub struct Rewriter<'a> {
    /// What a link's target, still URL-encoded, is in the workspace
    pub resolve: &'a mut dyn FnMut(&str) -> Target,
    /// The YAML lines of an embedded view of a database folder
    pub view: &'a mut dyn FnMut(&str, &ViewNote) -> Vec<String>,
    /// A database whose views are taken out of the text, for its own page: they become its saved views
    pub own_database: Option<String>,
    /// The day of the export, for Notion's relative date mentions such as `@Today`
    pub today: Option<chrono::NaiveDate>,
    pub stats: BodyStats,
}

impl Rewriter<'_> {
    pub fn rewrite(&mut self, body: &str) -> String {
        let lines: Vec<&str> = body.split('\n').collect();
        let mut out: Vec<String> = Vec::with_capacity(lines.len());
        let mut fence: Option<String> = None;
        let mut i = 0;
        while i < lines.len() {
            let line = lines[i];
            let trimmed = line.trim_start();
            if let Some(marker) = &fence {
                if trimmed.starts_with(marker.as_str()) {
                    fence = None;
                }
                out.push(line.to_string());
                i += 1;
                continue;
            }
            if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
                fence = Some(trimmed[..3].to_string());
                out.push(line.to_string());
                i += 1;
                continue;
            }
            if let Some((target, indent)) = self.database_line(line) {
                let (note, used) = view_note(&lines[i + 1..]);
                let Some(folder) = target else {
                    self.stats.missing_views += 1;
                    i += 1 + used;
                    continue;
                };
                let yaml = (self.view)(&folder, &note);
                if self.own_database.as_deref() == Some(folder.as_str()) {
                    i += 1 + used;
                    continue;
                }
                out.push(format!("{indent}```kioku-view"));
                out.extend(yaml.iter().map(|l| format!("{indent}{l}")));
                out.push(format!("{indent}```"));
                self.stats.views += 1;
                i += 1 + used;
                continue;
            }
            out.push(self.rewrite_line(line));
            i += 1;
        }
        return super::callouts::asides_to_callouts(&out.join("\n"));
    }

    /// The database a line links to when the link is all the line holds
    fn database_line(&mut self, line: &str) -> Option<(Option<String>, String)> {
        let trimmed = line.trim();
        if !trimmed.starts_with('[') || !trimmed.ends_with(')') {
            return None;
        }
        let link = parse_link(trimmed, 0)?;
        if link.end != trimmed.len() || link.is_image {
            return None;
        }
        // `None` inside when the export doesn't have the database
        let folder = match (self.resolve)(link.href) {
            Target::Database { folder } => Some(folder),
            Target::MissingDatabase => None,
            _ => return None,
        };
        let indent = &line[..line.len() - line.trim_start().len()];
        return Some((folder, indent.to_string()));
    }

    /// Rewrites a line's links, and the date mentions in its text outside links and code
    fn rewrite_line(&mut self, line: &str) -> String {
        let mut out = String::with_capacity(line.len());
        // Text since the last link or code span, whose date mentions are rewritten as a whole
        let mut text = String::new();
        let mut i = 0;
        let bytes = line.as_bytes();
        while i < line.len() {
            let c = bytes[i];
            if c == b'`' || c == b'[' || c == b'!' {
                out.push_str(&super::mentions::rewrite_mentions(&text, self.today));
                text.clear();
            }
            if c == b'`' {
                // Code spans stay as written
                let run = line[i..].bytes().take_while(|b| *b == b'`').count();
                let fence = &line[i..i + run];
                match line[i + run..].find(fence) {
                    Some(end) => {
                        let stop = i + run + end + run;
                        out.push_str(&line[i..stop]);
                        i = stop;
                    }
                    None => {
                        out.push_str(&line[i..]);
                        i = line.len();
                    }
                }
                continue;
            }
            let starts_link = c == b'[' || (c == b'!' && bytes.get(i + 1) == Some(&b'['));
            if starts_link {
                if let Some(link) = parse_link(line, i) {
                    out.push_str(&self.rewrite_link(&link, &line[i..link.end]));
                    i = link.end;
                    continue;
                }
            }
            let next = line[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
            text.push_str(&line[i..i + next]);
            i += next;
        }
        out.push_str(&super::mentions::rewrite_mentions(&text, self.today));
        return out;
    }

    fn rewrite_link(&mut self, link: &Link, original: &str) -> String {
        if link.href.starts_with("mailto:") {
            return original.to_string();
        }
        return match (self.resolve)(link.href) {
            Target::Page { target, title } if !link.is_image => {
                self.stats.links += 1;
                let label = clean_label(link.text);
                // A link to a daily page shows its title, the mention of its day
                let is_title = label == title
                    || super::mentions::title_day(&label, self.today).as_ref() == Some(&title);
                if label.is_empty() || is_title {
                    format!("[[{target}]]")
                } else {
                    format!("[[{target}|{label}]]")
                }
            }
            Target::Missing if !link.is_image => {
                self.stats.missing += 1;
                let label = clean_label(link.text);
                match title_from_href(link.href) {
                    Some(title) if label.is_empty() || label == title => format!("[[{title}]]"),
                    Some(title) => format!("[[{title}|{label}]]"),
                    None if label.is_empty() => original.to_string(),
                    None => format!("[[{label}]]"),
                }
            }
            Target::Database { .. } => link.text.to_string(),
            Target::MissingDatabase => {
                self.stats.missing_views += 1;
                link.text.to_string()
            }
            Target::Asset { url } => {
                self.stats.assets += 1;
                let bang = if link.is_image { "!" } else { "" };
                format!("{bang}[{}]({url})", link.text)
            }
            _ => original.to_string(),
        };
    }
}

/// The title a link to a page not in the export names: its file name without Notion's id
fn title_from_href(href: &str) -> Option<String> {
    let decoded = percent_encoding::percent_decode_str(href).decode_utf8_lossy();
    let file = decoded.rsplit('/').next()?;
    let stem = file.strip_suffix(".md")?;
    let (name, _) = super::names::split_id(stem);
    let title = crate::modules::files::names::file_name(name);
    return (!name.trim().is_empty()).then_some(title);
}

fn clean_label(text: &str) -> String {
    let cleaned: String = text
        .chars()
        .map(|c| if matches!(c, '[' | ']' | '|') { ' ' } else { c })
        .collect();
    return cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
}

/// The filter and sort lines Notion writes after a linked view, and how many lines they took
pub fn view_note(lines: &[&str]) -> (ViewNote, usize) {
    let mut note = ViewNote::default();
    let mut i = 0;
    while i < lines.len() && lines[i].trim().is_empty() {
        i += 1;
    }
    let starts = lines
        .get(i)
        .map(|l| l.trim())
        .is_some_and(|l| l.starts_with("filters:") || l.starts_with("sort:"));
    if !starts {
        return (note, 0);
    }
    let mut is_sort = false;
    while i < lines.len() && !lines[i].trim().is_empty() {
        let line = lines[i].trim();
        if line.starts_with("filters:") {
            is_sort = false;
        } else if line.starts_with("sort:") {
            is_sort = true;
        } else if is_sort {
            match line.rsplit_once(": ") {
                Some((name, order)) => note
                    .sorts
                    .push((name.to_string(), order.trim() == "descending")),
                None => note.sorts.push((line.to_string(), false)),
            }
        } else {
            note.filters.push(line.to_string());
        }
        i += 1;
    }
    return (note, i);
}

/// Whether a page's text holds more than links to databases and Notion's notes about their views
pub fn has_text(body: &str, is_database: &dyn Fn(&str) -> bool) -> bool {
    let lines: Vec<&str> = body.split('\n').collect();
    let mut i = 0;
    while i < lines.len() {
        let trimmed = lines[i].trim();
        i += 1;
        if trimmed.is_empty() || trimmed == "---" {
            continue;
        }
        let link = parse_link(trimmed, 0).filter(|l| l.end == trimmed.len() && !l.is_image);
        match link {
            Some(link) if is_database(link.href) => {
                i += view_note(&lines[i..]).1;
            }
            _ => return true,
        }
    }
    return false;
}

pub struct Link<'a> {
    pub is_image: bool,
    pub text: &'a str,
    pub href: &'a str,
    /// Byte after the link
    pub end: usize,
}

/// A Markdown link or image starting at `start`. Destinations may hold balanced parentheses, which
/// Notion writes unencoded, as in `Pillars%20(DB)/Health%201a2b….md`.
pub fn parse_link(line: &str, start: usize) -> Option<Link<'_>> {
    let is_image = line[start..].starts_with('!');
    let open = if is_image { start + 1 } else { start };
    if !line[open..].starts_with('[') {
        return None;
    }
    let mut depth = 0;
    let mut close = None;
    for (i, c) in line[open..].char_indices() {
        match c {
            '[' => depth += 1,
            ']' => {
                depth -= 1;
                if depth == 0 {
                    close = Some(open + i);
                    break;
                }
            }
            _ => {}
        }
    }
    let close = close?;
    let after = close + 1;
    if !line[after..].starts_with('(') {
        return None;
    }
    let dest_start = after + 1;
    if line[dest_start..].starts_with('<') {
        let end = line[dest_start..].find('>')? + dest_start;
        if !line[end + 1..].starts_with(')') {
            return None;
        }
        return Some(Link {
            is_image,
            text: &line[open + 1..close],
            href: &line[dest_start + 1..end],
            end: end + 2,
        });
    }
    let mut depth = 1;
    for (i, c) in line[dest_start..].char_indices() {
        match c {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    let end = dest_start + i;
                    return Some(Link {
                        is_image,
                        text: &line[open + 1..close],
                        href: line[dest_start..end].trim(),
                        end: end + 1,
                    });
                }
            }
            ' ' if depth == 1 && line[dest_start + i + 1..].starts_with(['"', '\'']) => {
                // `[a](b "title")`: keep the destination only
                let end = dest_start + i;
                let paren = line[end..].find(')')?;
                return Some(Link {
                    is_image,
                    text: &line[open + 1..close],
                    href: &line[dest_start..end],
                    end: end + paren + 1,
                });
            }
            c if c.is_whitespace() => break,
            _ => {}
        }
    }
    // Notion cuts long folder names, which can leave a `(` unclosed: end at the first `)` that ends
    // the link, before a space, punctuation or the end of the line
    let rest = &line[dest_start..];
    let (paren, _) = rest.char_indices().find(|(i, c)| {
        let next = rest[i + 1..].chars().next();
        return *c == ')' && next.is_none_or(|n| n.is_whitespace() || ".,;:!?*_]".contains(n));
    })?;
    let href = &rest[..paren];
    if href.contains(char::is_whitespace) {
        return None;
    }
    return Some(Link {
        is_image,
        text: &line[open + 1..close],
        href,
        end: dest_start + paren + 1,
    });
}

/// Encodes what a Markdown link destination can't hold as is
pub fn encode_url(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        match c {
            ' ' => out.push_str("%20"),
            '(' => out.push_str("%28"),
            ')' => out.push_str("%29"),
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            '#' => out.push_str("%23"),
            '?' => out.push_str("%3F"),
            '%' => out.push_str("%25"),
            '[' => out.push_str("%5B"),
            ']' => out.push_str("%5D"),
            c => out.push(c),
        }
    }
    return out;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_title_properties_and_body() {
        let text = "# 17.06\n\n*Date: June 17, 2023\nNotes: first line\nsecond line\nMood: Good\n\nBody text\n";
        let page = split_page(text);
        assert_eq!(page.title.as_deref(), Some("17.06"));
        assert_eq!(page.after_first_paragraph, "Body text\n");
        let known: HashSet<String> = ["*Date", "Notes", "Mood"].map(String::from).into();
        assert_eq!(
            parse_properties(&page.first_paragraph, &known).unwrap(),
            vec![
                ("*Date".to_string(), "June 17, 2023".to_string()),
                ("Notes".to_string(), "first line\nsecond line".to_string()),
                ("Mood".to_string(), "Good".to_string()),
            ]
        );
        // A row without properties starts with its text
        let plain = split_page("# Idea\n\nNote: this is text\n");
        assert_eq!(
            parse_properties(&plain.first_paragraph, &HashSet::new()),
            None
        );
        assert_eq!(property_key("- item: x"), None);
        assert_eq!(property_key("*Week (DB): 12.06"), Some("*Week (DB)"));
    }

    #[test]
    fn parses_links_with_parentheses() {
        let line = "See [Health](Pillars%20(DB)/Health%201a2b.md) and ![x](<a b.png>).";
        let link = parse_link(line, 4).unwrap();
        assert_eq!(link.href, "Pillars%20(DB)/Health%201a2b.md");
        assert_eq!(&line[link.end..link.end + 5], " and ");
        let image = parse_link(line, line.find('!').unwrap()).unwrap();
        assert!(image.is_image);
        assert_eq!(image.href, "a b.png");
        // A folder name Notion cut, with its `(` left open
        let cut = parse_link("![](Plan%20(v1/shot.png). Next", 0).unwrap();
        assert_eq!(cut.href, "Plan%20(v1/shot.png");
    }

    #[test]
    fn rewrites_date_mentions_outside_code() {
        // As the export writes them: a mention in text, in a callout, in code, and a link to a daily page
        let body = "Planned on @May 5, 2025 9:30 AM for @Today.\n<aside>\n🌱 Sow by @March 1, 2026 → March 14, 2026\n</aside>\n`@May 5, 2025` and [@December 30, 2023](Daily%20(DB)/@December%2030,%202023%205b0e.md)";
        let mut resolve = |_: &str| -> Target {
            return Target::Page {
                target: "2023-12-30".into(),
                title: "2023-12-30".into(),
            };
        };
        let mut view = |_: &str, _: &ViewNote| -> Vec<String> { Vec::new() };
        let mut rewriter = Rewriter {
            resolve: &mut resolve,
            view: &mut view,
            own_database: None,
            today: chrono::NaiveDate::from_ymd_opt(2026, 8, 31),
            stats: BodyStats::default(),
        };
        assert_eq!(
            rewriter.rewrite(body),
            "Planned on @2025-05-05T09:30 for @2026-08-31.\n\n> [!note] {icon=🌱}\n> Sow by @2026-03-01/2026-03-14\n\n`@May 5, 2025` and [[2023-12-30]]"
        );
    }

    #[test]
    fn rewrites_links_and_views() {
        let body = "Intro [Health](Pillars%20(DB)/Health%201a2b.md), [me](Pillars%20(DB)/Health%201a2b.md) and [Gone](Old%209f.md).\n\n![](Intro/Untitled.png)\n\n    [Untitled](Goals%20(DB)%203c4d_all.csv)\n    \n    filters: \n    GDRi\n    *Pillar\n    sort: \n    *Due: descending\n\n```\n[Health](Pillars%20(DB)/Health%201a2b.md)\n```\n`[x](Pillars%20(DB)/Health%201a2b.md)`";
        let mut resolve = |href: &str| -> Target {
            if href.contains("Health") {
                return Target::Page {
                    target: "Health".into(),
                    title: "Health".into(),
                };
            }
            if href.ends_with(".png") {
                return Target::Asset {
                    url: "Intro/Untitled.png".into(),
                };
            }
            if href.ends_with("_all.csv") {
                return Target::Database {
                    folder: "Goals".into(),
                };
            }
            return Target::Missing;
        };
        let mut notes = Vec::new();
        let mut view = |folder: &str, note: &ViewNote| -> Vec<String> {
            notes.push(note.clone());
            return vec![format!("database: {folder}")];
        };
        let mut rewriter = Rewriter {
            resolve: &mut resolve,
            view: &mut view,
            own_database: None,
            today: None,
            stats: BodyStats::default(),
        };
        let out = rewriter.rewrite(body);
        assert_eq!(
            out,
            "Intro [[Health]], [[Health|me]] and [[Old 9f|Gone]].\n\n![](Intro/Untitled.png)\n\n    ```kioku-view\n    database: Goals\n    ```\n\n```\n[Health](Pillars%20(DB)/Health%201a2b.md)\n```\n`[x](Pillars%20(DB)/Health%201a2b.md)`"
        );
        assert_eq!(rewriter.stats.links, 2);
        assert_eq!(rewriter.stats.missing, 1);
        assert_eq!(rewriter.stats.views, 1);
        assert_eq!(
            notes[0],
            ViewNote {
                filters: vec!["GDRi".into(), "*Pillar".into()],
                sorts: vec![("*Due".into(), true)],
            }
        );
    }

    #[test]
    fn encodes_urls() {
        assert_eq!(
            encode_url("My page/Shot (1).png"),
            "My%20page/Shot%20%281%29.png"
        );
    }
}
