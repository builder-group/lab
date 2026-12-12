//! A repeat's page for a period, found by its date rather than its title, which repeats and which the person changes.
//!
//! A period's page is the row whose date property spans the period: the day for a day, Monday to Sunday for a week.
//! For a week or longer, a row dated just the period's first day counts too, as one made by hand often is, unless the
//! database also repeats daily: there that day is a daily page, so Monday's page is never taken for the week's.
//!
//! A database without a date property keeps the day in its pages' `created:` instead. The period's page is then the
//! row created on a day of the period that has the title its template gives that day, which tells the pages of two
//! repeats of one database apart.

use crate::modules::database::dates;
use crate::modules::database::definition::{Period, Repeat};
use crate::modules::templates::periods::{self, Occurrence};
use crate::modules::templates::title_on;
use chrono::NaiveDate;
use kioku_format::frontmatter::{self, CREATED_KEY};
use kioku_format::names;
use kioku_format::title::TITLE_KEY;
use serde_json::{Map, Value};
use std::io::{BufRead, BufReader};
use std::path::Path;

/// The key and value a repeat's page keeps its period in, see the module's documentation. `date_property` is the
/// database's first date property.
pub fn date(date_property: Option<&str>, occurrence: &Occurrence) -> (String, Value) {
    return match date_property {
        Some(property) => (property.to_string(), occurrence.value.clone()),
        None => (
            CREATED_KEY.to_string(),
            Value::from(periods::iso(occurrence.day)),
        ),
    };
}

/// The page of the database at `folder` for the period of `repeat` that `day` is in, if it is there. `repeats_daily`
/// is whether the database has a daily repeat, whose pages are dated a single day.
pub fn find(
    root: &Path,
    folder: &str,
    date_property: Option<&str>,
    repeat: &Repeat,
    repeats_daily: bool,
    day: NaiveDate,
) -> Option<String> {
    let span = periods::range(repeat.every, day);
    let Some(property) = date_property else {
        return rows(root, folder).find(|row| {
            let properties = head_properties(&root.join(row));
            let title = properties.get(TITLE_KEY).and_then(Value::as_str);
            return properties
                .get(CREATED_KEY)
                .and_then(dates::from_json)
                .map(|created| created.days().0)
                .filter(|day| (span.0..=span.1).contains(day))
                .and_then(|day| title_on(root, folder, &repeat.template, day).ok())
                .is_some_and(|made| Some(made.as_str()) == title);
        });
    };
    let takes_first_day = repeat.every != Period::Day && !repeats_daily;
    let mut on_first_day = None;
    for row in rows(root, folder) {
        let properties = head_properties(&root.join(&row));
        let Some(dated) = properties.get(property).and_then(dates::from_json) else {
            continue;
        };
        if dated.days() == span {
            return Some(row);
        }
        if takes_first_day && dated.days() == (span.0, span.0) {
            on_first_day.get_or_insert(row);
        }
    }
    return on_first_day;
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
    use crate::modules::testing::write_text;

    fn day(text: &str) -> chrono::NaiveDate {
        return chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    fn repeat(every: Period, template: &str) -> Repeat {
        return Repeat {
            template: template.to_string(),
            every,
            weekdays: None,
            day: None,
            at: None,
        };
    }

    /// A workspace with `files`
    fn workspace(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        crate::modules::testing::opened(dir.path());
        let root = dir.path().to_string_lossy().to_string();
        for (path, text) in files {
            write_text(root.clone(), path.to_string(), text.to_string()).unwrap();
        }
        return dir;
    }

    const DATED: &str = "properties:\n  - name: Date\n    type: date\n";

    #[test]
    fn a_periods_page_is_found_by_its_date_whatever_its_title() {
        let dir = workspace(&[
            ("Weeks/database.yaml", DATED),
            (
                "Weeks/23.11 - 29.11 <<.md",
                "---\nDate: 2026-11-23/2026-11-29\n---\n",
            ),
            // A range written as a mapping, as before
            (
                "Weeks/weekly.md",
                "---\nDate: { start: 2020-11-30, end: 2020-12-06 }\n---\n",
            ),
            ("Weeks/undated.md", "Long notes\n"),
        ]);
        let weekly = repeat(Period::Week, "Weekly");
        let find_on = |text: &str| {
            return find(dir.path(), "Weeks", Some("Date"), &weekly, false, day(text));
        };

        assert_eq!(
            find_on("2026-11-26").as_deref(),
            Some("Weeks/23.11 - 29.11 <<.md")
        );
        assert_eq!(find_on("2026-12-02"), None);
    }

    #[test]
    fn a_days_page_and_a_weeks_page_starting_the_same_monday_are_told_apart() {
        let dir = workspace(&[
            ("Journal/database.yaml", DATED),
            ("Journal/monday.md", "---\nDate: 2026-11-30\n---\n"),
        ]);
        let find_on = |every: Period, repeats_daily: bool| {
            let monday = day("2026-11-30");
            let repeat = repeat(every, "Any");
            return find(
                dir.path(),
                "Journal",
                Some("Date"),
                &repeat,
                repeats_daily,
                monday,
            );
        };

        // Beside a daily repeat Monday's page is the day's alone; without one, one dated just its Monday is the week's
        assert_eq!(find_on(Period::Week, true), None);
        assert_eq!(
            find_on(Period::Week, false).as_deref(),
            Some("Journal/monday.md")
        );
        assert_eq!(
            find_on(Period::Day, true).as_deref(),
            Some("Journal/monday.md")
        );
        std::fs::write(
            dir.path().join("Journal/monday.md"),
            "---\nDate: { start: 2026-11-30, end: 2026-12-06 }\n---\n",
        )
        .unwrap();
        assert_eq!(
            find_on(Period::Week, true).as_deref(),
            Some("Journal/monday.md")
        );
        assert_eq!(find_on(Period::Day, true), None);
    }

    #[test]
    fn without_a_date_property_a_periods_page_is_found_by_the_day_and_title_it_was_made_with() {
        let dir = workspace(&[
            ("Log/database.yaml", "title: Log\n"),
            (
                "Log/_templates/daily.md",
                "---\ntitle: \"@{{date}}\"\n---\n",
            ),
            (
                "Log/_templates/weekly.md",
                "---\ntitle: Weekly review\n---\n",
            ),
            (
                "Log/2026-11-30.md",
                "---\ntitle: \"@2026-11-30\"\ncreated: 2026-11-30\n---\n",
            ),
            (
                "Log/weekly-review.md",
                "---\ntitle: Weekly review\ncreated: 2026-11-26\n---\n",
            ),
        ]);
        let daily = repeat(Period::Day, "daily");
        let weekly = repeat(Period::Week, "weekly");
        let find_on = |repeat: &Repeat, text: &str| {
            return find(dir.path(), "Log", None, repeat, true, day(text));
        };

        assert_eq!(
            find_on(&daily, "2026-11-30").as_deref(),
            Some("Log/2026-11-30.md")
        );
        assert_eq!(find_on(&daily, "2026-12-01"), None);
        // Last week's, made on its Thursday, and none this week, though Monday's daily page was made in it
        assert_eq!(
            find_on(&weekly, "2026-11-29").as_deref(),
            Some("Log/weekly-review.md")
        );
        assert_eq!(find_on(&weekly, "2026-11-30"), None);
    }
}
