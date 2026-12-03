//! `kioku import-notion`, `kioku import-notion-api` and `kioku notion-record`: the Notion imports and the recorder of
//! Notion's answers, each printing its summary as JSON

use super::flag;
use crate::modules::import::notion_api::{self, secret, Outcome};
use crate::modules::import::{self, ImportProgress};
use crate::modules::workspace::WorkspaceStart;
use kioku_interop::notion::api::{self as interop, Http, Options, Source, Start, Transport};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

/// `kioku import-notion <workspace> <export>`: imports into a folder, made a workspace if needed, and prints the
/// summary as JSON
pub fn import_notion(args: &[String]) -> i32 {
    let [root, source] = args else {
        eprintln!("Usage: kioku import-notion <workspace folder> <export zip or folder>");
        return 2;
    };
    let result =
        crate::modules::workspace::open(root.clone(), WorkspaceStart::Bare).and_then(|_| {
            let progress = |p: ImportProgress| eprintln!("{}: {}/{}", p.phase, p.done, p.total);
            let root = crate::environment::workspace::root(root)?;
            return Ok(import::import_notion(&root, Path::new(source), &progress)?);
        });
    return match result {
        Ok(summary) => {
            println!(
                "{}",
                serde_json::to_string_pretty(&summary).unwrap_or_default()
            );
            0
        }
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}

/// A progress line for the terminal, such as "Reading pages · 4770 of 5287 · 12034 requests"
fn progress_line(progress: &ImportProgress) -> String {
    let mut line = progress.phase.to_string();
    if progress.total > 0 {
        line.push_str(&format!(" · {} of {}", progress.done, progress.total));
    }
    if progress.requests > 0 {
        line.push_str(&format!(" · {} requests", progress.requests));
    }
    return line;
}

fn live(stop: Arc<AtomicBool>, rate: f64) -> Result<Box<dyn Transport>, String> {
    let Some(secret) = secret::load() else {
        return Err(format!(
            "No integration secret: set {} or add it in Kioku's import dialog",
            secret::ENV
        ));
    };
    return Ok(Box::new(Http::new(
        secret,
        &crate::modules::import::notion_api::api_url(),
        rate,
        stop,
    )));
}

/// `kioku notion-record --out <folder> [--root <page id or URL>] [--max-pages N] [--rate N] [--fresh]`: records
/// Notion's answers as JSON files for tests and replays, with the secret from `NOTION_INTEGRATION_TOKEN`, else
/// the Keychain
pub fn notion_record(args: &[String]) -> i32 {
    let Some(out) = flag(args, "--out") else {
        eprintln!("Usage: kioku notion-record --out <folder> [--root <page id or URL>] [--max-pages N] [--rate N] [--fresh]");
        return 2;
    };
    let start = match flag(args, "--root") {
        Some(root) => match interop::page_id(root) {
            Some(id) => Start::Root(id),
            None => {
                eprintln!("{root} isn't a Notion page's id or URL");
                return 2;
            }
        },
        None => Start::Shared,
    };
    let max_pages = flag(args, "--max-pages").and_then(|n| n.parse().ok());
    let rate = flag(args, "--rate")
        .and_then(|n| n.parse().ok())
        .unwrap_or(3.0);
    let transport = match live(Arc::new(AtomicBool::new(false)), rate) {
        Ok(transport) => transport,
        Err(message) => {
            eprintln!("{message}");
            return 1;
        }
    };
    let progress = |walked: usize, found: usize| eprint!("\rRead {walked} of {found} pages");
    let fresh = args.iter().any(|a| a == "--fresh");
    return match interop::record(
        Path::new(out),
        transport,
        &start,
        max_pages,
        fresh,
        &progress,
    ) {
        Ok(summary) => {
            eprintln!();
            println!(
                "{}",
                serde_json::to_string_pretty(&summary).unwrap_or_default()
            );
            0
        }
        Err(error) => {
            eprintln!("\n{}", crate::modules::import::error_words(&error));
            1
        }
    };
}

/// `kioku import-notion-api <workspace> [--root <page id or URL>] [--replay <folder>] [--rate N]`: imports from Notion,
/// or from answers `kioku notion-record` recorded, and prints the summary as JSON
pub fn import_notion_api(args: &[String]) -> i32 {
    let Some(workspace) = args.first().filter(|a| !a.starts_with("--")) else {
        eprintln!("Usage: kioku import-notion-api <workspace folder> [--root <page id or URL>] [--replay <folder>] [--rate N]");
        return 2;
    };
    let stop = Arc::new(AtomicBool::new(false));
    let rate = flag(args, "--rate")
        .and_then(|n| n.parse().ok())
        .unwrap_or(3.0);
    let source = match flag(args, "--replay") {
        Some(dir) => Source::Replay(PathBuf::from(dir)),
        None => match live(stop.clone(), rate) {
            Ok(transport) => Source::Live(transport),
            Err(message) => {
                eprintln!("{message}");
                return 1;
            }
        },
    };
    let start = flag(args, "--root")
        .and_then(interop::page_id)
        .map(Start::Root)
        .unwrap_or(Start::Shared);
    let result = crate::modules::workspace::open(workspace.clone(), WorkspaceStart::Bare)
        .map_err(|e| e.to_string())
        .and_then(|_| {
            let root = crate::environment::workspace::root(workspace).map_err(|e| e.to_string())?;
            let last_phase = std::sync::Mutex::new("");
            // One line per phase, rewritten in place as its counts change
            let progress = |p: ImportProgress| {
                let mut last = last_phase.lock().unwrap_or_else(|e| e.into_inner());
                if !last.is_empty() && *last != p.phase {
                    eprintln!();
                }
                *last = p.phase;
                eprint!("\r\x1b[2K{}", progress_line(&p));
            };
            let options = Options {
                start,
                ..Options::default()
            };
            let outcome = notion_api::import(&root, source, options, &progress, stop);
            // Ends the progress line
            eprintln!();
            return outcome;
        });
    return match result {
        Ok(Outcome::Done(summary)) => {
            println!(
                "{}",
                serde_json::to_string_pretty(&summary).unwrap_or_default()
            );
            0
        }
        Ok(Outcome::Stopped) => {
            eprintln!("Stopped; run again to resume");
            1
        }
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_import_into_a_new_folder_starts_a_bare_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Notes");
        let export =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/e2e/fixtures/notion-export");
        let args = [
            root.to_string_lossy().to_string(),
            export.to_string_lossy().to_string(),
        ];
        assert_eq!(import_notion(&args), 0);

        assert!(root.join("kioku.yaml").exists());
        assert!(root.join("AGENTS.md").exists());
        assert!(root.join("life-hub/pillars/database.yaml").exists());
        // Neither the tour nor the sample's databases
        for sample in ["welcome-to-kioku.md", "journal", "reviews", "reading-list"] {
            assert!(!root.join(sample).exists(), "{sample}");
        }
    }
}
