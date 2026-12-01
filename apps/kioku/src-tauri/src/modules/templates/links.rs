//! A period's page in a database, found by its date rather than its name, and the links a template presets to the
//! period's page of another database, such as a daily's `*Week: "[[{{week:title}}]]"`.
//!
//! A period's page is the row whose date property starts on the period's first day: the day for a day, Monday for
//! a week. Names can't tell, since a title like "01.12 - 07.12" comes back every few years and the person may rename
//! a page, such as "30.11 - 06.12 <<" while its review is open. A page at the period's name without a date counts
//! too, such as one synced from another device before its properties were filled in.

use crate::common::KiokuError;
use crate::modules::database::dates;
use crate::modules::database::definition::{Definition, Period, PropertyType, Repeat};
use crate::modules::database::schema::Schemas;
use crate::modules::files::names::free_path;
use crate::modules::templates::periods::{self, Occurrence};
use crate::modules::templates::{self as templates, NewPage};
use chrono::NaiveDate;
use kioku_format::frontmatter;
use kioku_format::links::target_for;
use kioku_format::names::{self, file_name, NameStyle};
use kioku_format::title;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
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

/// The page of the database at `folder` for the period of `occurrence`, named `occurrence.title` when it is made.
/// `date_property` is the database's first date property, which a page's period is read from.
pub fn find(
    root: &Path,
    folder: &str,
    date_property: Option<&str>,
    every: Period,
    occurrence: &Occurrence,
) -> Found {
    let (start, _) = periods::range(every, occurrence.day);
    let name = format!("{}.md", file_name(&occurrence.title, NameStyle::Slug));
    let path = format!("{folder}/{name}");
    let starts_on = |path: &str| -> Option<bool> {
        let value = head_properties(&root.join(path)).remove(date_property?)?;
        return Some(dates::from_json(&value)?.days().0 == start);
    };
    if root.join(&path).exists() && starts_on(&path).unwrap_or(true) {
        return Found {
            path,
            is_there: true,
        };
    }
    if let Some(dated) =
        date_property.and_then(|_| rows(root, folder).find(|row| starts_on(row) == Some(true)))
    {
        return Found {
            path: dated,
            is_there: true,
        };
    }
    return Found {
        path: free_path(root, folder, &name, false),
        is_there: false,
    };
}

/// The page of the database at `folder` for the `every` period holding `day`: there already, or as it is made by
/// the database's repeat by that period, else from its default template, named like a repeat without `title:`.
/// The page to make is given only with `make`.
pub fn period_page(
    root: &Path,
    schemas: &Schemas,
    folder: &str,
    every: Period,
    day: NaiveDate,
    make: bool,
) -> Result<(Found, Option<NewPage>), KiokuError> {
    let Some(definition) = schemas.definition(folder) else {
        return Err(KiokuError::not_found(format!("{folder} is not a database")));
    };
    let template_names = templates::names(root, folder);
    let repeat = definition
        .repeats
        .iter()
        .find(|r| r.every == every && template_names.contains(&r.template))
        .cloned()
        .unwrap_or_else(|| Repeat {
            template: definition
                .default_template
                .clone()
                .filter(|t| template_names.contains(t))
                .unwrap_or_default(),
            every,
            weekdays: None,
            day: None,
            at: None,
            title: None,
        });
    let occurrence = periods::occurrence(&repeat, day);
    let date_property = templates::date_property(&definition);
    let found = find(root, folder, date_property.as_deref(), every, &occurrence);
    if found.is_there || !make {
        return Ok((found, None));
    }
    let mut set = Map::new();
    if let Some(property) = &date_property {
        set.insert(property.clone(), occurrence.value.clone());
    }
    let text = if repeat.template.is_empty() {
        frontmatter::set("", &set, &[])
            .and_then(|text| title::with_title(&text, &occurrence.title, true))
            .map_err(|refusal| {
                KiokuError::invalid(crate::common::format_words::refusal(refusal, folder))
            })?
    } else {
        // Its own links name their pages without making them, so databases linking each other's periods never loop
        let (text, _) = templates::made_text(
            root,
            schemas,
            folder,
            &repeat.template,
            day,
            &occurrence.title,
            &set,
            false,
        )?;
        text
    };
    let page = NewPage {
        path: found.path.clone(),
        text,
    };
    return Ok((found, Some(page)));
}

/// The titles a template's links to other databases' periods fill in, by variable, such as `week:title` for
/// `*Week: "[[{{week:title}}]]"`, and the pages they name that aren't made yet. The variable names the period's
/// page of the database the property relates to. With `make`, those pages are listed to be made with the page;
/// without, as for the page a link makes, the link names the page it would be.
pub fn resolve(
    root: &Path,
    schemas: &Schemas,
    definition: &Definition,
    template: &str,
    day: NaiveDate,
    make: bool,
) -> Result<(BTreeMap<String, String>, Vec<NewPage>), KiokuError> {
    let mut titles = BTreeMap::new();
    let mut pages: Vec<NewPage> = Vec::new();
    for (key, variables) in super::render::variables_by_property(template) {
        let target = definition
            .properties
            .iter()
            .find(|p| p.name == key && p.kind == PropertyType::Relation && p.match_date.is_none())
            .and_then(|p| p.database.as_deref())
            .and_then(|database| schemas.find_folder(database));
        let Some(target) = target else {
            continue;
        };
        for variable in variables {
            let Some(every) = variable.strip_suffix(":title").and_then(period_named) else {
                continue;
            };
            // Two relations to two databases by the same period name the first one's page
            if titles.contains_key(&variable) {
                continue;
            }
            let (found, page) = period_page(root, schemas, &target, every, day, make)?;
            titles.insert(variable, target_for(&found.path));
            pages.extend(page);
        }
    }
    return Ok((titles, pages));
}

fn period_named(word: &str) -> Option<Period> {
    return Some(match word {
        "day" | "date" => Period::Day,
        "week" => Period::Week,
        "month" => Period::Month,
        "quarter" => Period::Quarter,
        "year" => Period::Year,
        _ => return None,
    });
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

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    #[test]
    fn a_periods_page_is_found_by_its_date_before_its_name() {
        // Prepare: last week's page renamed while open, and a page of this week's name from six years ago
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::environment::workspace::init(dir.path()).unwrap();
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
            "Weeks/30-11-06-12.md",
            "---\nSpan: { start: 2020-11-30, end: 2020-12-06 }\n---\n",
        );
        write("Weeks/Undated.md", "Long notes\n");
        let repeat = Repeat {
            template: String::new(),
            every: Period::Week,
            weekdays: None,
            day: None,
            at: None,
            title: Some("{{start:DD.MM}} - {{end:DD.MM}}".to_string()),
        };
        let find_on = |text: &str| {
            let occurrence = periods::occurrence(&repeat, day(text));
            return find(dir.path(), "Weeks", Some("Span"), Period::Week, &occurrence);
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
                path: "Weeks/30-11-06-12-2.md".to_string(),
                is_there: false
            }
        );
    }
}
