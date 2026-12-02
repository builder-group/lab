# kioku-interop

Brings other tools' notes into a Kioku workspace, written in the [workspace format](../kioku-format/SPEC.md): every page with its `title:`, named by its title's slug, databases as folders with their `title:` in `database.yaml` and their templates in `_templates/`, links by full paths, and attachments by their slugs. An import writes into a staging folder and moves its files in at once, so a workspace never holds half an import, and the caller saves them as one version.

```rust
use kioku_interop::notion::export;
use std::path::Path;

let dir = tempfile::tempdir()?;
let root = dir.path().join("workspace");
std::fs::create_dir(&root)?;
let local_dir = dir.path().join("local");
let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../e2e/fixtures/notion-export");

let staged = export::stage(&root, &local_dir, &source, &|p| eprintln!("{} {}/{}", p.phase, p.done, p.total))?;
// The caller saves the moved paths as one version; an error moves them back out
let summary = staged.move_in(&root, |_paths| Ok(()))?;

assert_eq!(summary.report, "imported-from-notion.md");
let health = std::fs::read_to_string(root.join("life-hub/pillars/health.md"))?;
assert!(health.starts_with("---\ntitle: Health\n"));
```

## Sources

- **Notion's export** (`notion::export`), its Markdown & CSV export as a zip, a zip of zips or an extracted folder. The export has no property types, views or formulas, so types are inferred from the values and relations are read from Notion's ids.
- **Notion's API** (`notion::api`, behind the `notion-api` feature), which has what the export leaves out: icons and covers, toggles, colors, columns, property types and options, relations, rollups, formulas, views, templates and when pages were made. It reads everything shared with an integration, or one page and what's under it, records every answer in the workspace's local folder so a stopped import resumes, and writes only from what it recorded. `record` reads into a folder alone, which `Source::Replay` imports later without Notion.

What each writes beyond the format, such as how a Notion database page becomes a folder or how a repeat's title is read from its rows, is in the [workspace format's imports](../../docs/workspace-format.md#imports) and [moving from Notion](../../docs/moving-from-notion.md).

## How an import runs

- `stage(root, local_dir, …)` reads the source and writes the workspace at `root`'s new files into a staging folder in `local_dir`, the workspace's local folder, on the same disk. Names are claimed against what `root` holds when it starts, so nothing is overwritten. Dropping the `Staged` it returns removes the staging folder.
- `Staged::move_in(root, commit)` moves the files in and calls `commit` with every path moved. When a move or `commit` fails, the files go back, so trying again names them alike. The caller holds the workspace's lock around it and keeps its own records current.
- `Progress` says how far a running import is and `Summary` what it made, with `report` the path of the report page it writes at the top, titled "Imported from Notion".
- `notion::api::Rules` is what the import through the API asks of Kioku's database engine: whether its formulas read an expression, and the title a repeat gives a period's page. Kioku implements it with its own engine.

`stage` holds what every source shares: the staging folder and the move, `Names`, which claims slugs through `kioku-format`, and the format's forms, `page_text`, `title_line`, `database_head` and paths for YAML and for Markdown. A new source is a folder of its own beside `notion/`, such as `obsidian/`, that reads the tool's files and writes through `stage`. Writing a workspace out for another tool belongs in that tool's folder too.

## The `notion-api` feature

Off by default. It adds `notion::api` with its HTTPS client (`ureq` with rustls), the request store and the recorder. Without it, the crate reads Notion's export only and has no network code.

```toml
kioku-interop = { path = "../crates/kioku-interop", features = ["notion-api"] }
```

## What it isn't

- **The app's import.** Kioku's commands, the integration's secret in the Keychain, the progress events for the window and the `kioku import-notion`, `import-notion-api` and `notion-record` commands live in the app, which also runs the move under the workspace's lock, saves the version and keeps its index and trust record current.
- **A format owner.** Names, titles, links, frontmatter and versions are `kioku-format`'s, and Markdown is `kioku-markdown`'s; this crate asks them and writes what they say.
- **A sync.** It brings notes in once. A second import of the same source makes new pages beside the first's.

## Tests

```sh
cargo test -p kioku-interop                          # Notion's export
cargo test -p kioku-interop --features notion-api    # and the API
```

The tests need nothing beyond the crate and run on temporary folders, with fixtures that are made up: Notion's export in `e2e/fixtures/notion-export` and the API's answers in `e2e/fixtures/notion-api`, which a stand-in transport and local HTTP servers answer from. No test reads a Notion token or reaches Notion. The API's import of its fixture is compared file by file with `src/notion/api/golden/`, using a stand-in for Kioku's database engine. After a deliberate change, write the files again and review the diff:

```sh
KIOKU_UPDATE_GOLDEN=1 cargo test -p kioku-interop --features notion-api
```

The app imports the same fixtures with its own engine against these files, as one version whose relations its index reads, see [testing](../../docs/testing.md).
