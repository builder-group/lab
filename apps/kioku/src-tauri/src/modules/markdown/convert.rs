//! `kioku convert-toggles <workspace> [--dry-run]`: turns a workspace's HTML toggles, `<details>` … `</details>`,
//! into `:::toggle` (see `toggles::details_to_toggles`). Each page is written through `pages::apply` as the person's
//! edit, so it is merged, recorded and shown in Changes like typing, and becomes a version when the person saves
//! one. `--dry-run` lists what would change and writes nothing.

use super::toggles;
use crate::modules::files;
use crate::modules::files::names;
use crate::modules::pages::apply::{self, Author, Base, Merge, Op};
use std::path::Path;

#[derive(Debug, Default)]
pub struct Conversion {
    pub pages: Vec<Page>,
}

#[derive(Debug)]
pub struct Page {
    pub path: String,
    /// The toggles turned, by title
    pub titles: Vec<String>,
    /// `<details>` openings left as HTML, see `toggles::Converted`
    pub left: usize,
    /// Why the page wasn't written, when it wasn't
    pub refused: Option<String>,
}

impl Conversion {
    pub fn toggles(&self) -> usize {
        return self.pages.iter().map(|p| p.titles.len()).sum();
    }

    pub fn left(&self) -> usize {
        return self.pages.iter().map(|p| p.left).sum();
    }
}

/// Converts every page of the workspace at `root`, or with `dry_run` only works out what would change
pub fn convert_workspace(root: &Path, dry_run: bool) -> Result<Conversion, String> {
    let mut conversion = Conversion::default();
    for entry in files::list(root)? {
        if entry.is_dir || !names::is_page(&entry.path) {
            continue;
        }
        let Ok(text) = files::read(root, &entry.path) else {
            continue;
        };
        let converted = match toggles::details_to_toggles(&text) {
            Ok(Some(converted)) => converted,
            Ok(None) => continue,
            Err(message) => {
                conversion.pages.push(Page {
                    path: entry.path,
                    titles: Vec::new(),
                    left: 0,
                    refused: Some(message),
                });
                continue;
            }
        };
        let mut page = Page {
            path: entry.path,
            titles: converted.titles,
            left: converted.left,
            refused: None,
        };
        if !dry_run && !page.titles.is_empty() {
            let op = Op::Write {
                path: page.path.clone(),
                text: converted.text,
                base: Base::Text(text),
                merge: Merge::Refuse,
            };
            if let Err(error) = apply::apply_one(root, &Author::You, op) {
                page.refused = Some(error.message);
            }
        }
        conversion.pages.push(page);
    }
    return Ok(conversion);
}

pub fn run_cli(args: &[String]) -> i32 {
    let (root, dry_run) = match args {
        [root] => (root, false),
        [root, flag] if flag == "--dry-run" => (root, true),
        _ => {
            eprintln!("Usage: kioku convert-toggles <workspace folder> [--dry-run]");
            return 2;
        }
    };
    let result = crate::environment::workspace::open(root.clone())
        .map_err(|e| e.message)
        .and_then(|_| crate::environment::workspace::root(root).map_err(|e| e.message))
        .and_then(|root| convert_workspace(&root, dry_run));
    let conversion = match result {
        Ok(conversion) => conversion,
        Err(message) => {
            eprintln!("{message}");
            return 1;
        }
    };
    for page in &conversion.pages {
        let mut line = format!("{}: {} toggles", page.path, page.titles.len());
        if !page.titles.is_empty() {
            line.push_str(&format!(" ({})", page.titles.join(", ")));
        }
        if page.left > 0 {
            line.push_str(&format!(", {} left as HTML", page.left));
        }
        if let Some(reason) = &page.refused {
            line.push_str(&format!(", not written: {reason}"));
        }
        println!("{line}");
    }
    let refused = conversion
        .pages
        .iter()
        .filter(|p| p.refused.is_some())
        .count();
    let changed = conversion
        .pages
        .iter()
        .filter(|p| !p.titles.is_empty() && p.refused.is_none())
        .count();
    println!(
        "{} {} toggles in {changed} pages, {} left as HTML, {refused} pages not written",
        if dry_run { "Would turn" } else { "Turned" },
        conversion.toggles(),
        conversion.left(),
    );
    return i32::from(refused > 0);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::files::commands::read_text;
    use crate::modules::testing::{workspace, write_text};

    #[test]
    fn converts_a_workspace_as_the_persons_edit_after_a_dry_run() {
        let (dir, root) = workspace();
        let page = "# Trip\n\n<details><summary>Packing</summary>\n\n- Tent\n\n</details>\n";
        write_text(root.clone(), "Trip.md".into(), page.into()).unwrap();

        let dry = convert_workspace(dir.path(), true).unwrap();
        assert_eq!(dry.pages.len(), 1);
        assert_eq!(dry.pages[0].titles, ["Packing"]);
        assert_eq!(read_text(root.clone(), "Trip.md".into()).unwrap(), page);

        let done = convert_workspace(dir.path(), false).unwrap();
        assert_eq!(done.toggles(), 1);
        assert_eq!(
            read_text(root.clone(), "Trip.md".into()).unwrap(),
            "# Trip\n\n:::toggle Packing\n- Tent\n:::\n"
        );
        // The person's edit, not a change from outside waiting for review
        assert_eq!(
            crate::modules::testing::origin_of(&root, "Trip.md"),
            Some(crate::modules::files::trust::Origin::You)
        );
    }
}
