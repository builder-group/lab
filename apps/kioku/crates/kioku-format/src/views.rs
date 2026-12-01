//! The layouts a database's view shows its rows in, as a view's `type:` in `database.yaml` or a ` ```kioku-view `
//! block names them. A view without `type:` is a table. Everything that names layouts asks this enum: the app's
//! reader of `database.yaml`, its checks and `kioku mcp`'s guide, the importers, and the window, which gets the list
//! as `VIEW_TYPES` and has one layout for each.

/// A view's layout
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(serde::Serialize, specta::Type))]
#[cfg_attr(feature = "specta", serde(rename_all = "snake_case"))]
pub enum ViewType {
    Table,
    Board,
    List,
    Gallery,
}

impl ViewType {
    /// Every layout, in the order Notion offers them
    pub const ALL: [ViewType; 4] = [
        ViewType::Table,
        ViewType::Board,
        ViewType::List,
        ViewType::Gallery,
    ];

    /// Its name as `type:` writes it
    pub fn name(self) -> &'static str {
        return match self {
            ViewType::Table => "table",
            ViewType::Board => "board",
            ViewType::List => "list",
            ViewType::Gallery => "gallery",
        };
    }

    pub fn parse(text: &str) -> Option<ViewType> {
        return ViewType::ALL.into_iter().find(|kind| kind.name() == text);
    }

    /// The keys of a view that only this layout reads, beside those every view has, such as a gallery's `preview:`
    pub fn keys(self) -> &'static [&'static str] {
        return match self {
            ViewType::Table => &["wrap", "widths", "calculate"],
            ViewType::Gallery => &["preview", "card_size"],
            ViewType::Board | ViewType::List => &[],
        };
    }

    /// The layouts' names in words, "table, board, list or gallery", for messages and guides
    pub fn names_in_words() -> String {
        let names: Vec<&str> = ViewType::ALL.iter().map(|kind| kind.name()).collect();
        return match names.split_last() {
            Some((last, [])) => last.to_string(),
            Some((last, rest)) => format!("{} or {last}", rest.join(", ")),
            None => String::new(),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::ViewType;

    #[test]
    fn each_layout_reads_back_from_its_name() {
        for kind in ViewType::ALL {
            assert_eq!(ViewType::parse(kind.name()), Some(kind));
        }
        assert_eq!(ViewType::parse("kanban"), None);
        assert_eq!(ViewType::parse("Table"), None);
    }

    #[test]
    fn the_names_read_as_a_list_in_words() {
        let words = ViewType::names_in_words();
        assert!(words.starts_with("table, board, "), "{words}");
        let last = ViewType::ALL[ViewType::ALL.len() - 1].name();
        assert!(words.ends_with(&format!(" or {last}")), "{words}");
    }

    #[cfg(feature = "specta")]
    #[test]
    fn the_window_gets_each_layout_by_its_name() {
        for kind in ViewType::ALL {
            assert_eq!(serde_json::to_value(kind).unwrap(), kind.name());
        }
    }
}
