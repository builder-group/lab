# `@repo/kioku`

Kioku is a prototype of a local-first notes app in the spirit of Notion, built on plain files and git. Pages, a daily journal, weekly reviews and databases live as Markdown and YAML in a folder the person owns. Every edit saves to disk at once, versions are git commits, and sync is push and pull to any git remote. Changes made outside the app, such as by an agent, wait for review as diffs before they join a version.

## Run it

```sh
pnpm install --frozen-lockfile                               # from the repository root
pnpm --filter @repo/kioku start:dev                          # the desktop app, Vite on port 1460
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku start:dev  # open a folder directly
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku dev:web    # in a plain browser, through the dev bridge
```

The built app also opens a folder given as its first argument. `dev:web` builds the debug binary, runs `kioku serve` on port 1461 and Vite on port 1460. To run them apart, start `cargo run --manifest-path src-tauri/Cargo.toml -- serve ~/Notes` and `pnpm ui:start:dev`. In the browser, `?workspace=<folder>` in the URL opens another folder.

## Check it

```sh
pnpm --filter @repo/kioku typecheck
pnpm --filter @repo/kioku lint
pnpm --filter @repo/kioku test
pnpm --filter @repo/kioku test:rust
pnpm --filter @repo/kioku exec playwright install webkit     # once, for the e2e tests
pnpm --filter @repo/kioku e2e                                # KIOKU_E2E_PORT=1472 moves them off 1462 and 1463
```

The e2e tests in `e2e/` run in WebKit, like the app's WKWebView, against the real Rust commands through the dev bridge. Playwright builds the debug binary and starts the bridge and Vite. Each test gets a temporary copy of `e2e/fixtures/basic` made a git repository with one version, and plays an agent by writing files in it directly. Results and traces of failed tests go to `.local/e2e/results`.

`e2e/fixtures/lifeos` is a made-up LifeOS in Notion's pillars, pipelines and vaults style: pillars, goals, projects, notes, media, people, 60 days of daily pages and tracking, weekly to annual reviews, actions, habits and templates. The Rust tests in `src-tauri/src/query.rs` and `e2e/lifeos.e2e.ts` use it for relations, rollups, formulas and grouped queries.

## A workspace on disk

```txt
Notes/
├── AGENTS.md                  how the workspace is organized, for agents
├── Welcome to Kioku.md        a page
├── Journal/2026-11-27.md      one page per day, from Templates/Daily.md
├── Reviews/2026-W48.md        weekly reviews, from Templates/Weekly review.md
├── Templates/
└── Reading list/              a database: a folder with database.yaml
    ├── database.yaml          property names and types
    └── Piranesi.md            a row: properties in YAML frontmatter, notes below
```

A page's title is its file name. Journal and review files are named by date and show as readable dates.

## How it works

- **Saving.** The editor writes to disk 300 ms after typing stops. Opening a page never rewrites it: the editor normalizes Markdown, so until the person types or clicks, the original text is kept.
- **Yours or outside.** Every write by the app records the file's git blob id as trusted in `.git/kioku/trusted.json` and stores the blob, so it is never committed and can be restored. A file that differs from its last version and from its trusted blob was changed by something else. It shows under "Needs your review", the page locks with a diff, and Keep or Undo resolves it. Undo restores the person's own last text, not only the last version. See `src-tauri/src/trust.rs`.
- **Versions.** Save version commits only the person's changes, with a plain-language message such as "Edit journal for 27 Nov and add Dune to Reading list". By default a version is also saved after two minutes without edits.
- **Sync.** Back up connects an empty git repository. After each version the app rebases onto the remote and pushes, using the person's own git credentials. Offline, versions wait and sync later. When a file has unsaved changes here and new versions on the remote, sync stops and asks for a version first, because git's autostash would leave conflict markers while reporting success. A rebase conflict is aborted and reported. Pages reload after a pull, and the trust record drops files that match their last version, so Undo never brings back content older than a pull.
- **Databases.** A folder with `database.yaml` shows as a table. Rows are the pages directly in the folder, so each has a body, its own history and clean diffs. YAML uses the core schema, so dates stay strings and untouched frontmatter stays byte-identical.
- **Views.** `database.yaml` also holds views: named filters and sorts written like sentences (`- property: Status` / `is: Done`), so they are versioned and agents can read and edit them. Changes in the table reach the file 400 ms later, and only the `views:` section is rewritten. Like Notion, select properties sort by option order, empty values sort last, "is not" keeps empty rows, and a new row gets the values its view filters for.
- **Dev bridge.** In a debug build, `kioku serve [--port 1461] [--origin http://localhost:1460] [folder]` serves the same commands as the Tauri shell over HTTP: `POST /invoke/<command>` with Tauri's camelCase arguments as JSON, answering with the result or `{"error": "…"}` and a non-2xx status. The web build talks to it when there is no Tauri, so the browser runs the real files, git and index instead of a copy of their rules. It listens on 127.0.0.1 only and refuses requests from other origins or with another `Host`, so web pages can't reach it. Release builds leave it out. See `src-tauri/src/bridge.rs`.
- **Index.** Files stay the truth; `.git/kioku/index.sqlite` is a cache of every page's properties, wikilinks and text that is never committed and rebuilds itself when deleted. Before each query it re-reads only files whose size or modification time changed, so edits by agents and pulls show up like the app's own. Sorting, filtering, grouping and counting run in SQL, and the table loads 100 rows at a time. ⌘K searches titles, property values and page text with SQLite full-text search, by word prefix and without accents. In a release build a 10,000-row database indexes in about 0.3 s the first time; later queries take about 40 ms. See `src-tauri/src/index.rs`.
- **Relations and computed values.** The index reads `database.yaml` itself. Relations are wikilinks in frontmatter; reverse sides, date matches, rollups, formulas and created and edited times are worked out per query and never written to files. Each database a query touches loads once, rows parse their frontmatter on first use, and values are cached per row, so a rollup over 10,000 linked rows reads each once. Only computed values that a filter, sort or group reads are worked out for every row, into a temporary table SQL then filters; the rest only for the rows shown. With 10,000 rows linked to 50 pillars, queries filtering by a relation, sorting by a formula or rolling up all links take 45 to 60 ms in a release build on a busy machine, of which about 35 ms is checking files for changes. See `src-tauri/src/query.rs` and `compute.rs`.

## Code

- `src-tauri/src/`: files, git through the `git` command line, the trust record and the SQLite index
- `src-tauri/src/commands.rs`: the commands as plain functions, with thin Tauri wrappers; `bridge.rs` serves them over HTTP
- `src/environment/host/`: the host interface, through Tauri or through the dev bridge over HTTP
- `src/modules/workspace/`: `WorkspaceCx`, page files, templates, the sidebar tree and the seed workspace
- `src/modules/versions/`: `VersionsCx`, change summaries, diffs, and the Changes and History panels
- `src/modules/page/`, `src/modules/database/`, `src/modules/shell/`: the editor, tables and app frame

## Known limits

- Needs `git` installed. Sync assumes credentials already work for the remote.
- Merge conflicts on sync are detected but not resolved in the app.
- An agent edit that lands within 300 ms of the person typing on the same page can be overwritten.
- History of a renamed page lists versions from before the rename but can't show or restore them.
- Symlinks in the workspace are ignored.
- In the browser, "Open or create a workspace" needs the Tauri folder dialog and does nothing. Open a folder with `KIOKU_WORKSPACE`, `kioku serve <folder>` or `?workspace=`.
- A database with hundreds of thousands of rows that have no page text, such as an imported spreadsheet, would be better stored as one CSV file. It isn't supported yet.
- Property names containing `"` can't be sorted or filtered by.
- Created and edited times run `git log` over the database folder on each query that shows them.
- Relations, rollups and formulas show as plain text in tables; editors for them, list and gallery views, grouping in the table and embedded views are not built yet.
- The first edit of a page written elsewhere can reformat it (for example `*` lists become `-`), which shows in that diff.
