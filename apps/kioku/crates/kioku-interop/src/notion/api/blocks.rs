//! Notion's blocks and rich text as `kioku-markdown`'s edit tree, which the crate's writer turns into a page in
//! Kioku's form. What the format has no place for is counted for the report instead.
//!
//! - Text colors and backgrounds become `[text]{color=red}`, block colors `{color=…}` at the end of a block's
//!   first line, callout icons `{icon=…}` and `{icon=none}` without one, and toggle headings `:::toggle Title {level=2}`.
//! - Page mentions and links to pages become `[[links]]`, date mentions `@2026-12-02`. Those to pages the import doesn't
//!   have become links to Notion.
//! - Columns become `:::columns` with a `:::column` for each, tabs a toggle for each.
//! - A synced block's original becomes a `:::synced ^id` container where it is, and each copy an embed of it,
//!   `![[page#^id]]`, as the import's `Cx::synced` places them.

use super::fetch::id;
use crate::notion::values::{date_range, mention_ends, DateValue};
use kioku_format::block_settings;
use kioku_format::versions::Family;
use kioku_markdown::{
    Align, Attr, EditAttrs, EditBlock, EditCell, EditInline, EditInlineKind, EditInlineNode,
    EditKind, EditNode, EditRow, ListKind,
};
use serde_json::Value;

/// What converting blocks needs from the import
pub trait Cx {
    /// A block's children, as recorded
    fn children(&mut self, block: &str) -> Vec<Value>;
    /// The `[[link]]` target of a page or database by its Notion id, `None` for one the import doesn't have
    fn page_link(&mut self, page: &str) -> Option<String>;
    /// A database's title, for a mention of it
    fn database_title(&self, database: &str) -> Option<String>;
    /// The page's copy of a downloaded file, as a link from the page; `None` when it wasn't downloaded
    fn file(&mut self, key: &str, url: &str, name: &str) -> Option<String>;
    /// The block for a database in the page: a ` ```kioku-view `, or `None` where it has no place
    fn database_block(&mut self, database: &str) -> Option<EditBlock>;
    /// The block for a subpage that is no page of its own, a database's wrapper: its database's view
    fn subpage_block(&mut self, page: &str) -> Option<EditBlock>;
    /// A date or date and time in the person's time zone
    fn date(&self, text: &str) -> Option<DateValue>;
    /// Whether the page is a template, where Notion's @Today becomes Kioku's `@{{date:iso}}`
    fn is_template(&self) -> bool;
    /// Counts something the format has no place for, by a short description
    fn left_out(&mut self, what: &str);
    /// A page's or database's emoji icon, so a link whose text starts with it doesn't show it twice beside its icon
    fn page_icon(&self, _page: &str) -> Option<String> {
        None
    }
    /// Counts a link in text to a page or database the import doesn't have, which stays a link to Notion
    fn link_kept(&mut self) {}
    /// The page being written, by its Notion id, for a link back to one of its blocks in Notion
    fn page(&self) -> Option<String> {
        None
    }
    /// What the synced block `block` becomes, by its Notion id and, for a copy, its original's
    fn synced(&mut self, _block: &str, _original: Option<&str>) -> SyncedAs {
        SyncedAs::Content
    }
}

/// What a synced block becomes in its page
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyncedAs {
    /// The original: a `:::synced` container with this anchor, holding the content
    Original(String),
    /// A copy: an embed of the original, by its page's link target and its anchor
    Embed { target: String, anchor: String },
    /// Its content in place, for a synced block the import has no place for
    Content,
}

/// The blocks of a page or container
pub fn blocks(cx: &mut dyn Cx, list: &[Value]) -> Vec<EditBlock> {
    let mut out = Vec::new();
    let mut previous_kind = "";
    for block in list {
        let kind = block["type"].as_str().unwrap_or_default();
        let is_first_of_list = kind != previous_kind;
        previous_kind = kind;
        out.extend(block_of(cx, block, is_first_of_list));
    }
    out
}

fn node(kind: EditKind) -> EditBlock {
    EditBlock::Node(Box::new(EditNode { span: None, kind }))
}

fn paragraph(content: Vec<EditInline>, attrs: Option<EditAttrs>) -> EditBlock {
    node(EditKind::Paragraph {
        content,
        attrs,
        anchor: None,
    })
}

fn children_of(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    if block["has_children"].as_bool() != Some(true) {
        return Vec::new();
    }
    let Some(block_id) = block["id"].as_str() else {
        return Vec::new();
    };
    let children = cx.children(&id(block_id));
    blocks(cx, &children)
}

fn block_of(cx: &mut dyn Cx, block: &Value, is_first_of_list: bool) -> Vec<EditBlock> {
    let kind = block["type"].as_str().unwrap_or_default();
    let content = &block[kind];
    let color = content["color"].as_str();
    let text = |cx: &mut dyn Cx| rich_text(cx, &content["rich_text"]);
    match kind {
        "paragraph" => {
            let line = text(cx);
            let mut out = Vec::new();
            if !line.is_empty() {
                out.push(paragraph(line, color_attrs(color, &[])));
            } else if block["has_children"].as_bool() != Some(true) {
                cx.left_out("Empty lines, left out");
            }
            // Notion indents blocks under a paragraph, which Markdown can't; they follow it
            let children = children_of(cx, block);
            if !children.is_empty() {
                cx.left_out("Blocks indented under text, now below it");
            }
            out.extend(children);
            return out;
        }
        "heading_1" | "heading_2" | "heading_3" | "heading_4" => {
            let level: u8 = kind[8..].parse().unwrap_or(1);
            let title = text(cx);
            if content["is_toggleable"].as_bool() == Some(true) {
                let level = Attr::Pair {
                    key: "level".to_string(),
                    value: level.to_string(),
                };
                let attrs = color_attrs(color, &[level]);
                return vec![toggle(title, attrs, children_of(cx, block))];
            }
            if title.is_empty() {
                return Vec::new();
            }
            return vec![node(EditKind::Heading {
                level,
                setext: false,
                content: title,
                attrs: color_attrs(color, &[]),
                anchor: None,
            })];
        }
        "bulleted_list_item" | "numbered_list_item" | "to_do" => {
            let mut children = vec![paragraph(text(cx), color_attrs(color, &[]))];
            children.extend(children_of(cx, block));
            let list = if kind == "numbered_list_item" {
                ListKind::Ordered
            } else {
                ListKind::Bullet
            };
            let number = (is_first_of_list && kind == "numbered_list_item")
                .then(|| content["list_start_index"].as_u64())
                .flatten();
            let task = (kind == "to_do").then(|| content["checked"].as_bool() == Some(true));
            return vec![node(EditKind::Item {
                list,
                number,
                task,
                children,
                attrs: None,
                anchor: None,
            })];
        }
        "toggle" => {
            let title = text(cx);
            return vec![toggle(
                title,
                color_attrs(color, &[]),
                children_of(cx, block),
            )];
        }
        "quote" => {
            let mut children = vec![paragraph(text(cx), color_attrs(color, &[]))];
            children.extend(children_of(cx, block));
            return vec![node(EditKind::Quote {
                attrs: None,
                anchor: None,
                children,
            })];
        }
        "callout" => return vec![callout(cx, block)],
        "code" => {
            if !plain(&content["caption"]).is_empty() {
                cx.left_out("Captions of code, left out");
            }
            let code = plain(&content["rich_text"]);
            let text = if code.ends_with('\n') {
                code
            } else {
                format!("{code}\n")
            };
            return vec![node(EditKind::Code {
                info: language(content["language"].as_str().unwrap_or_default()),
                attrs: None,
                text,
                closed: true,
            })];
        }
        "equation" => {
            let expression = content["expression"].as_str().unwrap_or_default().trim();
            if expression.is_empty() {
                return Vec::new();
            }
            if expression.lines().any(|l| l.trim() == "$$") {
                return vec![node(EditKind::Code {
                    info: "latex".to_string(),
                    attrs: None,
                    text: format!("{expression}\n"),
                    closed: true,
                })];
            }
            return vec![node(EditKind::Math {
                text: format!("{expression}\n"),
                closed: true,
            })];
        }
        "divider" => return vec![node(EditKind::Rule)],
        "image" => return image(cx, block),
        "pdf" | "video" | "audio" => return shown_file(cx, block),
        "file" => return attachment(cx, block),
        // A link preview is Notion's card of a link to an app it connects to, which is a bookmark here
        "bookmark" | "link_preview" => {
            let url = content["url"].as_str().unwrap_or_default();
            return web_block(block_settings::BOOKMARK, url, &plain(&content["caption"]));
        }
        "embed" => {
            let url = content["url"].as_str().unwrap_or_default();
            return web_block(block_settings::EMBED, url, &plain(&content["caption"]));
        }
        "column_list" => {
            let raw = children_of_raw(cx, block);
            let count = raw.len();
            let columns: Vec<(Option<EditAttrs>, Vec<EditBlock>)> = raw
                .iter()
                .map(|column| (column_ratio(column, count), children_of(cx, column)))
                .collect();
            // Columns left with nothing, such as of synced blocks whose original isn't shared, are no layout
            if columns.iter().all(|(_, children)| children.is_empty()) {
                cx.left_out("Columns with nothing in them, left out");
                return Vec::new();
            }
            let columns = columns
                .into_iter()
                .map(|(ratio, children)| directive("column", Vec::new(), ratio, children))
                .collect();
            return vec![directive("columns", Vec::new(), None, columns)];
        }
        // A column outside a column list: its content in place
        "column" => return children_of(cx, block),
        "synced_block" => return synced(cx, block),
        "table" => return table(cx, block),
        "child_page" => {
            let title = content["title"].as_str().unwrap_or_default();
            let page = block["id"].as_str().map(id).unwrap_or_default();
            if let Some(view) = cx.subpage_block(&page) {
                return vec![view];
            }
            let target = cx.page_link(&page);
            return match target {
                Some(target) => vec![paragraph(vec![wiki(&target)], None)],
                None if title.is_empty() => Vec::new(),
                None => {
                    cx.link_kept();
                    vec![paragraph(
                        vec![link(&notion_url(&page), vec![text_node(title)])],
                        None,
                    )]
                }
            };
        }
        "child_database" => {
            let database = block["id"].as_str().map(id).unwrap_or_default();
            return cx.database_block(&database).into_iter().collect();
        }
        "link_to_page" => {
            let page = match content["type"].as_str() {
                Some(kind @ ("page_id" | "database_id")) => content[kind].as_str().map(id),
                _ => None,
            };
            let Some(page) = page else {
                cx.left_out("Links to comments, left out");
                return Vec::new();
            };
            let line = match cx.page_link(&page) {
                Some(target) => wiki(&target),
                None => {
                    cx.link_kept();
                    link(&notion_url(&page), Vec::new())
                }
            };
            return vec![paragraph(vec![line], None)];
        }
        "tab" => {
            cx.left_out("Tabs, now a toggle for each");
            return children_of_raw(cx, block)
                .iter()
                .map(|tab| {
                    let label = rich_text(cx, &tab["paragraph"]["rich_text"]);
                    toggle(label, None, children_of(cx, tab))
                })
                .collect();
        }
        // Kioku's table of contents lists the page's headings itself, so it holds nothing; Notion's color is left
        "table_of_contents" => {
            return vec![node(EditKind::FencedBlock {
                name: "contents".to_string(),
                version: Some(Family::Contents.current()),
                attrs: None,
                anchor: None,
                text: String::new(),
                closed: true,
            })];
        }
        "breadcrumb" => cx.left_out("Breadcrumbs, left out"),
        "template" => cx.left_out("Template buttons, left out"),
        "meeting_notes" | "transcription" => cx.left_out("Meeting notes, left out"),
        "unsupported" => match content["block_type"].as_str().unwrap_or("unknown") {
            // `alias` is Notion's own name for a link to page. The API answers one as `link_to_page` when it can
            // name its target and as an unsupported `alias` without the target otherwise, such as for a page in
            // another workspace, so there is nothing to link to.
            "alias" => {
                cx.left_out("Links to pages Notion's API doesn't name, left out")
            }
            // Kioku has no button block, and Notion's API gives no button's label or actions
            "button" => cx.left_out("Buttons, left out, since Notion's API doesn't give their label and actions"),
            // Notion's API answers a Google Drive file with its kind only, no name or link to write a bookmark from
            "drive" => cx.left_out(
                "Google Drive files, left out, since Notion's API doesn't give their name and link: add them again as bookmarks",
            ),
            what => cx.left_out(&format!("Blocks Notion's API doesn't read, left out: {what}")),
        },
        other => cx.left_out(&format!("Blocks Kioku doesn't have, left out: {other}")),
    }
    Vec::new()
}

/// A synced block as `Cx::synced` places it: the original a `:::synced` container, a copy an embed of it, or its
/// content in place
fn synced(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let block_id = block["id"].as_str().map(id).unwrap_or_default();
    let original = block["synced_block"]["synced_from"]["block_id"]
        .as_str()
        .map(id);
    match cx.synced(&block_id, original.as_deref()) {
        SyncedAs::Embed { target, anchor } => {
            let link = inline(EditInlineKind::WikiLink {
                target,
                heading: Some(format!("^{anchor}")),
                embed: true,
                children: Vec::new(),
            });
            vec![paragraph(vec![link], None)]
        }
        SyncedAs::Original(anchor) => {
            let mut content = children_of(cx, block);
            if content.is_empty() {
                let from_original = original
                    .map(|original| cx.children(&original))
                    .unwrap_or_default();
                content = blocks(cx, &from_original);
            }
            vec![node(EditKind::Container {
                name: SYNCED.to_string(),
                title: None,
                attrs: None,
                anchor: Some(anchor),
                closed: true,
                children: content,
            })]
        }
        SyncedAs::Content => synced_content(cx, block),
    }
}

/// The container a synced block's original is
pub const SYNCED: &str = "synced";

/// A synced block's content in place. Notion refuses a copy's content when part of its original isn't shared, and
/// shows a copy whose original isn't shared as empty; the original's content stands in when the import has it.
fn synced_content(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let content = children_of(cx, block);
    let original = block["synced_block"]["synced_from"]["block_id"].as_str();
    let is_copy = !block["synced_block"]["synced_from"].is_null();
    if !content.is_empty() || !is_copy {
        if is_copy {
            cx.left_out(SYNCED_COPY);
        }
        return content;
    }
    let from_original = original
        .map(|original| cx.children(&id(original)))
        .unwrap_or_default();
    if from_original.is_empty() {
        cx.left_out("Synced blocks whose original isn't shared with the integration, left out");
        return Vec::new();
    }
    cx.left_out(SYNCED_COPY);
    blocks(cx, &from_original)
}

/// What a synced block's copy the import has no place for becomes, for the report
const SYNCED_COPY: &str = "Copies of synced blocks, now text of their own";

fn children_of_raw(cx: &mut dyn Cx, block: &Value) -> Vec<Value> {
    if block["has_children"].as_bool() != Some(true) {
        return Vec::new();
    }
    block["id"]
        .as_str()
        .map(|b| cx.children(&id(b)))
        .unwrap_or_default()
}

fn directive(
    name: &str,
    title: Vec<EditInline>,
    attrs: Option<EditAttrs>,
    children: Vec<EditBlock>,
) -> EditBlock {
    node(EditKind::Container {
        name: name.to_string(),
        title: (!title.is_empty()).then_some(title),
        attrs,
        closed: true,
        children,
        anchor: None,
    })
}

/// A column's `{ratio=…}`, its share of the row against the others', from Notion's `width_ratio`, the part of the row
/// it takes: the ratio times the number of columns, to two places, so even columns have none
fn column_ratio(column: &Value, count: usize) -> Option<EditAttrs> {
    let ratio = column["column"]["width_ratio"].as_f64()?;
    let share = (ratio * count as f64 * 100.0).round() / 100.0;
    // Also `NaN`, which is no share
    if share.is_nan() || share <= 0.0 || (share - 1.0).abs() < 0.01 {
        return None;
    }
    Some(EditAttrs {
        span: None,
        entries: vec![pair("ratio", &share.to_string())],
    })
}

fn toggle(title: Vec<EditInline>, attrs: Option<EditAttrs>, children: Vec<EditBlock>) -> EditBlock {
    directive("toggle", title, attrs, children)
}

fn callout(cx: &mut dyn Cx, block: &Value) -> EditBlock {
    let content = &block["callout"];
    let emoji = match content["icon"]["type"].as_str() {
        Some("emoji") => content["icon"]["emoji"].as_str(),
        Some(_) => {
            cx.left_out("Callout icons that are images, now the callout's emoji");
            None
        }
        None => None,
    };
    let kind = emoji
        .map(crate::notion::callouts::kind_of)
        .unwrap_or("note");
    let mut extra = Vec::new();
    if let Some(emoji) = emoji {
        let is_kinds_own = crate::notion::callouts::plain(emoji)
            == crate::notion::callouts::plain(crate::notion::callouts::kind_icon(kind));
        if !is_kinds_own {
            extra.push(pair("icon", emoji));
        }
    } else if content["icon"].is_null() {
        // Notion's callout after Remove, without an icon
        extra.push(pair("icon", crate::notion::callouts::NO_ICON));
    }
    // Kioku's callouts are gray without a color, Notion's `default` is none
    let color = match content["color"].as_str() {
        Some("default") | None => Some("default_background"),
        other => other,
    };
    let mut children = Vec::new();
    let line = rich_text(cx, &content["rich_text"]);
    let is_line_empty = line.is_empty();
    if !is_line_empty {
        children.push(paragraph(line, None));
    }
    children.extend(children_of(cx, block));
    // A callout without text of its own keeps its line empty above its blocks, as Notion shows it
    let title = (is_line_empty && !children.is_empty()).then(Vec::new);
    let attrs = color_attrs(color, &extra);
    let attrs = match attrs {
        // Notion's gray callout is Kioku's own
        Some(a) if a.entries == [pair("background", "gray")] => None,
        Some(mut a) => {
            a.entries.retain(|e| *e != pair("background", "gray"));
            Some(a)
        }
        None => None,
    };
    node(EditKind::Callout {
        kind: kind.to_string(),
        metadata: None,
        fold: None,
        title,
        attrs,
        children,
        anchor: None,
    })
}

fn pair(key: &str, value: &str) -> Attr {
    Attr::Pair {
        key: key.to_string(),
        value: value.to_string(),
    }
}

fn image(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let content = &block["image"];
    let caption = plain(&content["caption"]);
    let Some(url) = source_url(cx, block, "image") else {
        let has_file = content_url(content).is_some_and(|url| !url.is_empty());
        if !has_file {
            return Vec::new();
        }
        return not_imported(cx, block);
    };
    let image = EditInline::Node(Box::new(EditInlineNode {
        span: None,
        kind: EditInlineKind::Image {
            url,
            title: caption.clone(),
            children: if caption.is_empty() {
                Vec::new()
            } else {
                vec![text_node(&caption)]
            },
        },
    }));
    vec![paragraph(vec![image], None)]
}

/// A muted line in place of an image Notion holds that couldn't be downloaded, linking to its block in Notion, where
/// it still is
fn not_imported(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let (Some(page), Some(block_id)) = (cx.page(), block["id"].as_str()) else {
        return Vec::new();
    };
    let url = format!("{}#{}", notion_url(&page), id(block_id));
    let attrs = color_attrs(Some("gray"), &[]);
    let text = text_node("Image not imported");
    vec![paragraph(vec![link(&url, vec![text])], attrs)]
}

/// A file as a row, `[name](path "caption")`, Kioku's file block: the page's copy of one Notion holds, or a link to
/// one elsewhere
fn attachment(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let kind = block["type"].as_str().unwrap_or_default();
    let Some(url) = source_url(cx, block, kind) else {
        return Vec::new();
    };
    file_row(&url, &block[kind])
}

fn file_row(url: &str, content: &Value) -> Vec<EditBlock> {
    let row = inline(EditInlineKind::Link {
        url: url.to_string(),
        title: plain(&content["caption"]),
        autolink: false,
        children: vec![text_node(&attachment_name(content))],
    });
    vec![paragraph(vec![row], None)]
}

/// A PDF, a video or a recording, shown in the page as the image form names it, `![name](path "caption")`, which
/// Kioku's PDF, video and audio blocks claim by the file's extension. A video on YouTube, Vimeo, Loom or another site
/// is an embed, and a file whose extension no block claims stays a row.
fn shown_file(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let kind = block["type"].as_str().unwrap_or_default();
    let content = &block[kind];
    let caption = plain(&content["caption"]);
    let is_external = content["type"] == "external";
    let external = content["external"]["url"].as_str().unwrap_or_default();
    if kind == "video" && is_external && !has_extension(external, VIDEO_EXTENSIONS) {
        return web_block(block_settings::EMBED, external, &caption);
    }
    let Some(url) = source_url(cx, block, kind) else {
        return Vec::new();
    };
    let claimed = match kind {
        "pdf" => &["pdf"][..],
        "audio" => AUDIO_EXTENSIONS,
        _ => VIDEO_EXTENSIONS,
    };
    if !has_extension(&url, claimed) {
        return file_row(&url, content);
    }
    let name = attachment_name(content);
    let shown = inline(EditInlineKind::Image {
        url,
        title: caption,
        children: vec![text_node(&name)],
    });
    vec![paragraph(vec![shown], None)]
}

// The extensions Kioku's video and audio blocks claim in the image form, as `VIDEO_EXTENSIONS` and
// `AUDIO_EXTENSIONS` in the editor's blocks name them
const VIDEO_EXTENSIONS: &[&str] = &["mp4", "m4v", "mov", "webm", "ogv"];
const AUDIO_EXTENSIONS: &[&str] = &["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac"];

/// Whether the path of `url`, before any query, ends in one of `extensions`, in any case
fn has_extension(url: &str, extensions: &[&str]) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or_default();
    let last = path.rsplit('/').next().unwrap_or_default();
    last.rsplit_once('.')
        .is_some_and(|(_, ext)| extensions.contains(&ext.to_ascii_lowercase().as_str()))
}

/// The name Notion gives an attachment, else its URL's last part
fn attachment_name(content: &Value) -> String {
    content["name"]
        .as_str()
        .filter(|n| !n.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| file_name_of(content_url(content).unwrap_or_default()))
}

/// A bookmark's or an embed's fence, ` ```kioku-bookmark ` or ` ```kioku-embed `, holding its link and caption. The
/// import fetches no previews, so its cards show their links' hosts until a person refreshes them in Kioku.
fn web_block(name: &str, url: &str, caption: &str) -> Vec<EditBlock> {
    if url.trim().is_empty() {
        return Vec::new();
    }
    let settings = [
        (block_settings::URL_KEY, Some(url.trim())),
        (block_settings::CAPTION_KEY, Some(caption.trim())),
    ];
    // A new body of one-line strings always reads back as written
    let Ok(yaml) = block_settings::with("", name, &settings) else {
        return Vec::new();
    };
    vec![node(EditKind::FencedBlock {
        name: name.to_string(),
        version: Family::of_fence(name).map(Family::current),
        attrs: None,
        anchor: None,
        text: yaml,
        closed: true,
    })]
}

fn content_url(content: &Value) -> Option<&str> {
    content["file"]["url"]
        .as_str()
        .or(content["external"]["url"].as_str())
}

/// A media block's file: the page's copy of one Notion holds, or the link of one elsewhere
fn source_url(cx: &mut dyn Cx, block: &Value, kind: &str) -> Option<String> {
    let content = &block[kind];
    let url = content_url(content)?;
    if content["type"] != "file" {
        return Some(url.to_string());
    }
    let key = super::fetch::file_key(block["id"].as_str()?, "file");
    let name = content["name"]
        .as_str()
        .filter(|n| n.contains('.'))
        .map(str::to_string)
        .unwrap_or_else(|| file_name_of(url));
    cx.file(&key, url, &name)
}

/// The last part of a URL's path, decoded, as a file name
pub fn file_name_of(url: &str) -> String {
    let path = url.split(['?', '#']).next().unwrap_or_default();
    let last = path.rsplit('/').next().unwrap_or_default();
    let decoded = percent_encoding::percent_decode_str(last).decode_utf8_lossy();
    if decoded.is_empty() {
        "file".to_string()
    } else {
        decoded.to_string()
    }
}

fn table(cx: &mut dyn Cx, block: &Value) -> Vec<EditBlock> {
    let width = block["table"]["table_width"].as_u64().unwrap_or(0) as usize;
    let rows = children_of_raw(cx, block);
    if rows.is_empty() || width == 0 {
        return Vec::new();
    }
    if block["table"]["has_row_header"].as_bool() == Some(true) {
        cx.left_out("Tables' header columns, now like their other columns");
    }
    if block["table"]["has_column_header"].as_bool() != Some(true) {
        cx.left_out("Tables without a header row, whose first row is now one");
    }
    let rows = rows
        .iter()
        .map(|row| {
            let cells = row["table_row"]["cells"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            let cells = (0..width)
                .map(|n| EditCell {
                    span: None,
                    // A line break stays one, which the cell writes as `<br>`
                    content: rich_text(cx, cells.get(n).unwrap_or(&Value::Null)),
                })
                .collect();
            EditRow::Row { span: None, cells }
        })
        .collect();
    vec![node(EditKind::Table {
        align: vec![Align::None; width],
        rows,
    })]
}

/// Notion's code languages as fence names
fn language(language: &str) -> String {
    match language {
        "plain text" | "" => String::new(),
        "c++" => "cpp".to_string(),
        "c#" => "csharp".to_string(),
        "f#" => "fsharp".to_string(),
        "java/c/c++/c#" => "java".to_string(),
        "objective-c" => "objc".to_string(),
        "vb.net" => "vbnet".to_string(),
        "visual basic" => "vb".to_string(),
        other => other.replace(' ', "-"),
    }
}

// MARK: - Colors

/// `{color=red}` or `{background=red}` for Notion's color, with `extra` after
fn color_attrs(color: Option<&str>, extra: &[Attr]) -> Option<EditAttrs> {
    let mut entries: Vec<Attr> = color.and_then(color_attr).into_iter().collect();
    entries.extend(extra.iter().cloned());
    (!entries.is_empty()).then_some(EditAttrs {
        span: None,
        entries,
    })
}

/// Notion's `red` as `color=red` and `red_background` as `background=red`; `default` as none
fn color_attr(color: &str) -> Option<Attr> {
    if let Some(background) = color.strip_suffix("_background") {
        return Some(pair("background", background));
    }
    (color != "default").then(|| pair("color", color))
}

// MARK: - Rich text

pub fn plain(rich: &Value) -> String {
    rich.as_array()
        .into_iter()
        .flatten()
        .map(|r| {
            r["plain_text"]
                .as_str()
                .or(r["text"]["content"].as_str())
                .unwrap_or_default()
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq)]
enum Leaf {
    Text(String),
    Code(String),
    Math(String),
    /// A page link's target, and its text when that isn't the target's name
    Wiki(String, Option<String>),
    /// A date mention's first and last day, `None` for a template's mention of the day a page is made for
    Date(Option<DateValue>),
}

#[derive(Debug, Clone, Default, PartialEq)]
struct Marks {
    link: Option<String>,
    color: Option<Attr>,
    underline: bool,
    strike: bool,
    bold: bool,
    italic: bool,
}

#[derive(Debug, Clone)]
struct Run {
    leaf: Leaf,
    marks: Marks,
}

/// Rich text as inline nodes, with formatting nested so the Markdown reads back as the same text
pub fn rich_text(cx: &mut dyn Cx, rich: &Value) -> Vec<EditInline> {
    let mut runs: Vec<Run> = Vec::new();
    for item in rich.as_array().into_iter().flatten() {
        let annotations = &item["annotations"];
        let mut marks = Marks {
            link: None,
            color: annotations["color"].as_str().and_then(color_attr),
            underline: annotations["underline"].as_bool() == Some(true),
            strike: annotations["strikethrough"].as_bool() == Some(true),
            bold: annotations["bold"].as_bool() == Some(true),
            italic: annotations["italic"].as_bool() == Some(true),
        };
        let plain_text = item["plain_text"].as_str().unwrap_or_default().to_string();
        let leaf = match item["type"].as_str() {
            Some("text") => {
                let content = item["text"]["content"]
                    .as_str()
                    .unwrap_or(&plain_text)
                    .to_string();
                let url = item["text"]["link"]["url"].as_str();
                let notion = url.and_then(notion_page);
                let page = notion.as_deref().and_then(|p| cx.page_link(p));
                if let Some(target) = page {
                    if url.is_some_and(|url| url.contains('#')) {
                        cx.left_out("Links to a block, which now open its page");
                    }
                    // A link to a page is a page link, with its text as the label, brackets and all, when that
                    // isn't the page's name. Spaces at the text's edges stay outside the link, as text. The app
                    // shows the page's icon before the link, so the text loses a leading copy of that emoji.
                    let stem = target.rsplit('/').next().unwrap_or(&target);
                    let icon = notion.as_deref().and_then(|p| cx.page_icon(p));
                    let text = content.trim();
                    let (before, after) =
                        content.split_at(content.len() - content.trim_start().len());
                    let after = &after[text.len()..];
                    let text = icon
                        .as_deref()
                        .and_then(|icon| text.strip_prefix(icon))
                        .map(str::trim_start)
                        .filter(|rest| !rest.is_empty())
                        .unwrap_or(text);
                    let label = (text != stem && !text.is_empty()).then(|| text.to_string());
                    let marks = Marks {
                        link: None,
                        ..marks
                    };
                    let edge = |space: &str| Run {
                        leaf: Leaf::Text(space.to_string()),
                        marks: marks.clone(),
                    };
                    if !before.is_empty() {
                        runs.push(edge(before));
                    }
                    let after = (!after.is_empty()).then(|| edge(after));
                    runs.push(Run {
                        leaf: Leaf::Wiki(target, label),
                        marks,
                    });
                    runs.extend(after);
                    continue;
                }
                if notion.is_some() {
                    cx.link_kept();
                }
                marks.link = url.map(|url| match url.strip_prefix('/') {
                    Some(path) => notion_url(path),
                    None => url.to_string(),
                });
                if annotations["code"].as_bool() == Some(true) {
                    Leaf::Code(content)
                } else {
                    Leaf::Text(content)
                }
            }
            Some("equation") => {
                let expression = item["equation"]["expression"].as_str().unwrap_or_default();
                let expression = expression.trim();
                if expression.is_empty() || expression.contains('$') {
                    Leaf::Code(expression.to_string())
                } else {
                    Leaf::Math(expression.to_string())
                }
            }
            Some("mention") => mention(cx, item, &plain_text, &mut marks),
            _ => Leaf::Text(plain_text),
        };
        runs.push(Run { leaf, marks });
    }
    let runs = merge(runs);
    let mut out = nest(&runs, 0);
    // A break at the very end has nothing to break before
    while out.last().is_some_and(is_break) {
        out.pop();
    }
    out
}

fn is_break(node: &EditInline) -> bool {
    matches!(node, EditInline::Node(n) if matches!(n.kind, EditInlineKind::LineBreak))
}

fn mention(cx: &mut dyn Cx, item: &Value, plain_text: &str, marks: &mut Marks) -> Leaf {
    let mention = &item["mention"];
    match mention["type"].as_str() {
        Some("page") => {
            let page = mention["page"]["id"].as_str().map(id).unwrap_or_default();
            if let Some(target) = cx.page_link(&page) {
                return Leaf::Wiki(target, None);
            }
            return kept_mention(cx, &page, plain_text.to_string(), marks);
        }
        Some("database") => {
            let database = mention["database"]["id"]
                .as_str()
                .map(id)
                .unwrap_or_default();
            if let Some(target) = cx.page_link(&database) {
                return Leaf::Wiki(target, None);
            }
            let title = cx
                .database_title(&database)
                .unwrap_or_else(|| plain_text.to_string());
            return kept_mention(cx, &database, title, marks);
        }
        Some("date") => {
            let start = mention["date"]["start"].as_str().and_then(|s| cx.date(s));
            let end = mention["date"]["end"].as_str().and_then(|s| cx.date(s));
            if let Some(start) = start {
                return Leaf::Date(Some(date_range(start, end)));
            }
        }
        Some("template_mention") => {
            let date = mention["template_mention"]["template_mention_date"].as_str();
            if cx.is_template() && matches!(date, Some("today") | Some("now")) {
                return Leaf::Date(None);
            }
        }
        Some("link_preview") | Some("link_mention") => {
            if let Some(url) = item["href"].as_str() {
                marks.link = Some(url.to_string());
            }
        }
        Some("user") => {
            let name = mention["user"]["name"].as_str();
            if let Some(name) = name {
                return Leaf::Text(format!("@{name}"));
            }
        }
        _ => {}
    }
    Leaf::Text(plain_text.to_string())
}

/// A mention of a page or database the import doesn't have: its title, linked to Notion
fn kept_mention(cx: &mut dyn Cx, page: &str, title: String, marks: &mut Marks) -> Leaf {
    cx.link_kept();
    marks.link = Some(notion_url(page));
    Leaf::Text(title)
}

/// Notion's address of a page, database or other path of its site
fn notion_url(path: &str) -> String {
    format!("https://www.notion.so/{path}")
}

/// The id of a Notion page a link points to, such as `/1a2b…` or `https://www.notion.so/Plans-1a2b…`
fn notion_page(url: &str) -> Option<String> {
    let is_notion = url.starts_with('/')
        || url.contains("notion.so/")
        || url.contains("notion.site/")
        || url.contains("notion.com/");
    if !is_notion {
        return None;
    }
    // A link to a block in a page names the page before `#`
    let page = url.split('#').next().unwrap_or(url);
    let page = page.split('?').next().unwrap_or(page);
    crate::notion::ids::find_id(page)
}

/// Neighboring text with the same formatting as one run
fn merge(runs: Vec<Run>) -> Vec<Run> {
    let mut out: Vec<Run> = Vec::with_capacity(runs.len());
    for run in runs {
        if let (Some(last), Leaf::Text(text)) = (out.last_mut(), &run.leaf) {
            if let Leaf::Text(previous) = &mut last.leaf {
                if last.marks == run.marks {
                    previous.push_str(text);
                    continue;
                }
            }
        }
        out.push(run);
    }
    out
}

/// Marks from the outside in: links, colors, underlines, strikes, bold, italic
const MARKS: usize = 6;

fn mark_of(marks: &Marks, level: usize) -> Option<String> {
    match level {
        0 => marks.link.clone(),
        1 => marks.color.as_ref().map(|a| format!("{a:?}")),
        2 => marks.underline.then(String::new),
        3 => marks.strike.then(String::new),
        4 => marks.bold.then(String::new),
        5 => marks.italic.then(String::new),
        _ => None,
    }
}

/// Runs as inline nodes, each mark wrapping the longest stretch of neighbors that have it
fn nest(runs: &[Run], level: usize) -> Vec<EditInline> {
    if level >= MARKS {
        let mut out = Vec::new();
        for run in runs {
            leaf(&run.leaf, &mut out);
        }
        return out;
    }
    let mut out = Vec::new();
    let mut start = 0;
    while start < runs.len() {
        let mark = mark_of(&runs[start].marks, level);
        let mut end = start + 1;
        while end < runs.len() && mark_of(&runs[end].marks, level) == mark {
            end += 1;
        }
        let mut inner = nest(&runs[start..end], level + 1);
        match mark {
            None => out.extend(inner),
            // A mark's line breaks and spaces at its edges go outside it, since Markdown's emphasis can't start or
            // end with one, and the writer drops those before a link's or colored text's bracket. One around spaces
            // alone goes.
            Some(_) => {
                let before = take_edges(&mut inner, true);
                let after = take_edges(&mut inner, false);
                out.extend(before);
                if !inner.is_empty() {
                    out.push(wrap(&runs[start].marks, level, inner));
                }
                out.extend(after);
            }
        }
        start = end;
    }
    out
}

/// The line breaks and spaces at the start or end of `nodes`, taken off them in their order
fn take_edges(nodes: &mut Vec<EditInline>, at_start: bool) -> Vec<EditInline> {
    let mut taken = Vec::new();
    while let Some(index) = if at_start {
        (!nodes.is_empty()).then_some(0)
    } else {
        nodes.len().checked_sub(1)
    } {
        if is_break(&nodes[index]) {
            taken.push(nodes.remove(index));
            continue;
        }
        let EditInline::Node(node) = &mut nodes[index] else {
            break;
        };
        let EditInlineKind::Text { text } = &mut node.kind else {
            break;
        };
        let kept = if at_start {
            text.trim_start()
        } else {
            text.trim_end()
        };
        if kept.len() == text.len() {
            break;
        }
        let edge = if at_start {
            text[..text.len() - kept.len()].to_string()
        } else {
            text[kept.len()..].to_string()
        };
        *text = kept.to_string();
        if text.is_empty() {
            nodes.remove(index);
        }
        taken.push(text_node(&edge));
    }
    if !at_start {
        taken.reverse();
    }
    taken
}

fn wrap(marks: &Marks, level: usize, children: Vec<EditInline>) -> EditInline {
    let kind = match level {
        0 => EditInlineKind::Link {
            url: marks.link.clone().unwrap_or_default(),
            title: String::new(),
            autolink: false,
            children,
        },
        1 => EditInlineKind::Span {
            attrs: EditAttrs {
                span: None,
                entries: marks.color.clone().into_iter().collect(),
            },
            children,
        },
        2 => EditInlineKind::Underline { children },
        3 => EditInlineKind::Strike { children },
        4 => EditInlineKind::Strong { children },
        _ => EditInlineKind::Emph { children },
    };
    inline(kind)
}

fn inline(kind: EditInlineKind) -> EditInline {
    EditInline::Node(Box::new(EditInlineNode { span: None, kind }))
}

pub fn text_node(text: &str) -> EditInline {
    inline(EditInlineKind::Text {
        text: text.to_string(),
    })
}

pub fn wiki(target: &str) -> EditInline {
    inline(EditInlineKind::WikiLink {
        target: target.to_string(),
        heading: None,
        embed: false,
        children: Vec::new(),
    })
}

fn link(url: &str, children: Vec<EditInline>) -> EditInline {
    let autolink = children.is_empty();
    let children = if autolink {
        vec![text_node(url)]
    } else {
        children
    };
    inline(EditInlineKind::Link {
        url: url.to_string(),
        title: String::new(),
        autolink,
        children,
    })
}

/// A leaf's nodes: text split at its line breaks, and a date mention only where it reads as one
fn leaf(leaf: &Leaf, out: &mut Vec<EditInline>) {
    match leaf {
        Leaf::Text(text) => {
            for (n, line) in text.split('\n').enumerate() {
                if n > 0 {
                    out.push(inline(EditInlineKind::LineBreak));
                }
                if !line.is_empty() {
                    out.push(text_node(line));
                }
            }
        }
        Leaf::Code(code) => out.push(inline(EditInlineKind::Code {
            text: code.replace('\n', " "),
        })),
        Leaf::Math(math) => out.push(inline(EditInlineKind::Math {
            text: math.replace('\n', " "),
            display: false,
        })),
        Leaf::Wiki(target, None) => out.push(wiki(target)),
        // The label is text: the writer escapes its brackets and `|` as the body spec says
        Leaf::Wiki(target, Some(label)) => out.push(inline(EditInlineKind::WikiLink {
            target: target.clone(),
            heading: None,
            embed: false,
            children: vec![text_node(label)],
        })),
        Leaf::Date(date) => {
            let after_word = match out.last() {
                Some(EditInline::Node(node)) => match &node.kind {
                    EditInlineKind::Text { text } => text
                        .chars()
                        .next_back()
                        .is_some_and(|c| c.is_alphanumeric() || "@./-".contains(c)),
                    _ => false,
                },
                _ => false,
            };
            if after_word {
                out.push(text_node(" "));
            }
            let (start, end) = match date.as_ref().map(mention_ends) {
                Some((start, end)) => (Some(start), end),
                None => (None, None),
            };
            out.push(inline(EditInlineKind::Date { start, end }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fence_text(blocks: Vec<EditBlock>) -> String {
        let [EditBlock::Node(node)] = blocks.as_slice() else {
            panic!("one block");
        };
        let EditKind::FencedBlock { name, text, .. } = &node.kind else {
            panic!("a fence");
        };
        format!("{name}\n{text}")
    }

    #[test]
    fn writes_a_bookmark_and_an_embed_with_safe_yaml() {
        assert_eq!(
            fence_text(web_block("bookmark", " https://example.com/a?b=1#c ", "")),
            "bookmark\nurl: https://example.com/a?b=1#c\n"
        );
        assert_eq!(
            fence_text(web_block(
                "embed",
                "https://example.com/w",
                "Weather: today #1"
            )),
            "embed\nurl: https://example.com/w\ncaption: \"Weather: today #1\"\n"
        );
        // A caption of two lines stays one line of YAML
        assert_eq!(
            fence_text(web_block(
                "bookmark",
                "https://example.com",
                "Tides\nand moons"
            )),
            "bookmark\nurl: https://example.com\ncaption: \"Tides\\nand moons\"\n"
        );
        assert!(web_block("bookmark", " ", "x").is_empty());
    }

    #[test]
    fn claims_files_by_their_extension_before_the_query() {
        assert!(has_extension("Trip/Talk.M4A", AUDIO_EXTENSIONS));
        assert!(has_extension(
            "https://example.com/a.mp4?sig=x.pdf",
            VIDEO_EXTENSIONS
        ));
        assert!(!has_extension(
            "https://vimeo.com/22439234",
            VIDEO_EXTENSIONS
        ));
        assert!(!has_extension("Trip/report", &["pdf"]));
    }
}
