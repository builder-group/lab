//! The layouts a database's view shows its rows in, as a view's `type:` in `database.yaml` or a ` ```kioku.view `
//! block names them. A view without `type:` is a table. Everything that names a layout asks [`ViewType`], so a
//! reader, a writer and a checker never disagree on the list.
//!
//! With the `specta` feature, [`ViewType`] is also `serde::Serialize`, `serde::Deserialize` and `specta::Type`,
//! written as its name, for an app that sends it to a TypeScript window and back.
//!
//! ```
//! use kioku_format::views::ViewType;
//!
//! assert_eq!(ViewType::parse("gallery"), Some(ViewType::Gallery));
//! assert_eq!(ViewType::Gallery.name(), "gallery");
//! assert!(ViewType::Gallery.keys().contains(&"preview"));
//! assert!(ViewType::Table.hides_empty_groups() && !ViewType::Board.hides_empty_groups());
//! assert_eq!(ViewType::parse("kanban"), None);
//! ```

use kioku_markdown::{identity, is_identity};
use std::fmt;

/// The fenced block that shows a view in a page, as Kioku writes it, ` ```kioku.view@1 `
pub const VIEW_BLOCK: &str = "kioku.view@1";

/// Whether a fenced block's identity, `kioku.view` or `kioku.view@1`, is a view in a version of the block this reads.
/// One in a later version is kept as it is.
///
/// ```
/// use kioku_format::views::is_view_block;
///
/// assert!(is_view_block("kioku.view@1") && is_view_block("kioku.view"));
/// assert!(!is_view_block("kioku.view@2") && !is_view_block("kioku.contents@1"));
/// ```
#[must_use]
pub fn is_view_block(name: &str) -> bool {
    let known = identity(VIEW_BLOCK);
    identity(name).zip(known).is_some_and(|(read, known)| {
        (read.owner, read.name) == (known.owner, known.name) && read.version <= known.version
    })
}

/// A filter's value for the page showing the view, `contains: $this` for a relation to it. The word `this` is only a
/// word.
pub const THIS_PAGE: &str = "$this";

/// Whether `name` is a layout a view may have that isn't one of [`ViewType`]'s: `calendar` and `timeline`, which no
/// reader has yet, and another owner's, named as a block of theirs is. A reader shows such a view as a table, saying
/// so, and a writer keeps its `type:`.
///
/// ```
/// use kioku_format::views::is_other_layout;
///
/// assert!(is_other_layout("calendar") && is_other_layout("acme.map"));
/// assert!(!is_other_layout("gallery") && !is_other_layout("kanban"));
/// ```
#[must_use]
pub fn is_other_layout(name: &str) -> bool {
    matches!(name, "calendar" | "timeline") || is_identity(name)
}

/// A view's layout
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[cfg_attr(
    feature = "specta",
    derive(serde::Serialize, serde::Deserialize, specta::Type)
)]
#[cfg_attr(feature = "specta", serde(rename_all = "snake_case"))]
#[non_exhaustive]
pub enum ViewType {
    /// Rows as lines and properties as columns, `table`, also a view without `type:`
    Table,
    /// Rows as cards in columns by a property, `board`
    Board,
    /// Rows as lines with their title first, `list`
    List,
    /// Rows as cards with a preview, `gallery`
    Gallery,
}

impl ViewType {
    /// Every layout, in the order Notion offers them
    pub const ALL: &'static [ViewType] = &[
        ViewType::Table,
        ViewType::Board,
        ViewType::List,
        ViewType::Gallery,
    ];

    /// Its name as `type:` writes it, `table`
    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            ViewType::Table => "table",
            ViewType::Board => "board",
            ViewType::List => "list",
            ViewType::Gallery => "gallery",
        }
    }

    /// The layout `type:` names, compared exactly, `None` for a name no layout has
    #[must_use]
    pub fn parse(name: &str) -> Option<ViewType> {
        ViewType::ALL
            .iter()
            .copied()
            .find(|kind| kind.name() == name)
    }

    /// How many properties the layout shows while a view lists no `columns:`, the first ones: every property in a
    /// table (`None`), the first three in a list or board, and none in a gallery, whose cards show their title only,
    /// as Notion's do
    #[must_use]
    pub fn default_columns(self) -> Option<usize> {
        match self {
            ViewType::Table => None,
            ViewType::Board | ViewType::List => Some(3),
            ViewType::Gallery => Some(0),
        }
    }

    /// Whether the layout's foot shows a view's `calculate:`, which only a table has
    #[must_use]
    pub fn calculates(self) -> bool {
        self == ViewType::Table
    }

    /// Whether the layout shows a view's `sub_group_by:`, groups inside its groups: a table's and list's nested, a
    /// board's as rows across its columns; a gallery has none
    #[must_use]
    pub fn sub_groups(self) -> bool {
        self != ViewType::Gallery
    }

    /// Whether a grouping hides its empty groups while `hide_empty:` doesn't say: a table's, list's or gallery's, whose
    /// groups are sections, as Notion's new groupings there do; a board's are its columns, which show to drag pages
    /// into
    #[must_use]
    pub fn hides_empty_groups(self) -> bool {
        self != ViewType::Board
    }

    /// The keys of a view that only this layout reads, beside those every view has, such as a gallery's `preview:`
    #[must_use]
    pub fn keys(self) -> &'static [&'static str] {
        match self {
            ViewType::Table => &[
                "wrap",
                "show_vertical_lines",
                "show_page_icon",
                "widths",
                "frozen_columns",
                "calculate",
            ],
            ViewType::Gallery => &["preview", "card_size"],
            ViewType::Board | ViewType::List => &[],
        }
    }
}

impl fmt::Display for ViewType {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.name())
    }
}

#[cfg(test)]
mod tests {
    use super::ViewType;

    #[test]
    fn each_layout_reads_back_from_its_name() {
        for &kind in ViewType::ALL {
            assert_eq!(ViewType::parse(kind.name()), Some(kind));
            assert_eq!(kind.to_string(), kind.name());
        }
        assert_eq!(ViewType::parse("kanban"), None);
        assert_eq!(ViewType::parse("Table"), None);
    }

    #[test]
    fn a_view_without_columns_shows_as_many_as_its_layout_does() {
        assert_eq!(ViewType::Table.default_columns(), None);
        assert_eq!(ViewType::List.default_columns(), Some(3));
        assert_eq!(ViewType::Board.default_columns(), Some(3));
        assert_eq!(ViewType::Gallery.default_columns(), Some(0));
        assert!(ViewType::Table.calculates() && !ViewType::Board.calculates());
    }

    #[cfg(feature = "specta")]
    #[test]
    fn the_window_gets_each_layout_by_its_name() {
        for &kind in ViewType::ALL {
            assert_eq!(serde_json::to_value(kind).unwrap(), kind.name());
        }
    }
}
