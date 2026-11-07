//! The strict check on a part's drawing, for what agents and people submit and for `yadori pack validate`. It parses the
//! SVG as XML, so a bad file gets a line number and a fix rather than a guess. The art guide in `docs/design-language.md`
//! is the rule this enforces.

use super::PartIssue;
use roxmltree::{Document, Node};

const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";
const ALLOWED_ELEMENTS: [&str; 14] = ["svg", "g", "defs", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "use", "linearGradient", "stop", "clipPath"];
const WRITING_ELEMENTS: [&str; 4] = ["text", "tspan", "textPath", "font"];
const BANNED_NAME_WORDS: [&str; 3] = ["logo", "trademark", "wordmark"];
/// A hand-drawn device is 40 to 200 shapes. Past this a file is usually an auto-trace.
const MAX_BYTES: usize = 300 * 1024;
const VIEW_BOX_TOLERANCE_MM: f64 = 0.01;
/// Strokes and rounding may sit slightly past the edge
const OUTSIDE_TOLERANCE_MM: f64 = 1.0;
/// Shapes reaching less than this share of the view box mean the drawing is in another unit, or doesn't fill the body
const MIN_COVERAGE: f64 = 0.5;
const FEW_SHAPES: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BodySize {
    pub width: Option<f64>,
    pub height: Option<f64>,
}

#[derive(Debug, Default)]
pub struct DrawingReview {
    pub issues: Vec<PartIssue>,
    pub warnings: Vec<PartIssue>,
    pub view_box: Option<[f64; 4]>,
    pub shapes: usize,
}

/// Everything wrong with a drawing at once. `path` names it in each issue, such as `art/fuse.svg`.
pub fn review_drawing(svg: &str, body: BodySize, path: &str) -> DrawingReview {
    let mut review = DrawingReview::default();
    if svg.len() > MAX_BYTES {
        review.issues.push(PartIssue::new("art-too-large", path, format!("the drawing is {} KB, over the limit of {} KB", svg.len() / 1024, MAX_BYTES / 1024)).fix("Draw it by hand from simple shapes, and reuse repeated ones with <use>. Don't auto-trace."));
    }
    let document = match Document::parse(svg) {
        Ok(document) => document,
        Err(error) => {
            review.issues.push(PartIssue::new("art-not-valid-svg", path, format!("the drawing isn't valid XML: {error}")).fix("Fix the XML. Entities and DOCTYPE are refused."));
            return review;
        }
    };

    let root = document.root_element();
    if root.tag_name().name() != "svg" {
        review.issues.push(PartIssue::new("art-not-valid-svg", path, format!("the root element is <{}>, it must be <svg>", root.tag_name().name())));
        return review;
    }
    if root.tag_name().namespace() != Some(SVG_NAMESPACE) {
        review.issues.push(PartIssue::new("art-no-namespace", path, "the root element has no SVG namespace").fix(format!("Add xmlns=\"{SVG_NAMESPACE}\" to <svg>.")));
    }
    review_root(&document, root, body, path, &mut review);

    for node in root.descendants().filter(Node::is_element) {
        review_element(&document, node, path, &mut review);
    }

    review_extent(&document, root, path, &mut review);

    // What the app itself refuses to load, from a shared file too, where nothing above already named it
    if review.issues.is_empty() {
        if let Some(problem) = yadori_core::validate::drawing_problem(svg) {
            review.issues.push(PartIssue::new("art-unsafe", path, format!("the drawing {problem}")).fix("A drawing holds only shapes and their plain attributes: no comments, processing instructions or styles."));
        }
    }

    let has_body_layer = root.descendants().any(|node| node.is_element() && node.tag_name().name() == "g" && node.attribute("id") == Some("body"));
    if !has_body_layer {
        review.warnings.push(PartIssue::new("art-no-body-layer", path, "no <g id=\"body\"> layer").fix("Name layer groups in drawing order: body, then part-specific ones, then detail."));
    }
    if review.shapes < FEW_SHAPES {
        review.warnings.push(PartIssue::new("art-too-plain", path, format!("only {} shapes, so the product may not be recognisable", review.shapes)).fix("A small part takes 15 to 50 shapes, a device 40 to 200. See get_guide art."));
    }
    return review;
}

fn line_of(document: &Document, node: Node) -> u32 {
    return document.text_pos_at(node.range().start).row;
}

fn review_root(document: &Document, root: Node, body: BodySize, path: &str, review: &mut DrawingReview) {
    for attribute in ["width", "height", "transform"] {
        if root.has_attribute(attribute) {
            review.issues.push(PartIssue::new("art-root-attribute", path, format!("<svg> has `{attribute}`, line {}", line_of(document, root))).fix("Remove it. The viewBox alone gives the size, in millimetres."));
        }
    }
    let Some(view_box) = root.attribute("viewBox").and_then(parse_view_box) else {
        review.issues.push(PartIssue::new("art-view-box-mismatch", path, "the drawing has no readable viewBox").fix(expected_view_box(body)));
        return;
    };
    review.view_box = Some(view_box);
    if view_box[0] != 0.0 || view_box[1] != 0.0 {
        review.issues.push(PartIssue::new("art-view-box-mismatch", path, format!("the viewBox starts at {} {}, it must start at 0 0", view_box[0], view_box[1])).fix(expected_view_box(body)));
    }
    if !(view_box[2] > 0.0 && view_box[3] > 0.0) {
        review.issues.push(PartIssue::new("art-view-box-mismatch", path, "the viewBox has no area").fix(expected_view_box(body)));
        return;
    }
    let is_off = |known: Option<f64>, actual: f64| known.is_some_and(|known| (known - actual).abs() >= VIEW_BOX_TOLERANCE_MM);
    if is_off(body.width, view_box[2]) || is_off(body.height, view_box[3]) {
        let body_text = format!("{} by {} mm", size_text(body.width), size_text(body.height));
        review.issues.push(PartIssue::new("art-view-box-mismatch", path, format!("the viewBox is {} by {} but the body is {body_text}", view_box[2], view_box[3])).fix(expected_view_box(body)));
    }
}

fn size_text(size: Option<f64>) -> String {
    return size.map_or_else(|| "unknown".to_string(), |size| size.to_string());
}

fn expected_view_box(body: BodySize) -> String {
    return match (body.width, body.height) {
        (Some(width), Some(height)) => format!("Use viewBox=\"0 0 {width} {height}\": one unit is one millimetre."),
        _ => "Use viewBox=\"0 0 W H\", with W and H in proportion to the photo, as the size isn't known.".to_string(),
    };
}

fn parse_view_box(value: &str) -> Option<[f64; 4]> {
    let numbers: Vec<f64> = value.split(|c: char| c.is_whitespace() || c == ',').filter(|part| !part.is_empty()).map(str::parse).collect::<Result<_, _>>().ok()?;
    return <[f64; 4]>::try_from(numbers).ok();
}

fn review_element(document: &Document, node: Node, path: &str, review: &mut DrawingReview) {
    let name = node.tag_name().name();
    let line = line_of(document, node);
    let is_svg_element = node.tag_name().namespace() == Some(SVG_NAMESPACE) || node.tag_name().namespace().is_none();
    if WRITING_ELEMENTS.contains(&name) {
        review.issues.push(PartIssue::new("art-text", path, format!("<{name}> on line {line}: drawings hold no text")).fix("Suggest printed text with thin bars. Brand and model are the part's data, and the app draws them as live text."));
    } else if !is_svg_element || !ALLOWED_ELEMENTS.contains(&name) {
        review.issues.push(PartIssue::new("art-element-not-allowed", path, format!("<{name}> on line {line} isn't allowed")).fix(format!("Use only: {}.", ALLOWED_ELEMENTS.join(", "))));
    }
    if ["rect", "circle", "ellipse", "line", "polyline", "polygon", "path"].contains(&name) {
        review.shapes += 1;
    }

    for attribute in node.attributes() {
        let attribute_name = attribute.name();
        let value = attribute.value();
        let lower = value.to_ascii_lowercase();
        if attribute_name.len() > 2 && attribute_name.to_ascii_lowercase().starts_with("on") {
            review.issues.push(PartIssue::new("art-unsafe", path, format!("`{attribute_name}` on line {line} is an event handler")));
        }
        if attribute_name == "href" && !value.starts_with('#') {
            review.issues.push(PartIssue::new("art-unsafe", path, format!("the link on line {line} leaves the drawing")).fix("A reference must stay inside the file, such as href=\"#bolt\"."));
        }
        if lower.contains("javascript:") {
            review.issues.push(PartIssue::new("art-unsafe", path, format!("`{attribute_name}` on line {line} holds javascript:")));
        }
        for (index, _) in lower.match_indices("url(") {
            let target = lower[index + 4..].trim_start_matches(['"', '\'', ' ']);
            if !target.starts_with('#') {
                review.issues.push(PartIssue::new("art-unsafe", path, format!("`{attribute_name}` on line {line} has a url() that leaves the drawing")));
            }
        }
        if attribute_name == "filter" || attribute_name == "mask" {
            review.issues.push(PartIssue::new("art-element-not-allowed", path, format!("`{attribute_name}` on line {line} isn't allowed")).fix("Use flat shapes, with a shade band for form."));
        }
        let is_name = matches!(attribute_name, "id" | "class" | "data-name");
        if is_name && BANNED_NAME_WORDS.iter().any(|word| lower.contains(word)) {
            review.issues.push(PartIssue::new("art-logo", path, format!("`{attribute_name}=\"{value}\"` on line {line} names a logo")).fix("Drawings hold no logos or trademarks. Suggest a badge with a plain shape, and keep the brand in the part's data."));
        }
    }
}

/// How far the shapes reach. Shapes inside a transform or a definition aren't measured, so a drawing built only from
/// those skips this check rather than failing it.
fn review_extent(document: &Document, root: Node, path: &str, review: &mut DrawingReview) {
    let Some(view_box) = review.view_box else {
        return;
    };
    let mut extent: Option<Bounds> = None;
    for node in root.descendants().filter(Node::is_element) {
        if is_unmeasured(node) {
            continue;
        }
        let Some(bounds) = shape_bounds(node) else {
            continue;
        };
        let is_outside = bounds.min_x < -OUTSIDE_TOLERANCE_MM || bounds.min_y < -OUTSIDE_TOLERANCE_MM || bounds.max_x > view_box[2] + OUTSIDE_TOLERANCE_MM || bounds.max_y > view_box[3] + OUTSIDE_TOLERANCE_MM;
        if is_outside {
            review.issues.push(
                PartIssue::new(
                    "art-outside-view-box",
                    path,
                    format!("<{}> on line {} reaches {:.1}, {:.1} to {:.1}, {:.1}, past the view box {} by {}", node.tag_name().name(), line_of(document, node), bounds.min_x, bounds.min_y, bounds.max_x, bounds.max_y, view_box[2], view_box[3]),
                )
                .fix("Draw inside the view box, in millimetres."),
            );
        }
        extent = Some(extent.map_or(bounds, |known| known.union(bounds)));
    }
    let Some(extent) = extent else {
        return;
    };
    let width_share = (extent.max_x - extent.min_x) / view_box[2];
    let height_share = (extent.max_y - extent.min_y) / view_box[3];
    if width_share < MIN_COVERAGE || height_share < MIN_COVERAGE {
        review.issues.push(
            PartIssue::new("art-doesnt-fill-body", path, format!("the shapes cover {:.0}% of the width and {:.0}% of the height of the view box", width_share * 100.0, height_share * 100.0))
                .fix("Draw the part at its real size in millimetres, filling the view box. A different unit or an empty margin makes the part read at the wrong size."),
        );
    }
}

fn is_unmeasured(node: Node) -> bool {
    return node.has_attribute("transform") || node.ancestors().any(|ancestor| ancestor.has_attribute("transform") || matches!(ancestor.tag_name().name(), "defs" | "clipPath" | "linearGradient"));
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Bounds {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

impl Bounds {
    fn of_points(points: &[(f64, f64)]) -> Option<Self> {
        let (&first, rest) = points.split_first()?;
        let mut bounds = Self { min_x: first.0, min_y: first.1, max_x: first.0, max_y: first.1 };
        for point in rest {
            bounds = bounds.union(Self { min_x: point.0, min_y: point.1, max_x: point.0, max_y: point.1 });
        }
        return Some(bounds);
    }

    fn union(self, other: Self) -> Self {
        return Self {
            min_x: self.min_x.min(other.min_x),
            min_y: self.min_y.min(other.min_y),
            max_x: self.max_x.max(other.max_x),
            max_y: self.max_y.max(other.max_y),
        };
    }
}

fn number(node: Node, name: &str) -> Option<f64> {
    return node.attribute(name).and_then(|value| value.trim().parse().ok());
}

fn shape_bounds(node: Node) -> Option<Bounds> {
    return match node.tag_name().name() {
        "rect" => {
            let x = number(node, "x").unwrap_or(0.0);
            let y = number(node, "y").unwrap_or(0.0);
            Bounds::of_points(&[(x, y), (x + number(node, "width")?, y + number(node, "height")?)])
        }
        "circle" => {
            let (x, y, r) = (number(node, "cx").unwrap_or(0.0), number(node, "cy").unwrap_or(0.0), number(node, "r")?);
            Bounds::of_points(&[(x - r, y - r), (x + r, y + r)])
        }
        "ellipse" => {
            let (x, y) = (number(node, "cx").unwrap_or(0.0), number(node, "cy").unwrap_or(0.0));
            let (rx, ry) = (number(node, "rx")?, number(node, "ry")?);
            Bounds::of_points(&[(x - rx, y - ry), (x + rx, y + ry)])
        }
        "line" => Bounds::of_points(&[(number(node, "x1").unwrap_or(0.0), number(node, "y1").unwrap_or(0.0)), (number(node, "x2").unwrap_or(0.0), number(node, "y2").unwrap_or(0.0))]),
        "polyline" | "polygon" => {
            let values = numbers_in(node.attribute("points")?);
            let points: Vec<(f64, f64)> = values.chunks_exact(2).map(|pair| (pair[0], pair[1])).collect();
            Bounds::of_points(&points)
        }
        "path" => Bounds::of_points(&path_points(node.attribute("d")?)),
        _ => None,
    };
}

fn numbers_in(text: &str) -> Vec<f64> {
    let mut tokens = Tokens::new(text);
    let mut values = Vec::new();
    while let Some(value) = tokens.number() {
        values.push(value);
    }
    return values;
}

/// Reads numbers as SVG path data writes them: `1.5-2`, `.5.5`, and arc flags with no space after them
struct Tokens<'a> {
    text: &'a [u8],
    at: usize,
}

impl<'a> Tokens<'a> {
    fn new(text: &'a str) -> Self {
        return Self { text: text.as_bytes(), at: 0 };
    }

    fn skip_separators(&mut self) {
        while self.at < self.text.len() && (self.text[self.at].is_ascii_whitespace() || self.text[self.at] == b',') {
            self.at += 1;
        }
    }

    fn command(&mut self) -> Option<u8> {
        self.skip_separators();
        let byte = *self.text.get(self.at)?;
        if byte.is_ascii_alphabetic() && byte != b'e' && byte != b'E' {
            self.at += 1;
            return Some(byte);
        }
        return None;
    }

    fn flag(&mut self) -> Option<f64> {
        self.skip_separators();
        let byte = *self.text.get(self.at)?;
        if byte == b'0' || byte == b'1' {
            self.at += 1;
            return Some(f64::from(byte - b'0'));
        }
        return None;
    }

    fn number(&mut self) -> Option<f64> {
        self.skip_separators();
        let start = self.at;
        let mut at = self.at;
        if matches!(self.text.get(at), Some(b'+' | b'-')) {
            at += 1;
        }
        let mut has_dot = false;
        let mut has_digit = false;
        while let Some(&byte) = self.text.get(at) {
            if byte.is_ascii_digit() {
                has_digit = true;
            } else if byte == b'.' && !has_dot {
                has_dot = true;
            } else {
                break;
            }
            at += 1;
        }
        if !has_digit {
            return None;
        }
        if matches!(self.text.get(at), Some(b'e' | b'E')) {
            let mut exponent = at + 1;
            if matches!(self.text.get(exponent), Some(b'+' | b'-')) {
                exponent += 1;
            }
            if self.text.get(exponent).is_some_and(u8::is_ascii_digit) {
                while self.text.get(exponent).is_some_and(u8::is_ascii_digit) {
                    exponent += 1;
                }
                at = exponent;
            }
        }
        self.at = at;
        return std::str::from_utf8(&self.text[start..at]).ok()?.parse().ok();
    }
}

/// Every point a path passes through or pulls toward, which is close enough to say where it reaches
fn path_points(data: &str) -> Vec<(f64, f64)> {
    let mut tokens = Tokens::new(data);
    let mut points = Vec::new();
    let (mut x, mut y) = (0.0, 0.0);
    let (mut start_x, mut start_y) = (0.0, 0.0);
    let mut command = 0u8;
    loop {
        match tokens.command() {
            Some(next) => command = next,
            None if command == 0 || tokens.at >= tokens.text.len() => break,
            None => {}
        }
        let is_relative = command.is_ascii_lowercase();
        let (origin_x, origin_y) = if is_relative { (x, y) } else { (0.0, 0.0) };
        match command.to_ascii_uppercase() {
            b'Z' => {
                x = start_x;
                y = start_y;
                command = 0;
            }
            b'M' | b'L' | b'T' => {
                let (Some(a), Some(b)) = (tokens.number(), tokens.number()) else { break };
                x = origin_x + a;
                y = origin_y + b;
                points.push((x, y));
                if command.to_ascii_uppercase() == b'M' {
                    start_x = x;
                    start_y = y;
                    command = if is_relative { b'l' } else { b'L' };
                }
            }
            b'H' => {
                let Some(a) = tokens.number() else { break };
                x = origin_x + a;
                points.push((x, y));
            }
            b'V' => {
                let Some(a) = tokens.number() else { break };
                y = origin_y + a;
                points.push((x, y));
            }
            b'C' => {
                let values: Vec<f64> = (0..6).map_while(|_| tokens.number()).collect();
                let [a, b, c, d, e, f] = values[..] else { break };
                points.extend([(origin_x + a, origin_y + b), (origin_x + c, origin_y + d), (origin_x + e, origin_y + f)]);
                x = origin_x + e;
                y = origin_y + f;
            }
            b'S' | b'Q' => {
                let values: Vec<f64> = (0..4).map_while(|_| tokens.number()).collect();
                let [a, b, c, d] = values[..] else { break };
                points.extend([(origin_x + a, origin_y + b), (origin_x + c, origin_y + d)]);
                x = origin_x + c;
                y = origin_y + d;
            }
            b'A' => {
                // An arc's bulge isn't measured, which only makes this check more lenient
                let (Some(_), Some(_), Some(_)) = (tokens.number(), tokens.number(), tokens.number()) else { break };
                let (Some(_), Some(_)) = (tokens.flag(), tokens.flag()) else { break };
                let (Some(a), Some(b)) = (tokens.number(), tokens.number()) else { break };
                x = origin_x + a;
                y = origin_y + b;
                points.push((x, y));
            }
            _ => break,
        }
    }
    return points;
}

#[cfg(test)]
mod tests {
    use super::*;

    const BODY: BodySize = BodySize { width: Some(100.0), height: Some(50.0) };

    fn good_svg() -> String {
        let bolts: String = (0..8).map(|index| format!("<circle cx=\"{}\" cy=\"25\" r=\"3\" fill=\"#D6D6D2\"/>", 10 + index * 10)).collect();
        return format!("<svg xmlns=\"{SVG_NAMESPACE}\" viewBox=\"0 0 100 50\"><g id=\"body\"><rect width=\"100\" height=\"50\" rx=\"4\" fill=\"#4A4A47\"/></g><g id=\"terminals\">{bolts}</g></svg>");
    }

    fn codes(svg: &str, body: BodySize) -> Vec<String> {
        return review_drawing(svg, body, "art/x.svg").issues.into_iter().map(|issue| issue.code).collect();
    }

    #[test]
    fn a_good_drawing_has_no_issues_or_warnings() {
        let review = review_drawing(&good_svg(), BODY, "art/x.svg");
        assert_eq!(review.issues, []);
        assert_eq!(review.warnings, []);
        assert_eq!(review.shapes, 9);
    }

    #[test]
    fn a_view_box_that_doesnt_match_the_body_says_what_to_use() {
        let review = review_drawing(&good_svg(), BodySize { width: Some(120.0), height: Some(50.0) }, "art/x.svg");
        assert_eq!(review.issues[0].code, "art-view-box-mismatch");
        assert!(review.issues[0].fix.as_deref().unwrap().contains("viewBox=\"0 0 120 50\""));
    }

    #[test]
    fn an_unknown_size_has_nothing_to_match() {
        assert!(codes(&good_svg(), BodySize { width: None, height: None }).is_empty());
    }

    #[test]
    fn rejects_text_and_names_the_line() {
        let svg = good_svg().replace("</svg>", "\n<text x=\"1\" y=\"1\">Brand</text></svg>");
        let review = review_drawing(&svg, BODY, "art/x.svg");
        assert_eq!(review.issues[0].code, "art-text");
        assert!(review.issues[0].message.contains("line 2"));
    }

    #[test]
    fn rejects_elements_outside_the_allowed_list() {
        for element in ["<image href=\"#a\"/>", "<script>x</script>", "<foreignObject/>", "<filter id=\"f\"/>", "<symbol id=\"s\"/>", "<title>t</title>", "<radialGradient id=\"g\"/>"] {
            let svg = good_svg().replace("</svg>", &format!("{element}</svg>"));
            assert!(codes(&svg, BODY).iter().any(|code| code == "art-element-not-allowed"), "{element}");
        }
    }

    #[test]
    fn rejects_a_doctype_and_broken_xml() {
        assert_eq!(codes("<!DOCTYPE svg [<!ENTITY a \"b\">]><svg/>", BODY), ["art-not-valid-svg"]);
        assert_eq!(codes("<svg><rect></svg>", BODY), ["art-not-valid-svg"]);
    }

    #[test]
    fn rejects_active_and_outside_content() {
        let handler = good_svg().replace("<g id=\"body\">", "<g id=\"body\" onclick=\"x()\">");
        assert_eq!(codes(&handler, BODY), ["art-unsafe"]);
        let outside = good_svg().replace("</svg>", "<use href=\"https://example.com/a.svg#x\"/></svg>");
        assert_eq!(codes(&outside, BODY), ["art-unsafe"]);
        let fill = good_svg().replace("fill=\"#4A4A47\"", "fill=\"url(https://example.com/x)\"");
        assert_eq!(codes(&fill, BODY), ["art-unsafe"]);
    }

    #[test]
    fn a_reference_inside_the_drawing_is_fine() {
        let svg = good_svg().replace("</svg>", "<defs><linearGradient id=\"s\"><stop offset=\"0\"/></linearGradient><g id=\"bolt\"><circle r=\"2\"/></g></defs><use href=\"#bolt\" x=\"5\" y=\"5\"/></svg>").replace("fill=\"#4A4A47\"", "fill=\"url(#s)\"");
        assert!(codes(&svg, BODY).is_empty());
    }

    #[test]
    fn rejects_a_named_logo() {
        let svg = good_svg().replace("<g id=\"terminals\">", "<g id=\"brand-logo\">");
        assert_eq!(codes(&svg, BODY), ["art-logo"]);
    }

    #[test]
    fn rejects_root_size_attributes_and_a_missing_namespace() {
        let sized = good_svg().replace("viewBox", "width=\"100\" viewBox");
        assert_eq!(codes(&sized, BODY), ["art-root-attribute"]);
        let bare = good_svg().replace(&format!(" xmlns=\"{SVG_NAMESPACE}\""), "");
        assert!(codes(&bare, BODY).iter().any(|code| code == "art-no-namespace"));
    }

    #[test]
    fn rejects_a_drawing_past_the_view_box_or_in_the_wrong_unit() {
        let past = good_svg().replace("</svg>", "<rect x=\"90\" y=\"40\" width=\"30\" height=\"5\"/></svg>");
        assert_eq!(codes(&past, BODY), ["art-outside-view-box"]);
        let small = format!("<svg xmlns=\"{SVG_NAMESPACE}\" viewBox=\"0 0 100 50\"><g id=\"body\"><rect width=\"10\" height=\"5\"/></g></svg>");
        assert_eq!(codes(&small, BODY), ["art-doesnt-fill-body"]);
    }

    #[test]
    fn measures_paths_in_every_form() {
        assert_eq!(path_points("M1 2L3,4"), [(1.0, 2.0), (3.0, 4.0)]);
        assert_eq!(path_points("m1 2l3 4h1v-1z"), [(1.0, 2.0), (4.0, 6.0), (5.0, 6.0), (5.0, 5.0)]);
        assert_eq!(path_points("M0 0 1 1 2 2"), [(0.0, 0.0), (1.0, 1.0), (2.0, 2.0)]);
        assert_eq!(path_points("M.5.5-1-1"), [(0.5, 0.5), (-1.0, -1.0)]);
        assert_eq!(path_points("M0 0A5 5 0 01 10 0"), [(0.0, 0.0), (10.0, 0.0)]);
        assert_eq!(path_points("M0 0C1 1 2 2 3 3S5 5 6 6"), [(0.0, 0.0), (1.0, 1.0), (2.0, 2.0), (3.0, 3.0), (5.0, 5.0), (6.0, 6.0)]);
        let outside = good_svg().replace("</svg>", "<path d=\"M10 10h200\"/></svg>");
        assert_eq!(codes(&outside, BODY), ["art-outside-view-box"]);
    }

    #[test]
    fn warns_about_a_plain_drawing_without_layers() {
        let plain = format!("<svg xmlns=\"{SVG_NAMESPACE}\" viewBox=\"0 0 100 50\"><rect width=\"100\" height=\"50\"/></svg>");
        let review = review_drawing(&plain, BODY, "art/x.svg");
        assert_eq!(review.issues, []);
        let warnings: Vec<&str> = review.warnings.iter().map(|warning| warning.code.as_str()).collect();
        assert_eq!(warnings, ["art-no-body-layer", "art-too-plain"]);
    }
}
