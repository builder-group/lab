//! Versions the app saves on its own: what goes into one and the message it gets.
//!
//! A version is a commit of everything not in a version yet. Files agents wrote go into a
//! version of their own, credited to the agent with `Kioku-Agent:` trailers, so the person's edits and an
//! agent's never mix. Outside changes waiting for review are never part of one. The app decides when, at the
//! first natural break: see `VersionsCx` in `src/modules/versions/` and `close_version` in `commands.rs` beside this file.

use crate::environment::git::FileState;
use crate::modules::files::layout::{DATABASE_FILE, SETTINGS_FILE};

/// A version message in plain words, naming up to 3 pages: "Edited Daily 28 Nov, Garden plan and Projects",
/// or "Edited A, B, C and 4 more"
pub fn message(files: &[(&str, FileState)]) -> String {
    let verb = if files.iter().all(|(_, state)| *state == FileState::Added) {
        "Added"
    } else if files.iter().all(|(_, state)| *state == FileState::Deleted) {
        "Removed"
    } else {
        "Edited"
    };
    let mut titles: Vec<String> = Vec::new();
    for (path, _) in files {
        let title = title(path);
        if !titles.contains(&title) {
            titles.push(title);
        }
    }
    let shown = if titles.len() > 3 {
        &titles[..3]
    } else {
        &titles[..]
    };
    let rest = titles.len() - shown.len();
    let list = if rest > 0 {
        format!("{} and {rest} more", shown.join(", "))
    } else {
        join_with_and(shown)
    };
    return format!("{verb} {list}");
}

/// The message of a version that only renames or moves one page: "Renamed Garden plan to Garden notes"
pub fn renamed(from: &str, to: &str) -> String {
    let (old, new) = (title(from), title(to));
    if old == new {
        return format!("Moved {new}");
    }
    return format!("Renamed {old} to {new}");
}

/// A file's name in a version message: a page's title, a dated page as its folder and short date, such as
/// "Daily 28 Nov", and a database's settings as the database
fn title(path: &str) -> String {
    let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
    let folder_name = folder.rsplit('/').next().unwrap_or(folder);
    if name == DATABASE_FILE && !folder.is_empty() {
        return folder_name.to_string();
    }
    if name == SETTINGS_FILE {
        return "workspace settings".to_string();
    }
    let Some(stem) = name.strip_suffix(".md") else {
        return name.to_string();
    };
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

    fn change(path: &str, state: FileState) -> (&str, FileState) {
        return (path, state);
    }

    fn edited<'a>(paths: &[&'a str]) -> Vec<(&'a str, FileState)> {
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
            message(&changes),
            "Edited Daily 28 Nov, Garden plan and Projects"
        );
        assert_eq!(message(&edited(&["Garden plan.md"])), "Edited Garden plan");
        assert_eq!(message(&edited(&["A.md", "B.md"])), "Edited A and B");
    }

    #[test]
    fn says_what_a_rename_or_move_did() {
        assert_eq!(
            renamed("Garden plan.md", "Garden notes.md"),
            "Renamed Garden plan to Garden notes"
        );
        assert_eq!(
            renamed("Garden plan.md", "Archive/Garden plan.md"),
            "Moved Garden plan"
        );
    }

    #[test]
    fn counts_the_rest_after_three() {
        let changes = edited(&["A.md", "B.md", "C.md", "D.md", "E.md", "F.md", "G.md"]);
        assert_eq!(message(&changes), "Edited A, B, C and 4 more");
    }

    #[test]
    fn names_a_page_once_and_says_added_or_removed() {
        let changes = vec![
            change("Reading list/Dune.md", FileState::Added),
            change("Reading list/Dune.md", FileState::Added),
        ];
        assert_eq!(message(&changes), "Added Dune");
        let removed = vec![change("Old.md", FileState::Deleted)];
        assert_eq!(message(&removed), "Removed Old");
        let mixed = vec![
            change("New.md", FileState::Added),
            change("Old.md", FileState::Modified),
        ];
        assert_eq!(message(&mixed), "Edited New and Old");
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
            message(&changes),
            "Edited Reviews W8, photo.png, workspace settings and 1 more"
        );
        assert_eq!(message(&edited(&["2026-11-27.md"])), "Edited 27 Nov");
    }
}
