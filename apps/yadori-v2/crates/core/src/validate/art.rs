//! Checks on a part's drawing. The core has no XML parser: these are text checks on a file a pack author controls.

/// The numbers of the root element's `viewBox`
pub(crate) fn view_box(svg: &str) -> Option<[f64; 4]> {
    let start = svg.find("<svg")?;
    let end = start + svg[start..].find('>')?;
    let tag = &svg[start..end];
    let attribute = tag.find("viewBox=")?;
    let rest = &tag[attribute + "viewBox=".len()..];
    let quote = rest.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let value = &rest[1..1 + rest[1..].find(quote)?];
    let numbers: Vec<f64> = value
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|part| !part.is_empty())
        .map(str::parse)
        .collect::<Result<_, _>>()
        .ok()?;
    return <[f64; 4]>::try_from(numbers).ok();
}

/// Drawings go into the page, so they must not run anything or load anything from outside. Returns what's wrong.
pub(crate) fn unsafe_content(svg: &str) -> Option<String> {
    let lower = svg.to_ascii_lowercase();
    for banned in ["<script", "<foreignobject", "<iframe", "<!entity", "javascript:"] {
        if lower.contains(banned) {
            return Some(format!("contains `{banned}`"));
        }
    }
    for (index, _) in lower.match_indices("href=") {
        let value = lower[index + "href=".len()..].trim_start_matches(['"', '\'']);
        if !value.starts_with('#') {
            return Some("has a link that doesn't stay inside the drawing".to_string());
        }
    }
    for (index, _) in lower.match_indices("url(") {
        let value = lower[index + "url(".len()..].trim_start_matches(['"', '\'', ' ']);
        if !value.starts_with('#') {
            return Some("has a url() that doesn't stay inside the drawing".to_string());
        }
    }
    let bytes = lower.as_bytes();
    for (index, _) in lower.match_indices("on") {
        let follows_space = index > 0 && bytes[index - 1].is_ascii_whitespace();
        let rest = &lower[index + 2..];
        let name_length = rest.bytes().take_while(u8::is_ascii_lowercase).count();
        if follows_space && name_length > 0 && rest[name_length..].trim_start().starts_with('=') {
            return Some("has an event handler attribute".to_string());
        }
    }
    return None;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_view_box_of_root_element() {
        assert_eq!(view_box(r#"<svg xmlns="x" viewBox="0 0 120 80.5"><g viewBox="1 1 1 1"/></svg>"#), Some([0.0, 0.0, 120.0, 80.5]));
        assert_eq!(view_box("<svg></svg>"), None);
    }

    #[test]
    fn rejects_active_content() {
        assert!(unsafe_content("<svg><script>alert(1)</script></svg>").is_some());
        assert!(unsafe_content(r#"<svg onload="x()"></svg>"#).is_some());
        assert!(unsafe_content(r#"<svg><image href="https://example.com/a.png"/></svg>"#).is_some());
        assert!(unsafe_content(r#"<svg><rect fill="url(http://x/y)"/></svg>"#).is_some());
    }

    #[test]
    fn accepts_a_plain_drawing_with_local_references() {
        let svg = r##"<svg viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use href="#g"/><text>on = off</text></svg>"##;
        assert_eq!(unsafe_content(svg), None);
    }
}
