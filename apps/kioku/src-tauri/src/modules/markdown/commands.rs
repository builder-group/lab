//! `parse_page` and `serialize_page`, for the editor kernel in `src/modules/editor`. Neither touches a file: the page
//! view reads and saves through `files`, and these only turn text into the tree and back.

use crate::common::KiokuError;
use kioku_markdown::{EditDocument, Output, SaveError};
use std::collections::BTreeMap;

/// The text as `kioku_markdown::Document`, as JSON: frontmatter, then blocks and inline nodes with their byte spans
#[tauri::command(async)]
#[specta::specta]
pub fn parse_page(text: String) -> Result<String, KiokuError> {
    return answered(|| {
        return serde_json::to_string(&kioku_markdown::parse(&text))
            .map_err(|e| KiokuError::from(e.to_string()));
    });
}

/// Writes the editor's `EditDocument` over `original`, the text it was read from, and returns the crate's `Output`:
/// the new text, every block's new span and the changed ranges. The write guard runs before it returns, so a
/// serializer bug that would change a block the person didn't touch is refused before anything reaches the file.
#[tauri::command(async)]
#[specta::specta]
pub fn serialize_page(edit: String, original: String) -> Result<String, KiokuError> {
    return answered(|| {
        let output = serialize(&edit, &original)?;
        return serde_json::to_string(&output).map_err(|e| KiokuError::from(e.to_string()));
    });
}

/// The page's text with `blocks`, Markdown as the editor's moved blocks write it, after its body's last block and a
/// blank line, its frontmatter as written. Move to writes it into the page as typing.
#[tauri::command(async)]
#[specta::specta]
pub fn with_blocks_appended(text: String, blocks: String) -> Result<String, KiokuError> {
    let body_at =
        kioku_format::frontmatter::split(&text).map_or(0, |split| text.len() - split.body.len());
    let body = text[body_at..].trim_end();
    let gap = if body.is_empty() { "" } else { "\n\n" };
    return Ok(format!(
        "{}{body}{gap}{}\n",
        &text[..body_at],
        blocks.trim()
    ));
}

/// The settings of a fenced block such as a bookmark, `body` its YAML, as their text; see `kioku_format::block_settings`
#[tauri::command(async)]
#[specta::specta]
pub fn block_settings(body: String) -> Result<BTreeMap<String, String>, KiokuError> {
    return Ok(kioku_format::block_settings::read(&body));
}

/// `body`, the YAML of the fenced block `name`, such as `bookmark`, with `change` made line by line: a key with
/// text set, one with `null` or `""` removed. The page's editor writes it into the block, as typing.
#[tauri::command(async)]
#[specta::specta]
pub fn with_block_settings(
    name: String,
    body: String,
    change: BTreeMap<String, Option<String>>,
) -> Result<String, KiokuError> {
    let change: Vec<(&str, Option<&str>)> = change
        .iter()
        .map(|(key, value)| (key.as_str(), value.as_deref()))
        .collect();
    return kioku_format::block_settings::with(&body, &name, &change)
        .map_err(|e| KiokuError::invalid(format!("The block's settings can't change: {e}")));
}

/// A panic in the crate answered as an `Invalid` error, so a bug in it refuses the call instead of leaving the
/// window's save waiting for an answer
fn answered(run: impl FnOnce() -> Result<String, KiokuError>) -> Result<String, KiokuError> {
    return std::panic::catch_unwind(std::panic::AssertUnwindSafe(run)).unwrap_or_else(|_| {
        return Err(KiokuError::invalid(
            "Kioku's Markdown engine failed on this page, so nothing was written",
        ));
    });
}

/// Every refusal is `Invalid`: the tree doesn't read, can't be written, or the guard refuses what it would write
fn serialize(edit: &str, original: &str) -> Result<Output, KiokuError> {
    let edit: EditDocument = serde_json::from_str(edit)
        .map_err(|e| KiokuError::invalid(format!("The editor's tree doesn't read: {e}")))?;
    return kioku_markdown::serialize(&edit, original).map_err(|e| match e {
        SaveError::Refused(e) => KiokuError::invalid(format!(
            "The save was refused, since it would change text you didn't edit: {e}"
        )),
        e => KiokuError::invalid(e.to_string()),
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edit_writes_only_its_block() {
        let edit = serde_json::json!({ "blocks": [
            { "span": [0, 3] },
            { "type": "paragraph", "span": [5, 8], "content": [{ "type": "text", "text": "Two!" }] }
        ] });
        let output = save(edit, "One\n\nTwo\n");
        assert_eq!(output["text"], "One\n\nTwo!\n");
    }

    #[test]
    fn moved_blocks_go_after_a_blank_line_keeping_the_frontmatter_as_written() {
        let front = "---\nStatus:  Draft\n---\n";
        let appended = |text: &str| with_blocks_appended(text.into(), "- Milk\n".into()).unwrap();
        assert_eq!(
            appended(&format!("{front}Body\n\n")),
            format!("{front}Body\n\n- Milk\n")
        );
        assert_eq!(appended(front), format!("{front}- Milk\n"));
        assert_eq!(appended(""), "- Milk\n");
    }

    #[test]
    fn unknown_span_is_refused() {
        let edit = serde_json::json!({ "blocks": [{ "span": [1, 2] }] });
        let error = serialize_page(edit.to_string(), "One\n".into()).unwrap_err();
        assert_eq!(error.kind, crate::common::ErrorKind::Invalid);
    }

    /// The trees' TypeScript types, as serde writes and reads them, in the editor's `markdown/ast.gen.ts`. Written
    /// beside and compared first, as `export_bindings` does, so the file is touched only when it changes.
    #[test]
    fn export_bindings_of_the_engine() {
        use specta_typescript::Typescript;
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/modules/editor/markdown/ast.gen.ts");
        let types = specta::Types::default()
            .register::<kioku_markdown::Document>()
            .register::<kioku_markdown::EditDocument>()
            .register::<kioku_markdown::Output>();
        let after = Typescript::default()
            .header("// The trees of `kioku-markdown`, generated by `cargo test export_bindings` from its specta types")
            .export(&types, specta_serde::PhasesFormat)
            .expect("Exports the engine's types");
        let before = std::fs::read_to_string(&path).unwrap_or_default();
        if before != after {
            std::fs::write(&path, &after).unwrap();
        }
        assert!(
            before == after,
            "src/modules/editor/markdown/ast.gen.ts was stale and is now written again; commit it"
        );
    }

    fn save(edit: serde_json::Value, original: &str) -> serde_json::Value {
        let output = serialize_page(edit.to_string(), original.into()).unwrap();
        return serde_json::from_str(&output).unwrap();
    }
}
