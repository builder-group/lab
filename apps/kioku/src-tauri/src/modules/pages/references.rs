//! Every kind of reference a workspace holds to a path, a file name or a database, the one list that renames and
//! moves keep true, as the workspace format's "Links and paths" lists them.
//!
//! `pages::rename` plans every rename and move through it, matching every kind, so a new one can't be left out.
//!
//! Apps register here too: an app block's `database:` and an app setting that names a database or a property each
//! become a kind of their own, with their rewrite in `pages::rename`.

/// A kind of reference to a path, a file name or a database
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reference {
    /// A page link or embed, in a body, a title or a text value
    Link,
    /// A relation's page link in a row's frontmatter, which names a row of its database first
    Relation,
    /// A path relative to its page: Markdown links, media and file blocks, pictures of bookmarks and embeds, an image
    /// `icon` or `cover`
    RelativePath,
    /// `database:` in a `database.yaml`, a relation's and a view's
    DatabaseName,
    /// `database:` in a ` ```kioku.view ` block, the block's and its views'
    ViewBlockDatabase,
    /// A view's `order:` of rows by file name, in `database.yaml` and in view blocks
    RowOrder,
    /// The `order:` of a page's subpages in its frontmatter, and of the top level in `kioku.yaml`
    PageOrder,
    /// `favorites:` in `kioku.yaml`
    Favorite,
    /// A template by its file name in `templates:`: `default` and a repeat's `template`
    TemplateName,
}

impl Reference {
    /// Every kind, in the order a rename rewrites them
    pub const ALL: [Reference; 9] = [
        Reference::Link,
        Reference::Relation,
        Reference::RelativePath,
        Reference::DatabaseName,
        Reference::ViewBlockDatabase,
        Reference::RowOrder,
        Reference::PageOrder,
        Reference::Favorite,
        Reference::TemplateName,
    ];
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    /// The format's list of references, each item's text after its `- `
    fn spec_list() -> Vec<String> {
        let spec = Path::new(env!("CARGO_MANIFEST_DIR")).join("../crates/kioku-format/SPEC.md");
        let spec = std::fs::read_to_string(spec).unwrap();
        let section = spec
            .split("\n## 8. Links and paths")
            .nth(1)
            .and_then(|rest| rest.split("\n## ").next())
            .expect("section 8");
        let mut lines = section
            .lines()
            .skip_while(|line| !line.starts_with("- **References.**"));
        lines.next().expect("the list of references");
        return lines
            .map_while(|line| line.strip_prefix("  - "))
            .map(String::from)
            .collect();
    }

    /// How the format's list of references starts its item for this kind
    fn in_spec(reference: Reference) -> &'static str {
        return match reference {
            Reference::Link => "page links and embeds",
            Reference::Relation => "relations' links",
            Reference::RelativePath => "paths relative to a page",
            Reference::DatabaseName => "`database:` in `database.yaml`",
            Reference::ViewBlockDatabase => "`database:` in view blocks",
            Reference::RowOrder => "a view's `order:`",
            Reference::PageOrder => "a page's and `kioku.yaml`'s `order:`",
            Reference::Favorite => "`favorites:`",
            Reference::TemplateName => "a template's name",
        };
    }

    #[test]
    fn the_registry_is_the_specs_list_of_references() {
        let list = spec_list();
        for reference in Reference::ALL {
            let items = list
                .iter()
                .filter(|item| item.starts_with(in_spec(reference)));
            assert_eq!(items.count(), 1, "{reference:?} in {list:#?}");
        }
        for item in &list {
            assert!(
                Reference::ALL
                    .iter()
                    .any(|reference| item.starts_with(in_spec(*reference))),
                "the spec lists a reference the registry doesn't have: {item}"
            );
        }
    }
}
