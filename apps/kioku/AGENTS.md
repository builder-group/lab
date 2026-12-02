# Kioku Agent Guide

Kioku is a local-first notes app in the spirit of Notion, on plain Markdown and YAML files in a git repository. While Kioku lives in the [lab](https://github.com/builder-group/lab) monorepo, these rules extend the lab's root `AGENTS.md`; where they differ, these apply inside `apps/kioku`. They hold for people too, and [CONTRIBUTING](CONTRIBUTING.md) covers the same ground for them.

## Principles

- **Files are the truth.** A workspace is a folder anyone can read, diff and edit without Kioku. Everything Kioku knows beyond the files, such as the index, is a cache it can rebuild. A change to what Kioku writes is a change to the format's specs first, see [workspace format](docs/workspace-format.md). One an older reader would misread bumps the format's version with a migration in `kioku-format`'s chain, and an update step the person runs as one version comes with the first such change after release; nothing rewrites people's files on its own, see [format versions](docs/decisions/format-versions.md).
- **One write pipeline.** Every change of a workspace's files, by the person or an agent, is an op of `pages::apply` in Rust, under one lock, with the same checks, merges and records. Never write a file from a command of its own or from the window.
- **One owner per rule.** Each rule lives in one place, and everything else asks it: file names, frontmatter, the format's versions and `database.yaml`'s words and writer in the `kioku-format` crate, `database.yaml` read in `database::definition` and changed line by line in `database::edit`, Markdown in the `kioku-markdown` crate, an open page in its `PageCx`. Rust works out what a rule decides and the window shows it, so the window never parses Markdown, names a file or writes `database.yaml`.
- **Personal state stays off the workspace.** Open tabs, the theme, open toggles and how versions are made belong to one person on one device: they live in the window's storage or in git's own folder, never in the workspace's files, versions or sync.
- **Edits are reviewable and reversible.** Agents' and other apps' changes are credited and wait in Changes until a version; versions are ordinary git commits; nothing is lost without a way back.
- **Familiar, then simple.** Behavior follows Notion where it can, and VS Code for changes and review. Prefer one natural place for each action and the smallest design that holds; a difference from Notion is deliberate and written down in [behavior](docs/behavior.md#where-kioku-differs).

## Module map

Rust, a Cargo workspace at the app's root:

- `src-tauri/src/app/`: the Tauri shell: the command table, the dev bridge, the menu, the window and closing
- `src-tauri/src/environment/`: what every module runs on: the app's identity in `configs/`, the workspace registry and its lock, events, git, and Kioku's local records; `src-tauri/src/common/`: what every layer shares, `KiokuError` and waiting for a program
- `src-tauri/src/modules/`: one folder per feature: `workspace`, `files`, `pages` (with `apply`), `database`, `templates`, `index`, `history`, `changes`, `sync`, `trash`, `agents` (the MCP server), `import` (Notion, around `kioku-interop`), `markdown` and `link_previews` (bookmarks and embeds); `src-tauri/src/cli/`: the commands in a terminal, `kioku mcp`, `kioku serve` and the imports, which `main.rs` hands over to
- `crates/kioku-format/`: the workspace format's rules that need no disk, by its `SPEC.md` and `COMPATIBILITY.md`: file names, titles, which page a link names, the format's own files, versions and their update step, frontmatter editing, YAML merge and the sidebar's order. It builds on `kioku-markdown`, never the reverse.
- `crates/kioku-interop/`: other tools' notes into a workspace in its format: Notion's export, and Notion's API behind the `notion-api` feature. It writes into a staging folder that the app moves in as a version, and depends on `kioku-format` and `kioku-markdown`, never on the app.
- `crates/kioku-markdown/`: the page body's grammar, by its `SPEC.md` and `COMPATIBILITY.md`, which parses a body into blocks with byte spans and writes edits back byte for byte. It is pure: no files, names or versions.

The window, React under `src/`:

- `src/environment/`: the app's identity in `configs/`, the generated bindings to Rust's commands and events, and the host they run through
- `src/components/`, `src/lib/` and `src/hooks/`: the UI library, helpers without UI and shared React hooks
- `src/modules/`: `workspace` (one open folder, its tabs, open pages, versions and backup), `editor` (the block editor on ProseMirror), `database` (views and properties), `source-control` (Changes, History and review), `page` (what a tab shows), `shell` (the frame) and `design` (the component gallery in development builds)

`e2e/` drives the real app in WebKit against the real Rust commands. The window's module boundaries are enforced by `pnpm lint`, and Rust's layers by a test; [architecture](docs/architecture.md) explains each part and how they talk.

## Where things are written down

- [docs/decisions/](docs/decisions/README.md): every lasting choice, with its reasons. A change that goes against one starts by updating it.
- [docs/architecture.md](docs/architecture.md): how the code is split and how its parts talk, one page per part under `docs/architecture/`.
- The file format: the specs of the [workspace format](crates/kioku-format/SPEC.md) and the [page body](crates/kioku-markdown/SPEC.md), each with its COMPATIBILITY, are its only normative source; [docs/workspace-format.md](docs/workspace-format.md) is an overview that links them.
- [docs/behavior.md](docs/behavior.md): the behaviors the app keeps, each with the test that holds it.
- [docs/extending.md](docs/extending.md): adding a block, a view layout, a property type, a command or a setting.
- [docs/testing.md](docs/testing.md): the kinds of tests and how to write a sturdy one.
- [docs/writing-ui.md](docs/writing-ui.md): the words the app shows.

Docs and comments say how Kioku works now, in plain present-tense sentences, and stay at the level of concepts and rules: no line numbers, counts or lists of files that a small change makes stale. History belongs in commits.

## Checking a change

In the app's folder, `apps/kioku` inside the lab monorepo:

```sh
pnpm check                  # after every change: typecheck, lint, unit, Rust when it changed, e2e smoke
pnpm e2e <suites>           # the suites of the surfaces you touched
pnpm check:full             # before a merge
```

[Testing](docs/testing.md) lists the single checks.

- A change to a command, an event or a type they use rewrites `src/environment/host/bindings.gen.ts` when `test:rust` runs; commit it. Never run Prettier on it.
- `KIOKU_E2E_PORT` moves the e2e ports when another checkout runs them. Don't edit the app's files while an e2e run is going: Vite reloads the window.
- The screenshots (`e2e:visual`) and budgets (`e2e:perf`) run on their own, see [testing](docs/testing.md). A dependency change runs `pnpm notices`.
- Tests are named by what they check, fixtures are made up, and no test or doc holds personal data.
