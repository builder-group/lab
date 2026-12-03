//! Database templates and repeating templates, the same for the window and `kioku mcp`.
//!
//! A database's templates are pages in the database's `_templates/`, and `templates:` in its `database.yaml` names
//! the default and the ones that repeat (`database::definition`). Here a template becomes a page:
//!
//! - `render`: variables filled in for a day and a title, the template's frontmatter as presets and its body as the
//!   page's body
//! - `periods`: when a repeat is due, its page's name and the date property's value, the day or the period
//! - `links`: a period's page found by its date, and a template's links to another database's period page
//! - `create_from_template`: a new row from a template through `pages::apply`, for New in the window and agents
//! - `repeats`: making each due repeat's page once per device, never for missed periods
//!
//! See "Templates and repeats" in `crates/kioku-format/SPEC.md`.

pub mod commands;
pub mod links;
pub mod periods;
pub mod render;
pub mod repeats;

use crate::common::{ErrorKind, KiokuError};
use crate::modules::database::dates;
use crate::modules::database::definition::{Definition, PropertyType};
use crate::modules::database::new_row::RowLink;
use crate::modules::database::schema::Schemas;
use crate::modules::files;
use crate::modules::files::names::free_path;
use crate::modules::pages::apply::{self, Author, Base, Merge, Op};
use chrono::NaiveDate;
use kioku_format::frontmatter;
use kioku_format::names::{self, file_name, NameStyle};
use kioku_format::title;
use kioku_format::views::THIS_PAGE;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::Path;

/// A new row from one of a database's templates
#[derive(Debug, Clone, Default, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FromTemplate {
    /// The database's folder, or its folder name when only one database has it
    pub database: String,
    /// The template's name in the database's `_templates/`; the database's default when left out
    #[serde(default)]
    #[specta(optional)]
    pub template: Option<String>,
    /// The day the template's variables mean, `YYYY-MM-DD`, `today`, `yesterday` or `tomorrow`; today when left out
    #[serde(default)]
    #[specta(optional)]
    pub at: Option<String>,
    /// The page's title, which names its file with `-2` added when that is taken. Left out, a template that repeats makes its page for the
    /// day `at` names, named and dated like the repeat's; one titled @Today, as in Notion, a page named and dated by
    /// that day; another one makes "Untitled".
    #[serde(default)]
    #[specta(optional)]
    pub title: Option<String>,
    /// For a template that repeats and no `title`: the page of the first period from `at`'s on that has none, as New
    /// makes one, so New prepares tomorrow's page once today's is there. Without it, `at`'s period's page, found when
    /// it is there.
    #[serde(default)]
    #[specta(optional)]
    pub first_free: Option<bool>,
    /// Values that win over the template's presets, such as the ones the shown view filters for
    #[serde(default)]
    #[specta(optional, type = std::collections::HashMap<String, specta_typescript::Unknown>)]
    pub properties: Option<Map<String, Value>>,
    /// Links to the new row from other rows, such as those the shown view filters for (`new_row_values`), written
    /// in the same op as the row, all or nothing (`Op::Create`)
    #[serde(default)]
    #[specta(optional)]
    pub links: Option<Vec<RowLink>>,
}

/// The page `create_from_template` made, or found
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    /// Workspace-relative
    pub path: String,
    /// False when a repeat's page for the day was there already, which is then left as it is
    pub is_new: bool,
    /// The rows a link to the new page was written in, see `FromTemplate::links`
    pub linked: Vec<String>,
}

/// A page from a template that isn't written yet, such as today's page that ⌘J opens before its repeat made it
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct NewPage {
    pub path: String,
    pub text: String,
}

/// Makes a row of a database from one of its templates through `pages::apply`, see `FromTemplate`. `today` is the
/// day `at` means when it is left out or relative.
pub fn create_from_template(
    root: &Path,
    author: &Author,
    args: FromTemplate,
    today: NaiveDate,
) -> Result<Made, KiokuError> {
    let schemas = Schemas::load(root)?;
    let database = args.database.trim_matches('/');
    let Some(folder) = schemas.find_folder(database) else {
        return Err(KiokuError::not_found(format!(
            "{database} isn't a database"
        )));
    };
    let definition = schemas
        .definition(&folder)
        .ok_or_else(|| KiokuError::not_found(format!("{folder} isn't a database")))?;
    let names = names(root, &folder);
    let template = match args
        .template
        .or_else(|| definition.default_template.clone())
    {
        Some(template) => template.trim().to_string(),
        None => {
            return Err(KiokuError::invalid(format!(
                "{folder} has no default template, so name one. {}",
                listed(&folder, &names)
            )))
        }
    };
    if !names.contains(&template) {
        return Err(KiokuError::not_found(format!(
            "{folder} has no template {template}. {}",
            listed(&folder, &names)
        )));
    }
    let day = match args.at.as_deref().map(str::trim) {
        None | Some("") => today,
        Some(at) => dates::relative_day(at, today)
            .or_else(|| NaiveDate::parse_from_str(at, "%Y-%m-%d").ok())
            .ok_or_else(|| {
                KiokuError::invalid(format!(
                    "`at` is a day, YYYY-MM-DD, today, yesterday or tomorrow, not {at:?}"
                ))
            })?,
    };
    let repeat = definition.repeats.iter().find(|r| r.template == template);
    let mut day = day;
    let (path, date, title) = match (args.title.as_deref(), repeat) {
        (None, Some(repeat)) => {
            let property = date_property(&definition);
            let find = |day: NaiveDate| {
                let occurrence = periods::occurrence(repeat, day);
                let found = links::find(
                    root,
                    &folder,
                    property.as_deref(),
                    repeat.every,
                    &occurrence,
                );
                return (occurrence, found);
            };
            let (mut occurrence, mut found) = find(day);
            if args.first_free == Some(true) {
                // Within a year's periods, so a database of only made pages can't hold New up
                for _ in 0..366 {
                    if !found.is_there {
                        break;
                    }
                    day = periods::range(repeat.every, day).1 + chrono::Duration::days(1);
                    (occurrence, found) = find(day);
                }
            }
            if found.is_there {
                return Ok(Made {
                    path: found.path,
                    is_new: false,
                    linked: Vec::new(),
                });
            }
            (found.path, Some(occurrence.value), occurrence.title)
        }
        // Like Notion's, a page from a template titled @Today is named, titled and dated by its day
        (None, None) if is_today_template(root, &folder, &template) => {
            let name = format!("{}.md", periods::iso(day));
            let path = free_path(root, &folder, &name, false);
            (
                path,
                Some(Value::String(periods::iso(day))),
                periods::iso(day),
            )
        }
        (title, _) => {
            let title = title.unwrap_or("").to_string();
            let name = format!("{}.md", file_name(&title, NameStyle::Slug));
            (free_path(root, &folder, &name, false), None, title)
        }
    };
    // The page's own period wins over a value the view asks for, such as today's for tomorrow's page
    let mut set = args.properties.unwrap_or_default();
    if let (Some(property), Some(value)) = (date_property(&definition), date) {
        set.insert(property, value);
    }
    let (text, pages) = made_text(root, &schemas, &folder, &template, day, &title, &set, true)?;
    let links = args.links.unwrap_or_default();
    let linked = links.iter().map(|l| l.target.clone()).collect();
    write_new(
        root,
        author,
        NewPage {
            path: path.clone(),
            text,
        },
        pages,
        links,
    )?;
    return Ok(Made {
        path,
        is_new: true,
        linked,
    });
}

/// The text of a page titled `title` made from `template` of the database at `folder` for `day`, with `set` set and
/// `title:` first, and the pages its links name that aren't made yet, to be made with it; none without `make`, see
/// `links::resolve`
#[allow(clippy::too_many_arguments)]
pub fn made_text(
    root: &Path,
    schemas: &Schemas,
    folder: &str,
    template: &str,
    day: NaiveDate,
    title: &str,
    set: &Map<String, Value>,
    make: bool,
) -> Result<(String, Vec<NewPage>), KiokuError> {
    let text = files::read(root, &template_path(folder, template))
        .map_err(|e| KiokuError::new(ErrorKind::NotFound, e))?;
    let (vars, linked) = template_vars(root, schemas, folder, template, &text, day, title, make)?;
    let made = render::instantiate(&text, &vars).map_err(KiokuError::invalid)?;
    let made = frontmatter::set(&made, set, &[])
        .and_then(|made| title::with_title(&made, title, true))
        .map_err(|refusal| {
            KiokuError::invalid(crate::common::format_words::refusal(refusal, template))
        })?;
    return Ok((made, linked));
}

/// What the variables of `template` of the database at `folder`, its text `text`, mean for a page titled `title`
/// made for `day`: the period of the template's repeat, and the period pages its links name, with those to be
/// made with `make`
#[allow(clippy::too_many_arguments)]
pub fn template_vars(
    root: &Path,
    schemas: &Schemas,
    folder: &str,
    template: &str,
    text: &str,
    day: NaiveDate,
    title: &str,
    make: bool,
) -> Result<(render::Vars, Vec<NewPage>), KiokuError> {
    let Some(definition) = schemas.definition(folder) else {
        return Err(KiokuError::not_found(format!("{folder} isn't a database")));
    };
    let span = definition
        .repeats
        .iter()
        .find(|r| r.template == template)
        .map(|r| periods::range(r.every, day))
        .unwrap_or((day, day));
    let (pages, linked) = links::resolve(root, schemas, &definition, text, day, make)?;
    let vars = render::Vars {
        day,
        span,
        title: title.to_string(),
        pages,
    };
    return Ok((vars, linked));
}

/// Writes a page made from a template after the period pages its links name, as `author`, with the `links` of its
/// row in the same op, `Op::Create`, so a link that fails leaves no page
pub fn write_new(
    root: &Path,
    author: &Author,
    page: NewPage,
    linked: Vec<NewPage>,
    links: Vec<RowLink>,
) -> Result<(), KiokuError> {
    write_linked(root, author, linked)?;
    let op = Op::Create {
        folder: names::parent(&page.path).to_string(),
        title: title::read(&page.path, &page.text).text,
        text: page.text,
        at: Some(page.path),
        last_among: None,
        links,
    };
    apply::apply_one(root, author, op)?;
    return Ok(());
}

/// Writes the period pages a template's links name, as `author`. One made meanwhile, such as by `kioku mcp` while
/// the app runs, is left as it is.
pub fn write_linked(root: &Path, author: &Author, linked: Vec<NewPage>) -> Result<(), KiokuError> {
    for page in linked {
        match apply::apply_one(root, author, new_page_op(page)) {
            Ok(_) => {}
            Err(e) if e.kind == ErrorKind::CreatedMeanwhile => {}
            Err(e) => return Err(e),
        }
    }
    return Ok(());
}

fn new_page_op(page: NewPage) -> Op {
    return Op::Write {
        path: page.path,
        text: page.text,
        base: Base::New,
        merge: Merge::Refuse,
    };
}

/// The database's `_templates/` folder
pub fn template_folder(database: &str) -> String {
    return names::template_folder(database.trim_matches('/'));
}

pub fn template_path(database: &str, name: &str) -> String {
    return format!("{}/{name}.md", template_folder(database));
}

/// A template of a database as its New menu lists it
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    /// Its name in the database's `_templates/`, as `templates:` in `database.yaml` names it
    pub name: String,
    pub path: String,
    pub title: String,
    /// It is titled @Today, so a page made from it is named and dated by its day
    pub is_today: bool,
}

/// The database's templates, sorted by name, see `Template`
pub fn list(root: &Path, database: &str) -> Vec<Template> {
    return names(root, database)
        .into_iter()
        .map(|name| {
            let path = template_path(database, &name);
            let title = files::read(root, &path)
                .map(|text| title::read(&path, &text).text)
                .unwrap_or_else(|_| name.clone());
            let is_today = is_titled_today(&name) || is_titled_today(&title);
            return Template {
                name,
                path,
                title,
                is_today,
            };
        })
        .collect();
}

/// Whether a ` ```kioku-view ` block of the page's `text`, also in a tab, filters on `$this`, the page showing it,
/// as a day's tracking does: such a view finds its rows only once the page is a file. A comment or a value that only
/// contains the word doesn't count.
pub fn shows_this_page(text: &str) -> bool {
    fn names_this(value: &Value) -> bool {
        return match value {
            Value::String(text) => text.trim() == THIS_PAGE,
            Value::Array(items) => items.iter().any(names_this),
            Value::Object(map) => map.values().any(names_this),
            _ => false,
        };
    }
    let document = kioku_markdown::parse(text);
    return kioku_markdown::walk(&document.blocks).any(|block| match &block.kind {
        kioku_markdown::BlockKind::FencedBlock { name, text, .. } if name == "view" => {
            let Ok(view) = kioku_format::yaml::to_json(text) else {
                return false;
            };
            let tabs = view["tabs"].as_array().cloned().unwrap_or_default();
            return std::iter::once(&view)
                .chain(&tabs)
                .any(|view| names_this(&view["filter"]));
        }
        _ => false,
    });
}

/// The database's templates by name, sorted: the pages directly in its template folder
pub fn names(root: &Path, database: &str) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(root.join(template_folder(database))) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            let is_template = names::is_page(&name) && !name.starts_with('.');
            return is_template.then(|| names::strip_md(&name).to_string());
        })
        .collect();
    names.sort();
    return names;
}

/// Whether the template `name` of the database `folder` is titled @Today, by its `title:` or, as the Notion import
/// names it, its file name
fn is_today_template(root: &Path, folder: &str, name: &str) -> bool {
    if is_titled_today(name) {
        return true;
    }
    let path = template_path(folder, name);
    return files::read(root, &path)
        .is_ok_and(|text| is_titled_today(&title::read(&path, &text).text));
}

/// Whether a template is titled @Today, as Notion's daily templates are, with the ` 2` a taken name gets
pub fn is_titled_today(name: &str) -> bool {
    let name = name.trim();
    let Some(rest) = name
        .get(..6)
        .filter(|start| start.eq_ignore_ascii_case("@today"))
        .map(|_| &name[6..])
    else {
        return false;
    };
    return rest.is_empty()
        || rest
            .strip_prefix(' ')
            .is_some_and(|n| n.parse::<u32>().is_ok());
}

/// The database's first `date` property, which a repeat's page gets the day or the period in
pub fn date_property(definition: &Definition) -> Option<String> {
    return definition
        .properties
        .iter()
        .find(|p| p.kind == PropertyType::Date)
        .map(|p| p.name.clone());
}

fn listed(folder: &str, names: &[String]) -> String {
    return if names.is_empty() {
        format!(
            "It has no templates; they are pages in {}/.",
            template_folder(folder)
        )
    } else {
        format!("Its templates: {}.", names.join(", "))
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::ErrorKind;
    use crate::modules::testing::{read, write_text};

    pub fn journal() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        crate::modules::testing::opened(dir.path());
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Journal/database.yaml",
            "properties:\n  - name: Mood\n    type: select\n  - name: Date\n    type: date\n\ntemplates:\n  default: Daily\n  repeat:\n    - template: Daily\n      every: day\n    - template: Weekly\n      every: week\n      on: [monday]\n",
        );
        write(
            "Journal/_templates/Daily.md",
            "---\nMood: Calm\n---\n## {{date}}\n\nStarted @{{date:iso}}.\n",
        );
        write("Journal/_templates/Weekly.md", "## Week {{week}}\n");
        write(
            "Journal/_templates/Idea.md",
            "---\nMood: \"{{title}}\"\n---\nAn idea\n",
        );
        return (dir, root);
    }

    fn day(text: &str) -> NaiveDate {
        return NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap();
    }

    fn args(template: Option<&str>) -> FromTemplate {
        return FromTemplate {
            database: "Journal".to_string(),
            template: template.map(str::to_string),
            ..FromTemplate::default()
        };
    }

    #[test]
    fn a_page_whose_link_fails_is_not_made() {
        let (dir, root) = crate::modules::testing::workspace();
        write_text(
            root.clone(),
            "Pillars/_templates/Area.md".into(),
            "An area\n".into(),
        )
        .unwrap();
        let area = FromTemplate {
            database: "Pillars".to_string(),
            template: Some("Area".to_string()),
            title: Some("Rest".to_string()),
            // A row's path without `.md`, which names no file
            links: Some(vec![RowLink {
                property: "Goals".to_string(),
                target: "Goals/Run".to_string(),
            }]),
            ..FromTemplate::default()
        };
        let made = create_from_template(Path::new(&root), &Author::You, area, day("2026-12-03"));
        assert!(made.is_err());
        assert!(!dir.path().join("Pillars/rest.md").exists());
    }

    #[test]
    fn the_default_template_makes_its_repeats_page_for_the_day() {
        let (dir, root) = journal();
        let root = Path::new(&root);
        let made = create_from_template(root, &Author::You, args(None), day("2026-11-28")).unwrap();
        assert_eq!(
            made,
            Made {
                path: "Journal/2026-11-28.md".to_string(),
                is_new: true,
                linked: Vec::new()
            }
        );
        assert_eq!(
            read(&dir, "Journal/2026-11-28.md"),
            "---\ntitle: \"2026-11-28\"\nMood: Calm\nDate: 2026-11-28\n---\n## 28 November 2026\n\nStarted @2026-11-28.\n"
        );
        // There already, it stays as it is
        let again =
            create_from_template(root, &Author::You, args(None), day("2026-11-28")).unwrap();
        assert!(!again.is_new);

        // A week's page has the week as a range, for the day `at` names
        let weekly = FromTemplate {
            at: Some("2027-01-01".to_string()),
            ..args(Some("Weekly"))
        };
        let made = create_from_template(root, &Author::You, weekly, day("2026-11-28")).unwrap();
        assert_eq!(made.path, "Journal/2026-w53.md");
        assert_eq!(
            read(&dir, "Journal/2026-w53.md"),
            "---\ntitle: 2026-W53\nDate: { start: 2026-12-28, end: 2027-01-03 }\n---\n## Week 2026-W53\n"
        );
    }

    #[test]
    fn new_makes_the_first_period_from_today_without_a_page_so_tomorrows_can_be_prepared() {
        // Prepare: today's page made by the repeat
        let (dir, root) = journal();
        let root = Path::new(&root);
        let today = day("2026-11-28");
        create_from_template(root, &Author::You, args(None), today).unwrap();
        let new = |template: Option<&str>| FromTemplate {
            first_free: Some(true),
            ..args(template)
        };

        // Act: New in a view of today's pages, whose filter asks for today's date
        let in_view = FromTemplate {
            properties: Some(Map::from_iter([(
                "Date".to_string(),
                Value::from("2026-11-28"),
            )])),
            ..new(None)
        };
        let tomorrow = create_from_template(root, &Author::You, in_view, today).unwrap();
        let after = create_from_template(root, &Author::You, new(None), today).unwrap();
        // The weeks from the last of the year, apart from the days made above
        let weekly = || FromTemplate {
            at: Some("2026-12-30".to_string()),
            ..new(Some("Weekly"))
        };
        let this_week = create_from_template(root, &Author::You, weekly(), today).unwrap();
        let next_week = create_from_template(root, &Author::You, weekly(), today).unwrap();

        // Assert: each a new page, of its own period, its variables filled in for that period
        assert_eq!(
            [&tomorrow, &after],
            [
                &Made {
                    path: "Journal/2026-11-29.md".to_string(),
                    is_new: true,
                    linked: Vec::new()
                },
                &Made {
                    path: "Journal/2026-11-30.md".to_string(),
                    is_new: true,
                    linked: Vec::new()
                }
            ]
        );
        assert_eq!(
            read(&dir, "Journal/2026-11-29.md"),
            "---\ntitle: \"2026-11-29\"\nMood: Calm\nDate: 2026-11-29\n---\n## 29 November 2026\n\nStarted @2026-11-29.\n"
        );
        // The week's page wasn't there, so New makes it rather than the next week's
        assert_eq!(this_week.path, "Journal/2026-w53.md");
        assert_eq!(next_week.path, "Journal/2027-w01.md");
        assert_eq!(
            read(&dir, "Journal/2027-w01.md"),
            "---\ntitle: 2027-W01\nDate: { start: 2027-01-04, end: 2027-01-10 }\n---\n## Week 2027-W01\n"
        );
        // Asked for a day, as an agent asks, the day's page is found as it is
        let found = create_from_template(root, &Author::You, args(None), today).unwrap();
        assert_eq!(found.path, "Journal/2026-11-28.md");
        assert!(!found.is_new);
    }

    #[test]
    fn a_template_titled_today_names_and_dates_its_page_by_the_day() {
        // Prepare: an @Today template that doesn't repeat, as Notion's import leaves every one
        let (dir, root) = journal();
        write_text(
            root.clone(),
            "Journal/_templates/@Today.md".into(),
            "Notes for @{{date:iso}}\n".into(),
        )
        .unwrap();
        let root = Path::new(&root);
        let today = FromTemplate {
            template: Some("@Today".to_string()),
            ..args(None)
        };

        // Act
        let first = create_from_template(root, &Author::You, today.clone(), day("2026-11-28"));
        let second = create_from_template(root, &Author::You, today, day("2026-11-28"));

        // Assert: a second one that day gets a free name, as in Notion every New makes a page
        assert_eq!(first.unwrap().path, "Journal/2026-11-28.md");
        assert_eq!(second.unwrap().path, "Journal/2026-11-28-2.md");
        assert_eq!(
            read(&dir, "Journal/2026-11-28.md"),
            "---\ntitle: \"2026-11-28\"\nDate: 2026-11-28\n---\nNotes for @2026-11-28\n"
        );
        assert!(is_titled_today("@Today 2"));
        assert!(!is_titled_today("@Today's plan"));
    }

    #[test]
    fn a_titled_row_gets_a_free_name_and_the_given_values_over_the_presets() {
        let (dir, root) = journal();
        let root = Path::new(&root);
        let titled = |title: &str, properties: Option<Map<String, Value>>| FromTemplate {
            title: Some(title.to_string()),
            properties,
            ..args(Some("Idea"))
        };
        let first =
            create_from_template(root, &Author::You, titled("Plan", None), day("2026-11-28"));
        assert_eq!(first.unwrap().path, "Journal/plan.md");
        assert_eq!(
            read(&dir, "Journal/plan.md"),
            "---\ntitle: Plan\nMood: \"Plan\"\n---\nAn idea\n"
        );
        let mood = Map::from_iter([("Mood".to_string(), Value::from("Happy"))]);
        let second = create_from_template(
            root,
            &Author::You,
            titled("Plan", Some(mood)),
            day("2026-11-28"),
        );
        // Two rows may share a title; the second's name gets `-2`
        assert_eq!(second.unwrap().path, "Journal/plan-2.md");
        assert_eq!(
            read(&dir, "Journal/plan-2.md"),
            "---\ntitle: Plan\nMood: \"Happy\"\n---\nAn idea\n"
        );
    }

    #[test]
    fn unknown_databases_templates_and_days_are_refused_with_what_exists() {
        let (_dir, root) = journal();
        let root = Path::new(&root);
        let today = day("2026-11-28");
        let missing = create_from_template(root, &Author::You, args(Some("Nope")), today);
        let missing = missing.unwrap_err();
        assert_eq!(missing.kind, ErrorKind::NotFound);
        assert_eq!(
            missing.message,
            "Journal has no template Nope. Its templates: Daily, Idea, Weekly."
        );
        let bad_day = FromTemplate {
            at: Some("someday".to_string()),
            ..args(None)
        };
        let refused = create_from_template(root, &Author::You, bad_day, today).unwrap_err();
        assert_eq!(refused.kind, ErrorKind::Invalid);
        let elsewhere = FromTemplate {
            database: "Nowhere".to_string(),
            ..args(None)
        };
        let refused = create_from_template(root, &Author::You, elsewhere, today).unwrap_err();
        assert_eq!(refused.message, "Nowhere isn't a database");
    }

    #[test]
    fn a_databases_templates_list_with_their_titles_and_whether_they_are_titled_today() {
        let (_dir, root) = journal();
        write_text(
            root.clone(),
            "Journal/_templates/day.md".into(),
            "---\ntitle: \"@Today 2\"\n---\n".into(),
        )
        .unwrap();

        let listed = list(Path::new(&root), "Journal");

        let shown: Vec<(&str, &str, bool)> = listed
            .iter()
            .map(|t| (t.name.as_str(), t.title.as_str(), t.is_today))
            .collect();
        assert_eq!(
            shown,
            [
                ("Daily", "Daily", false),
                ("Idea", "Idea", false),
                ("Weekly", "Weekly", false),
                ("day", "@Today 2", true)
            ]
        );
        assert_eq!(listed[3].path, "Journal/_templates/day.md");
    }

    #[test]
    fn a_page_shows_itself_where_a_view_block_or_a_tab_filters_on_this() {
        let view = |yaml: &str| {
            format!(
                "Notes\n\n> ```kioku-view\n> {}\n> ```\n",
                yaml.replace('\n', "\n> ")
            )
        };
        assert!(shows_this_page(&view(
            "database: Habits\nfilter:\n  - { property: Day, contains: $this }"
        )));
        assert!(shows_this_page(&view(
            "database: Habits\ntabs:\n  - filter: [{ any: [{ property: Day, is: \"$this\" }] }]"
        )));
        assert!(!shows_this_page(&view(
            "database: Habits # $this\nfilter:\n  - { property: Day, contains: $this page }"
        )));
    }
}
