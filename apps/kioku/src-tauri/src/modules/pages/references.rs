//! Every kind of reference a workspace holds to a path, a file name or a database, the one list that renames and
//! moves keep true, as the workspace format's "Links and paths" lists them.
//!
//! Two callers go through it, each matching every kind, so a new one can't be left out of either:
//!
//! - `pages::rename` plans a rename or move as it is made, finding what names the moved pages through the index and
//!   reading each link as a reader does
//! - `rewrite_moved` follows moves already made, such as another device's that a sync brings in: it rewrites the
//!   references in one file that name a path no longer there, which a move took to one that is. A reference that
//!   names something there stays as written, so running it twice changes nothing.
//!
//! Apps register here too: an app block's `database:` and an app setting that names a database or a property each
//! become a kind of their own, with their rewrite in both callers.

use crate::environment::git;
use crate::modules::database::row_rename;
use crate::modules::database::schema::Schemas;
use crate::modules::database::view_blocks;
use crate::modules::pages::{images, links, order, settings};
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::links::target_for;
use kioku_format::names::{
    database_file, database_of, fold, is_page, parent, stem_of, strip_md, template_folder,
};
use serde_json::Value;
use std::collections::HashSet;
use std::path::Path;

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

/// Moves already made, from and to, and the files there are after them, all from the workspace's root
pub struct Moved<'a> {
    /// Pages, files and folders, each as it moved as a whole
    moves: Vec<(String, String)>,
    /// Every file there is, folded
    files: HashSet<String>,
    /// Every folder there is, folded
    folders: HashSet<String>,
    /// Every page's file name without `.md`, folded
    page_names: HashSet<String>,
    /// The databases, to tell which one a view block shows
    schemas: &'a Schemas,
}

impl<'a> Moved<'a> {
    pub fn new<'p>(
        moves: Vec<(String, String)>,
        files: impl IntoIterator<Item = &'p str>,
        schemas: &'a Schemas,
    ) -> Moved<'a> {
        let (mut all, mut folders, mut page_names) =
            (HashSet::new(), HashSet::new(), HashSet::new());
        for file in files {
            let folded = fold(file);
            let mut folder = parent(&folded);
            while !folder.is_empty() && folders.insert(folder.to_string()) {
                folder = parent(folder);
            }
            if is_page(file) {
                page_names.insert(fold(stem_of(file)));
            }
            all.insert(folded);
        }
        return Moved {
            moves,
            files: all,
            folders,
            page_names,
            schemas,
        };
    }

    pub fn is_empty(&self) -> bool {
        return self.moves.is_empty();
    }

    fn exists(&self, path: &str) -> bool {
        let folded = fold(path);
        return self.files.contains(&folded) || self.folders.contains(&folded);
    }

    /// Where `path`, a file or folder that isn't there, went, through as many moves as took it one after another:
    /// `None` when it is there, when no move took it, or when where it went isn't there either
    fn went(&self, path: &str) -> Option<String> {
        if path.is_empty() || self.exists(path) {
            return None;
        }
        let mut at = path.to_string();
        for _ in 0..self.moves.len() {
            at = self
                .moves
                .iter()
                .find_map(|(from, to)| moved_by(&at, from, to))?;
            if self.exists(&at) {
                return Some(at);
            }
        }
        return None;
    }

    /// The page or database a link's target named before the moves, at its new path, written as a writer writes a
    /// link. A target by its file name alone counts when no page has that name now and one move took a page of it.
    fn link(&self, target: &str) -> Option<String> {
        let target = strip_md(target.trim().trim_matches('/'));
        if target.is_empty() {
            return None;
        }
        if let Some(page) = self.went(&format!("{target}.md")) {
            return Some(target_for(&page));
        }
        let database = self
            .went(target)
            .filter(|folder| self.exists(&database_file(folder)));
        if database.is_some() || target.contains('/') {
            return database;
        }
        if self.page_names.contains(&fold(target)) {
            return None;
        }
        let mut named = self
            .moves
            .iter()
            .filter(|(from, _)| is_page(from) && fold(stem_of(from)) == fold(target))
            .filter_map(|(from, _)| self.went(from));
        let page = named.next()?;
        return named.next().is_none().then(|| target_for(&page));
    }

    /// The renames of a file within `folder`, from and to by file name, whose old name isn't there any more
    fn renamed_in(&self, folder: &str) -> Vec<(String, String)> {
        return self
            .moves
            .iter()
            .filter(|(from, to)| same_folder(parent(from), folder) && parent(from) == parent(to))
            .filter(|(from, to)| !self.exists(from) && self.exists(to))
            .map(|(from, to)| (stem_of(from).to_string(), stem_of(to).to_string()))
            .collect();
    }
}

/// Every file of the workspace, from its folder: those in the last version that are still there, and those added since
pub fn files_of(root: &Path) -> Result<Vec<String>, String> {
    let listed = git::run_ok(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )?;
    return Ok(listed
        .split('\0')
        .filter(|path| !path.is_empty() && root.join(path).exists())
        .map(String::from)
        .collect());
}

/// Where `path` is after `from` moved to `to`, as names compare, `None` when the move doesn't take it
fn moved_by(path: &str, from: &str, to: &str) -> Option<String> {
    let parts: Vec<&str> = path.split('/').collect();
    let from_parts: Vec<&str> = from.split('/').collect();
    if parts.len() < from_parts.len() {
        return None;
    }
    let is_below = parts
        .iter()
        .zip(&from_parts)
        .all(|(part, from)| fold(part) == fold(from));
    if !is_below {
        return None;
    }
    let rest = &parts[from_parts.len()..];
    return Some(
        std::iter::once(to)
            .chain(rest.iter().copied())
            .collect::<Vec<_>>()
            .join("/"),
    );
}

fn same_folder(a: &str, b: &str) -> bool {
    return fold(a) == fold(b);
}

/// The text of the file at `path` with every reference that names what `moved` moved, and nothing there now,
/// pointed at where it went. `None` when nothing changed.
pub fn rewrite_moved(path: &str, text: &str, moved: &Moved) -> Option<String> {
    if moved.is_empty() {
        return None;
    }
    let is_settings = path == SETTINGS_FILE;
    let database = database_of(path);
    let mut file = Edited { text, now: None };
    for reference in Reference::ALL {
        match reference {
            // In a page, and in a database's title
            Reference::Link => {
                if is_page(path) || database.is_some() {
                    file.edit(|now| links::rewrite_in(path, now, |target| moved.link(target)));
                }
            }
            // A relation's links are page links in the frontmatter, which `Link` rewrites by their path, and a target
            // by file name alone names the row that moved, as no page has that name any more
            Reference::Relation => {}
            Reference::RelativePath => {
                if is_page(path) {
                    let went = |target: &str| moved.went(target);
                    let exists = |target: &str| moved.went(target).is_some();
                    file.edit(|now| {
                        images::follow(now, path, path, &went, &exists)
                            .ok()
                            .flatten()
                    });
                }
            }
            Reference::DatabaseName => {
                if database.is_some() {
                    file.edit(|now| {
                        links::rewrite_database_keys(now, &|name| {
                            moved.went(name.trim_matches('/'))
                        })
                    });
                }
            }
            Reference::ViewBlockDatabase => {
                if is_page(path) && view_blocks::has_view_blocks(file.text()) {
                    file.edit(|now| {
                        links::rewrite_view_databases(now, &|name| {
                            moved.went(name.trim_matches('/'))
                        })
                    });
                }
            }
            Reference::RowOrder => {
                if let Some(folder) = database {
                    for (from, to) in moved.renamed_in(folder) {
                        file.edit(|now| row_rename::in_file(now, &from, &to));
                    }
                } else if is_page(path) && view_blocks::has_view_blocks(file.text()) {
                    for folder in moved.schemas.folders() {
                        for (from, to) in moved.renamed_in(&folder) {
                            file.edit(|now| {
                                view_blocks::rename_row(now, moved.schemas, &folder, &from, &to)
                            });
                        }
                    }
                }
            }
            Reference::PageOrder => {
                let folder = if is_settings {
                    Some("")
                } else {
                    is_page(path).then(|| strip_md(path))
                };
                for (from, to) in folder.map(|f| moved.renamed_in(f)).unwrap_or_default() {
                    file.edit(|now| {
                        let list = order::read(path, now).ok()?;
                        let list = order::renamed(&list, &from, &to)?;
                        return order::with_list(path, now, &list).ok();
                    });
                }
            }
            Reference::Favorite => {
                if is_settings {
                    file.edit(|now| followed_favorites(now, moved));
                }
            }
            Reference::TemplateName => {
                if let Some(folder) = database {
                    for (from, to) in moved.renamed_in(&template_folder(folder)) {
                        file.edit(|now| links::rewrite_template_names(now, &from, &to));
                    }
                }
            }
        }
    }
    return file.now;
}

/// A file's text as edits leave it
struct Edited<'t> {
    text: &'t str,
    /// The text after the edits, `None` while none changed it
    now: Option<String>,
}

impl Edited<'_> {
    fn text(&self) -> &str {
        return self.now.as_deref().unwrap_or(self.text);
    }

    /// Changes the text by `change`, which answers `None` for no change
    fn edit(&mut self, change: impl FnOnce(&str) -> Option<String>) {
        if let Some(next) = change(self.text()) {
            self.now = Some(next);
        }
    }
}

/// `kioku.yaml`'s text with the favorites that name what moved at their new names, `None` when none did
fn followed_favorites(text: &str, moved: &Moved) -> Option<String> {
    let list = settings::favorites(text).ok()?;
    let next: Vec<Value> = list
        .iter()
        .map(|item| {
            let Some(name) = item.as_str() else {
                return item.clone();
            };
            let page = moved.went(&format!("{name}.md"));
            let went = page
                .map(|path| strip_md(&path).to_string())
                .or_else(|| moved.went(name));
            return went.map_or_else(|| item.clone(), Value::String);
        })
        .collect();
    if next == list {
        return None;
    }
    return settings::with_favorites(text, &next).ok();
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

    fn rewritten(path: &str, text: &str, moves: &[(&str, &str)], files: &[&str]) -> Option<String> {
        let schemas = Schemas::default();
        let moves = moves
            .iter()
            .map(|(from, to)| (from.to_string(), to.to_string()))
            .collect();
        let moved = Moved::new(moves, files.iter().copied(), &schemas);
        return rewrite_moved(path, text, &moved);
    }

    #[test]
    fn links_and_relations_to_a_moved_page_follow_it_once() {
        let files = [
            "garden-plan.md",
            "Notes.md",
            "Goals/run.md",
            "Goals/database.yaml",
        ];
        let moves = [("plan.md", "garden-plan.md"), ("plan", "garden-plan")];
        let text =
            "---\nPillar:\n  - \"[[plan]]\"\n---\nSee [[plan#Beds|the beds]] and [[Notes]].\n";

        let next = rewritten("Goals/run.md", text, &moves, &files).unwrap();

        assert_eq!(
            next,
            "---\nPillar:\n  - \"[[garden-plan]]\"\n---\nSee [[garden-plan#Beds|the beds]] and [[Notes]].\n"
        );
        assert_eq!(rewritten("Goals/run.md", &next, &moves, &files), None);
    }

    #[test]
    fn a_link_to_what_is_there_stays_as_written() {
        // A page of the old name came back, so the link names it
        let files = ["plan.md", "garden-plan.md"];
        let moves = [("plan.md", "garden-plan.md")];

        assert_eq!(
            rewritten("Notes.md", "See [[plan]].\n", &moves, &files),
            None
        );
    }

    #[test]
    fn links_into_a_moved_database_follow_its_folder() {
        let files = ["chores/database.yaml", "chores/fix-the-gate.md", "Notes.md"];
        let moves = [("Tasks", "chores")];
        let text =
            "Do [[Tasks/fix-the-gate]] in [[Tasks]].\n\n```kioku.view\ndatabase: Tasks\n```\n";

        assert_eq!(
            rewritten("Notes.md", text, &moves, &files).unwrap(),
            "Do [[chores/fix-the-gate]] in [[chores]].\n\n```kioku.view\ndatabase: chores\n```\n"
        );
    }

    #[test]
    fn database_yaml_follows_renamed_rows_templates_and_databases() {
        let files = [
            "Goals/database.yaml",
            "Goals/mend.md",
            "Goals/_templates/weekly.md",
            "Areas/database.yaml",
        ];
        let moves = [
            ("Goals/fix.md", "Goals/mend.md"),
            ("Goals/_templates/daily.md", "Goals/_templates/weekly.md"),
            ("Pillars", "Areas"),
        ];
        let text = "properties:\n  - name: Area\n    type: relation\n    database: Pillars\nviews:\n  - name: Table\n    order: [fix, other]\ntemplates:\n  default: daily\n";

        assert_eq!(
            rewritten("Goals/database.yaml", text, &moves, &files).unwrap(),
            "properties:\n  - name: Area\n    type: relation\n    database: Areas\nviews:\n  - name: Table\n    order: [mend, other]\ntemplates:\n  default: weekly\n"
        );
    }

    #[test]
    fn kioku_yaml_follows_favorites_and_the_top_levels_order() {
        let files = ["kioku.yaml", "garden-plan.md", "Areas/database.yaml"];
        let moves = [("plan.md", "garden-plan.md"), ("Pillars", "Areas")];
        let text = "format: 1\nfavorites:\n  - plan\n  - Pillars\norder: [Pillars, plan]\n";

        assert_eq!(
            rewritten("kioku.yaml", text, &moves, &files).unwrap(),
            "format: 1\nfavorites:\n  - garden-plan\n  - Areas\norder: [Areas, garden-plan]\n"
        );
    }

    #[test]
    fn a_pages_images_follow_a_moved_folder() {
        let files = ["Trips/porto/beach.png", "Trips/porto.md", "Trips.md"];
        let moves = [
            ("Trips/lisbon.md", "Trips/porto.md"),
            ("Trips/lisbon", "Trips/porto"),
        ];

        assert_eq!(
            rewritten(
                "Trips.md",
                "![Beach](Trips/lisbon/beach.png)\n",
                &moves,
                &files
            )
            .unwrap(),
            "![Beach](Trips/porto/beach.png)\n"
        );
    }
}
