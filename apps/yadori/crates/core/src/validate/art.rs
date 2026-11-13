//! Checks on a part's drawing, which can come from anyone's shared file.

use roxmltree::{Document, Node, NodeType};
use std::collections::HashSet;
use std::sync::LazyLock;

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

/// What a drawing may hold, also read by the canvas, so a drawing is judged the same when it's loaded and when it's drawn
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Vocabulary {
    elements: HashSet<String>,
    attributes: HashSet<String>,
    text_elements: HashSet<String>,
}

static VOCABULARY: LazyLock<Vocabulary> = LazyLock::new(|| serde_json::from_str(include_str!("drawing-vocabulary.json")).expect("the drawing vocabulary is valid JSON"));

const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";
const XLINK_NAMESPACE: &str = "http://www.w3.org/1999/xlink";

/// Drawings go into the page, and a shared file can hold anything, so only what's on the list passes: no script, nothing from
/// outside, and no processing instructions, comments or doctype, as those read differently to an HTML parser. Returns what's wrong.
pub fn unsafe_content(svg: &str) -> Option<String> {
    let document = match Document::parse(svg) {
        Ok(document) => document,
        Err(error) => return Some(format!("isn't well-formed XML: {error}")),
    };
    for node in document.root().descendants() {
        let problem = match node.node_type() {
            NodeType::Root => None,
            NodeType::Element => element_problem(node),
            NodeType::PI => Some("holds a processing instruction".to_string()),
            NodeType::Comment => Some("holds a comment".to_string()),
            NodeType::Text => text_problem(node),
        };
        if problem.is_some() {
            return problem;
        }
    }
    return None;
}

fn text_problem(node: Node) -> Option<String> {
    let is_blank = node.text().is_none_or(|text| text.trim().is_empty());
    let is_inside_text = node.parent().is_some_and(|parent| VOCABULARY.text_elements.contains(parent.tag_name().name()));
    return (!is_blank && !is_inside_text).then(|| "holds text outside a text element".to_string());
}

fn element_problem(node: Node) -> Option<String> {
    let name = node.tag_name();
    let is_svg = name.namespace().is_none_or(|namespace| namespace == SVG_NAMESPACE);
    if !is_svg || !VOCABULARY.elements.contains(name.name()) {
        return Some(format!("contains `<{}>`, which a drawing can't hold", name.name().to_ascii_lowercase()));
    }
    for attribute in node.attributes() {
        let is_named_plainly = attribute.namespace().is_none() || (attribute.namespace() == Some(XLINK_NAMESPACE) && attribute.name() == "href");
        if !is_named_plainly || !VOCABULARY.attributes.contains(attribute.name()) {
            let what = if attribute.name().to_ascii_lowercase().starts_with("on") { "an event handler attribute" } else { "an attribute a drawing can't hold" };
            return Some(format!("has {what}: `{}`", attribute.name()));
        }
        if let Some(problem) = value_problem(attribute.name(), attribute.value()) {
            return Some(problem);
        }
    }
    return None;
}

/// A value only reaches inside its own drawing. A backslash is a CSS escape, which could spell any of this another way.
fn value_problem(name: &str, value: &str) -> Option<String> {
    let lower = value.to_ascii_lowercase();
    if lower.contains("javascript:") || lower.contains('\\') {
        return Some(format!("has a value in `{name}` a drawing can't hold"));
    }
    if name == "href" && !value.starts_with('#') {
        return Some("has a link that doesn't stay inside the drawing".to_string());
    }
    for (index, _) in lower.match_indices("url(") {
        if !lower[index + "url(".len()..].trim_start_matches(['"', '\'', ' ']).starts_with('#') {
            return Some("has a url() that doesn't stay inside the drawing".to_string());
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
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/><use xlink:href="#g"/><text>on = off</text></svg>"##;
        assert_eq!(unsafe_content(svg), None);
    }

    /// Each of these reads as harmless to an XML parser or a text check, and as something else to the HTML parser
    #[test]
    fn rejects_what_reads_differently_as_html() {
        for svg in [
            r#"<svg viewBox="0 0 1 1"><?x ><svg/onload=mark()>?></svg>"#,
            r#"<?x ><svg/onload=mark()>?><svg viewBox="0 0 1 1"/>"#,
            r#"<svg viewBox="0 0 1 1"><!--><svg/onload=mark()>--></svg>"#,
            r#"<svg viewBox="0 0 1 1"><![CDATA[><svg/onload=mark()>]]></svg>"#,
            r#"<!DOCTYPE svg><svg viewBox="0 0 1 1"/>"#,
            r#"<svg viewBox="0 0 1 1"><style>*{display:none}</style></svg>"#,
            r#"<svg viewBox="0 0 1 1"><a href ="x"><rect/></a></svg>"#,
            r#"<svg viewBox="0 0 1 1"><set attributeName="x" to="1"/></svg>"#,
            r#"<svg viewBox="0 0 1 1"><rect style="fill:red"/></svg>"#,
            r#"<svg viewBox="0 0 1 1"><rect ONLOAD="mark()"/></svg>"#,
            r#"<svg viewBox="0 0 1 1"><use href ="https://example.com/a.svg#b"/></svg>"#,
            r#"<svg viewBox="0 0 1 1"><use href="&#x68;ttp://example.com/a.svg#b"/></svg>"#,
            r#"<svg viewBox="0 0 1 1"><rect fill="u\72l(http://example.com)"/></svg>"#,
            r#"<svg xmlns:x="urn:x" viewBox="0 0 1 1"><rect x:thing="1"/></svg>"#,
            r#"<svg xmlns="http://www.w3.org/1999/xhtml"><rect/></svg>"#,
            "<svg viewBox=\"0 0 1 1\">loose text</svg>",
            "<svg><rect></svg>",
        ] {
            assert!(unsafe_content(svg).is_some(), "{svg} passed");
        }
    }

    #[test]
    fn every_drawing_in_the_bundled_packs_passes() {
        let packs = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packs");
        let mut checked = 0;
        for pack in std::fs::read_dir(packs).unwrap().flatten() {
            let Ok(drawings) = std::fs::read_dir(pack.path().join("art")) else {
                continue;
            };
            for drawing in drawings.flatten() {
                let svg = std::fs::read_to_string(drawing.path()).unwrap();
                assert_eq!(unsafe_content(&svg), None, "{}", drawing.path().display());
                checked += 1;
            }
        }
        assert!(checked > 100);
    }
}
