//! Repeating templates, like Notion's: each repeat's page for today or the current period is made once it is due and
//! isn't there yet. Only the current day's or period's page is made, never missed ones. Each device remembers the
//! occurrences it made in `repeats.json` among Kioku's local records, so a page deleted after it was made doesn't
//! come back; a page that is there by that name, such as one synced from another device, is left as it is.
//!
//! The window runs them when the workspace opens, at the next due moment and when it gets focus; `kioku mcp` before
//! a tool call, at most once a minute. Both write through `pages::apply` as the person's own, under the same lock,
//! so a page is made once however many processes run.

use crate::common::{ErrorKind, KiokuError};
use crate::environment::workspace;
use crate::modules::database::definition::{Period, Repeat};
use crate::modules::database::schema::Schemas;
use crate::modules::pages::apply::Author;
use crate::modules::templates::periods::{self, Occurrence};
use crate::modules::templates::{self as templates, links, NewPage};
use chrono::NaiveDateTime;
use serde::Serialize;
use serde_json::Map;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// What a run of the repeats did, for the window
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct RepeatsRun {
    /// The pages made, workspace-relative
    pub made: Vec<String>,
    /// The next moment a repeat is due, local `YYYY-MM-DDTHH:MM`, `None` without repeats
    #[specta(optional)]
    pub next_due: Option<String>,
    /// Where today's page of the first template that repeats every day is, made or not, which ⌘J opens
    #[specta(optional)]
    pub today: Option<String>,
}

/// A repeat with the database it makes pages in
#[derive(Debug, Clone)]
struct DatabaseRepeat {
    folder: String,
    repeat: Repeat,
    /// The database's first date property, set to the day or the period
    date_property: Option<String>,
}

impl DatabaseRepeat {
    /// What a device remembers it made the repeat's pages by
    fn id(&self) -> String {
        return format!("{}/{}", self.folder, self.repeat.template);
    }

    /// The occurrence's page, there already or where it is made, see `links::find`
    fn find(&self, root: &Path, occurrence: &Occurrence) -> links::Found {
        let property = self.date_property.as_deref();
        return links::find(root, &self.folder, property, self.repeat.every, occurrence);
    }

    /// The occurrence's page at `path`, with the period pages its links name to make with it when `make`
    fn page(
        &self,
        root: &Path,
        schemas: &Schemas,
        occurrence: &Occurrence,
        path: &str,
        make: bool,
    ) -> Result<(NewPage, Vec<NewPage>), KiokuError> {
        let mut set = Map::new();
        if let Some(property) = &self.date_property {
            set.insert(property.clone(), occurrence.value.clone());
        }
        let (text, linked) = templates::made_text(
            root,
            schemas,
            &self.folder,
            &self.repeat.template,
            occurrence.day,
            &occurrence.title,
            &set,
            make,
        )?;
        let page = NewPage {
            path: path.to_string(),
            text,
        };
        return Ok((page, linked));
    }
}

/// A repeat's page that is due and that this device hasn't made yet
#[derive(Debug, Clone)]
pub struct Due {
    pub path: String,
    pub occurrence: Occurrence,
    /// A page is there by its name, such as one synced from another device, so it is left as it is
    pub is_there: bool,
    entry: DatabaseRepeat,
}

/// The repeats' pages due at `now`, local time, that this device hasn't made
#[cfg(test)]
pub fn due_repeats(root: &Path, now: NaiveDateTime) -> Result<Vec<Due>, KiokuError> {
    let (_, entries) = repeats(root)?;
    return due_of(root, &entries, now);
}

fn due_of(
    root: &Path,
    entries: &[DatabaseRepeat],
    now: NaiveDateTime,
) -> Result<Vec<Due>, KiokuError> {
    let made = load(root)?;
    return Ok(entries
        .iter()
        .filter_map(|entry| {
            let occurrence = periods::due(&entry.repeat, now)?;
            if made.get(&entry.id()) == Some(&periods::iso(occurrence.day)) {
                return None;
            }
            let found = entry.find(root, &occurrence);
            return Some(Due {
                is_there: found.is_there,
                path: found.path,
                occurrence,
                entry: entry.clone(),
            });
        })
        .collect());
}

/// Makes every repeat's page due at `now` once, see the module's documentation. A page whose template can't be
/// made into one, such as one with frontmatter that doesn't read, is tried again next time.
pub fn run_repeats(root: &Path, now: NaiveDateTime) -> Result<RepeatsRun, KiokuError> {
    let mut made = Vec::new();
    let (schemas, entries) = repeats(root)?;
    for due in due_of(root, &entries, now)? {
        let id = due.entry.id();
        if !due.is_there {
            // A page made earlier in this run, such as the week a day links to, may be this one
            let found = if made.is_empty() {
                links::Found {
                    path: due.path.clone(),
                    is_there: false,
                }
            } else {
                due.entry.find(root, &due.occurrence)
            };
            if found.is_there {
                remember(root, &id, &periods::iso(due.occurrence.day))?;
                continue;
            }
            let written = due
                .entry
                .page(root, &schemas, &due.occurrence, &found.path, true)
                .and_then(|(page, linked)| {
                    let mut paths: Vec<String> = linked.iter().map(|p| p.path.clone()).collect();
                    paths.push(page.path.clone());
                    templates::write_new(root, &Author::You, page, linked)?;
                    return Ok(paths);
                });
            match written {
                Ok(paths) => made.extend(paths),
                // Made meanwhile by another process, such as the app while `kioku mcp` runs
                Err(e) if e.kind == ErrorKind::CreatedMeanwhile => {}
                Err(e) => {
                    eprintln!("Couldn't make the page of {id}: {e}");
                    continue;
                }
            }
        }
        remember(root, &id, &periods::iso(due.occurrence.day))?;
    }
    let next_due = entries
        .iter()
        .filter_map(|entry| periods::next_due(&entry.repeat, now))
        .min()
        .map(|moment| moment.format("%Y-%m-%dT%H:%M").to_string());
    let today = daily(&entries).map(|entry| {
        let occurrence = periods::occurrence(&entry.repeat, now.date());
        return entry.find(root, &occurrence).path;
    });
    return Ok(RepeatsRun {
        made,
        next_due,
        today,
    });
}

/// Today's page of the first template that repeats every day, made or not, `None` without one. ⌘J opens it, so one
/// its repeat hasn't made yet, such as before its `at`, can start from the template. Its links name the period
/// pages they would make, which are made when their own repeat is due.
pub fn today_page(root: &Path, now: NaiveDateTime) -> Result<Option<NewPage>, KiokuError> {
    let (schemas, entries) = repeats(root)?;
    let Some(entry) = daily(&entries) else {
        return Ok(None);
    };
    let occurrence = periods::occurrence(&entry.repeat, now.date());
    let found = entry.find(root, &occurrence);
    let (page, _) = entry.page(root, &schemas, &occurrence, &found.path, false)?;
    return Ok(Some(page));
}

fn daily(entries: &[DatabaseRepeat]) -> Option<&DatabaseRepeat> {
    return entries.iter().find(|e| e.repeat.every == Period::Day);
}

/// Every database's repeats whose template is there, by database folder and in the order `templates:` lists them
fn repeats(root: &Path) -> Result<(Schemas, Vec<DatabaseRepeat>), KiokuError> {
    let schemas = Schemas::load(root)?;
    let mut entries = Vec::new();
    for folder in schemas.folders() {
        let Some(definition) = schemas.definition(&folder) else {
            continue;
        };
        if definition.repeats.is_empty() {
            continue;
        }
        let names = templates::names(root, &folder);
        let date_property = templates::date_property(&definition);
        for repeat in &definition.repeats {
            if names.contains(&repeat.template) {
                entries.push(DatabaseRepeat {
                    folder: folder.clone(),
                    repeat: repeat.clone(),
                    date_property: date_property.clone(),
                });
            }
        }
    }
    return Ok((schemas, entries));
}

// MARK: - What this device made

fn record_path(root: &Path) -> Result<PathBuf, String> {
    return Ok(workspace::local_dir(root)?.join("repeats.json"));
}

/// The day of the last occurrence this device made, by `<database folder>/<template>`
fn load(root: &Path) -> Result<BTreeMap<String, String>, String> {
    return Ok(std::fs::read_to_string(record_path(root)?)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default());
}

fn remember(root: &Path, id: &str, day: &str) -> Result<(), KiokuError> {
    return workspace::locked(root, || {
        let mut made = load(root)?;
        made.insert(id.to_string(), day.to_string());
        let path = record_path(root)?;
        let json = serde_json::to_string_pretty(&made).map_err(|e| e.to_string())?;
        // Write then rename, so another process never reads half a record
        let step = path.with_extension("json.tmp");
        std::fs::write(&step, json).map_err(|e| e.to_string())?;
        std::fs::rename(&step, &path).map_err(|e| e.to_string())?;
        return Ok::<(), KiokuError>(());
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::testing::{read, write_text};

    fn at(text: &str) -> NaiveDateTime {
        return NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M").unwrap();
    }

    fn journal() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::environment::workspace::init(dir.path()).unwrap();
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Journal/database.yaml",
            "properties:\n  - name: Date\n    type: date\n\ntemplates:\n  repeat:\n    - template: Daily\n      every: day\n      at: '08:00'\n",
        );
        write(
            "Journal/_templates/Daily.md",
            "---\nArchived: false\n---\n## {{date}}\n",
        );
        write(
            "Reviews/database.yaml",
            "properties:\n  - name: Span\n    type: date\n\ntemplates:\n  repeat:\n    - template: Weekly\n      every: week\n      on: [monday]\n    - template: Missing\n      every: day\n",
        );
        write("Reviews/_templates/Weekly.md", "## Wins\n");
        return (dir, root);
    }

    fn exists(dir: &tempfile::TempDir, path: &str) -> bool {
        return dir.path().join(path).exists();
    }

    #[test]
    fn makes_each_due_page_once_per_period_on_this_device() {
        let (dir, root) = journal();
        let root = Path::new(&root);

        // Saturday before 08:00: the week's page, not yet the day's, and never last week's
        let run = run_repeats(root, at("2026-11-28T07:30")).unwrap();
        assert_eq!(run.made, vec!["Reviews/2026-w48.md".to_string()]);
        assert_eq!(run.next_due.as_deref(), Some("2026-11-28T08:00"));
        assert_eq!(run.today.as_deref(), Some("Journal/2026-11-28.md"));
        assert_eq!(
            read(&dir, "Reviews/2026-w48.md"),
            "---\ntitle: 2026-W48\nSpan: { start: 2026-11-23, end: 2026-11-29 }\n---\n## Wins\n"
        );
        assert!(!exists(&dir, "Reviews/2026-w47.md"));

        let run = run_repeats(root, at("2026-11-28T08:00")).unwrap();
        assert_eq!(run.made, vec!["Journal/2026-11-28.md".to_string()]);
        assert_eq!(
            read(&dir, "Journal/2026-11-28.md"),
            "---\ntitle: \"2026-11-28\"\nArchived: false\nDate: 2026-11-28\n---\n## 28 November 2026\n"
        );
        assert_eq!(run.next_due.as_deref(), Some("2026-11-29T08:00"));

        // Deleted after it was made, a page stays deleted, and nothing is due twice
        std::fs::remove_file(dir.path().join("Reviews/2026-w48.md")).unwrap();
        assert!(due_repeats(root, at("2026-11-28T12:00"))
            .unwrap()
            .is_empty());
        let run = run_repeats(root, at("2026-11-28T12:00")).unwrap();
        assert!(run.made.is_empty());
        assert!(!exists(&dir, "Reviews/2026-w48.md"));
    }

    #[test]
    fn missed_days_are_not_made_up_for() {
        let (dir, root) = journal();
        let root = Path::new(&root);
        run_repeats(root, at("2026-11-26T09:00")).unwrap();
        // Away until Monday: Monday's pages only
        let due: Vec<String> = due_repeats(root, at("2026-11-30T09:00"))
            .unwrap()
            .into_iter()
            .map(|d| d.path)
            .collect();
        assert_eq!(
            due,
            vec![
                "Journal/2026-11-30.md".to_string(),
                "Reviews/2026-w49.md".to_string()
            ]
        );
        run_repeats(root, at("2026-11-30T09:00")).unwrap();
        for skipped in ["Journal/2026-11-27.md", "Journal/2026-11-29.md"] {
            assert!(!exists(&dir, skipped), "{skipped}");
        }
    }

    #[test]
    fn a_page_made_elsewhere_stays_and_counts_as_made() {
        let (dir, root) = journal();
        let synced = "Written on another device\n";
        write_text(root.clone(), "Journal/2026-11-28.md".into(), synced.into()).unwrap();
        let root = Path::new(&root);
        let run = run_repeats(root, at("2026-11-28T09:00")).unwrap();
        assert_eq!(run.made, vec!["Reviews/2026-w48.md".to_string()]);
        assert_eq!(read(&dir, "Journal/2026-11-28.md"), synced);
        std::fs::remove_file(dir.path().join("Journal/2026-11-28.md")).unwrap();
        assert!(run_repeats(root, at("2026-11-28T10:00"))
            .unwrap()
            .made
            .is_empty());
    }

    #[test]
    fn a_template_that_cant_be_read_is_tried_again() {
        let (dir, root) = journal();
        write_text(
            root.clone(),
            "Journal/_templates/Daily.md".into(),
            "---\nArchived: [open\n---\n".into(),
        )
        .unwrap();
        let path = Path::new(&root);
        let run = run_repeats(path, at("2026-11-28T09:00")).unwrap();
        assert_eq!(run.made, vec!["Reviews/2026-w48.md".to_string()]);
        write_text(
            root.clone(),
            "Journal/_templates/Daily.md".into(),
            "Fixed\n".into(),
        )
        .unwrap();
        let run = run_repeats(path, at("2026-11-28T09:05")).unwrap();
        assert_eq!(run.made, vec!["Journal/2026-11-28.md".to_string()]);
        assert_eq!(
            read(&dir, "Journal/2026-11-28.md"),
            "---\ntitle: \"2026-11-28\"\nDate: 2026-11-28\n---\nFixed\n"
        );
    }

    #[test]
    fn todays_page_waits_unwritten_before_its_time() {
        let (dir, root) = journal();
        let page = today_page(Path::new(&root), at("2026-11-28T07:00"))
            .unwrap()
            .unwrap();
        assert_eq!(page.path, "Journal/2026-11-28.md");
        assert!(page
            .text
            .starts_with("---\ntitle: \"2026-11-28\"\nArchived: false\nDate: 2026-11-28\n---\n"));
        assert!(!exists(&dir, &page.path));
    }

    #[test]
    fn a_day_links_to_its_week_and_makes_the_weeks_page_when_it_is_missing() {
        // Prepare: days linking to weeks named like Notion's, and last week's page renamed while its review is open
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::environment::workspace::init(dir.path()).unwrap();
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Daily/database.yaml",
            "properties:\n  - name: Date\n    type: date\n  - name: Week\n    type: relation\n    database: Weekly\n\ntemplates:\n  repeat:\n    - template: Day\n      every: day\n",
        );
        write(
            "Daily/_templates/Day.md",
            "---\nWeek: \"[[{{week:title}}]]\"\n---\nToday\n",
        );
        write(
            "Weekly/database.yaml",
            "properties:\n  - name: Span\n    type: date\n  - name: Opened\n    type: relation\n    database: Daily\n\ntemplates:\n  repeat:\n    - template: New week\n      every: week\n      on: [sunday]\n      title: \"{{start:DD.MM}} - {{end:DD.MM}}\"\n",
        );
        // A week linking back to its first day: the page a link makes names its own links' pages, never looping
        write(
            "Weekly/_templates/New week.md",
            "---\nFocus: \"\"\nOpened: \"[[{{day:title}}]]\"\n---\n## Wins\n",
        );
        write(
            "Weekly/23.11 - 29.11 <<.md",
            "---\nSpan: { start: 2026-11-23, end: 2026-11-29 }\n---\n",
        );
        let root = Path::new(&root);

        // Act: Friday of last week, then Wednesday of this one, before the weekly repeat is due on Sunday
        let friday = run_repeats(root, at("2026-11-27T09:00")).unwrap();
        let wednesday = run_repeats(root, at("2026-12-02T09:00")).unwrap();

        // Assert
        assert_eq!(friday.made, vec!["Daily/2026-11-27.md".to_string()]);
        assert_eq!(
            read(&dir, "Daily/2026-11-27.md"),
            "---\ntitle: \"2026-11-27\"\nWeek: \"[[Weekly/23.11 - 29.11 <<]]\"\nDate: 2026-11-27\n---\nToday\n"
        );
        assert_eq!(
            wednesday.made,
            vec![
                "Weekly/30-11-06-12.md".to_string(),
                "Daily/2026-12-02.md".to_string()
            ]
        );
        assert_eq!(
            read(&dir, "Daily/2026-12-02.md"),
            "---\ntitle: \"2026-12-02\"\nWeek: \"[[Weekly/30-11-06-12]]\"\nDate: 2026-12-02\n---\nToday\n"
        );
        assert_eq!(
            read(&dir, "Weekly/30-11-06-12.md"),
            "---\ntitle: 30.11 - 06.12\nFocus: \"\"\nOpened: \"[[Daily/2026-12-02]]\"\nSpan: { start: 2026-11-30, end: 2026-12-06 }\n---\n## Wins\n"
        );
        // Sunday's repeat finds the week's page by its date and leaves it as it is
        let sunday = run_repeats(root, at("2026-12-06T09:00")).unwrap();
        assert_eq!(sunday.made, vec!["Daily/2026-12-06.md".to_string()]);
        assert_eq!(sunday.today.as_deref(), Some("Daily/2026-12-06.md"));
    }
}
