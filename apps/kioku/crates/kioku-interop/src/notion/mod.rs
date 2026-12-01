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

/// A database property's name from Notion's: without the " (DB)" some name their relations with, as databases are
/// named, unless another column already has that name. "Name" is the title in Kioku, and `title` its key.
fn property_name(source: &str, columns: &[String]) -> String {
    let stripped = source
        .strip_suffix(" (DB)")
        .filter(|s| !s.trim().is_empty())
        .filter(|s| !columns.iter().any(|c| c.eq_ignore_ascii_case(s)));
    let name = stripped.unwrap_or(source);
    if name.eq_ignore_ascii_case("name") || name.eq_ignore_ascii_case("title") {
        return format!("{name} (Notion)");
    }
    return name.to_string();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_db_from_property_names_unless_taken() {
        let columns = [
            "*Week (DB)".to_string(),
            "Tags (DB)".to_string(),
            "Tags".to_string(),
        ];
        assert_eq!(property_name("*Week (DB)", &columns), "*Week");
        assert_eq!(property_name("Tags (DB)", &columns), "Tags (DB)");
        assert_eq!(property_name("Name (DB)", &columns), "Name (Notion)");
        assert_eq!(property_name("Title", &columns), "Title (Notion)");
        assert_eq!(property_name(" (DB)", &columns), " (DB)");
    }
}
