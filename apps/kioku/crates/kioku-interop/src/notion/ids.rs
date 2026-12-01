//! Notion's ids in its export's names and in links. Notion ends every page and database file with its 32-hex id
//! (`Pillars 1a2b….md`) and names the folder of its children without it.

fn is_hex(text: &str) -> bool {
    return text
        .bytes()
        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
}

/// Splits `Name 1a2b…` into the name and the 32-hex id
pub fn split_id(stem: &str) -> (&str, Option<&str>) {
    if let Some((name, id)) = stem.rsplit_once(' ') {
        if id.len() == 32 && is_hex(id) {
            return (name, Some(id));
        }
    }
    // A page whose title is empty is named by its id alone
    if stem.len() == 32 && is_hex(stem) {
        return ("", Some(stem));
    }
    return (stem, None);
}

/// Splits `Untitled 113e-3ce8` into the name and the short id Notion gives CSV files of linked views:
/// the first and last four characters of the database's id
pub fn split_short_id(stem: &str) -> (&str, Option<&str>) {
    if let Some((name, id)) = stem.rsplit_once(' ') {
        let bytes = id.as_bytes();
        if id.len() == 9 && bytes[4] == b'-' && is_hex(&id[..4]) && is_hex(&id[5..]) {
            return (name, Some(id));
        }
    }
    return (stem, None);
}

/// The last 32-hex id in a path or URL, such as `…/Health%201a2b….md` or `notion.so/Health-1a2b…?pvs=21`
pub fn find_id(text: &str) -> Option<String> {
    // `%20` before an id would read as part of it
    let decoded = percent_encoding::percent_decode_str(text).decode_utf8_lossy();
    let text = decoded.as_ref();
    let bytes = text.as_bytes();
    let mut end = bytes.len();
    while end >= 32 {
        let start = end - 32;
        if text.is_char_boundary(start) && text.is_char_boundary(end) {
            let window = &text[start..end];
            let bounded_before = start == 0 || !bytes[start - 1].is_ascii_hexdigit();
            let bounded_after = end == bytes.len() || !bytes[end].is_ascii_hexdigit();
            if bounded_before && bounded_after && is_hex(window) {
                return Some(window.to_string());
            }
        }
        end -= 1;
    }
    // Dashed ids, as in `notion.so/1a2b3c4d-1a2b-…`
    let compact: String = text.chars().filter(|c| *c != '-').collect();
    if compact.len() != text.len() {
        let dashed = text
            .split(|c: char| !c.is_ascii_hexdigit() && c != '-')
            .rfind(|part| part.len() == 36 && part.matches('-').count() == 4)?;
        let id: String = dashed.chars().filter(|c| *c != '-').collect();
        return is_hex(&id).then_some(id);
    }
    return None;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_ids_from_names() {
        let id = "1a2b3c4d5e6f708192a3b4c5d6e7f809";
        assert_eq!(
            split_id(&format!("Pillars (DB) {id}")),
            ("Pillars (DB)", Some(id))
        );
        assert_eq!(split_id("Notes"), ("Notes", None));
        assert_eq!(split_id(id), ("", Some(id)));
        assert_eq!(
            split_short_id("Untitled 113e-3ce8"),
            ("Untitled", Some("113e-3ce8"))
        );
        assert_eq!(
            find_id(&format!("../Pillars%20(DB)/Health%20{id}.md")).as_deref(),
            Some(id)
        );
        assert_eq!(
            find_id(&format!("https://www.notion.so/Daily-{id}?pvs=21")).as_deref(),
            Some(id)
        );
        assert_eq!(
            find_id("https://www.notion.so/1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809").as_deref(),
            Some(id)
        );
        assert_eq!(find_id("https://example.com/page"), None);
    }
}
