//! Names and paths of a workspace's files, one rule for every writer: the window's ops, `kioku mcp`, templates and
//! the importers. Paths are workspace-relative with `/` separators. Nothing here reads the disk: callers pass what a
//! folder holds to `free_name` as `is_taken`.
//!
//! - A page is a file ending in `.md`, in any case, so `Notes.MD` is one too.
//! - A page's title is its file name without `.md`, and `file_name` is the name a title gets. A title's `:` and `/`,
//!   common in titles such as "Q1: plan" or "12V / 230V", are kept as the lookalikes `꞉` and `∕`, which file names
//!   and links can hold; the other characters that break paths or links become spaces (`unkept`).
//! - Names compare without case or accents (`fold`), as macOS disks compare them and as a database's titles are
//!   unique. A page's companion is the folder of the same name beside it, which holds its subpages and images, so a
//!   free name for a page or folder needs its companion's name free too (`free_name`).

use crate::layout::{DATABASE_FILE, HIDDEN_AT_ROOT};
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

/// Whether `path` is a database's file, a `database.yaml` in a folder. One at the top level makes no database.
pub fn is_database_file(path: &str) -> bool {
    return database_of(path).is_some();
}

/// The database whose file `path` is, its folder: `Books` for `Books/database.yaml`
pub fn database_of(path: &str) -> Option<&str> {
    return path
        .strip_suffix(DATABASE_FILE)?
        .strip_suffix('/')
        .filter(|folder| !folder.is_empty());
}

/// The file of the database in `folder`
pub fn database_file(folder: &str) -> String {
    return join(folder, DATABASE_FILE);
}

/// Whether `path` is one of the files at the root the sidebar doesn't list, see `HIDDEN_AT_ROOT`
pub fn is_hidden(path: &str) -> bool {
    return HIDDEN_AT_ROOT.contains(&path);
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

#[cfg(test)]
mod tests {

    #[test]
    fn a_title_keeps_its_colon_and_slash_as_lookalikes_and_names_what_it_cant_keep() {
        assert_eq!(super::file_name("Q1: plan"), "Q1\u{A789} plan");
        assert_eq!(super::file_name("12V / 230V"), "12V \u{2215} 230V");
        assert_eq!(super::file_name("Ideas #1 [draft]?"), "Ideas 1 draft");
        assert_eq!(
            super::unkept("Ideas #1 [draft]? #2"),
            vec!['#', '[', ']', '?']
        );
        assert!(super::unkept("Q1: 12V / 230V").is_empty());
    }

    #[test]
    fn a_database_file_is_database_yaml_in_a_folder() {
        assert_eq!(
            super::database_of("Trips/Places/database.yaml"),
            Some("Trips/Places")
        );
        assert_eq!(
            super::database_file("Trips/Places"),
            "Trips/Places/database.yaml"
        );
        assert!(!super::is_database_file("database.yaml"));
        assert!(!super::is_database_file("Notes/my database.yaml"));
        assert!(!super::is_database_file("Notes/Database.yaml"));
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
}
