//! Guides ship in the binary, so they work with the app closed. The art guide, words and pack format are the committed
//! docs themselves, so what an agent reads can't drift from them.

use yadori_core::Pack;

const DESIGN_LANGUAGE: &str = include_str!("../../../../docs/design-language.md");

pub const TOPICS: [&str; 7] = ["overview", "build-a-diagram", "add-part", "art", "checks", "packs", "words"];

/// A guide by topic, the overview without one
pub fn guide(topic: Option<&str>) -> Result<&'static str, String> {
    return match topic.unwrap_or("overview") {
        "overview" => Ok(include_str!("guides/overview.md")),
        "build-a-diagram" => Ok(include_str!("guides/build-a-diagram.md")),
        "add-part" => Ok(include_str!("guides/add-part.md")),
        "checks" => Ok(include_str!("guides/checks.md")),
        "art" => Ok(art_guide()),
        "packs" => Ok(include_str!("../../../../docs/packs.md")),
        "words" => Ok(include_str!("../../../../docs/words.md")),
        other => Err(format!("No guide named `{other}`. Topics: {}", TOPICS.join(", "))),
    };
}

/// The "Art guide" section of the design language
fn art_guide() -> &'static str {
    let start = DESIGN_LANGUAGE.find("## Art guide").unwrap_or(0);
    let section = &DESIGN_LANGUAGE[start..];
    let end = section[3..].find("\n## ").map_or(section.len(), |index| index + 3);
    return &section[..end];
}

/// A Guide article from the packs, by the formula or rule ID in a check's working
pub fn pack_article(packs: &[Pack], id: &str) -> Result<String, String> {
    let path = format!("guide/{id}.md");
    return packs.iter().find_map(|pack| pack.guide.get(&path).cloned()).ok_or_else(|| {
        let known: Vec<String> = packs.iter().flat_map(|pack| pack.guide.keys()).map(|path| path.trim_start_matches("guide/").trim_end_matches(".md").to_string()).collect();
        return format!("No Guide article `{id}`. Articles: {}", known.join(", "));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_topic_has_a_guide() {
        for topic in TOPICS {
            assert!(guide(Some(topic)).unwrap().starts_with('#'), "{topic}");
        }
    }

    #[test]
    fn the_overview_is_the_default() {
        assert_eq!(guide(None).unwrap(), guide(Some("overview")).unwrap());
    }

    #[test]
    fn the_art_guide_is_the_committed_section_and_stops_there() {
        let art = guide(Some("art")).unwrap();
        assert!(art.starts_with("## Art guide"));
        assert!(art.contains("### Shape kit"));
        assert!(!art.contains("## Alternatives to revisit"));
    }

    #[test]
    fn the_add_part_guide_walks_through_the_flow() {
        let text = guide(Some("add-part")).unwrap();
        for step in ["datasheet", "null", "viewBox", "preview", "add_part", "catalog.add", "referenceImagePath"] {
            assert!(text.contains(step), "{step}");
        }
    }

    #[test]
    fn a_missing_article_lists_the_ones_there_are() {
        assert!(pack_article(&[], "voltage-drop").unwrap_err().contains("voltage-drop"));
    }
}
