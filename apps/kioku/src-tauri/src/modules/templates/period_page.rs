//! A repeat's page for a period, found by its date rather than its name.
//!
//! A period's page is the row whose date property spans the period: the day for a day, Monday to Sunday for a week.
//! Names can't tell, since the person may rename a page, such as "30.11 - 06.12 <<" while its review is open. A page
//! at the period's name counts when its date starts on the period's first day or it has none, such as one synced from
//! another device before its properties were filled in. For a week or longer, a row dated just the period's first day
//! counts too, as one made by hand often is, unless the database also repeats daily: there that day is a daily page,
//! so Monday's page is never taken for the week's.

use crate::modules::database::dates;
use crate::modules::database::definition::Period;
use crate::modules::files::names::free_path;
use crate::modules::templates::periods::{self, Occurrence};
use chrono::NaiveDate;
use kioku_format::frontmatter;
use kioku_format::names::{self, file_name, NameStyle};
use serde_json::{Map, Value};
use std::io::{BufRead, BufReader};
use std::path::Path;

/// Where a period's page of a database is
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    /// Workspace-relative
    pub path: String,
    /// False when the page isn't made yet; `path` is then the free name it gets
    pub is_there: bool,
}

/// The page of the database at `folder` for the period of `occurrence`, named by `occurrence.title`'s words when it is made.
/// `date_property` is the database's first date property, which a page's period is read from, and `repeats_daily`
/// whether the database has a daily repeat, whose pages are dated a single day.
pub fn find(
    root: &Path,
    folder: &str,
    date_property: Option<&str>,
    every: Period,
    repeats_daily: bool,
    occurrence: &Occurrence,
) -> Found {
    let span = periods::range(every, occurrence.day);
    let words =
        kioku_format::title::words_alone(&occurrence.title, kioku_format::title::Days::Written);
    let name = format!("{}.md", file_name(&words, NameStyle::Slug));
    let path = format!("{folder}/{name}");
    let days = |path: &str| -> Option<(NaiveDate, NaiveDate)> {
        let value = head_properties(&root.join(path)).remove(date_property?)?;
        return Some(dates::from_json(&value)?.days());
    };
    if root.join(&path).exists() && days(&path).is_none_or(|(start, _)| start == span.0) {
        return Found {
            path,
            is_there: true,
        };
    }
    if date_property.is_some() {
        let takes_first_day = every != Period::Day && !repeats_daily;
        let mut on_first_day = None;
        for row in rows(root, folder) {
            match days(&row) {
                Some(dated) if dated == span => {
                    return Found {
                        path: row,
                        is_there: true,
                    }
                }
                Some(dated) if takes_first_day && dated == (span.0, span.0) => {
                    on_first_day.get_or_insert(row);
                }
                _ => {}
            }
        }
        if let Some(path) = on_first_day {
            return Found {
                path,
                is_there: true,
            };
        }
    }
    return Found {
        path: free_path(root, folder, &name, false),
        is_there: false,
    };
}

/// The pages directly in a folder, a database's rows, by path
fn rows<'a>(root: &'a Path, folder: &'a str) -> impl Iterator<Item = String> + 'a {
    let entries = std::fs::read_dir(root.join(folder))
        .into_iter()
        .flatten()
        .flatten();
    return entries.filter_map(move |entry| {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_row = names::is_page(&name)
            && !name.starts_with('.')
            && entry.file_type().is_ok_and(|t| t.is_file());
        return is_row.then(|| format!("{folder}/{name}"));
    });
}

/// A page's properties, reading no further than its frontmatter, so a database of thousands of long pages is read
/// quickly. A page without frontmatter, or with frontmatter that doesn't read, has none.
fn head_properties(path: &Path) -> Map<String, Value> {
    let Ok(file) = std::fs::File::open(path) else {
        return Map::new();
    };
    let mut head = String::new();
    for (index, line) in BufReader::new(file).lines().enumerate() {
        let Ok(line) = line else {
            return Map::new();
        };
        let line = if index == 0 {
            line.trim_start_matches('\u{feff}').to_string()
        } else {
            line
        };
        let is_mark = line.trim_end() == "---";
        head.push_str(&line);
        head.push('\n');
        if index == 0 && !is_mark {
            return Map::new();
        }
        if index > 0 && is_mark {
            return frontmatter::read(&head).unwrap_or_default();
        }
    }
    return Map::new();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::database::definition::Repeat;
    use crate::modules::testing::write_text;

    fn day(text: &str) -> chrono::NaiveDate {
        return chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    #[test]
    fn a_periods_page_is_found_by_its_date_before_its_name() {
        // Prepare: last week's page renamed while open, and a page at this week's name dated another week
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::modules::testing::opened(dir.path());
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Weeks/database.yaml",
            "properties:\n  - name: Span\n    type: date\n",
        );
        write(
            "Weeks/23.11 - 29.11 <<.md",
            "---\nSpan: { start: 2026-11-23, end: 2026-11-29 }\n---\n",
        );
        write(
            "Weeks/2026-w49.md",
            "---\nSpan: { start: 2020-11-30, end: 2020-12-06 }\n---\n",
        );
        write("Weeks/Undated.md", "Long notes\n");
        let repeat = Repeat {
            template: String::new(),
            every: Period::Week,
            weekdays: None,
            day: None,
            at: None,
        };
        let find_on = |text: &str| {
            let occurrence = periods::occurrence(&repeat, day(text));
            return find(
                dir.path(),
                "Weeks",
                Some("Span"),
                Period::Week,
                false,
                &occurrence,
            );
        };

        // Act
        let last_week = find_on("2026-11-26");
        let this_week = find_on("2026-12-02");

        // Assert: this week's page isn't made yet, and gets a free name beside the old one
        assert_eq!(
            last_week,
            Found {
                path: "Weeks/23.11 - 29.11 <<.md".to_string(),
                is_there: true
            }
        );
        assert_eq!(
            this_week,
            Found {
                path: "Weeks/2026-w49-2.md".to_string(),
                is_there: false
            }
        );
    }

    #[test]
    fn a_days_page_and_a_weeks_page_starting_the_same_monday_are_told_apart() {
        // Prepare: one database with a template that repeats daily and weekly, and Monday's daily page made first
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::modules::testing::opened(dir.path());
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Journal/database.yaml",
            "properties:\n  - name: Date\n    type: date\n",
        );
        write("Journal/2026-11-30.md", "---\nDate: 2026-11-30\n---\n");
        let repeat = |every: Period| Repeat {
            template: String::new(),
            every,
            weekdays: None,
            day: None,
            at: None,
        };
        let find_on = |every: Period| {
            let occurrence = periods::occurrence(&repeat(every), day("2026-11-30"));
            return find(
                dir.path(),
                "Journal",
                Some("Date"),
                every,
                true,
                &occurrence,
            );
        };

        // Act
        let week_before = find_on(Period::Week);
        write(
            "Journal/2026-w49.md",
            "---\nDate: { start: 2026-11-30, end: 2026-12-06 }\n---\n",
        );
        std::fs::remove_file(dir.path().join("Journal/2026-11-30.md")).unwrap();
        let day_after = find_on(Period::Day);

        // Assert: Monday's daily page isn't the week's, and the week's page isn't Monday's
        assert_eq!(
            week_before,
            Found {
                path: "Journal/2026-w49.md".to_string(),
                is_there: false
            }
        );
        assert_eq!(
            day_after,
            Found {
                path: "Journal/2026-11-30.md".to_string(),
                is_there: false
            }
        );
    }

    #[test]
    fn a_weeks_page_dated_just_monday_is_found_where_nothing_repeats_daily() {
        // Prepare: a weekly-only database whose week's page, made by hand, is dated just its Monday, and a renamed
        // one of last week dated the same way
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::modules::testing::opened(dir.path());
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Weeks/database.yaml",
            "properties:\n  - name: Date\n    type: date\n",
        );
        write("Weeks/2026-w49.md", "---\nDate: 2026-11-30\n---\n");
        write("Weeks/Last week.md", "---\nDate: 2026-11-23\n---\n");
        let repeat = Repeat {
            template: String::new(),
            every: Period::Week,
            weekdays: None,
            day: None,
            at: None,
        };
        let find_on = |text: &str, repeats_daily: bool| {
            let occurrence = periods::occurrence(&repeat, day(text));
            return find(
                dir.path(),
                "Weeks",
                Some("Date"),
                Period::Week,
                repeats_daily,
                &occurrence,
            );
        };

        // Act
        let this_week = find_on("2026-12-02", false);
        let last_week = find_on("2026-11-26", false);
        let last_week_beside_dailies = find_on("2026-11-26", true);

        // Assert: no `2026-w49-2.md`; beside a daily repeat, Monday's page isn't the week's
        assert_eq!(
            this_week,
            Found {
                path: "Weeks/2026-w49.md".to_string(),
                is_there: true
            }
        );
        assert_eq!(
            last_week,
            Found {
                path: "Weeks/Last week.md".to_string(),
                is_there: true
            }
        );
        assert_eq!(
            last_week_beside_dailies,
            Found {
                path: "Weeks/2026-w48.md".to_string(),
                is_there: false
            }
        );
    }
}
