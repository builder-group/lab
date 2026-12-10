//! The app's commands for templates. The window passes its own local time as `now` or `at`, so a page is made for
//! the day the person sees.

use crate::common::timing::lap;
use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::database::new_row::RowLink;
use crate::modules::database::schema::Schemas;
use crate::modules::pages::apply::Author;
use crate::modules::pages::commands::TitleInput;
use crate::modules::pages::listing::Listed;
use crate::modules::templates::repeats::{self, RepeatsRun};
use crate::modules::templates::{self, render, FromTemplate, Made, Template};
use chrono::{Local, NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};

/// Makes a row from one of a database's templates, the default when none is named, see `FromTemplate`, titled `title`,
/// the title as the person typed it
#[tauri::command(async)]
#[specta::specta]
pub fn create_from_template(
    root_path: String,
    args: FromTemplate,
    title: Option<TitleInput>,
) -> Result<Listed<Made>, KiokuError> {
    let root = root(&root_path)?;
    let today = Local::now().date_naive();
    let args = FromTemplate {
        title: title.map(|title| title.written()).transpose()?,
        ..args
    };
    let made = templates::create_from_template(&root, &Author::You, args, today)?;
    let at = [made.path.clone()];
    let _listing = lap("template: file list change");
    return Ok(Listed::at(&root, made, &at));
}

/// A page with no text yet to start from a template, see `start_from_template`
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StartFromTemplate {
    /// The database's folder
    pub database: String,
    /// The template's name in the database's `_templates/`
    pub template: String,
    /// The page, a row of the database
    pub path: String,
    /// The page's text, its frontmatter if any
    pub text: String,
    /// The day the template's `{{date}}` means, `YYYY-MM-DD`
    pub at: String,
}

/// A page started from a template, see `start_from_template`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct Started {
    pub text: String,
    /// The links to the page its template presets from the other side, for the window to write into the rows they name
    pub links: Vec<RowLink>,
}

/// The page's text started from a template of its database, as Notion does when one is picked on an empty page: the
/// template's body, and its presets where the page has no value. The window writes it through the page's own save,
/// then the links its template presets from the other side (`templates::reverse_presets`).
#[tauri::command(async)]
#[specta::specta]
pub fn start_from_template(
    root_path: String,
    args: StartFromTemplate,
) -> Result<Started, KiokuError> {
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    let folder = schemas
        .find_folder(&args.database)
        .ok_or_else(|| KiokuError::not_found(format!("{} isn't a database", args.database)))?;
    let template = templates::template_path(&folder, &args.template);
    let source = crate::modules::files::read(&root, &template)?;
    let title = kioku_format::names::stem_of(&args.path);
    let started =
        render::start(&args.text, &source, day(&args.at)?, title).map_err(KiokuError::invalid)?;
    let (text, links) = templates::reverse_presets(&root, &schemas, &folder, &template, started)?;
    return Ok(Started { text, links });
}

/// Makes the repeats' pages due at `now`, the window's local `YYYY-MM-DDTHH:MM`, see `repeats::run_repeats`
#[tauri::command(async)]
#[specta::specta]
pub fn run_repeats(root_path: String, now: String) -> Result<RepeatsRun, KiokuError> {
    return repeats::run_repeats(&root(&root_path)?, moment(&now)?);
}

/// A database's templates, for its New menu, see `Template`
#[tauri::command(async)]
#[specta::specta]
pub fn database_templates(
    root_path: String,
    database: String,
) -> Result<Vec<Template>, KiokuError> {
    return Ok(templates::list(
        &root(&root_path)?,
        database.trim_matches('/'),
    ));
}

fn moment(now: &str) -> Result<NaiveDateTime, KiokuError> {
    return NaiveDateTime::parse_from_str(now, "%Y-%m-%dT%H:%M")
        .map_err(|_| KiokuError::invalid(format!("{now} isn't a local YYYY-MM-DDTHH:MM")));
}

fn day(at: &str) -> Result<NaiveDate, KiokuError> {
    return NaiveDate::parse_from_str(at, "%Y-%m-%d")
        .map_err(|_| KiokuError::invalid(format!("{at} isn't a day, YYYY-MM-DD")));
}
