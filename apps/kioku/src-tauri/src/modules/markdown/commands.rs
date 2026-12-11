//! `parse_page` and `serialize_page`, for the editor kernel in `src/modules/editor`, and the same for a text property's
//! value. None touches a file: the page view reads and saves through `files`, and these only turn text into the tree
//! and back.

use crate::common::KiokuError;
use kioku_format::property_text;
use kioku_markdown::{EditDocument, EditInline, Output, SaveError};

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
/// serializer bug that would change a block the person didn't touch is refused before anything reaches the file. What
/// would be refused is written `plainly` when asked to, as plain text where it can't be as its block is, see
/// `kioku_markdown::serialize_plainly`.
#[tauri::command(async)]
#[specta::specta]
pub fn serialize_page(edit: String, original: String, plainly: bool) -> Result<String, KiokuError> {
    return answered(|| {
        let output = serialize(&edit, &original, plainly)?;
        return serde_json::to_string(&output).map_err(|e| KiokuError::from(e.to_string()));
    });
}

/// The text, date mentions and page links in each of `values`, a text property's values, as JSON of
/// `kioku_markdown::Inline`s, see `kioku_format::property_text::parts`
#[tauri::command(async)]
#[specta::specta]
pub fn read_property_texts(values: Vec<String>) -> Result<Vec<String>, KiokuError> {
    return values
        .iter()
        .map(|value| {
            return answered(|| {
                return serde_json::to_string(&property_text::parts(value))
                    .map_err(|e| KiokuError::from(e.to_string()));
            });
        })
        .collect();
}

/// The value of a text property that holds `content`, the editor's inline nodes as JSON of
/// `kioku_markdown::EditInline`s
#[tauri::command(async)]
#[specta::specta]
pub fn write_property_text(content: String) -> Result<String, KiokuError> {
    return answered(|| {
        let content: Vec<EditInline> = serde_json::from_str(&content)
            .map_err(|e| KiokuError::invalid(format!("The text doesn't read: {e}")))?;
        return property_text::write(&content).map_err(|_| {
            KiokuError::invalid(
                "A text property holds text, date mentions and page links only".to_string(),
            )
        });
    });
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
fn serialize(edit: &str, original: &str, plainly: bool) -> Result<Output, KiokuError> {
    let edit: EditDocument = serde_json::from_str(edit)
        .map_err(|e| KiokuError::invalid(format!("The editor's tree doesn't read: {e}")))?;
    let serialize = match plainly {
        true => kioku_markdown::serialize_plainly,
        false => kioku_markdown::serialize,
    };
    return serialize(&edit, original).map_err(|e| match e {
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
    fn a_property_text_reads_and_writes_as_the_editor_has_it() {
        let read = read_property_texts(vec!["On @2026-12-03".into(), "a@b.c".into()]).unwrap();
        assert!(read[0].contains(r#""type":"date""#), "{}", read[0]);
        assert!(!read[1].contains("date"), "{}", read[1]);
        let typed = r#"[{"type": "text", "text": "@2026-12-03 "}, {"type": "date", "start": "2026-12-03"}]"#;
        assert_eq!(
            write_property_text(typed.into()).unwrap(),
            r"\@2026-12-03 @2026-12-03"
        );
    }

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
    fn unknown_span_is_refused() {
        let edit = serde_json::json!({ "blocks": [{ "span": [1, 2] }] });
        let error = serialize_page(edit.to_string(), "One\n".into(), false).unwrap_err();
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
        let output = serialize_page(edit.to_string(), original.into(), false).unwrap();
        return serde_json::from_str(&output).unwrap();
    }
}
