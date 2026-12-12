//! `kioku app new <id> [--name <name>] [--template <template>]` and `kioku app check [<id>]`: start an app in a
//! workspace and check its apps, see `modules::agents::apps`. The workspace is `--workspace <folder>`, else
//! `KIOKU_WORKSPACE`, else the current folder.

use super::flag;
use crate::environment::git;
use crate::modules::agents::apps::{self as app_tools, CreateAppArgs};
use crate::modules::apps::{self, lint, templates};
use crate::modules::pages::apply::Author;
use std::path::PathBuf;

const USAGE: &str = "Usage: kioku app new <id> [--name <name>] [--template <template>] [--workspace <folder>]\n       kioku app check [<id>] [--workspace <folder>]";

pub fn run(args: &[String]) -> i32 {
    let Some((command, rest)) = args.split_first() else {
        eprintln!("{USAGE}");
        return 2;
    };
    let root = match workspace(rest) {
        Ok(root) => root,
        Err(message) => {
            eprintln!("{message}");
            return 1;
        }
    };
    let words = positional(rest);
    return match (command.as_str(), words.as_slice()) {
        ("new", [id]) => new(&root, id, rest),
        ("check", []) => check(&root, None),
        ("check", [id]) => check(&root, Some(id)),
        _ => {
            eprintln!("{USAGE}");
            2
        }
    };
}

/// The arguments that aren't options or their values
fn positional(args: &[String]) -> Vec<&str> {
    let mut words = Vec::new();
    let mut is_value = false;
    for arg in args {
        if is_value {
            is_value = false;
        } else if arg.starts_with("--") {
            is_value = true;
        } else {
            words.push(arg.as_str());
        }
    }
    return words;
}

fn workspace(args: &[String]) -> Result<PathBuf, String> {
    let path = flag(args, "--workspace")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var("KIOKU_WORKSPACE")
                .ok()
                .filter(|p| !p.trim().is_empty())
                .map(PathBuf::from)
        })
        .or_else(|| std::env::current_dir().ok())
        .ok_or("No workspace: pass --workspace <folder>")?;
    if !git::is_repository(&path) {
        return Err(format!(
            "{} isn't a Kioku workspace; pass --workspace <folder>",
            path.display()
        ));
    }
    return Ok(path);
}

fn new(root: &std::path::Path, id: &str, args: &[String]) -> i32 {
    let template = flag(args, "--template").unwrap_or("blank");
    if !templates::NAMES.contains(&template) {
        eprintln!(
            "There is no template {template:?}; use one of {}",
            templates::NAMES.join(", ")
        );
        return 2;
    }
    let name = flag(args, "--name").map(str::to_string).unwrap_or_else(|| {
        let last = id.rsplit('.').next().unwrap_or(id).replace('-', " ");
        let mut chars = last.chars();
        return chars
            .next()
            .map(|first| first.to_uppercase().collect::<String>() + chars.as_str())
            .unwrap_or_default();
    });
    let args = CreateAppArgs {
        id: id.to_string(),
        name,
        template: Some(template.to_string()),
        reason: "kioku app new".to_string(),
    };
    return match app_tools::create_app(root, &Author::You, args, false) {
        Ok(made) => {
            println!("{made}");
            0
        }
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}

/// Prints each app's check, and fails when one has a problem
fn check(root: &std::path::Path, id: Option<&str>) -> i32 {
    let list = match id {
        Some(id) => match apps::info(root, id) {
            Some(app) => vec![app],
            None => {
                eprintln!("The workspace has no app {id} in .kioku/apps/");
                return 1;
            }
        },
        None => apps::list(root),
    };
    if list.is_empty() {
        println!("The workspace has no apps.");
        return 0;
    }
    let mut code = 0;
    for app in list {
        let findings = lint::check(root, &app);
        if !findings.is_empty() {
            code = 1;
        }
        println!("{}", lint::report(&app.id, &findings).trim_end());
    }
    return code;
}
