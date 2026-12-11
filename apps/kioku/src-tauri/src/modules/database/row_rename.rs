//! A row's new file name in the orders rows were dragged into, the `order:` of its database's views and of the view
//! blocks showing it (`view_blocks`), which name rows by file name, so a renamed row keeps its place.
//!
//! As in a property's rename (`property_rename`), only the lines of what changes do. An order that can't be changed so
//! stays as it is, and never stops the rename: a name that names no row is only skipped.

use super::scalars::{self, Scalar, Seg};
use kioku_format::names::fold;
use kioku_format::yaml;

/// The new text of a `database.yaml`, `text`, whose row's file is renamed from `from` to `to`, both without `.md`;
/// `None` where no view's order names it
pub fn in_file(text: &str, from: &str, to: &str) -> Option<String> {
    let doc = yaml::to_json(text).ok()?;
    let in_views =
        scalars::scalars(text)
            .ok()?
            .into_iter()
            .filter(|scalar| match scalar.path.as_slice() {
                [Seg::Key(top), Seg::Index(_), view @ ..] => {
                    top == "views" && names_row(scalar, view, from)
                }
                _ => false,
            });
    let edits: Vec<(Scalar, String)> = in_views.map(|scalar| (scalar, to.to_string())).collect();
    if edits.is_empty() {
        return None;
    }
    return scalars::rewrite(text, &doc, &edits).ok().flatten();
}

/// Whether `scalar`, at `path` from its view, is the entry of the view's `order:` for the row in the file `name`
pub fn names_row(scalar: &Scalar, path: &[Seg], name: &str) -> bool {
    return matches!(path, [Seg::Key(key), Seg::Index(_)] if key == "order")
        && fold(&scalar.value) == fold(name);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_row_keeps_its_place_in_every_views_order_in_its_lines() {
        let text = "properties:\n  - { name: dune, type: text }\nviews:\n  - name: dune\n    order: [heat, \"Dune\", alien] # by hand\n  - name: All\n  - name: Board\n    group_by: dune\n    order:\n      - dune # first\n      - heat\n";

        assert_eq!(
            in_file(text, "dune", "2021").unwrap(),
            "properties:\n  - { name: dune, type: text }\nviews:\n  - name: dune\n    order: [heat, \"2021\", alien] # by hand\n  - name: All\n  - name: Board\n    group_by: dune\n    order:\n      - \"2021\" # first\n      - heat\n"
        );
    }

    #[test]
    fn an_order_that_cant_be_changed_in_its_lines_stays() {
        let text = "views:\n  - name: [\n    order: [dune]\n";

        assert_eq!(in_file(text, "dune", "arrakis"), None);
    }
}
