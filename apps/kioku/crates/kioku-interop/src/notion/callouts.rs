//! Notion exports callouts as `<aside>` html, usually with the callout's emoji as the first text. They become
//! Kioku's `> [!kind]` callouts, written the way the editor writes one without a title, so editing elsewhere in
//! the page leaves them as imported. The emoji picks the kind when it means one, and stays the callout's emoji as
//! `{icon=…}` when it isn't that kind's own, so the callout looks as it did in Notion. An aside without an emoji, a
//! callout whose icon Notion removed, is `{icon=none}`; one starting with an image, an uploaded icon, shows the kind's.

/// `{icon=none}`, a callout without an emoji, as the body spec has it (section 5.1)
pub(super) const NO_ICON: &str = "none";

/// Turns every `<aside>` … `</aside>` block, nested ones and those indented in lists too, into a callout.
/// Asides in code blocks, without a closing tag or sharing a line with text stay as written.
pub fn asides_to_callouts(text: &str) -> String {
    let lines: Vec<&str> = text.split('\n').collect();
    convert(&lines).join("\n")
}

fn convert(lines: &[&str]) -> Vec<String> {
    let mut out: Vec<String> = Vec::with_capacity(lines.len());
    let mut fence: Option<&str> = None;
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        if let Some(marker) = fence {
            if trimmed.starts_with(marker) {
                fence = None;
            }
            out.push(line.to_string());
            i += 1;
            continue;
        }
        if let Some(marker) = fence_marker(trimmed) {
            fence = Some(marker);
            out.push(line.to_string());
            i += 1;
            continue;
        }
        let close = if trimmed == "<aside>" {
            find_close(lines, i + 1)
        } else {
            None
        };
        let Some(close) = close else {
            out.push(line.to_string());
            i += 1;
            continue;
        };
        let indent = &line[..line.len() - line.trim_start().len()];
        let inner: Vec<&str> = lines[i + 1..close]
            .iter()
            .map(|l| strip_indent(l, indent))
            .collect();
        // A callout's lines would continue a paragraph right before or after it
        if out.last().is_some_and(|l| !l.trim().is_empty()) {
            out.push(String::new());
        }
        out.extend(callout(&convert(&inner), indent));
        let next = lines.get(close + 1);
        if next.is_some_and(|l| !l.trim().is_empty()) {
            out.push(String::new());
        }
        i = close + 1;
    }
    out
}

/// The callout for an aside's lines, already converted, at `indent`
fn callout(inner: &[String], indent: &str) -> Vec<String> {
    let start = inner.iter().position(|l| !l.trim().is_empty());
    let end = inner.iter().rposition(|l| !l.trim().is_empty());
    let body = match (start, end) {
        (Some(start), Some(end)) => &inner[start..=end],
        _ => &[],
    };
    let mut lines: Vec<String> = body.to_vec();
    let mut kind = "note";
    let mut icon = Some(NO_ICON.to_string());
    if let Some(first) = lines.first_mut() {
        let (emoji, rest) = split_emoji(first);
        if let Some(emoji) = emoji {
            kind = kind_of(emoji);
            icon = (plain(emoji) != plain(kind_icon(kind))).then(|| emoji.to_string());
            *first = rest.to_string();
        } else if first.trim_start().starts_with("<img") {
            icon = None;
        }
    }
    // An emoji alone on the first line, mapped to the kind, leaves that line empty
    if lines.first().is_some_and(|l| l.trim().is_empty()) {
        lines.remove(0);
        while lines.first().is_some_and(|l| l.trim().is_empty()) {
            lines.remove(0);
        }
    }
    let mut out = vec![match icon {
        Some(icon) => format!("{indent}> [!{kind}] {{icon={icon}}}"),
        None => format!("{indent}> [!{kind}]"),
    }];
    let mut was_blank = false;
    for line in lines {
        let is_blank = line.trim().is_empty();
        if is_blank && was_blank {
            continue;
        }
        was_blank = is_blank;
        out.push(if is_blank {
            format!("{indent}>")
        } else {
            format!("{indent}> {line}")
        });
    }
    out
}

/// The callout kind Notion's emoji stands for. 💡, Notion's default, and emoji without a kind are notes.
pub(super) fn kind_of(emoji: &str) -> &'static str {
    match plain(emoji) {
        "✅" | "✔" => "tip",
        "⚠" => "warning",
        "❗" | "‼" | "❕" | "📌" => "important",
        "🚫" | "⛔" | "❌" | "🛑" => "caution",
        _ => "note",
    }
}

/// The emoji a callout of the kind shows without an icon of its own, as `CALLOUT_ICONS` in the app has them
pub(super) fn kind_icon(kind: &str) -> &'static str {
    match kind {
        "tip" => "✅",
        "warning" => "⚠️",
        "important" => "❗️",
        "caution" => "🛑",
        _ => "💡",
    }
}

/// An emoji without its variation selector, which Notion and the app write differently
pub(super) fn plain(emoji: &str) -> &str {
    emoji.trim_end_matches('\u{fe0f}')
}

/// The emoji a line starts with, with its variation selector, skin tone and joined parts, and the text after it
fn split_emoji(line: &str) -> (Option<&str>, &str) {
    let mut end = 0;
    let mut joined = true;
    for (at, c) in line.char_indices() {
        let is_part = matches!(c, '\u{fe0f}' | '\u{1f3fb}'..='\u{1f3ff}');
        if is_part && end > 0 {
            end = at + c.len_utf8();
            continue;
        }
        if c == '\u{200d}' && end > 0 {
            joined = true;
            end = at + c.len_utf8();
            continue;
        }
        if joined && is_emoji(c) {
            joined = false;
            end = at + c.len_utf8();
            continue;
        }
        break;
    }
    if end == 0 {
        return (None, line);
    }
    (Some(&line[..end]), line[end..].trim_start())
}

fn is_emoji(c: char) -> bool {
    matches!(c,
        '\u{1f000}'..='\u{1faff}'
            | '\u{2600}'..='\u{27bf}'
            | '\u{2b00}'..='\u{2bff}'
            | '\u{2190}'..='\u{21ff}'
            | '\u{2300}'..='\u{23ff}'
            | '\u{2139}'
            | '\u{203c}'
            | '\u{2049}'
            | '\u{3030}'
            | '\u{303d}'
            | '\u{3297}'
            | '\u{3299}'
    )
}

/// The `</aside>` closing the aside opened before `from`, counting nested ones and skipping code blocks
fn find_close(lines: &[&str], from: usize) -> Option<usize> {
    let mut depth = 0;
    let mut fence: Option<&str> = None;
    for (i, line) in lines.iter().enumerate().skip(from) {
        let trimmed = line.trim();
        if let Some(marker) = fence {
            if trimmed.starts_with(marker) {
                fence = None;
            }
            continue;
        }
        if let Some(marker) = fence_marker(trimmed) {
            fence = Some(marker);
            continue;
        }
        if trimmed == "<aside>" {
            depth += 1;
        } else if trimmed == "</aside>" {
            if depth == 0 {
                return Some(i);
            }
            depth -= 1;
        }
    }
    None
}

fn fence_marker(trimmed: &str) -> Option<&'static str> {
    if trimmed.starts_with("```") {
        return Some("```");
    }
    if trimmed.starts_with("~~~") {
        return Some("~~~");
    }
    None
}

/// A line inside an indented aside without the aside's indent; lines indented less lose what they have
fn strip_indent<'a>(line: &'a str, indent: &str) -> &'a str {
    if let Some(rest) = line.strip_prefix(indent) {
        return rest;
    }
    line.trim_start()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_asides_into_callouts_with_their_emoji() {
        let text = "Intro\n<aside>\n💡 Water **early**, see [[Garden]]\n\nSecond paragraph\n\n- one\n- two\n</aside>\nAfter";
        assert_eq!(
            asides_to_callouts(text),
            "Intro\n\n> [!note]\n> Water **early**, see [[Garden]]\n>\n> Second paragraph\n>\n> - one\n> - two\n\nAfter"
        );
        // Any other emoji is the callout's icon, one alone too
        assert_eq!(
            asides_to_callouts("<aside>\n👉 [[Inbox]]\n</aside>\n"),
            "> [!note] {icon=👉}\n> [[Inbox]]\n"
        );
        assert_eq!(
            asides_to_callouts("<aside>\n💪🏽\n\n</aside>"),
            "> [!note] {icon=💪🏽}"
        );
        // A kind's emoji other than its own keeps the kind and the look
        assert_eq!(
            asides_to_callouts("<aside>\n⛔ Closed on Mondays\n</aside>"),
            "> [!caution] {icon=⛔}\n> Closed on Mondays"
        );
        assert_eq!(
            asides_to_callouts("<aside>\n⚠️\n\nMind the gap\n</aside>"),
            "> [!warning]\n> Mind the gap"
        );
        // Without an emoji, Notion's callout after Remove, it has none; an uploaded icon shows the kind's
        assert_eq!(
            asides_to_callouts("<aside>\nPlain note\n</aside>"),
            "> [!note] {icon=none}\n> Plain note"
        );
        assert_eq!(
            asides_to_callouts("<aside>\n<img src=\"icon.png\" width=\"40px\" />\n</aside>"),
            "> [!note]\n> <img src=\"icon.png\" width=\"40px\" />"
        );
    }

    #[test]
    fn converts_indented_and_nested_asides() {
        let text = "- Item\n    \n    <aside>\n    ℹ️ Note\n    \n    <aside>\n    🕜 Inner\n    </aside>\n    </aside>\n    ";
        assert_eq!(
            asides_to_callouts(text),
            "- Item\n    \n    > [!note] {icon=ℹ️}\n    > Note\n    >\n    > > [!note] {icon=🕜}\n    > > Inner\n    "
        );
    }

    #[test]
    fn leaves_asides_in_code_unclosed_or_inline_alone() {
        let text = "```\n<aside>\nx\n</aside>\n```\n<aside>\nopen\nText <aside> x";
        assert_eq!(asides_to_callouts(text), text);
    }
}
