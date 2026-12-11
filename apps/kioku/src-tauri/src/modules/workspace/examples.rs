//! The example workspaces read as Kioku reads them: the tour in `seed/`, which a new workspace starts with, and the
//! playground in `tests/playground/workspace/`, the developers' workspace with one of everything. In each, every page
//! parses and saves untouched byte for byte, its frontmatter reads, its ` ```kioku.view ` blocks name databases,
//! views and properties that exist, and its page links name one page each; every `database.yaml` reads without a
//! problem. The playground's edge cases that fail on purpose are listed in `PLAYGROUND_EXPECTED`.

use super::set_up::{SEED, SEED_FILES};
use crate::modules::database::definition;
use crate::modules::database::schema::Schemas;
use crate::modules::database::view_blocks;
use crate::modules::files;
use crate::modules::pages::images::PICTURE_KEYS;
use crate::modules::pages::resolve;
use kioku_format::frontmatter;
use kioku_format::names::{asset_name, name_of, NameStyle};
use kioku_format::views::is_view_block;
use kioku_markdown::{extract, parse, serialize, shown_link, walk, BlockKind, EditDocument};
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

/// What the playground gets wrong on purpose, each as `problems` words it. "Resume" and "Résumé" share the alias "CV",
/// so a link by it fits both.
const PLAYGROUND_EXPECTED: &[&str] = &[
    "blocks/links-and-mentions.md: [[A page nobody wrote]] names no page",
    "blocks/links-and-mentions.md: [[CV]] fits 2 pages",
    "frontmatter-edge-cases/not-a-mapping.md: frontmatter doesn't read",
    "frontmatter-edge-cases/unreadable.md: frontmatter doesn't read",
    "odd-file-names.md: [[CV]] fits 2 pages",
];

/// Every way the workspace at `root` doesn't read as written, one line each
fn problems(root: &Path) -> Vec<String> {
    let schemas = Schemas::load(root).unwrap();
    let mut out = Vec::new();
    for folder in schemas.folders() {
        let read = schemas.definition(&folder).unwrap();
        let database = definition::database(&folder, &read, &schemas);
        for diagnostic in database.diagnostics {
            if diagnostic.kind.is_problem() {
                out.push(format!("{folder}/database.yaml: {}", diagnostic.message));
            }
        }
    }
    let pages = files::list(root)
        .unwrap()
        .into_iter()
        .filter(|entry| !entry.is_dir && entry.path.to_lowercase().ends_with(".md"));
    for entry in pages {
        let path = entry.path;
        let text = fs::read_to_string(root.join(&path)).unwrap();
        out.extend(page_problems(root, &schemas, &path, &text));
    }
    return out;
}

fn page_problems(root: &Path, schemas: &Schemas, path: &str, text: &str) -> Vec<String> {
    let mut out = Vec::new();
    if frontmatter::read(text).is_err() {
        out.push(format!("{path}: frontmatter doesn't read"));
    }
    let document = parse(text);
    match serialize(&EditDocument::untouched(&document), text) {
        Ok(output) if output.text == text => {}
        Ok(_) => out.push(format!("{path}: doesn't save untouched byte for byte")),
        Err(error) => out.push(format!("{path}: doesn't save untouched, {error:?}")),
    }
    for block in walk(&document.blocks) {
        if let BlockKind::FencedBlock { name, text, .. } = &block.kind {
            if is_view_block(name) {
                if let Err(error) = view_blocks::check(schemas, text) {
                    out.push(format!("{path}: {error}"));
                }
            }
        }
        // A bookmark's pictures and an embed's poster are files beside the page
        if let (Some(kind), BlockKind::Paragraph { attrs, .. }) = (shown_link(block), &block.kind) {
            for key in PICTURE_KEYS {
                let file = attrs
                    .as_ref()
                    .and_then(|attrs| attrs.get(key))
                    .and_then(|src| kioku_format::media::resolve(path, src));
                if let Some(file) = file.filter(|file| !root.join(file).is_file()) {
                    out.push(format!(
                        "{path}: its {kind} names {file}, which isn't there"
                    ));
                }
            }
        }
    }
    // Templates' links fill in when a page is made from them
    if kioku_format::names::template_database(path).is_some() {
        return out;
    }
    let links: Vec<String> = extract(&document)
        .links
        .into_iter()
        .map(|link| link.target)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let targets = resolve::resolve_links(root, path, &links).unwrap();
    for (link, target) in links.iter().zip(targets) {
        match target {
            resolve::LinkTarget::Page { .. } => {}
            resolve::LinkTarget::Ambiguous { paths } => {
                out.push(format!("{path}: [[{link}]] fits {} pages", paths.len()));
            }
            resolve::LinkTarget::Missing { .. } => {
                out.push(format!("{path}: [[{link}]] names no page"))
            }
        }
    }
    return out;
}

/// A copy of the folder at `from` in `to`, without the files `skip` names
fn copy(from: &Path, to: &Path, skip: &impl Fn(&Path) -> bool) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target, skip);
        } else if !skip(&entry.path()) {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

#[test]
fn the_tour_reads_as_written() {
    let dir = tempfile::tempdir().unwrap();
    super::open(
        dir.path().to_string_lossy().to_string(),
        super::WorkspaceStart::Sample,
    )
    .unwrap();
    assert_eq!(problems(dir.path()), Vec::<String>::new());
}

#[test]
fn every_file_in_the_seed_folder_is_in_the_example() {
    let seed = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/modules/workspace/seed");
    let on_disk: BTreeSet<String> = files::list(&seed)
        .unwrap()
        .into_iter()
        .filter(|entry| !entry.is_dir)
        .map(|entry| entry.path)
        .collect();
    // The guide's source isn't named `AGENTS.md`, see `SEED`
    let written: BTreeSet<String> = SEED
        .iter()
        .filter(|(path, _)| *path != ".gitignore")
        .map(|(path, _)| path.replace("AGENTS.md", "agents-guide.md"))
        .chain(SEED_FILES.iter().map(|(path, _)| path.to_string()))
        .collect();
    assert_eq!(on_disk, written);
}

#[test]
fn the_tours_attachments_are_named_as_writers_name_them() {
    for (path, _) in SEED_FILES {
        let name = name_of(path);
        assert_eq!(name, asset_name(name, NameStyle::Slug), "{path}");
    }
}

#[test]
fn the_playground_reads_as_written_but_for_its_edge_cases() {
    let dir = tempfile::tempdir().unwrap();
    let playground = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/playground/workspace");
    // The big database's schema and its first rows: `tests/playground/generate.ts` writes the 1,500 rows alike, and
    // `generate.test.ts` holds them as written
    let inventory = playground.join("inventory");
    let is_later_row = |path: &Path| {
        let name = path.file_name().unwrap().to_string_lossy();
        return path.parent() == Some(inventory.as_path())
            && name.ends_with(".md")
            && !name.ends_with("-0001.md")
            && !name.ends_with("-0002.md");
    };
    copy(&playground, dir.path(), &is_later_row);
    crate::modules::testing::opened(dir.path());
    assert_eq!(problems(dir.path()), PLAYGROUND_EXPECTED);
}
