# kioku-interop

Brings other tools' notes into a Kioku workspace, written in the [workspace format](../kioku-format/SPEC.md): every page with its `title:`, named by its title's slug, databases as folders with their `title:` in `database.yaml` and their templates in `_templates/`, links by full paths, and attachments by their slugs. An import writes into a staging folder and moves its files in at once, so a workspace never holds half an import, and the caller saves them as one version.

```rust
use kioku_interop::notion::export;
use std::path::Path;

let dir = tempfile::tempdir()?;
let root = dir.path().join("workspace");
std::fs::create_dir(&root)?;
let local_dir = dir.path().join("local");
let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/notion-export");

let staged = export::stage(&root, &local_dir, &source, &|p| eprintln!("{:?} {}/{}", p.phase, p.done, p.total))?;
// The caller saves the moved paths as one version; an error moves them back out
let summary = staged.move_in(&root, |_paths| Ok(()))?;

assert_eq!(summary.report, "imported-from-notion.md");
let health = std::fs::read_to_string(root.join("life-hub/pillars/health.md"))?;
assert!(health.starts_with("---\ntitle: Health\n"));
```

The crate lives in Kioku's repository and isn't published. Depend on it by path, as the `notion-api` feature below shows.

## Sources

- **Notion's export** (`notion::export`), its Markdown & CSV export as a zip, a zip of zips or an extracted folder. The export has no property types, views or formulas, so types are inferred from the values and relations are read from Notion's ids.
- **Notion's API** (`notion::api`, behind the `notion-api` feature), which has what the export leaves out: icons and covers, toggles, colors, columns, synced blocks, property types and options, relations, rollups, formulas, views, templates and when pages were made. It reads everything shared with an integration, or one page and what's under it, records every answer in the workspace's local folder so a stopped import resumes, and writes only from what it recorded. `record` reads into a folder alone, which `Source::Replay` imports later without Notion.

What a person gets from each is in [moving from Notion](../../docs/moving-from-notion.md).

## What an import writes

Both Notion imports write the format, and choose among its forms by these rules:

- **A page with children** is `name.md`, with its children and the files it embeds in the folder `name/` beside it. A page and a folder of one name are claimed together, so neither gets a `-2` alone. The API's import writes the children's order in Notion, their place in the page's content, as the page's `order:` where it isn't their order by title. A template's children go in the folder beside it in its database's `_templates/`.
- **A page that only holds a database** becomes the database's folder `name/`, titled as the page, and its text beyond the database, if any, stays as `name.md` beside it. A database page's own text goes there too. From the API, only where the database has the page's title; one of another title stays in the page, so neither loses its own. A database's title and icon are its data source's, which Notion shows, else its container's, which can keep older ones.
- **Names.** A name taken, as names compare, gets `-2`, `-3`, also against what the workspace held before. Databases and properties keep their names as in Notion, a trailing ` (DB)` included. A property called Name or Title is `Name (Notion)` or `Title (Notion)`, since Name is the row's title.
- **Two-way relations** are stored on the side whose rows have fewer links on average, with the other as `reverse:`; on a tie, the side whose database folder and property name sort first. The stored side gets the links of both.
- **View blocks** name the database Notion's linked view showed and its sort. From the export, a filter is written only on a relation to the page showing the view; other filter properties are listed in a YAML comment. From the API, every filter Kioku's views can say is written, and one on a relation naming a row names it by its full path; each one left out is a YAML comment above its view and counted in the report by its kind. Each of a linked view's views is a tab of the block, a single one too, so it keeps its name and shows alone.
- **Callouts**, which the export writes as `<aside>`, become callouts without a title, keeping their first emoji: one that means a kind, such as ⚠️ for `warning`, sets the kind, and another is kept as `icon`. Notion's default 💡 is a plain `[!note]`, and an aside without an emoji, a callout whose icon was removed, is `{icon=none}`.
- **Date mentions**, which the export writes as the date it shows, `@December 2, 2026`, `@December 2, 2026 9:30 AM` or `@December 1, 2026 → December 5, 2026`, become mentions. Relative ones, `@Today`, `@Last Monday` and the like, are read from the day of the export, which a zip records; in an extracted folder they stay as written. Titles keep their date mentions and page mentions as Kioku's, `title: "@2023-12-30"` named `2023-12-30.md`, and a template's @Today becomes `@{{date}}`.
- **Toggles.** The export writes a toggle as `- Title`, a line holding only the indent, then the toggle's blocks, and a bullet's own blocks the same way unless the first is a list item. So a bullet followed by a blank line and a list is a toggle, and one followed by a blank line and text, an image or a callout stays a bullet. Toggle headings stay headings.
- **When pages were made and edited.** The API's import writes each page's `created:` from Notion's `created_time`, except for templates and rows of a database with a property of that name, and sets each file's modification time to `last_edited_time` until the page is edited.
- **Table cells.** A line break in a cell of a Notion table, which the API answers as a newline in its text, stays a line break, written `<br>` as the [body spec](../kioku-markdown/SPEC.md#74-line-breaks-in-table-cells) has it.
- **Calendars and timelines** keep their `type:`, with the date properties they go by as `date:` and `end_date:`, and show as tables in Kioku. Notion's API, version 2026-03-11, describes a timeline's table beside its bars by `show_table` and `table_properties` in the view's `configuration`, both optional, and leaves them out, or answers `configuration: null`, for a timeline whose table was never set. The table then shows only the title, as Notion's does by default; it shows the shown `table_properties` only when `show_table` isn't `false`.
- **Repeats.** Notion's API answers a template's name and whether it is the database's default, never whether it repeats, so the import sets no `repeat:`; the report says so where it imported templates. A template's relation presets stay the links Notion's template had.
- **Manual order.** Notion keeps a manual order per view, the order its rows were dragged in, and shows it where the view has no sort and where its sorts tie rows. Only the view's own query answers it, `POST /v1/views/{id}/queries`; a data source's query answers rows in no such order. The API's import writes it as the view's `order:`, lean: of each run of rows that the sorts Kioku keeps tie, every row without sorts, it lists the rows before the run's last stretch in Kioku's own order, by each row's `created:` and then by title, a row without `created:` last, as the import's version made it. A view with a sort Kioku can't say gets none, since a list would hold the rows as they were on the day of the import and put rows made since after them. A sort by Notion's created or edited time sorts by the database's property of that Notion type, which keeps those times, where it has one.
- **Files, bookmarks and embeds.** The API's import writes a PDF, audio or uploaded video as a media block when Kioku shows its extension, and other files as a file block. A bookmark or link preview becomes a bookmark and an embed an embed, each with `url` and `caption` only, since the import fetches nothing beyond Notion. A video from YouTube, Vimeo or another site is an embed.
- **Option colors** aren't in the export, so its options get colors picked from their names.
- **The report**, `imported-from-notion.md` at the root, titled "Imported from Notion", lists counts, what the API's import changed or left out in pages, databases and views, each database's inferred types, left-out properties and links that couldn't be resolved, the files the API's import couldn't download with their page and why, Notion's answer or, for a file on another site, that site's HTTP status, refusal, missing address or timeout, and that templates don't repeat until one is set to.
- **Nothing changes silently.** What the API's import can't bring over as it was, it counts in the report under one sentence in the words of someone who knows Notion.

## How an import runs

- `stage(root, local_dir, …)` reads the source and writes the workspace at `root`'s new files into a staging folder in `local_dir`, the workspace's local folder, on the same disk. Names are claimed against what `root` holds when it starts, so nothing is overwritten. Dropping the `Staged` it returns removes the staging folder.
- `Staged::move_in(root, commit)` moves the files in and calls `commit` with every path moved. When a move or `commit` fails, the files go back, so trying again names them alike. The caller holds the workspace's lock around it and keeps its own records current.
- `Progress` says how far a running import is, its `Phase` and counts, and `Summary` what it made, with `report` the path of the report page it writes at the top, titled "Imported from Notion".
- An import that stops answers an `ImportError`: a file it couldn't read or write with its path, a source that isn't a Notion export, Notion's API refusing, or the caller's commit failing. `Phase` and `ImportError` have a neutral `Display`; the words a person reads are the app's.
- `notion::api::Rules` is what the import through the API asks of Kioku's database engine: whether its formulas read an expression. Kioku implements it with its own engine.

`stage` holds what every source shares, inside the crate: the staging folder and the move, the names it claims through `kioku-format`, and a page's title line. Everything a source writes in the format, names, titles, `database.yaml`, YAML values and dates, it asks `kioku-format` for, and Markdown `kioku-markdown`. A new source is a folder of its own beside `notion/`, such as `obsidian/`, that reads the tool's files and writes through `stage`. Writing a workspace out for another tool belongs in that tool's folder too.

## The `notion-api` feature

Off by default. It adds `notion::api` with its HTTPS client (`ureq` with rustls), the request store and the recorder. Without it, the crate reads Notion's export only and has no network code.

```toml
kioku-interop = { path = "../crates/kioku-interop", features = ["notion-api"] }
```

## What it isn't

- **The app's import.** Kioku's commands, the integration's secret in the Keychain, the progress events for the window and the `kioku import-notion`, `import-notion-api` and `notion-record` commands live in the app, which also runs the move under the workspace's lock, saves the version and keeps its index and trust record current.
- **A format owner.** Names, titles, links, frontmatter, `database.yaml`, dates and versions are `kioku-format`'s, and Markdown is `kioku-markdown`'s; this crate asks them and writes what they say.
- **A sync.** It brings notes in once. A second import of the same source makes new pages beside the first's.

## Tests

```sh
cargo test -p kioku-interop                          # Notion's export
cargo test -p kioku-interop --features notion-api    # and the API
cargo clippy -p kioku-interop --features notion-api --all-targets -- -D warnings
```

The tests run on temporary folders with made-up fixtures that the app's e2e tests share, so they read them from Kioku's `tests/e2e/fixtures/` beside the crates: Notion's export in `notion-export` and the API's answers in `notion-api`, which a stand-in transport and local HTTP servers answer from. No test reads a Notion token or reaches Notion. The API's import of its fixture is compared file by file with `src/notion/api/golden/`, using a stand-in for Kioku's database engine. After a deliberate change, write the files again and review the diff:

```sh
KIOKU_UPDATE_GOLDEN=1 cargo test -p kioku-interop --features notion-api
```

The app imports the same fixtures with its own engine against these files, as one version whose relations its index reads, see [testing](../../docs/testing.md).
