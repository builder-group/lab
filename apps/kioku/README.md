# Kioku

Kioku is a local-first notes app in the spirit of Notion, built on plain files and git. Pages, a daily journal, weekly reviews and databases live as Markdown and YAML in a folder you own. Every edit is saved to disk at once, versions are git commits, and sync is push and pull to any git remote. Agents connected through Kioku's MCP server edit the files directly, and their changes show under their name until they are in a version.

<!-- Screenshot: a page with its properties, and Changes open in the sidebar -->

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

- **Pages and blocks like Notion's**: toggles, callouts, to-dos, columns, code, math, Mermaid, images, page links and date mentions, with Notion's keys, and every page's file editable as text in Markdown mode
- **Databases**: tables, boards, lists and galleries, with relations, rollups, formulas, filters, embedded views and repeating templates
- **Versions and sync**: versions at natural breaks, history and restore per page, backup to any git remote
- **Agents**: `kioku mcp` lets Claude Code or another MCP client read and edit the workspace, with every change credited and reversible
- **Notion import**: through Notion's API or from an export

Kioku is early: it runs on macOS, from source, and its [known limits](docs/known-limits.md) are listed.

## Requirements

- macOS 12 or later
- [Node.js](https://nodejs.org/) 24 or later and [pnpm](https://pnpm.io/) 12, the version in the repository's `package.json`
- [Rust](https://rustup.rs/) stable, and Xcode's command line tools (`xcode-select --install`)
- `git` on the `PATH`, which Kioku runs for versions and sync

## Run

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @repo/kioku start:dev                          # the desktop app, Vite on port 1460
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku start:dev  # open a folder directly
KIOKU_WORKSPACE=~/Notes pnpm --filter @repo/kioku dev:web    # in a plain browser, through the dev bridge
```

The first run builds the Rust side, which takes a few minutes. An empty folder starts as the example workspace, a short tour of Kioku, which "New sample workspace…" on the open screen and in the workspace menu also makes; a folder with files, such as an Obsidian vault, keeps them as they are and gets its first version.

`dev:web` builds the debug binary, runs `kioku serve` on port 1461 and Vite on port 1460. In the browser, `?workspace=<folder>` opens another folder. In a debug build, `KIOKU_TRACE_EVENTS=1` prints every event Rust sends the window to stderr.

## Test

```sh
pnpm --filter @repo/kioku typecheck
pnpm --filter @repo/kioku lint
pnpm --filter @repo/kioku test                               # unit tests, Vitest
pnpm --filter @repo/kioku test:rust                          # Rust tests; also fails when the TypeScript bindings are stale, and rewrites them
pnpm --filter @repo/kioku exec playwright install webkit     # once, for the e2e tests
pnpm --filter @repo/kioku e2e                                # e2e tests in WebKit; KIOKU_E2E_PORT moves their ports off 1462
pnpm --filter @repo/kioku e2e:visual                         # the screenshots, on macOS
pnpm --filter @repo/kioku e2e:perf                           # the performance budgets, on a quiet machine
```

[Testing](docs/testing.md) covers the fixtures, writing a sturdy e2e test, the screenshots, performance budgets and the dry run over real pages.

## Build

```sh
pnpm --filter @repo/kioku build
```

The app bundle lands in `target/release/bundle/`. The built app opens a folder given as its first argument, and otherwise the last workspace, or the open screen when that folder is gone or Settings › Preferences › Open on start says to choose. `kioku serve` is part of debug builds only.

The binary has more commands: `kioku mcp` serves agents ([agents](docs/agents.md)), `kioku import-notion <workspace> <zip or folder>` imports a Notion export and `kioku import-notion-api <workspace>` a workspace through Notion's API, and `kioku notion-record --out <folder>` records the API's answers ([moving from Notion](docs/moving-from-notion.md)).

## Make it your own

A fork renames or rehomes Kioku in three places: `src/environment/configs/app.config.ts` for the window's side, the name and the links in About; `src-tauri/src/environment/configs/app.rs` for Rust's, the name, the bundle identifiers and the Application Support folder; and `src-tauri/tauri.conf.json` for the bundle. A setting only one module uses lives in that module, with a note where it repeats the name: the author of versions saved without a git name in `modules/history/git.rs`, and the Notion import's user agent and Keychain entry in `modules/import/notion_api/`. Renaming the Keychain entry loses an import secret saved under the old one. The name also appears as written in UI text, error messages and the agents' guide, which a fork searches for. The file format keeps its names, such as `kioku.yaml` and `$kioku: database@1`, so a fork reads the same workspaces.

A fork rethemes Kioku in the light and dark blocks of `src/styles.css`, which give the color roles their colors, see [writing the UI](docs/writing-ui.md#color).

## Docs

- [Workspace format](docs/workspace-format.md): the file contract for pages, blocks, databases, views, templates and settings
- [Architecture](docs/architecture.md): where the code lives, Rust and the window, the command contract, events, writing files, source control and the editor
- [Decisions](docs/decisions/README.md): the lasting choices behind the design, with their reasons
- [Extending](docs/extending.md): adding a block, a property type, a command or a setting
- [Blocks](docs/blocks.md): how blocks are declared and how to add one
- [Agents](docs/agents.md): the MCP tools, how agents' writes are credited, and connecting one
- [Versions and sync](docs/versions-and-sync.md): your edits and outside changes, versions, sync, media and Kioku's local records
- [Behavior](docs/behavior.md): the Notion behaviors the app keeps, with the e2e test holding each
- [Testing](docs/testing.md): unit, Rust and e2e tests, the editor's suites, performance budgets and fixtures
- [Writing the UI](docs/writing-ui.md): the words the app shows, so every surface names a thing the same way, and the color roles it draws with
- [Moving from Notion](docs/moving-from-notion.md): importing through Notion's API or an export, and bringing the rest over with an agent
- [Known limits](docs/known-limits.md): what Kioku doesn't do, or does differently
- [Contributing](CONTRIBUTING.md): setting up, the checks, tests, commits and decisions
- [Agent guide](AGENTS.md): the principles, a map of the modules and how to check a change, for coding agents and people alike

## License

Kioku is open source under the GNU Affero General Public License v3.0. See [LICENSE](LICENSE) for the full text and [the license decision](docs/decisions/license.md) for the reasons behind it.
