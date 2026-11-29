//! `parse_page` and `serialize_page`, for the editor kernel in `src/modules/editor`. Neither touches a file: the page
//! view reads and saves through `files`, and these only turn text into the tree and back.

use crate::common::KiokuError;
use kioku_markdown::{EditDocument, Output};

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
    let output = kioku_markdown::serialize(&edit, original)
        .map_err(|e| KiokuError::invalid(e.to_string()))?;
    kioku_markdown::check(original, &output.text, &output.changes).map_err(|e| {
        KiokuError::invalid(format!(
            "The save was refused, since it would change text you didn't edit: {e}"
        ))
    })?;
    return Ok(output);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn untouched_page_comes_back_byte_for_byte() {
        let original = "# Plans\n\n- Tent\n  - Pegs\n- Stove\n";
        let document: serde_json::Value =
            serde_json::from_str(&parse_page(original.into()).unwrap()).unwrap();
        let blocks: Vec<serde_json::Value> = document["blocks"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| serde_json::json!({ "span": b["span"] }))
            .collect();
        let output = save(serde_json::json!({ "blocks": blocks }), original);
        assert_eq!(output["text"], original);
        assert_eq!(output["changes"], serde_json::json!([]));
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
        let error = serialize_page(edit.to_string(), "One\n".into()).unwrap_err();
        assert_eq!(error.kind, crate::common::ErrorKind::Invalid);
    }

    fn save(edit: serde_json::Value, original: &str) -> serde_json::Value {
        let output = serialize_page(edit.to_string(), original.into()).unwrap();
        return serde_json::from_str(&output).unwrap();
    }
}
