//! `kioku app new <id> [--name <name>] [--template <template>]`, `kioku app check [<id>]` and
//! `kioku app pack <id> [--out <file>]`: start an app in a workspace, check its apps, and make a `.kiokuapp` of one
//! that another workspace adds, see `modules::agents::apps` and `modules::apps::package`. The workspace is `--workspace <folder>`, else
//! `KIOKU_WORKSPACE`, else the current folder.

use super::flag;
use crate::environment::git;
use crate::modules::agents::apps::{self as app_tools, CreateAppArgs};
use crate::modules::apps::{self, lint, templates};
use crate::modules::pages::apply::Author;
use std::path::PathBuf;

const USAGE: &str = "Usage: kioku app new <id> [--name <name>] [--template <template>] [--workspace <folder>]\n       kioku app check [<id>] [--workspace <folder>]\n       kioku app pack <id> [--out <file>] [--workspace <folder>]";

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
        ("pack", [id]) => pack(&root, id, rest),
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

/// Writes the app `id` as `<id>.kiokuapp`, or to `--out`, after checking it as adding it will
fn pack(root: &std::path::Path, id: &str, args: &[String]) -> i32 {
    let out = flag(args, "--out")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(format!("{id}.{}", apps::package::EXTENSION)));
    let bytes = match apps::package::pack(root, id) {
        Ok(bytes) => bytes,
        Err(message) => {
            eprintln!("{message}");
            return 1;
        }
    };
    if let Some(app) = apps::info(root, id) {
        let findings = lint::check(root, &app);
        if !findings.is_empty() {
            eprintln!("{}", lint::report(id, &findings));
            eprintln!("Fix these first: Kioku refuses to add an app with problems.");
            return 1;
        }
    }
    if let Err(error) = std::fs::write(&out, bytes) {
        eprintln!("Can't write {}: {error}", out.display());
        return 1;
    }
    println!("Wrote {}", out.display());
    return 0;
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
