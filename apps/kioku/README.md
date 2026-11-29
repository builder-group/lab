# `@repo/kioku`

Kioku is a prototype of a local-first notes app in the spirit of Notion, built on plain files and git. Pages, a daily journal, weekly reviews and databases live as Markdown and YAML in a folder the person owns. Every edit saves to disk at once, versions are git commits, and sync is push and pull to any git remote. Agents connected through Kioku's MCP server edit the files directly, and their changes show under their name until they are in a version.

```txt
Notes/
├── AGENTS.md                  how the workspace is organized, for agents
├── Welcome to Kioku.md        a page; its title is its file name
├── Journal/2026-11-27.md      one page per day, from Templates/Journal/Daily.md
├── Templates/
└── Reading list/              a database: a folder with database.yaml
    ├── database.yaml          properties, views and templates
    └── Piranesi.md            a row: properties in YAML frontmatter, notes below
```

## Run it

```sh
pnpm install --frozen-lockfile                               # from the repository root
pnpm --filter @repo/kioku start:dev                          # the desktop app, Vite on port 1460
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku start:dev  # open a folder directly
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku dev:web    # in a plain browser, through the dev bridge
```

The built app also opens a folder given as its first argument. `dev:web` builds the debug binary, runs `kioku serve` on port 1461 and Vite on port 1460. To run them apart, start `cargo run --manifest-path src-tauri/Cargo.toml -- serve ~/Notes` and `pnpm ui:start:dev`. In the browser, `?workspace=<folder>` in the URL opens another folder. In a debug build, `KIOKU_TRACE_EVENTS=1` prints every event Rust sends the window to stderr.

The binary has more commands: `kioku mcp` serves agents ([agents](docs/agents.md)), `kioku import-notion <workspace> <zip or folder>` imports a Notion export and `kioku import-notion-api <workspace>` a workspace through Notion's API, `kioku notion-record --out <folder>` records the API's answers ([moving from Notion](docs/moving-from-notion.md)), and `kioku convert-toggles <workspace> [--dry-run]` turns HTML toggles into `:::toggle` ([workspace format](docs/workspace-format.md#blocks-beyond-commonmark)).

## Check it

```sh
pnpm --filter @repo/kioku typecheck
pnpm --filter @repo/kioku lint
pnpm --filter @repo/kioku test
pnpm --filter @repo/kioku test:rust                          # also fails when the TypeScript bindings are stale, and rewrites them
pnpm --filter @repo/kioku exec playwright install webkit     # once, for the e2e tests
pnpm --filter @repo/kioku e2e                                # KIOKU_E2E_PORT=1472 moves them off 1462 and 1463
```

[Testing](docs/testing.md) covers the fixtures, the editor's suites, performance budgets and the dry run over real pages.

## Code

The window is React 19 under `src/`, the Rust side a Cargo workspace at the app's root with `target/` beside `package.json`. [Architecture](docs/architecture.md) describes how the modules fit together.

- `src/environment/`: the Rust commands, events and types as `bindings.gen.ts` generates them, typed command errors, the browser's route to the dev bridge, and the native window's helpers
- `src/components/`: the UI library on Base UI with Capy's token names, and the shared date picker
- `src/lib/`: helpers without UI, such as relative times
- `src/modules/workspace/`: `WorkspaceCx`, one open folder: its files, icons, favourites, links, templates and repeats, the page ops it asks Rust for, its tabs (`TabsCx`) and peek, and its versions (`VersionsCx`)
- `src/modules/editor/`: the editor kernel, Kioku's own editor on ProseMirror: one folder per block, the inline nodes, and the block chrome: gutter, drag, block menu, `/` menu and selection toolbar, see [blocks](docs/blocks.md)
- `src/modules/database/`: tables, boards, lists and galleries, property editors, filters, embedded views, and templates with their repeats
- `src/modules/source-control/`: Changes, the version graph, the review tab and the bar on a page changed outside Kioku
- `src/modules/page/`: a page and a database's page: their header, cover and uploaded images, properties, saving and reading outside changes into the editor
- `src/modules/shell/`: the app frame: the tab strip, sidebar, top bar, peek, ⌘K and dialogs
- `src/modules/design/`: in a development build, "Design system" in ⌘K shows every shared component in its states
- `src-tauri/src/app/`: the Tauri shell: the command table, the dev bridge, the menu, the window and closing
- `src-tauri/src/common/`: `KiokuError`, the error every command answers with
- `src-tauri/src/environment/`: the registry of open workspaces, the lock every change of files runs under, where events go, running git, and Kioku's own records of a workspace
- `src-tauri/src/modules/workspace/`: opening a folder as a workspace and setting a new one up from `seed/`, and the images the window shows
- `src-tauri/src/modules/files/`: reading files inside a workspace, their names, the trust record and the watcher
- `src-tauri/src/modules/pages/`: `apply`, the one pipeline that changes files, and the commands that write, the frontmatter writer, links, renames and moves
- `src-tauri/src/modules/database/`: `database.yaml`'s reader, queries, filters, computed values and formulas
- `src-tauri/src/modules/templates/`: rendering templates, periods and repeats
- `src-tauri/src/modules/index/`: the SQLite index of pages, links and text, and search
- `src-tauri/src/modules/history/`: versions and their messages, branches, sync, blame and agents' attribution
- `src-tauri/src/modules/changes/`: changes not in a version yet, their parts and who made each, keep and discard
- `src-tauri/src/modules/agents/`: `kioku mcp`, the MCP server, and connecting an agent
- `src-tauri/src/modules/import/`: the Notion importers, from an export and through Notion's API in `notion_api/`
- `src-tauri/src/modules/markdown/`: the editor's calls into `kioku-markdown`, and toggle conversion
- `crates/kioku-markdown/`: the Markdown engine, which parses a page into blocks with byte spans and writes edits back, see [its README](crates/kioku-markdown/README.md)
- `e2e/`: Playwright tests in WebKit against the real Rust commands, and their fixtures

## Docs

- [Workspace format](docs/workspace-format.md): the file contract for pages, blocks, databases, views, templates and settings
- [Architecture](docs/architecture.md): Rust and the window, the command contract, events, writing files, source control and the editor
- [Blocks](docs/blocks.md): how blocks are declared and how to add one
- [Agents](docs/agents.md): the MCP tools, how agents' writes are credited, and connecting one
- [Versions and sync](docs/versions-and-sync.md): your edits and outside changes, versions, sync, media and Kioku's local records
- [Behaviour](docs/behaviour.md): the Notion behaviours the app keeps, with the e2e test holding each
- [Testing](docs/testing.md): unit, Rust and e2e tests, the editor's suites, performance budgets and fixtures
- [Moving from Notion](docs/moving-from-notion.md): importing an export and bringing the rest over with an agent

## Known limits

- Needs `git` installed. Sync assumes credentials already work for the remote, and merge conflicts on sync are detected but not resolved in the app.
- A workspace in a folder inside a repository's checkout makes versions and syncs on that repository's branch: saving a version unstages what was staged outside the folder, and sync rebases the whole branch.
- Quitting from the Dock or by logging out ends the app without asking the window, so typing from the last 300 ms before it can be lost. Quit Kioku, ⌘Q, closing the window and ⇧⌘W wait for it.
- A direct file edit by an agent outside `kioku mcp` that lands within 300 ms of the person typing on the same page makes the page wait for review, and the typing not saved yet is refused with a message.
- An agent's change and the person's edits on the same or neighbouring lines can't be told apart: Discard then offers to discard the whole file, and the file goes into the agents' version as a whole.
- Changes are shown and discarded by text lines, so a change inside a table or long paragraph is one change and a frontmatter change is discarded as a whole. Changes made outside Kioku are kept or discarded as a whole file.
- An edit's reason shows beside the change whose new text holds the edit's replacement, so a very short replacement can show its reason beside another change too.
- Adding or removing a table column rewrites the whole table; a table with a row holding more cells than its header is edited as its Markdown; inline code inside bold or italic text reads as code alone; and a link ending in a space at the end of a heading loses that space.
- History of a renamed page shows versions from before the rename under their old name, without Restore.
- A page renamed or moved outside Kioku, such as in Finder, shows in Changes as a deleted page and a new one, each kept or discarded on its own.
- Symlinks in the workspace are ignored. Frontmatter that doesn't parse as YAML shows its properties read-only until it is fixed in the file.
- In the browser, "Open or create a workspace" needs the Tauri folder dialog and does nothing. Open a folder with `KIOKU_WORKSPACE`, `kioku serve <folder>` or `?workspace=`.
- A database with hundreds of thousands of rows that have no page text, such as an imported spreadsheet, would be better stored as one CSV file, which isn't supported.
- Property names containing `"` together with `.` or `[` can't be sorted or filtered by. Created and edited times run `git log` over the database folder on each query that shows them.
- Resizing and freezing database columns aren't built; widths come from the property types. Wrapper pages are designed but not built.
- The caret moves into and out of page columns as the browser moves it. Embed and bookmark blocks aren't built, a file block links files in the workspace only, and an image's alt text is edited in its Markdown only. A file shows no size, and a click shows it in Finder rather than opening it.
- Deleting a property leaves its values in the rows' frontmatter, so adding it again brings them back. Duplicating one copies its settings and options but not the rows' values. Renaming a property doesn't update rollups and formulas in other databases that name it.
- A date filter's relative period is one of a fixed list, such as `this_week` or `past_30_days`, not Notion's free "past 3 weeks". Calculations under columns, conditional colours and a view's search aren't built.
- A board shows a card in each of its options' columns only for a multi-select; a board grouped by a relation shows it under its first link.
- A board's dragged order names rows by title, and renaming a row doesn't update it, so the row loses its place and goes after the ordered cards. Dropping within a column of a sorted board does nothing, where Notion offers to remove the sort.
- An embedded grouped view counts its first 25 rows across all groups, so a large first group can push later ones' rows behind "Load more". A gallery loads 100 cards at a time the same way.
- Code blocks have no in-block search and no line numbers.
- A rename or move follows the files the moved pages link by relative path, but not files other pages link inside a moved folder that way. A rename keeps a link by title alone that another page also has, since it may mean that page.
- Pages whose titles clash in a database from outside Kioku, such as through a pull, aren't reported on the database; links to them show as ambiguous.
- Notion's export leaves out property types, select options and their order, status groups, view filters, formulas and rollups, which the import through Notion's API brings; [moving from Notion](docs/moving-from-notion.md) says what each import leaves out.
