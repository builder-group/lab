//! Names and paths of a workspace's files, one rule for every writer: the window's ops, `kioku mcp`, templates and
//! the importers. Paths are workspace-relative with `/` separators. Nothing here reads the disk: callers pass what a
//! folder holds to `free_name` as `is_taken`. The rules are the format spec's "Names".
//!
//! - A page is a file ending in `.md`, in any case, so `Notes.MD` is one too. Its title is data, read by `title`;
//!   its file name is made from the title in the workspace's naming style (`file_name`), a slug: `garden-plan.md`.
//! - A page's name is its file name without `.md`, and it holds the folder of that name too, its companion, which
//!   holds its subpages and images. So two names clash when they are the same without `.md` (`name_key`), and a
//!   name clashes with Windows' reserved device names (`is_reserved`).
//! - Names compare after NFC and Unicode's simple case folding, never folding accents (`fold`).

use crate::layout::{DATABASE_FILE, HIDDEN_AT_ROOT};
use unicode_general_category::{get_general_category, GeneralCategory};
use unicode_normalization::UnicodeNormalization;

/// A name is cut to this many bytes, leaving room for `-2` and `.md` under the disk's 255
const MAX_NAME_BYTES: usize = 100;

/// The name of a page or database whose title is empty, or whose title keeps no letter or digit
pub const UNTITLED: &str = "untitled";

/// How a workspace names a file from its title. Kioku has one style, the slug. Another, such as a title's own
/// letters, would be a workspace option, and the update step would rename the workspace's files to it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum NameStyle {
    /// `garden-plan` for "Garden plan": letters and digits in lower case, everything else a `-`
    #[default]
    Slug,
}

/// The name a title gets in `style`, without an extension: for a page add `.md`, for a database's folder nothing.
/// The one derivation from a title to a name, which every writer asks.
pub fn file_name(title: &str, style: NameStyle) -> String {
    return match style {
        NameStyle::Slug => slug(title),
    };
}

/// The format spec's slug: NFC and the simple lowercase mapping; the characters of the general categories L, M and Nd
/// kept, every other one a `-`, runs of `-` one and none at the ends; NFC again; cut to 100 bytes at a character
/// boundary; `untitled` for nothing left
fn slug(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    for c in title.nfc().map(simple_lowercase) {
        if is_kept(c) {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
    }
    let mut name: String = out.trim_end_matches('-').nfc().collect();
    if name.len() > MAX_NAME_BYTES {
        let mut end = MAX_NAME_BYTES;
        while !name.is_char_boundary(end) {
            end -= 1;
        }
        name.truncate(end);
        name.truncate(name.trim_end_matches('-').len());
    }
    return if name.is_empty() {
        UNTITLED.to_string()
    } else {
        name
    };
}

/// Whether a slug keeps the character: a letter, a mark or a decimal digit
fn is_kept(c: char) -> bool {
    use GeneralCategory::*;
    return matches!(
        get_general_category(c),
        UppercaseLetter
            | LowercaseLetter
            | TitlecaseLetter
            | ModifierLetter
            | OtherLetter
            | NonspacingMark
            | SpacingMark
            | EnclosingMark
            | DecimalNumber
    );
}

/// Unicode's simple lowercase mapping: Rust's full mapping, which differs only for `İ`, whose simple mapping is `i`
fn simple_lowercase(c: char) -> char {
    if c == '\u{130}' {
        return 'i';
    }
    let mut lower = c.to_lowercase();
    return match (lower.next(), lower.next()) {
        (Some(one), None) => one,
        _ => c,
    };
}

/// An attachment's file name: the slug of its name without the extension, then the extension in lower case, as
/// `Beach Day.PNG` is `beach-day.png`
pub fn asset_name(name: &str, style: NameStyle) -> String {
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() && extension.len() <= 8 => {
            (stem, Some(extension))
        }
        _ => (name, None),
    };
    let stem = file_name(stem, style);
    return match extension {
        Some(extension) => format!("{stem}.{}", extension.to_lowercase()),
        None => stem,
    };
}

/// A name or title as names compare: NFC, then Unicode's simple case folding. Accents stay, so `がっこう` and `かっこう`
/// are two names.
pub fn fold(text: &str) -> String {
    return folded(text).collect();
}

/// `fold` without collecting, for comparing in place
pub fn folded(text: &str) -> impl Iterator<Item = char> + '_ {
    return text.nfc().map(simple_case_fold);
}

/// Whether two names are the same name, see `fold`
pub fn same(a: &str, b: &str) -> bool {
    return folded(a).eq(folded(b));
}

/// Unicode's simple case folding (CaseFolding.txt, statuses C and S). It is the simple lowercase mapping except for
/// the characters below: those that fold without having a lowercase, Cherokee, which folds to its capitals, and
/// `İ`, which has only a Turkic folding and so stays.
fn simple_case_fold(c: char) -> char {
    return match c {
        '\u{B5}' => '\u{3BC}',
        '\u{17F}' => 's',
        '\u{345}' | '\u{1FBE}' => '\u{3B9}',
        '\u{3C2}' => '\u{3C3}',
        '\u{3D0}' => '\u{3B2}',
        '\u{3D1}' => '\u{3B8}',
        '\u{3D5}' => '\u{3C6}',
        '\u{3D6}' => '\u{3C0}',
        '\u{3F0}' => '\u{3BA}',
        '\u{3F1}' => '\u{3C1}',
        '\u{3F5}' => '\u{3B5}',
        '\u{1C80}' => '\u{432}',
        '\u{1C81}' => '\u{434}',
        '\u{1C82}' => '\u{43E}',
        '\u{1C83}' => '\u{441}',
        '\u{1C84}' | '\u{1C85}' => '\u{442}',
        '\u{1C86}' => '\u{44A}',
        '\u{1C87}' => '\u{463}',
        '\u{1C88}' => '\u{A64B}',
        '\u{1E9B}' => '\u{1E61}',
        '\u{1FD3}' => '\u{390}',
        '\u{1FE3}' => '\u{3B0}',
        '\u{FB05}' => '\u{FB06}',
        '\u{130}' => c,
        '\u{13A0}'..='\u{13F5}' => c,
        '\u{13F8}'..='\u{13FD}' => char::from_u32(c as u32 - 8).unwrap_or(c),
        '\u{AB70}'..='\u{ABBF}' => char::from_u32(c as u32 - 0xAB70 + 0x13A0).unwrap_or(c),
        c => simple_lowercase(c),
    };
}

/// What a name clashes by: a page's name without `.md`, which its folder of subpages shares, folded. `Garden.md`,
/// `garden` and `GARDEN.MD` have one key, `garden.png` another.
pub fn name_key(name: &str) -> String {
    return fold(strip_md(name));
}

/// Whether a name is one of Windows' reserved device names, which no file there can have, with any extension:
/// `con`, `prn`, `aux`, `nul`, `com0` to `com9` and `lpt0` to `lpt9`
pub fn is_reserved(name: &str) -> bool {
    let stem = fold(name.split('.').next().unwrap_or(name));
    return match stem.as_str() {
        "con" | "prn" | "aux" | "nul" => true,
        _ => {
            let device = stem
                .strip_prefix("com")
                .or_else(|| stem.strip_prefix("lpt"));
            device
                .is_some_and(|digit| digit.len() == 1 && digit.bytes().all(|b| b.is_ascii_digit()))
        }
    };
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

/// The database whose file `path` is, its folder: `books` for `books/database.yaml`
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

/// The last part of a path, without `.md` for a page: a page's name, which links by file name use
pub fn stem_of(path: &str) -> &str {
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

/// `name`, or with `-2`, `-3` and on added before its extension, the first that doesn't clash: whose `name_key`
/// `is_taken` doesn't hold and that isn't reserved (`is_reserved`). A page's key is its folder's too, so a new page
/// never takes over a folder that isn't its own. `is_dir` says `name` is a folder's, which has no extension.
pub fn free_name(name: &str, is_dir: bool, is_taken: impl Fn(&str) -> bool) -> String {
    let (stem, extension) = split_extension(name, is_dir);
    return first_free(is_taken, |n| match n {
        1 => name.to_string(),
        n => format!("{stem}-{n}{extension}"),
    });
}

/// A free name for a copy of the file `name` beside it, marked with `label`: `plan-other-device.md`, then
/// `plan-other-device-2.md`, free like `free_name`
pub fn copy_name(name: &str, label: &str, is_taken: impl Fn(&str) -> bool) -> String {
    let (stem, extension) = split_extension(name, false);
    let label = file_name(label, NameStyle::Slug);
    return first_free(is_taken, |n| match n {
        1 => format!("{stem}-{label}{extension}"),
        n => format!("{stem}-{label}-{n}{extension}"),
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

/// The first of `candidate(1)`, `candidate(2)` and on that doesn't clash
fn first_free(is_taken: impl Fn(&str) -> bool, candidate: impl Fn(usize) -> String) -> String {
    for n in 1.. {
        let candidate = candidate(n);
        if !is_taken(&name_key(&candidate)) && !is_reserved(&candidate) {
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
    use super::*;
    use std::collections::HashSet;

    fn slug(title: &str) -> String {
        return file_name(title, NameStyle::Slug);
    }

    #[test]
    fn a_title_gets_the_slugs_of_the_specs_table() {
        let table = [
            ("Garden plan", "garden-plan"),
            ("Q1: plan", "q1-plan"),
            ("C# notes", "c-notes"),
            ("日本語のページ", "日本語のページ"),
            ("हिन्दी", "हिन्दी"),
            ("İstanbul", "istanbul"),
            ("2026-12-01", "2026-12-01"),
            ("", "untitled"),
        ];
        for (title, name) in table {
            assert_eq!(slug(title), name, "{title}");
        }
    }

    #[test]
    fn a_slug_keeps_letters_marks_and_digits_and_joins_the_rest_with_one_dash() {
        assert_eq!(slug("  --Ideas #1 [draft]?-- "), "ideas-1-draft");
        assert_eq!(slug("12V / 230V"), "12v-230v");
        // A decomposed accent is composed, and kept
        assert_eq!(slug("Ame\u{301}lie"), "amélie");
        // An emoji or a symbol alone leaves nothing, and so does a number that isn't a decimal digit
        assert_eq!(slug("🌱"), "untitled");
        assert_eq!(slug("½ ⅷ"), "untitled");
        assert_eq!(slug("Tab\there\u{7}bell"), "tab-here-bell");
    }

    #[test]
    fn a_long_slug_is_cut_at_a_character_within_100_bytes() {
        let name = slug(&"é".repeat(150));
        assert_eq!(name, "é".repeat(50));
        // A cut that ends at a dash drops it
        let words = slug(&format!("{} b", "a".repeat(99)));
        assert_eq!(words, "a".repeat(99));
    }

    #[test]
    fn an_attachment_is_a_slug_with_its_extension_in_lower_case() {
        assert_eq!(
            asset_name("Beach Day.PNG", NameStyle::Slug),
            "beach-day.png"
        );
        assert_eq!(
            asset_name("Q1: report.pdf", NameStyle::Slug),
            "q1-report.pdf"
        );
        assert_eq!(asset_name(".hidden", NameStyle::Slug), "hidden");
        assert_eq!(asset_name("notes", NameStyle::Slug), "notes");
    }

    #[test]
    fn names_compare_after_nfc_and_simple_case_folding_not_accents() {
        assert!(same("Garden-Plan", "garden-plan"));
        assert!(same("Ame\u{301}lie", "amélie"));
        assert!(same("ΣΑΣ", "σας"));
        assert!(same("Straße", "STRAẞE"));
        assert!(!same("café", "cafe"));
        assert!(!same("がっこう", "かっこう"));
        // Simple folding never maps one character to two
        assert!(!same("Straße", "strasse"));
        assert!(same("Ꭰ", "ꭰ"));
    }

    #[test]
    fn a_name_clashes_with_a_file_or_folder_of_the_same_name_and_windows_device_names() {
        let free = |name: &str, is_dir: bool, there: &[&str]| {
            let taken: HashSet<String> = there.iter().map(|n| name_key(n)).collect();
            return free_name(name, is_dir, |key| taken.contains(key));
        };
        assert_eq!(free("garden-plan.md", false, &[]), "garden-plan.md");
        assert_eq!(
            free("garden-plan.md", false, &["garden-plan"]),
            "garden-plan-2.md"
        );
        assert_eq!(
            free("garden-plan.md", false, &["Garden-Plan.MD"]),
            "garden-plan-2.md"
        );
        assert_eq!(
            free(
                "garden-plan.md",
                false,
                &["garden-plan.md", "garden-plan-2"]
            ),
            "garden-plan-3.md"
        );
        // A folder clashes with a page of its name, and an attachment only with its own name
        assert_eq!(free("trips", true, &["trips.md"]), "trips-2");
        assert_eq!(
            free("beach.png", false, &["beach.md", "beach"]),
            "beach.png"
        );
        assert_eq!(free("beach.png", false, &["beach.png"]), "beach-2.png");
        // Windows' device names, with any extension
        assert_eq!(free("con.md", false, &[]), "con-2.md");
        assert_eq!(free("lpt1", true, &[]), "lpt1-2");
        assert_eq!(free("aux.png", false, &[]), "aux-2.png");
        assert_eq!(free("com10.md", false, &[]), "com10.md");
        assert_eq!(free("console.md", false, &[]), "console.md");
        assert_eq!(free("naïve.md", false, &[]), "naïve.md");
    }

    #[test]
    fn a_database_file_is_database_yaml_in_a_folder() {
        assert_eq!(
            database_of("trips/places/database.yaml"),
            Some("trips/places")
        );
        assert_eq!(database_file("trips/places"), "trips/places/database.yaml");
        assert!(!is_database_file("database.yaml"));
        assert!(!is_database_file("notes/my database.yaml"));
        assert!(!is_database_file("notes/Database.yaml"));
    }

    #[test]
    fn a_copy_takes_a_free_slug_marked_with_its_label() {
        let copy = |name: &str, there: &[&str]| {
            let taken: HashSet<String> = there.iter().map(|n| name_key(n)).collect();
            return copy_name(name, "other device", |key| taken.contains(key));
        };
        assert_eq!(copy("plan.MD", &[]), "plan-other-device.MD");
        assert_eq!(
            copy("plan.md", &["plan-other-device.md"]),
            "plan-other-device-2.md"
        );
        assert_eq!(copy("photo.png", &[]), "photo-other-device.png");
    }
}
