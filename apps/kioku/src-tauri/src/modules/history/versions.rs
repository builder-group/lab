//! Versions the app saves on its own: what goes into one and the message it gets.
//!
//! A version is a commit of everything not in a version yet. Files agents wrote go into a
//! version of their own, credited to the agent with `Kioku-Agent:` trailers, so the person's edits and an
//! agent's never mix. Outside changes waiting for review are never part of one. The app decides when, at the
//! first natural break: see `VersionsCx` in `src/modules/versions/` and `close_version` in `commands.rs` beside this file.

use crate::environment::git::FileState;
use kioku_format::layout::SETTINGS_FILE;
use kioku_format::names;

/// What a version did to a file, in the words Changes and History show beside it
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    New,
    Edited,
    Renamed,
    Deleted,
}

impl From<FileState> for Kind {
    fn from(state: FileState) -> Self {
        return match state {
            FileState::Added => Kind::New,
            FileState::Modified => Kind::Edited,
            FileState::Deleted => Kind::Deleted,
        };
    }
}

impl Kind {
    fn word(self) -> &'static str {
        return match self {
            Kind::New => "New",
            Kind::Edited => "Edited",
            Kind::Renamed => "Renamed",
            Kind::Deleted => "Deleted",
        };
    }
}

/// A version message in plain words, with the words Changes uses, naming up to 3 pages: "Edited Daily 28 Nov,
/// Garden plan and Projects", "New Daily 30 Nov, edited Life Hub" or "Edited A, B, C and 4 more"
/// `titles` gives a file's title, such as a page's `title:` or a database's, `None` for one it can't read.
pub fn message(files: &[(&str, Kind)], titles: &dyn Fn(&str) -> Option<String>) -> String {
    // Each title once, new pages first, then edited, renamed and deleted ones
    let titles_of = titles;
    let mut shown_titles: Vec<(Kind, String)> = Vec::new();
    for kind in [Kind::New, Kind::Edited, Kind::Renamed, Kind::Deleted] {
        for (path, _) in files.iter().filter(|(_, k)| *k == kind) {
            let title = title(path, titles_of);
            if !shown_titles.iter().any(|(_, t)| *t == title) {
                shown_titles.push((kind, title));
            }
        }
    }
    let shown = &shown_titles[..shown_titles.len().min(3)];
    let rest = shown_titles.len() - shown.len();
    let mut groups: Vec<(Kind, Vec<String>)> = Vec::new();
    for (kind, title) in shown {
        match groups.last_mut() {
            Some((last, list)) if last == kind => list.push(title.clone()),
            _ => groups.push((*kind, vec![title.clone()])),
        }
    }
    let count = groups.len();
    let parts: Vec<String> = groups
        .iter()
        .enumerate()
        .map(|(i, (kind, list))| {
            let word = if i == 0 {
                kind.word().to_string()
            } else {
                kind.word().to_lowercase()
            };
            // "A, B, C and 4 more" rather than "A, B and C and 4 more"
            let names = if rest > 0 && i == count - 1 {
                list.join(", ")
            } else {
                join_with_and(list)
            };
            return format!("{word} {names}");
        })
        .collect();
    let text = parts.join(", ");
    if rest > 0 {
        return format!("{text} and {rest} more");
    }
    return text;
}

/// The message of a version that only renames or moves one page: "Renamed Garden plan to Garden notes", by the
/// titles `titles` gives the old and new paths
pub fn renamed(from: &str, to: &str, titles: &dyn Fn(&str) -> Option<String>) -> String {
    let (old, new) = (title(from, titles), title(to, titles));
    if old == new {
        return format!("Moved {new}");
    }
    return format!("Renamed {old} to {new}");
}

/// A file's name in a version message: a page's title, a dated page as its folder and short date, such as
/// "Daily 28 Nov", and a database's settings as the database. A file `titles` gives no title is named by its file
/// name.
fn title(path: &str, titles: &dyn Fn(&str) -> Option<String>) -> String {
    let (folder, name) = (names::parent(path), names::name_of(path));
    let folder_name = titles(folder).unwrap_or_else(|| names::name_of(folder).to_string());
    if names::is_database_file(path) {
        return titles(path).unwrap_or(folder_name);
    }
    if name == SETTINGS_FILE {
        return "workspace settings".to_string();
    }
    if !names::is_page(name) {
        return name.to_string();
    }
    let title = titles(path).unwrap_or_else(|| names::strip_md(name).to_string());
    let stem = title.as_str();
    // A dated name keeps what follows it in brackets, such as Keep both's "2026-11-28 (other device)"
    let (dated, suffix) = stem
        .split_once(" (")
        .map_or((stem, ""), |(dated, _)| (dated, &stem[dated.len()..]));
    let Some(short) = short_date(dated).map(|short| format!("{short}{suffix}")) else {
        return stem.to_string();
    };
    if folder.is_empty() {
        return short;
    }
    return format!("{folder_name} {short}");
}

/// "28 Nov" for `2026-11-28`, "W48" for `2026-W48`
fn short_date(stem: &str) -> Option<String> {
    if let Ok(date) = chrono::NaiveDate::parse_from_str(stem, "%Y-%m-%d") {
        return Some(date.format("%-d %b").to_string());
    }
    let (year, week) = stem.split_once("-W")?;
    let is_week = year.len() == 4
        && year.chars().all(|c| c.is_ascii_digit())
        && (1..=2).contains(&week.len())
        && week.chars().all(|c| c.is_ascii_digit());
    return is_week.then(|| format!("W{}", week.trim_start_matches('0')));
}

fn join_with_and(items: &[String]) -> String {
    return match items {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A message of files named by their file names, as for files with no title to read
    fn message_of(files: &[(&str, Kind)]) -> String {
        return message(files, &|_| None);
    }

    fn renamed_of(from: &str, to: &str) -> String {
        return renamed(from, to, &|_| None);
    }

    #[test]
    fn a_page_is_named_by_its_title_and_a_database_by_its() {
        let titles = |path: &str| match path {
            "garden-plan.md" => Some("Garden plan".to_string()),
            "reading-list" | "reading-list/database.yaml" => Some("Reading list".to_string()),
            "journal/2026-11-28.md" => Some("2026-11-28".to_string()),
            "journal" => Some("Journal".to_string()),
            _ => None,
        };
        let files = [
            ("garden-plan.md", Kind::Edited),
            ("reading-list/database.yaml", Kind::Edited),
            ("journal/2026-11-28.md", Kind::Edited),
        ];
        assert_eq!(
            message(&files, &titles),
            "Edited Garden plan, Reading list and Journal 28 Nov"
        );
    }

    fn change(path: &str, state: FileState) -> (&str, Kind) {
        return (path, Kind::from(state));
    }

    fn edited<'a>(paths: &[&'a str]) -> Vec<(&'a str, Kind)> {
        return paths
            .iter()
            .map(|p| change(p, FileState::Modified))
            .collect();
    }

    #[test]
    fn names_up_to_three_pages() {
        let changes = edited(&[
            "Daily/2026-11-28.md",
            "Garden plan.md",
            "Projects/database.yaml",
        ]);
        assert_eq!(
            message_of(&changes),
            "Edited Daily 28 Nov, Garden plan and Projects"
        );
        assert_eq!(
            message_of(&edited(&["Garden plan.md"])),
            "Edited Garden plan"
        );
        assert_eq!(message_of(&edited(&["A.md", "B.md"])), "Edited A and B");
    }

    #[test]
    fn says_what_a_rename_or_move_did() {
        assert_eq!(
            renamed_of("Garden plan.md", "Garden notes.md"),
            "Renamed Garden plan to Garden notes"
        );
        assert_eq!(
            renamed_of("Garden plan.md", "Archive/Garden plan.md"),
            "Moved Garden plan"
        );
    }

    #[test]
    fn counts_the_rest_after_three() {
        let changes = edited(&["A.md", "B.md", "C.md", "D.md", "E.md", "F.md", "G.md"]);
        assert_eq!(message_of(&changes), "Edited A, B, C and 4 more");
    }

    // Changes calls a page New, Edited, Renamed or Deleted, and a version's name says the same
    #[test]
    fn names_a_page_once_in_the_words_changes_uses() {
        let changes = vec![
            change("Reading list/Dune.md", FileState::Added),
            change("Reading list/Dune.md", FileState::Added),
        ];
        assert_eq!(message_of(&changes), "New Dune");
        let removed = vec![change("Old.md", FileState::Deleted)];
        assert_eq!(message_of(&removed), "Deleted Old");
        let mixed = vec![
            change("Life Hub.md", FileState::Modified),
            change("Daily/2026-11-30.md", FileState::Added),
            change("Daily Tracking/2026-11-30.md", FileState::Added),
            ("Garden notes.md", Kind::Renamed),
            change("Old.md", FileState::Deleted),
        ];
        assert_eq!(
            message_of(&mixed),
            "New Daily 30 Nov and Daily Tracking 30 Nov, edited Life Hub and 2 more"
        );
        assert_eq!(
            message_of(&mixed[..3]),
            "New Daily 30 Nov and Daily Tracking 30 Nov, edited Life Hub"
        );
    }

    #[test]
    fn names_weeks_files_and_settings() {
        let changes = edited(&[
            "Reviews/2026-W08.md",
            "Garden/photo.png",
            "kioku.yaml",
            "2026-11-27.md",
        ]);
        assert_eq!(
            message_of(&changes),
            "Edited Reviews W8, photo.png, workspace settings and 1 more"
        );
        assert_eq!(message_of(&edited(&["2026-11-27.md"])), "Edited 27 Nov");
    }
}
