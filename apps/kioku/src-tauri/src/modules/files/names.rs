//! Names and paths of a workspace's files, one rule for every writer: the window's ops, `kioku mcp`, templates and
//! the importers. Paths are workspace-relative with `/` separators.
//!
//! - A page is a file ending in `.md`, in any case, so `Notes.MD` is one too.
//! - A page's title is its file name without `.md`, and `file_name` is the name a title gets. A title's `:` and `/`,
//!   common in titles such as "Q1: plan" or "12V / 230V", are kept as the lookalikes `꞉` and `∕`, which file names
//!   and links can hold; the other characters that break paths or links become spaces (`unkept`).
//! - Names compare without case or accents (`fold`), as macOS disks compare them and as a database's titles are
//!   unique. A page's companion is the folder of the same name beside it, which holds its subpages and images, so a
//!   free name for a page or folder needs its companion's name free too (`free_name`).

use std::collections::HashSet;
use std::path::Path;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Long titles are cut to this many bytes, leaving room for ` 2` and `.md` under the 255-byte limit
const MAX_NAME_BYTES: usize = 200;

/// `:` in a title, kept in a file name as the modifier letter colon, which reads the same
pub const COLON: char = '\u{A789}';
/// `/` in a title, kept in a file name as the division slash, which reads the same and isn't a path's separator
pub const SLASH: char = '\u{2215}';

/// A page's file name for its title, without `.md`: NFC, `:` and `/` as their lookalikes `COLON` and `SLASH`, other
/// characters that break paths or wikilinks and control characters as spaces, runs of spaces one, no leading dots,
/// cut to 200 bytes, and "Untitled" for nothing left
pub fn file_name(title: &str) -> String {
    let replaced: String = title.nfc().map(name_char).collect();
    let collapsed = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut name = collapsed.trim_start_matches('.').trim().to_string();
    if name.len() > MAX_NAME_BYTES {
        let mut end = MAX_NAME_BYTES;
        while !name.is_char_boundary(end) {
            end -= 1;
        }
        name.truncate(end);
        name = name.trim_end().to_string();
    }
    return if name.is_empty() {
        "Untitled".to_string()
    } else {
        name
    };
}

/// How `file_name` keeps a title's character
fn name_char(c: char) -> char {
    return match c {
        ':' => COLON,
        '/' => SLASH,
        '\\' | '*' | '?' | '"' | '<' | '>' | '|' | '#' | '^' | '[' | ']' => ' ',
        c if c.is_control() => ' ',
        c => c,
    };
}

/// The characters of `title` a file name can't hold, which `file_name` turns into spaces, each once in the order
/// they come, so the window can say what didn't stay. Control characters, such as a pasted line break, aren't named.
pub fn unkept(title: &str) -> Vec<char> {
    let mut unkept = Vec::new();
    for c in title.nfc() {
        if !c.is_whitespace() && !c.is_control() && name_char(c) == ' ' && !unkept.contains(&c) {
            unkept.push(c);
        }
    }
    return unkept;
}

/// An attachment's file name: its stem like `file_name` but with `:` and `/` as spaces, since a file's name has no
/// title to keep, and its extension in lower case
pub fn asset_name(name: &str) -> String {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && ext.len() <= 8 => (stem, Some(ext)),
        _ => (name, None),
    };
    let stem = file_name(&stem.replace([':', '/'], " "));
    return match ext {
        Some(ext) => format!("{stem}.{}", ext.to_lowercase()),
        None => stem,
    };
}

/// Whether a page's name is what `file_name` gives an empty title: `Untitled`, or `Untitled 2` beside another
pub fn is_untitled(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("Untitled") else {
        return false;
    };
    return rest.is_empty()
        || rest
            .strip_prefix(' ')
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
}

/// Text without case or accents, how names, titles and links compare
pub fn fold(text: &str) -> String {
    return folded(text).collect();
}

/// `fold` without collecting, for comparing in place
pub fn folded(text: &str) -> impl Iterator<Item = char> + '_ {
    return text
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .flat_map(char::to_lowercase);
}

/// Whether `path` is a YAML file, such as a database's settings, in any case
pub fn is_yaml(path: &str) -> bool {
    let extension = name_of(path).rsplit_once('.').map(|(_, e)| e);
    return extension
        .is_some_and(|e| e.eq_ignore_ascii_case("yaml") || e.eq_ignore_ascii_case("yml"));
}

pub fn is_page(path: &str) -> bool {
    return path.len() > 3
        && path.is_char_boundary(path.len() - 3)
        && path[path.len() - 3..].eq_ignore_ascii_case(".md");
}

/// A page's path without `.md`, which is also its companion folder's; other paths as they are
pub fn strip_md(path: &str) -> &str {
    return if is_page(path) {
        &path[..path.len() - 3]
    } else {
        path
    };
}

/// The last part of a path
pub fn name_of(path: &str) -> &str {
    return path.rsplit('/').next().unwrap_or(path);
}

/// The last part of a path, without `.md` for a page
pub fn title_of(path: &str) -> &str {
    return strip_md(name_of(path));
}

/// The folder a path is in, `""` for the top level
pub fn parent(path: &str) -> &str {
    return path
        .rsplit_once('/')
        .map(|(folder, _)| folder)
        .unwrap_or("");
}

pub fn join(folder: &str, name: &str) -> String {
    let folder = folder.trim_matches('/');
    return if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    };
}

/// A free path in `folder` on disk for `name`, a file or, with `is_dir`, a folder, see `free_name`
pub fn free_path(root: &Path, folder: &str, name: &str, is_dir: bool) -> String {
    let taken = taken_in(root, folder);
    return join(folder, &free_name(name, is_dir, |key| taken.contains(key)));
}

/// `name`, or with ` 2`, ` 3` and on added before its extension, the first that is free along with its companion: a
/// page's folder of the same name, or a folder's page. `is_taken` gets each name folded.
pub fn free_name(name: &str, is_dir: bool, is_taken: impl Fn(&str) -> bool) -> String {
    let (stem, extension) = split_extension(name, is_dir);
    return first_free(is_dir, is_taken, |n| match n {
        1 => name.to_string(),
        n => format!("{stem} {n}{extension}"),
    });
}

/// A free name for a copy of the file `name` beside it, marked with `label`: `Plan (other device).md`, then
/// `Plan (other device 2).md`, free along with its companion like `free_name`
pub fn copy_name(name: &str, label: &str, is_taken: impl Fn(&str) -> bool) -> String {
    let (stem, extension) = split_extension(name, false);
    return first_free(false, is_taken, |n| match n {
        1 => format!("{stem} ({label}){extension}"),
        n => format!("{stem} ({label} {n}){extension}"),
    });
}

/// A name's stem and its extension with the dot: `.md` for a page in any case, none for a folder
fn split_extension(name: &str, is_dir: bool) -> (&str, &str) {
    if is_dir {
        return (name, "");
    }
    if is_page(name) {
        return name.split_at(name.len() - 3);
    }
    return match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    };
}

/// The first of `candidate(1)`, `candidate(2)` and on that is free along with its companion
fn first_free(
    is_dir: bool,
    is_taken: impl Fn(&str) -> bool,
    candidate: impl Fn(usize) -> String,
) -> String {
    for n in 1.. {
        let candidate = candidate(n);
        let is_free = !is_taken(&fold(&candidate))
            && companion(&candidate, is_dir).is_none_or(|companion| !is_taken(&fold(&companion)));
        if is_free {
            return candidate;
        }
    }
    unreachable!("some name is free");
}

/// The name of what belongs with a page or folder named `name`: a page's folder of the same name, or a folder's
/// page. `None` for other files.
pub fn companion(name: &str, is_dir: bool) -> Option<String> {
    return if is_dir {
        Some(format!("{name}.md"))
    } else if is_page(name) {
        Some(strip_md(name).to_string())
    } else {
        None
    };
}

/// The names of what is in `folder` on disk, folded, hidden files included. Empty for a folder that isn't there.
pub fn taken_in(root: &Path, folder: &str) -> HashSet<String> {
    let Ok(entries) = std::fs::read_dir(root.join(folder)) else {
        return HashSet::new();
    };
    return entries
        .flatten()
        .map(|entry| fold(&entry.file_name().to_string_lossy()))
        .collect();
}

#[cfg(test)]
mod tests {
    use crate::modules::agents::mcp::{self, CreatePageArgs};
    use crate::modules::import::import_notion;
    use crate::modules::pages::apply::Author;
    use crate::modules::pages::commands::create_page;
    use crate::modules::templates::{self, FromTemplate};
    use crate::modules::testing::{agent, write_text};
    use std::fs;

    #[test]
    fn a_title_keeps_its_colon_and_slash_as_lookalikes_and_names_what_it_cant_keep() {
        assert_eq!(super::file_name("Q1: plan"), "Q1\u{A789} plan");
        assert_eq!(super::file_name("12V / 230V"), "12V \u{2215} 230V");
        assert_eq!(super::file_name("Ideas #1 [draft]?"), "Ideas 1 draft");
        assert_eq!(super::unkept("Ideas #1 [draft]? #2"), vec!['#', '[', ']', '?']);
        assert!(super::unkept("Q1: 12V / 230V").is_empty());
    }

    #[test]
    fn a_copy_takes_a_name_free_in_any_case_with_its_companion() {
        let taken = |names: &[&str]| -> std::collections::HashSet<String> {
            return names.iter().map(|name| super::fold(name)).collect();
        };
        let copy = |name: &str, names: &[&str]| {
            let taken = taken(names);
            return super::copy_name(name, "other device", |key| taken.contains(key));
        };

        assert_eq!(copy("Plan.MD", &[]), "Plan (other device).MD");
        assert_eq!(
            copy("Plan.md", &["plan (other device).md"]),
            "Plan (other device 2).md"
        );
        assert_eq!(
            copy("Plan.md", &["Plan (other device)"]),
            "Plan (other device 2).md"
        );
        assert_eq!(copy("photo.png", &[]), "photo (other device).png");
    }

    /// Titles and the one name every writer gives them, in a folder that has `Café.md`
    fn titles() -> Vec<(String, String)> {
        let long = "é".repeat(150);
        return [
            ("Ame\u{301}lie", "Amélie"),
            ("Tab\there\u{7}bell", "Tab here bell"),
            ("Q1/Q2 plan", "Q1\u{2215}Q2 plan"),
            ("Plan: Q4?", "Plan\u{A789} Q4"),
            ("..[[Draft]] #1", "Draft 1"),
            (long.as_str(), &"é".repeat(100)),
            ("cafe", "cafe 2"),
        ]
        .into_iter()
        .map(|(title, name)| (title.to_string(), name.to_string()))
        .collect();
    }

    fn workspace() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::environment::workspace::init(dir.path()).unwrap();
        let write = |path: &str, text: &str| write_text(root.clone(), path.into(), text.into());
        write("Notes/database.yaml", "properties: []\n").unwrap();
        write("Notes/Café.md", "x\n").unwrap();
        write("Templates/Notes/Idea.md", "An idea\n").unwrap();
        return (dir, root);
    }

    #[test]
    fn every_writer_names_a_page_for_its_title_the_same_way() {
        // The window's New and Duplicate
        let (_dir, root) = workspace();
        for (title, name) in titles() {
            let made =
                create_page(root.clone(), "Notes".into(), title, String::new(), None).unwrap();
            assert_eq!(made, format!("Notes/{name}.md"));
        }

        // A template's row
        let (dir, _root) = workspace();
        for (title, name) in titles() {
            let args = FromTemplate {
                database: "Notes".into(),
                template: Some("Idea".into()),
                title: Some(title),
                ..FromTemplate::default()
            };
            let today = chrono::NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
            let made = templates::create_from_template(dir.path(), &Author::You, args, today);
            assert_eq!(made.unwrap().path, format!("Notes/{name}.md"));
        }

        // An agent's page in a database, which is refused a title the database has rather than given ` 2`
        let (dir, _root) = workspace();
        for (title, name) in titles() {
            let args = CreatePageArgs {
                path: None,
                database: Some("Notes".into()),
                title: Some(title),
                properties: None,
                body: None,
                reason: "Add it".into(),
                summary: None,
            };
            let made = mcp::create_page(dir.path(), &agent("s1"), args);
            if name == "cafe 2" {
                assert!(made
                    .unwrap_err()
                    .contains("Notes already has a page called Café"));
            } else {
                made.unwrap();
                assert!(
                    dir.path().join(format!("Notes/{name}.md")).is_file(),
                    "{name}"
                );
            }
        }
        // A title with `/` stays in the database rather than making a folder
        assert!(!dir.path().join("Notes/Q1").exists());

        // The Notion import, which reads a page's title from its `# ` line
        let (dir, _root) = workspace();
        let export = tempfile::tempdir().unwrap();
        for (i, (title, _)) in titles().iter().enumerate() {
            let file = export.path().join(format!("Page {i} 2b{i:030}.md"));
            fs::write(file, format!("# {title}\n\nText\n")).unwrap();
        }
        fs::rename(dir.path().join("Notes/Café.md"), dir.path().join("Café.md")).unwrap();
        import_notion(dir.path(), export.path(), &|_| {}).unwrap();
        for (_, name) in titles() {
            assert!(dir.path().join(format!("{name}.md")).is_file(), "{name}");
        }
    }
}
