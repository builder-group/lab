//! Notion, imported two ways: its Markdown and CSV export (`export`), and with the `notion-api` feature its API
//! (`api`), which reads what the export leaves out. What both read alike is here: Notion's ids, callouts, date
//! mentions and the values of its properties.

#[cfg(feature = "notion-api")]
pub mod api;
mod callouts;
pub mod export;
mod ids;
mod mentions;
mod values;

/// A database property's name from Notion's, as Notion names it, but for "Name", which is the title in Kioku, and
/// `title`, its key
fn property_name(source: &str) -> String {
    if source.eq_ignore_ascii_case("name") || source.eq_ignore_ascii_case("title") {
        return format!("{source} (Notion)");
    }
    source.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_property_names_as_in_notion_but_the_titles_own() {
        assert_eq!(property_name("*Week (DB)"), "*Week (DB)");
        assert_eq!(property_name("Name"), "Name (Notion)");
        assert_eq!(property_name("Title"), "Title (Notion)");
    }
}
