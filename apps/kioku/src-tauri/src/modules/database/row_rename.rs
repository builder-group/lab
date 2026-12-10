//! A row's new title in the orders rows were dragged into, the `order:` of its database's views and of the view blocks
//! showing it (`view_blocks`), which name rows by title, so a renamed row keeps its place.
//!
//! As in a property's rename (`property_rename`), only the lines of what changes do. An order that can't be changed so
//! stays as it is, and never stops the rename: a title that names no row is only skipped.

use super::scalars::{self, Scalar, Seg};
use kioku_format::yaml;

/// A row of the database at `database` given a new title
pub struct RowRename<'a> {
    pub database: &'a str,
    pub from: &'a str,
    pub to: &'a str,
    /// How many other rows of the database are titled `from`, which keep an entry each
    pub others: usize,
}

impl RowRename<'_> {
    /// The new text of the row's `database.yaml`, `text`, `None` where no view's order names the row
    pub fn in_file(&self, text: &str) -> Option<String> {
        let doc = yaml::to_json(text).ok()?;
        let in_views = scalars::scalars(text).ok()?.into_iter().filter(|scalar| {
            match scalar.path.as_slice() {
                [Seg::Key(top), Seg::Index(_), view @ ..] => top == "views" && is_order_entry(view),
                _ => false,
            }
        });
        let edits = self.edits(in_views);
        if edits.is_empty() {
            return None;
        }
        return scalars::rewrite(text, &doc, &edits).ok().flatten();
    }

    /// The edits that rename the row in `entries`, orders' entries as they are written: in each order the first that
    /// names it, unless other rows of its title take all that do
    pub fn edits(&self, entries: impl Iterator<Item = Scalar>) -> Vec<(Scalar, String)> {
        let named: Vec<Scalar> = entries.filter(|scalar| scalar.value == self.from).collect();
        return named
            .chunk_by(|a, b| {
                a.path.split_last().map(|(_, of)| of) == b.path.split_last().map(|(_, of)| of)
            })
            .filter(|order| order.len() > self.others)
            .map(|order| (order[0].clone(), self.to.to_string()))
            .collect();
    }
}

/// Whether a scalar at `path` from its view is an entry of the view's `order:`
pub fn is_order_entry(path: &[Seg]) -> bool {
    return matches!(path, [Seg::Key(key), Seg::Index(_)] if key == "order");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn renamed(text: &str, others: usize) -> Option<String> {
        let rename = RowRename {
            database: "Films",
            from: "Dune",
            to: "Dune: Part Two",
            others,
        };
        return rename.in_file(text);
    }

    #[test]
    fn a_row_keeps_its_place_in_every_views_order_in_its_lines() {
        let text = "properties:\n  - { name: Dune, type: text }\nviews:\n  - name: Dune\n    order: [Heat, \"Dune\", Alien] # by hand\n  - name: All\n  - name: Board\n    group_by: Dune\n    order:\n      - Dune # first\n      - Heat\n";

        assert_eq!(
            renamed(text, 0).unwrap(),
            "properties:\n  - { name: Dune, type: text }\nviews:\n  - name: Dune\n    order: [Heat, \"Dune: Part Two\", Alien] # by hand\n  - name: All\n  - name: Board\n    group_by: Dune\n    order:\n      - \"Dune: Part Two\" # first\n      - Heat\n"
        );
    }

    #[test]
    fn another_row_of_the_old_title_keeps_its_place_too() {
        let both = "views:\n  - name: All\n    order: [Dune, Dune, Heat]\n";
        let one = "views:\n  - name: All\n    order: [Dune, Heat]\n";

        assert_eq!(
            renamed(both, 1).unwrap(),
            "views:\n  - name: All\n    order: [\"Dune: Part Two\", Dune, Heat]\n"
        );
        assert_eq!(renamed(one, 1), None);
    }

    #[test]
    fn an_order_that_cant_be_changed_in_its_lines_stays() {
        assert_eq!(renamed("views:\n  - name: [\n    order: [Dune]\n", 0), None);
    }
}
