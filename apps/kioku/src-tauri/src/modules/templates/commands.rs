//! The app's commands for templates. The window passes its own local time as `now` or `at`, so a page is made for
//! the day the person sees.

use crate::common::KiokuError;
use crate::environment::workspace::root;
use crate::modules::database::definition::Repeat;
use crate::modules::database::schema::Schemas;
use crate::modules::pages::apply::Author;
use crate::modules::templates::repeats::{self, RepeatsRun};
use crate::modules::templates::{self, periods, render, FromTemplate, Made, NewPage};
use chrono::{Local, NaiveDate, NaiveDateTime};
use serde::Deserialize;

/// Makes a row from one of a database's templates, the default when none is named, see `FromTemplate`
#[tauri::command(async)]
#[specta::specta]
pub fn create_from_template(root_path: String, args: FromTemplate) -> Result<Made, KiokuError> {
    let today = Local::now().date_naive();
    return templates::create_from_template(&root(&root_path)?, &Author::You, args, today);
}

/// A page with no text yet to start from a template, see `start_from_template`
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StartFromTemplate {
    /// The database's folder
    pub database: String,
    /// The template's name in `Templates/<database name>/`
    pub template: String,
    /// The page, a row of the database
    pub path: String,
    /// The page's text, its frontmatter if any
    pub text: String,
    /// The day the template's variables mean, `YYYY-MM-DD`
    pub at: String,
}

/// The page's text started from a template of its database, as Notion does when one is picked on an empty page: the
/// template's body, and its presets where the page has no value. The window writes it through the page's own save;
/// the period pages its links name that aren't there yet are made here.
#[tauri::command(async)]
#[specta::specta]
pub fn start_from_template(
    root_path: String,
    args: StartFromTemplate,
) -> Result<String, KiokuError> {
    let root = root(&root_path)?;
    let schemas = Schemas::load(&root)?;
    let folder = schemas
        .find_folder(&args.database)
        .ok_or_else(|| KiokuError::not_found(format!("{} is not a database", args.database)))?;
    let template = templates::template_path(&folder, &args.template);
    let source = crate::modules::files::read(&root, &template)?;
    let title = crate::modules::files::names::title_of(&args.path);
    let (vars, linked) = templates::template_vars(
        &root,
        &schemas,
        &folder,
        &args.template,
        &source,
        day(&args.at)?,
        title,
        true,
    )?;
    let text = render::start(&args.text, &source, &vars).map_err(KiokuError::invalid)?;
    templates::write_linked(&root, &Author::You, linked)?;
    return Ok(text);
}

/// Makes the repeats' pages due at `now`, the window's local `YYYY-MM-DDTHH:MM`, see `repeats::run_repeats`
#[tauri::command(async)]
#[specta::specta]
pub fn run_repeats(root_path: String, now: String) -> Result<RepeatsRun, KiokuError> {
    return repeats::run_repeats(&root(&root_path)?, moment(&now)?);
}

/// Today's page of the template that repeats daily, as it starts, see `repeats::today_page`
#[tauri::command(async)]
#[specta::specta]
pub fn today_page(root_path: String, now: String) -> Result<Option<NewPage>, KiokuError> {
    return repeats::today_page(&root(&root_path)?, moment(&now)?);
}

/// The name a repeat gives its page for the day `at`, `YYYY-MM-DD`, such as the example in its settings
#[tauri::command(async)]
#[specta::specta]
pub fn repeat_title(repeat: Repeat, at: String) -> Result<String, KiokuError> {
    return Ok(periods::occurrence(&repeat, day(&at)?).title);
}

fn moment(now: &str) -> Result<NaiveDateTime, KiokuError> {
    return NaiveDateTime::parse_from_str(now, "%Y-%m-%dT%H:%M")
        .map_err(|_| KiokuError::invalid(format!("{now} is not a local YYYY-MM-DDTHH:MM")));
}

fn day(at: &str) -> Result<NaiveDate, KiokuError> {
    return NaiveDate::parse_from_str(at, "%Y-%m-%d")
        .map_err(|_| KiokuError::invalid(format!("{at} is not a day, YYYY-MM-DD")));
}
