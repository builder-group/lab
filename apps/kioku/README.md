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

### Connect Claude Code by hand

1. `cargo build --manifest-path src-tauri/Cargo.toml`, then start the app once on a workspace (`KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku start:dev`) so `kioku mcp` remembers it.
2. Use "Connect an agent" → Connect Claude Code, or run `claude mcp add --scope user kioku -- "$PWD/src-tauri/target/debug/kioku" mcp`. `claude mcp list` shows it.
3. In a new Claude Code session, ask: "Read the Welcome page in Kioku and suggest a clearer first paragraph, then mark Piranesi as Reading."
4. ⇧⌘G shows Changes in the sidebar: one set from Claude Code with both files. Open the page's file, keep one change in the review, undo the other, then Save version: `git log -1` shows the `Kioku-Agent:` trailer, and History shows the version credited to Claude Code, "kept by you".
5. Edit the page where the agent suggested a change before keeping it: overlapping edits are refused with a message, others merge.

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

- **Saving.** The editor writes to disk 300 ms after typing stops, and at once before the page reloads, a suggestion on it is kept, or it is renamed, deleted or reverted. Opening a page never rewrites it, and an edit rewrites only the top-level blocks it touched: the editor normalizes Markdown, so every block that still equals the editor's reading of the original is written back as its original text. Lists with `*`, hand-aligned tables, html and agents' formatting survive edits elsewhere on the page. See `src/modules/page/markdown/block-source.ts`.
- **Blocks.** Text, headings 1 to 3, bulleted, numbered and to-do lists, toggles (`<details>`), code, block and inline equations (`$$`, `$…$`), Mermaid diagrams, quotes, callouts (`> [!note]`), dividers, tables, images and database views, each declared once in `src/modules/blocks/` with its Markdown, editor node, menu entries and Turn into. Blocks work like Notion's: hovering one shows `+` (a line below, Option above, with the `/` menu open) and a handle that drags it, or the selected blocks, with a drop line, and opens the block menu on a click (Turn into, Duplicate, Move up and down, Delete; Kioku's Markdown has no colours or block ids, so there is no Color or Copy link). Esc selects the block under the caret; then Backspace deletes, ⌘D duplicates, ⌘⇧↑ and ⌘⇧↓ move, Enter edits, and ⌘⌥0 to ⌘⌥3 turn it into text or a heading. Typing `/` opens the `/` menu at the caret, filtered by what follows. `[[Page]]` links open the page, and typing `[[` searches pages. The Markdown for each is in `docs/workspace-format.md`. Images linked by relative path, such as attachments the importer copies next to a page, load through the app's `kioku-file:` protocol, or the dev bridge's `/file/` in the browser, which serve only image and video files inside a workspace opened in that run. See `src/modules/page/editor/images.ts` and `commands::media_file`.
- **Content look.** Page text follows Capy's rendered Markdown at a 16px body with Notion's heading sizes: em spacing, quiet inline code, hairline table and code cards, and links in Capy's link colour. `[[Page]]` links read like Notion's page mentions, with the page's emoji. Code blocks have Capy's header (language picker, wrap, copy) and Shiki's colours from a worker, in Capy's two themes as CSS variables, so switching the theme never highlights again; text shows plain first and colours arrive without moving it. Equations render with KaTeX and Mermaid fences as diagrams, drawn once near the screen; both show their source while the caret is in them. See `src/modules/blocks/blocks/code/`, `math/`, `mermaid/` and `kit/source-block.ts`.
- **Embedded views.** A ` ```kioku-view ` block shows a database's view in any page, with `this` meaning the page, like Notion's linked views. The rows are the database's own table, list or gallery; switching the view or changing the filter, sort, grouping or shown properties rewrites only that block. The editor renders it through a ProseMirror node view that React portals into. See `src/modules/blocks/blocks/database-view/` and `src/modules/database/EmbeddedView.tsx`.
- **Templates.** New in a database starts from `default_template`, and the menu beside it lists `Templates/<database name>/`. `kioku.yaml` can point Today and Weekly review at journal databases, so LifeOS-style Daily and Weekly reviews use their templates.
- **Yours or outside.** Every write by the app records the file's git blob id as trusted in `.git/kioku/trusted.json` and stores the blob, so it is never committed and can be restored. A file that differs from its last version and from its trusted blob was changed by something else. It shows in Changes under "Changed outside Kioku", the page stays read-only with a bar leading to its review, and Keep or Undo there resolves it. Keep records the content the person reviewed, so a file that changed again meanwhile stays for review. Undo restores the person's own last content byte for byte, not only the last version. The app never records a file with a waiting outside change as the person's: saving it, linking rows in it and keeping a suggestion for it are refused until the change is reviewed. See `src-tauri/src/trust.rs`.
- **Versions.** Save version commits only the person's changes, with a plain-language message such as "Edit journal for 27 Nov and add Dune to Reading list". By default a version is also saved after two minutes without edits. Only an empty folder starts with the example workspace. A folder that already has files and no versions, such as an Obsidian vault, keeps every file as it is, gets `AGENTS.md` and a `.gitignore` listing its hidden files only where they are missing, and its files are saved as a first version, "Start versions".
- **Sync.** Back up connects an empty git repository. After each version the app rebases onto the remote and pushes, using the person's own git credentials. Offline, versions wait and sync later. When a file has unsaved changes here and new versions on the remote, sync stops and asks for a version first, because git's autostash would leave conflict markers while reporting success; should markers or a stash be left anyway, sync reports a conflict. A rebase conflict is aborted and reported. Fetching and pushing don't hold up saving. Pages reload after a pull, and the trust record drops files that match their last version, so Undo never brings back content older than a pull.
- **Databases.** A folder with `database.yaml` shows as a table, list or gallery. Cells edit like Notion's: text in place, options, dates and relations in pickers, arrow keys between cells. Properties are added, renamed, retyped and removed from the column header, written to `database.yaml` keeping its comments; renaming a property or an option also rewrites the rows that use it. Rows are the pages directly in the folder, so each has a body, its own history and clean diffs. YAML uses the core schema, so dates stay strings and untouched frontmatter stays byte-identical.
- **Views.** `database.yaml` also holds views: named filters and sorts written like sentences (`- property: Status` / `is: Done`), so they are versioned and agents can read and edit them. Changes in the table reach the file 400 ms later, and only the `views:` section is rewritten. Like Notion, select properties sort by option order, empty values sort last, "is not" keeps empty rows, and a new row gets the values its view filters for.
- **Dev bridge.** In a debug build, `kioku serve [--port 1461] [--origin http://localhost:1460] [folder]` serves the same commands as the Tauri shell over HTTP: `POST /invoke/<command>` with Tauri's camelCase arguments as JSON, answering with the result or `{"error": "…"}` and a non-2xx status. The web build talks to it when there is no Tauri, so the browser runs the real files, git and index instead of a copy of their rules. It listens on 127.0.0.1 only and refuses requests from other origins or with another `Host`, so web pages can't reach it. Release builds leave it out. See `src-tauri/src/bridge.rs`.
- **Index.** Files stay the truth; `.git/kioku/index.sqlite` is a cache of every page's properties, wikilinks and text that is never committed and rebuilds itself when deleted. Before each query it re-reads only files whose size or modification time changed, so edits by agents and pulls show up like the app's own. Sorting, filtering, grouping and counting run in SQL, and the table loads 100 rows at a time. ⌘K searches titles, property values and page text with SQLite full-text search, by word prefix and without accents. In a release build a 10,000-row database indexes in about 0.3 s the first time; later queries take about 40 ms. See `src-tauri/src/index.rs`.
- **Relations and computed values.** The index reads `database.yaml` itself. Relations are wikilinks in frontmatter; reverse sides, date matches, rollups, formulas and created and edited times are worked out per query and never written to files. Each database a query touches loads once, rows parse their frontmatter on first use, and values are cached per row, so a rollup over 10,000 linked rows reads each once. Only computed values that a filter, sort or group reads are worked out for every row, into a temporary table SQL then filters; the rest only for the rows shown. With 10,000 rows linked to 50 pillars, queries filtering by a relation, sorting by a formula or rolling up all links take 45 to 60 ms in a release build on a busy machine, of which about 35 ms is checking files for changes. See `src-tauri/src/query.rs` and `compute.rs`.
- **Agents.** `kioku mcp` is an MCP server on stdin and stdout in the app's binary, working while the app is closed, on `KIOKU_WORKSPACE` or the workspace last opened in the app. Agents read pages, search and query databases, and every write is a suggestion in the session's change set under `.git/kioku/changes/`. Review works like VS Code's source control with GitHub-style authors. The sidebar switches between Pages and Changes (⇧⌘G, or the "to review" row at its foot). Changes lists each agent's change set under the agent's avatar and name, then files changed outside Kioku, then your own edits, with a version message and Save version at the top; each file shows its counts, and Keep and Undo on hover. History beside it lists versions of the open page or of everything, crediting kept suggestions to their agent from the `Kioku-Agent:` trailers and the rest to the person under git's `user.name`. A file opens its review in a tab of its own: who changed it, when and why like a GitHub review comment, then the change Rendered like the page with each change marked in the margin, or as Source, a unified or side-by-side line diff through `@pierre/diffs`. Unchanged stretches collapse to "N unchanged lines". With more than one change, each has its own Keep and Undo and the agent's reason for it. A page with a change waiting shows one slim bar, "Claude Code suggests 3 changes · Review", and no diff of its own. See `src/modules/review/`. A changed ``kioku-view block or `database.yaml` reads in words, such as "Adds views: Inbox, Active", with the YAML behind Show YAML. A suggestion that changes nothing is dropped. `query_database` takes filters written like views and names unknown properties, operators and values in its errors, and views suggested in a `database.yaml` or ``kioku-view block are checked the same way, columns, grouping and sorts included. `create_page` also makes `kioku.yaml` and `database.yaml` files. A write that leaves another session's suggestion for the file waiting names it, and `read_page` with `include_pending` lets the agent build on it. Keep writes it as the person's edit, merged three ways when the page changed since; when that conflicts with another change set's kept suggestion, Keep on top merges it again by lines against the file as it is now. The next version carries `Kioku-Agent:` and `Kioku-Session:` trailers. "Connect an agent" in the workspace menu or ⌘K runs `claude mcp add --scope user kioku -- <binary> mcp`, or copies the setup for the Claude desktop app. The app polls for suggestions with its 1.5 s changes poll. See `src-tauri/src/changes.rs`, `mcp.rs` and `connect.rs`.
- **Import from Notion.** "Import from Notion…" in the workspace menu, ⌘K or the Welcome screen takes the zip from Notion's Settings → Export (Markdown & CSV, with subpages) as downloaded, with its part zips inside, and imports it in the background with progress in a toast. `kioku import-notion <workspace> <zip or folder>` does the same from a terminal. Pages keep their hierarchy without Notion's ids; databases become folders with a `database.yaml` whose property types are inferred from all values, with numbers only where every value writes back as the same text, so zip codes like `01067` and long ids stay text; relations are resolved by Notion's ids into wikilinks, and the two sides Notion exports of a two-way relation become one stored side and a `reverse:`; links become wikilinks, attachments are copied, and linked views become ` ```kioku-view ` blocks. Files are written to a staging folder in `.git/kioku` and move into the workspace only once all of them are written, so a failed import leaves the workspace as it was and can be tried again without ` 2` copies. The import is saved as one version, and `Imported from Notion.md` lists the inferred types, pages renamed because their title started with a dot, and what was left out. An 865 MB export with about 7,000 pages, 200 databases and 1,600 attachments, imports in under a minute with under 60 MB of memory. See `src-tauri/src/import/`, "Imports" in `docs/workspace-format.md`, and `docs/moving-from-notion.md` for the steps and bringing views over with an agent.

## Code

- `src-tauri/src/`: files, git through the `git` command line, the trust record and the SQLite index
- `src-tauri/src/commands.rs`: the commands as plain functions, with thin Tauri wrappers; `bridge.rs` serves them over HTTP
- `src/environment/host/`: the host interface, through Tauri or through the dev bridge over HTTP
- `src/modules/workspace/`: `WorkspaceCx`, `TabsCx` (the open tabs, each with its own back and forward, saved per workspace), page files, templates, the sidebar tree and the seed workspace
- `src/modules/versions/`: `VersionsCx`, change summaries and splitting a change into parts
- `src/modules/review/`: the sidebar's Changes and History, the review tab with its rendered and line diffs, authors and avatars, and the page's review bar. A review tab's place is a `review:` string beside page paths in `TabsCx`, see `workspace/review-place.ts`
- `src/modules/blocks/`: the block registry (`registry.ts`), one folder per block in `blocks/` and per inline atom in `inline/`, and `kit/` with inline sets, Markdown and node view helpers (`BlockPortals` for React parts of node views, fenced settings and source blocks) and the block chrome: gutter, drag, block selection, block menu and `/` menu. Blocks reach the rest of the app only through `TBlockHost`.
- `src/modules/page/`, `src/modules/database/`, `src/modules/shell/`: the editor on Milkdown, tables and app frame
- `src/components/`: the UI library on Base UI with Capy's token names, class strings and variants from `src/styles.css`, in `display/`, `input/`, `layout/` and `provider/`
- `src/modules/design/`: in a development build, "Design system" in ⌘K shows every shared component in its states, for comparing with Capy's /design page
- `src-tauri/src/menu.rs`: the native app menu; items that act in the window arrive there as `app-menu` events. ⌘W closes the current tab and ⇧⌘W the window. Shortcuts without a menu item, such as ⌘1 to ⌘9 and ⌘[, are read from keydown in both builds, see `ShellCx`
- `src-tauri/src/import/`: the Notion importer; `e2e/fixtures/notion-export` is a small made-up export in Notion's format for its tests

## Known limits

- Needs `git` installed. Sync assumes credentials already work for the remote.
- Merge conflicts on sync are detected but not resolved in the app.
- A direct file edit by an agent that lands within 300 ms of the person typing on the same page can be overwritten. Suggestions through `kioku mcp` can't, since they wait outside the file.
- Agent suggestions are reviewed by text lines: a change inside a table or long paragraph is one change, and a frontmatter change is kept or undone as a whole.
- Changes made outside Kioku are kept or undone as a whole file, and your own edits reverted as a whole, not change by change.
- An edit's reason shows beside the change whose new text holds the edit's replacement, so a very short replacement can show its reason beside another change too. An edit that only removes shows its reason by where its text was in the base.
- The app notices suggestions with its 1.5 s poll; there is no socket ping yet.
- History of a renamed page shows versions from before the rename under their old name, without Restore.
- Symlinks in the workspace are ignored, and the app never reads or writes through one.
- Frontmatter that doesn't parse as YAML shows its properties read-only until it is fixed in the file.
- In the browser, "Open or create a workspace" needs the Tauri folder dialog and does nothing. Open a folder with `KIOKU_WORKSPACE`, `kioku serve <folder>` or `?workspace=`.
- A database with hundreds of thousands of rows that have no page text, such as an imported spreadsheet, would be better stored as one CSV file. It isn't supported yet.
- Property names containing `"` together with `.` or `[` can't be sorted or filtered by.
- Created and edited times run `git log` over the database folder on each query that shows them.
- Column widths, option colors and reordering options by hand are not built yet.
- Wrapper pages (a page introducing a database) and columns are designed but not built.
- Each embedded view reads every `database.yaml` itself, so a dashboard with many embeds reads them several times on open.
- The callout icon cycles through the five kinds on click; there is no emoji picker.
- KaTeX's script ships in the main bundle, since Crepe imports it; only its stylesheet and fonts load lazily. Mermaid loads on first use.
- Code blocks have no in-block search and no line numbers. Wrap is one setting for all blocks, kept per device.
- Deleting a property leaves its values in the rows' frontmatter, so adding it again brings them back.
- Renaming a property doesn't update rollups and formulas in other databases that name it.
- A grouped view loads 100 rows at a time across all groups, so a large first group can push later ones behind "Load more".
- Notion's export has no property types, select options or their order, status groups, view filters, formulas or rollups. The importer infers types, imports statuses as selects (the report lists likely ones), keeps a view's sort and only guesses a filter that is a relation to the page showing the view. Formulas and rollups that exported as values are imported as those values. Importing a folder needs `kioku import-notion`; the app's dialog picks a zip.
- Editing inside a list or table rewrites that whole block in Kioku's style (for example `*` becomes `-`), which shows in that diff.
