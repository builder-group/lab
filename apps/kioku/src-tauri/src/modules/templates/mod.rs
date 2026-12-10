//! Database templates and repeating templates, the same for the window and `kioku mcp`.
//!
//! A database's templates are pages in the database's `_templates/`, and `templates:` in its `database.yaml` names
//! the default and the ones that repeat (`database::definition`). Here a template becomes a page:
//!
//! - `render`: the day filled in, the template's frontmatter as presets and its body as the page's body
//! - `periods`: when a repeat is due and the date property's value, the day or the period
//! - `period_page`: a repeat's page for a period, found by its date
//! - `create_from_template`: a new row from a template through `pages::apply`, for New in the window and agents
//! - `repeats`: making each due repeat's page once per device, never for missed periods
//!
//! See "Templates and repeats" in `crates/kioku-format/SPEC.md`.

pub mod commands;
pub mod period_page;
pub mod periods;
pub mod render;
pub mod repeats;

use crate::common::timing::lap;
use crate::common::{ErrorKind, KiokuError};
use crate::modules::database::dates;
use crate::modules::database::definition::{Definition, Period, PropertyType};
use crate::modules::database::new_row::RowLink;
use crate::modules::database::schema::{Kind, Schemas};
use crate::modules::files;
use crate::modules::files::names::free_path;
use crate::modules::index;
use crate::modules::pages::apply::{self, Author, Op};
use crate::modules::pages::resolve::IndexPages;
use chrono::NaiveDate;
use kioku_format::frontmatter;
use kioku_format::links::{self, Resolved};
use kioku_format::names::{self, file_name, NameStyle};
use kioku_format::title::{self, Days};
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
    /// The page's title, as `title:` holds it, which names its file with `-2` added when that is taken. Left out, the
    /// page takes the template's, as in Notion, its @Today filled in, and a template that repeats makes its page for
    /// the day `at` names, dated like the repeat's. A page without a template is untitled. The window gives a title as
    /// typed instead, see `create_from_template`.
    #[serde(skip)]
    #[specta(skip)]
    pub title: Option<String>,
    /// As New in the app, always a new page, as Notion's New makes one: a template that repeats doesn't look for its
    /// period's page, so one titled @Today makes a second page for the day once the day has one. Without it, a
    /// repeating template and no `title` make `at`'s period's page as the repeat would, or find it there.
    #[serde(default)]
    #[specta(optional)]
    pub always_new: Option<bool>,
    /// An empty row without a template, as New's Empty page, whatever `template` and the default say
    #[serde(default)]
    #[specta(optional)]
    pub empty: Option<bool>,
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

/// Makes a row of a database from one of its templates through `pages::apply`, see `FromTemplate`. `today` is the
/// day `at` means when it is left out or relative.
pub fn create_from_template(
    root: &Path,
    author: &Author,
    args: FromTemplate,
    today: NaiveDate,
) -> Result<Made, KiokuError> {
    let finding = lap("template: find the database and name");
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
        _ if args.empty == Some(true) => None,
        Some(template) => Some(template.trim().to_string()),
        None => {
            return Err(KiokuError::invalid(format!(
                "{folder} has no default template, so name one. {}",
                listed(&folder, &names)
            )))
        }
    };
    if let Some(template) = template.as_ref().filter(|t| !names.contains(t)) {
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
    let repeat = definition
        .repeats
        .iter()
        .find(|r| Some(&r.template) == template.as_ref())
        .filter(|_| args.always_new != Some(true));
    let mut set = args.properties.unwrap_or_default();
    let title = match (args.title, repeat, &template) {
        (Some(title), ..) => title,
        (None, Some(repeat), _) => {
            let property = date_property(&definition);
            let property = property.as_deref();
            let is_daily = repeats_daily(&definition);
            if let Some(path) = period_page::find(root, &folder, property, repeat, is_daily, day) {
                return Ok(Made {
                    path,
                    is_new: false,
                    linked: Vec::new(),
                });
            }
            // The page's own day or period wins over a value the view asks for
            set.extend([period_page::date(
                property,
                &periods::occurrence(repeat, day),
            )]);
            title_on(root, &folder, &repeat.template, day)?
        }
        // Like Notion's, a page from a template takes its title, untitled from an untitled one
        (None, None, Some(template)) => title_on(root, &folder, template, day)?,
        (None, None, None) => String::new(),
    };
    drop(finding);
    let making = lap("template: text");
    let made = made_text(root, &folder, template.as_deref(), day, &title, &set)?;
    drop(making);
    // The view's links, then the template's presets from the other side, each once
    let mut links = args.links.unwrap_or_default();
    for link in made.links {
        if !links.contains(&link) {
            links.push(link);
        }
    }
    let linked = links.iter().map(|l| l.target.clone()).collect();
    let _writing = lap("template: write");
    let mut tries = 0;
    loop {
        let path = path_for(root, &folder, &title);
        match write_new(root, author, &path, made.text.clone(), links.clone()) {
            Ok(()) => {
                return Ok(Made {
                    path,
                    is_new: true,
                    linked,
                })
            }
            // Another row took the name since, such as of rows added quickly one after another; a repeat's page
            // has no other name
            Err(e)
                if e.kind == ErrorKind::CreatedMeanwhile
                    && repeat.is_none()
                    && tries < MOST_TRIES =>
            {
                tries += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

/// How often a new row looks for a free name again after another took the one it found
const MOST_TRIES: usize = 20;

/// A page made from a template: its text, and the links to it its template presets from the other side, which the
/// rows they name get in the same write
pub struct MadeText {
    pub text: String,
    pub links: Vec<RowLink>,
}

/// The text of a row titled `title` of the database at `folder`, made from `template` for `day` or empty without one,
/// with `title:` first and `set` set, the keys its template lacks in the database's order (format spec, section 5),
/// and where neither gives a status, Notion's, its first one of To-do (`Kind::starts_as`),
/// without the template's presets of reverse sides, which are its `links` (`reverse_presets`)
pub fn made_text(
    root: &Path,
    folder: &str,
    template: Option<&str>,
    day: NaiveDate,
    title: &str,
    set: &Map<String, Value>,
) -> Result<MadeText, KiokuError> {
    let schemas = Schemas::load(root)?;
    let (made, links) = match template {
        Some(template) => {
            let path = template_path(folder, template);
            let text =
                files::read(root, &path).map_err(|e| KiokuError::new(ErrorKind::NotFound, e))?;
            let made = render::instantiate(&text, day).map_err(KiokuError::invalid)?;
            reverse_presets(root, &schemas, folder, &path, made)?
        }
        None => (String::new(), Vec::new()),
    };
    let refused = |refusal| {
        KiokuError::invalid(crate::common::format_words::refusal(
            refusal,
            template.unwrap_or(title),
        ))
    };
    // One key at a time, since a key new to the frontmatter goes at its end
    let order = schemas
        .get(folder)
        .map(|s| s.properties.as_slice())
        .unwrap_or(&[]);
    let (given, _) = frontmatter::parse(&made);
    let mut set = set.clone();
    for property in order {
        if let Some(start) = property.kind.starts_as() {
            let has_value = given.get(&property.name).is_some_and(|v| !v.is_null());
            if !has_value && !set.contains_key(&property.name) {
                set.insert(property.name.clone(), Value::from(start));
            }
        }
    }
    let mut keys: Vec<&String> = set.keys().collect();
    keys.sort_by_key(|key| {
        order
            .iter()
            .position(|p| &p.name == *key)
            .unwrap_or(usize::MAX)
    });
    let mut made = made;
    for key in keys {
        let one = Map::from_iter([(key.clone(), set[key].clone())]);
        made = apply::with_properties(&made, one, &[], &[], &[]).map_err(refused)?;
    }
    let made = title::with_title(&made, title, true).map_err(refused)?;
    return Ok(MadeText { text: made, links });
}

/// `text`, a page made from the template at `template` of the database at `folder`, without the template's presets of
/// the database's reverse sides, and the links they ask for: each link to a row of the database declaring the
/// relation, written into that row (format spec, section 7.7). A link naming another page is left out.
pub fn reverse_presets(
    root: &Path,
    schemas: &Schemas,
    folder: &str,
    template: &str,
    text: String,
) -> Result<(String, Vec<RowLink>), KiokuError> {
    let Some(schema) = schemas.get(folder) else {
        return Ok((text, Vec::new()));
    };
    let (values, _) = frontmatter::parse(&text);
    let preset: Vec<(&str, &str, &Value)> = schema
        .properties
        .iter()
        .filter_map(|p| match (&p.kind, values.get(&p.name)) {
            (Kind::Reverse { database, .. }, Some(value)) => {
                Some((p.name.as_str(), database.as_str(), value))
            }
            _ => None,
        })
        .collect();
    if preset.is_empty() {
        return Ok((text, Vec::new()));
    }
    let links = index::with_index(root, |conn| {
        index::refresh(conn, root, None)?;
        let pages = IndexPages::new(conn, schemas);
        let mut links: Vec<RowLink> = Vec::new();
        for (property, database, value) in &preset {
            for target in links::in_value(value) {
                let Resolved::Page(row) = links::resolve(&pages, template, &target) else {
                    continue;
                };
                let link = RowLink {
                    property: property.to_string(),
                    target: row,
                };
                if names::parent(&link.target) == *database && !links.contains(&link) {
                    links.push(link);
                }
            }
        }
        return pages.checked(links);
    })?;
    let keys: Vec<String> = preset.iter().map(|(name, ..)| name.to_string()).collect();
    let text = frontmatter::set(&text, &Map::new(), &keys).map_err(|refusal| {
        KiokuError::invalid(crate::common::format_words::refusal(refusal, template))
    })?;
    return Ok((text, links));
}

/// Writes a page made from a template at `path` as `author`, with the `links` of its row in the same op,
/// `Op::Create`, so a link that fails leaves no page
pub fn write_new(
    root: &Path,
    author: &Author,
    path: &str,
    text: String,
    links: Vec<RowLink>,
) -> Result<(), KiokuError> {
    let op = Op::Create {
        folder: names::parent(path).to_string(),
        title: title::read(path, &text).written,
        text,
        at: Some(path.to_string()),
        last_among: None,
        links,
    };
    apply::apply_one(root, author, op)?;
    return Ok(());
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
    /// It has a title, which a page made from it takes
    pub is_titled: bool,
}

/// The database's templates, sorted by name, see `Template`
pub fn list(root: &Path, database: &str) -> Vec<Template> {
    return names(root, database)
        .into_iter()
        .map(|name| {
            let path = template_path(database, &name);
            let written = files::read(root, &path)
                .map(|text| title::read(&path, &text).written)
                .unwrap_or_else(|_| title::escaped(&name));
            let title = title::words_alone(&written, crate::modules::pages::shown::today());
            let is_titled = !title.is_empty();
            return Template {
                name,
                path,
                title,
                is_titled,
            };
        })
        .collect();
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

/// The title the template `name` of the database at `folder` gives a page made for `day`: its own, with the day
/// filled in where it mentions it, Notion's @Today
pub fn title_on(
    root: &Path,
    folder: &str,
    name: &str,
    day: NaiveDate,
) -> Result<String, KiokuError> {
    let path = template_path(folder, name);
    let text = files::read(root, &path).map_err(|e| KiokuError::new(ErrorKind::NotFound, e))?;
    let made = render::instantiate(&text, day).map_err(KiokuError::invalid)?;
    return Ok(title::read(&path, &made).written);
}

/// The free path of a new row titled `title` of the database at `folder`, named by its title's words
pub fn path_for(root: &Path, folder: &str, title: &str) -> String {
    let words = title::words_alone(title, Days::Written);
    let name = format!("{}.md", file_name(&words, NameStyle::Slug));
    return free_path(root, folder, &name, false);
}

/// The database's first `date` property, which a repeat's page gets the day or the period in
pub fn date_property(definition: &Definition) -> Option<String> {
    return definition
        .properties
        .iter()
        .find(|p| p.kind == PropertyType::Date)
        .map(|p| p.name.clone());
}

/// Whether the database has a daily repeat, whose pages a period's page must not be taken for, see `period_page::find`
pub fn repeats_daily(definition: &Definition) -> bool {
    return definition.repeats.iter().any(|r| r.every == Period::Day);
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
            "---\ntitle: \"@{{date}}\"\nMood: Calm\n---\n## Plan\n\nStarted @{{date}}.\n",
        );
        write("Journal/_templates/Weekly.md", "## Wins\n");
        write(
            "Journal/_templates/Idea.md",
            "---\nMood: \"Curious\"\n---\nAn idea\n",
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
    fn rows_made_at_once_each_get_a_name() {
        let (_dir, root) = journal();
        let made: Vec<String> = std::thread::scope(|scope| {
            let makers: Vec<_> = (0..6)
                .map(|_| {
                    scope.spawn(|| {
                        let idea = FromTemplate {
                            always_new: Some(true),
                            ..args(Some("Idea"))
                        };
                        create_from_template(
                            Path::new(&root),
                            &Author::You,
                            idea,
                            day("2026-12-03"),
                        )
                        .unwrap()
                        .path
                    })
                })
                .collect();
            makers
                .into_iter()
                .map(|maker| maker.join().unwrap())
                .collect()
        });
        let names: std::collections::BTreeSet<&String> = made.iter().collect();
        assert_eq!(names.len(), 6, "{made:?}");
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
    fn a_template_presets_a_reverse_side_by_linking_the_new_row_from_the_rows_it_names() {
        // Prepare: Pillars' `Goals` is the reverse side of Goals' `Pillar`, which a template of Pillars presets
        let (dir, root) = crate::modules::testing::workspace();
        write_text(
            root.clone(),
            "Pillars/_templates/Area.md".into(),
            "---\nGoals:\n  - \"[[Goals/Run]]\"\n  - \"[[Journal]]\"\n---\nAn area\n".into(),
        )
        .unwrap();
        let area = FromTemplate {
            database: "Pillars".to_string(),
            template: Some("Area".to_string()),
            title: Some("Rest".to_string()),
            ..FromTemplate::default()
        };

        // Act
        let made =
            create_from_template(Path::new(&root), &Author::You, area, day("2026-12-03")).unwrap();

        // Assert: the row it names lists the new row, which holds no key of its own, and a page of no row is left out
        assert_eq!(made.linked, vec!["Goals/Run.md".to_string()]);
        assert_eq!(
            read(&dir, "Pillars/rest.md"),
            "---\ntitle: Rest\n---\nAn area\n"
        );
        assert!(read(&dir, "Goals/Run.md").contains("Pillar:\n  - \"[[Pillars/rest]]\"\n"));
        // The template keeps the preset, edited from its own side
        crate::modules::pages::apply::apply_one(
            Path::new(&root),
            &Author::You,
            Op::Link {
                database: "Pillars".into(),
                path: "Pillars/_templates/Area.md".into(),
                property: "Goals".into(),
                target: "Goals/Squat.md".into(),
                linked: true,
            },
        )
        .unwrap();
        assert!(read(&dir, "Pillars/_templates/Area.md").contains("  - \"[[Goals/Squat]]\"\n"));
        assert!(!read(&dir, "Goals/Squat.md").contains("Area"));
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
            "---\ntitle: \"@2026-11-28\"\nMood: Calm\nDate: 2026-11-28\n---\n## Plan\n\nStarted @2026-11-28.\n"
        );
        // There already, it stays as it is
        let again =
            create_from_template(root, &Author::You, args(None), day("2026-11-28")).unwrap();
        assert!(!again.is_new);

        // A week's page has its template's title and the week as a range, for the day `at` names
        let weekly = FromTemplate {
            at: Some("2027-01-01".to_string()),
            ..args(Some("Weekly"))
        };
        let made = create_from_template(root, &Author::You, weekly, day("2026-11-28")).unwrap();
        assert_eq!(made.path, "Journal/weekly.md");
        assert_eq!(
            read(&dir, "Journal/weekly.md"),
            "---\ntitle: Weekly\nDate: { start: 2026-12-28, end: 2027-01-03 }\n---\n## Wins\n"
        );
    }

    #[test]
    fn new_always_makes_a_page_so_a_repeating_today_template_makes_a_second_one_for_the_day() {
        // Prepare: an @Today template that repeats every day, and the day's page its repeat made
        let (dir, root) = journal();
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Journal/database.yaml",
            "properties:\n  - name: Date\n    type: date\n\ntemplates:\n  repeat:\n    - template: \"@Today\"\n      every: day\n",
        );
        write(
            "Journal/_templates/@Today.md",
            "---\ntitle: \"@{{date}}\"\n---\nNotes for @{{date}}\n",
        );
        let root = Path::new(&root);
        let today = day("2026-11-28");
        let template = || FromTemplate {
            template: Some("@Today".to_string()),
            ..args(None)
        };
        let repeat = create_from_template(root, &Author::You, template(), today).unwrap();

        // Act: New, as the app asks
        let new = FromTemplate {
            always_new: Some(true),
            ..template()
        };
        let second = create_from_template(root, &Author::You, new, today).unwrap();

        // Assert: a second page for the day, as Notion's New makes one, titled and named by the day, its date left
        // to the template and the view, as Notion's
        assert_eq!(repeat.path, "Journal/2026-11-28.md");
        assert_eq!(
            second,
            Made {
                path: "Journal/2026-11-28-2.md".to_string(),
                is_new: true,
                linked: Vec::new()
            }
        );
        assert_eq!(
            read(&dir, "Journal/2026-11-28-2.md"),
            "---\ntitle: \"@2026-11-28\"\n---\nNotes for @2026-11-28\n"
        );
        // Asked as an agent asks, the repeat's page for the day is found as it is
        let found = create_from_template(root, &Author::You, template(), today).unwrap();
        assert_eq!(found.path, "Journal/2026-11-28.md");
        assert!(!found.is_new);
    }

    #[test]
    fn a_template_titled_with_its_day_titles_and_names_its_page_by_the_day_and_leaves_its_date_empty(
    ) {
        // Prepare: an @Today template that doesn't repeat, as Notion's import leaves every one, in a database with a
        // date property
        let (dir, root) = journal();
        write_text(
            root.clone(),
            "Journal/_templates/@Today.md".into(),
            "---\ntitle: \"@{{date}}\"\n---\nNotes for @{{date}}\n".into(),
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

        // Assert: the page's title is the day's mention, and its date property stays empty, as in Notion; a second
        // one that day gets a free name, as in Notion every New makes a page
        assert_eq!(first.unwrap().path, "Journal/2026-11-28.md");
        assert_eq!(second.unwrap().path, "Journal/2026-11-28-2.md");
        assert_eq!(
            read(&dir, "Journal/2026-11-28.md"),
            "---\ntitle: \"@2026-11-28\"\n---\nNotes for @2026-11-28\n"
        );
    }

    #[test]
    fn a_page_from_a_template_takes_its_title_and_one_from_an_untitled_template_none() {
        // Prepare
        let (dir, root) = journal();
        let write =
            |path: &str, text: &str| write_text(root.clone(), path.into(), text.into()).unwrap();
        write(
            "Journal/_templates/blank.md",
            "---\ntitle: \"\"\n---\nBlank\n",
        );
        let root = Path::new(&root);
        let make = |template: &str| {
            create_from_template(root, &Author::You, args(Some(template)), day("2026-11-28"))
                .unwrap()
                .path
        };

        // Act
        let (idea, again, blank) = (make("Idea"), make("Idea"), make("blank"));

        // Assert: titled like the template each time, as Notion's, named apart
        assert_eq!(idea, "Journal/idea.md");
        assert_eq!(again, "Journal/idea-2.md");
        assert_eq!(
            read(&dir, &again),
            "---\ntitle: Idea\nMood: \"Curious\"\n---\nAn idea\n"
        );
        assert_eq!(blank, "Journal/untitled.md");
        assert_eq!(read(&dir, &blank), "---\ntitle: \"\"\n---\nBlank\n");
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
            "---\ntitle: Plan\nMood: \"Curious\"\n---\nAn idea\n"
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
    fn an_empty_row_gets_its_values_in_the_databases_order_whatever_the_default() {
        let (dir, root) = journal();
        let values = Map::from_iter([
            ("Date".to_string(), Value::from("2026-12-03")),
            ("Mood".to_string(), Value::from("Calm")),
            ("Other".to_string(), Value::from("Kept")),
        ]);
        let empty = FromTemplate {
            title: Some("Walk".to_string()),
            empty: Some(true),
            properties: Some(values),
            ..args(None)
        };

        let made = create_from_template(Path::new(&root), &Author::You, empty, day("2026-12-03"));

        // Mood comes before Date in the database, and a key it doesn't name after them
        assert_eq!(made.unwrap().path, "Journal/walk.md");
        assert_eq!(
            read(&dir, "Journal/walk.md"),
            "---\ntitle: Walk\nMood: Calm\nDate: 2026-12-03\nOther: Kept\n---\n"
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
    fn a_databases_templates_list_with_their_titles_and_whether_they_have_one() {
        let (_dir, root) = journal();
        write_text(
            root.clone(),
            "Journal/_templates/day.md".into(),
            "---\ntitle: \"@{{date}} 2\"\n---\n".into(),
        )
        .unwrap();
        write_text(
            root.clone(),
            "Journal/_templates/untitled.md".into(),
            "---\ntitle: \"\"\n---\n".into(),
        )
        .unwrap();

        let listed = list(Path::new(&root), "Journal");

        let shown: Vec<(&str, &str, bool)> = listed
            .iter()
            .map(|t| (t.name.as_str(), t.title.as_str(), t.is_titled))
            .collect();
        assert_eq!(
            shown,
            [
                ("Daily", "Today", true),
                ("Idea", "Idea", true),
                ("Weekly", "Weekly", true),
                ("day", "Today 2", true),
                ("untitled", "", false)
            ]
        );
        assert_eq!(listed[3].path, "Journal/_templates/day.md");
    }
}
