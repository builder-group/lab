# Kioku Agent Guide

Kioku is a local-first notes app in the spirit of Notion, on plain Markdown and YAML files in a git repository. While Kioku lives in the [lab](https://github.com/builder-group/lab) monorepo, these rules extend the lab's root `AGENTS.md`; where they differ, these apply inside `apps/kioku`. They hold for people too, and [CONTRIBUTING](CONTRIBUTING.md) covers the same ground for them.

## Principles

- **Files are the truth.** A workspace is a folder anyone can read, diff and edit without Kioku. Everything Kioku knows beyond the files, such as the index, is a cache it can rebuild. A change to what Kioku writes is a change to the format's specs first, see [workspace format](docs/workspace-format.md). One an older reader would misread bumps the format's version with a migration in `kioku-format`'s chain, and an update step the person runs as one version comes with the first such change after release; nothing rewrites people's files on its own, see [format versions](docs/decisions/format-versions.md).
- **One write pipeline.** Every change of a workspace's files, by the person or an agent, is an op of `pages::apply` in Rust, under one lock, with the same checks, merges and records. Never write a file from a command of its own or from the window.
- **One owner per rule.** Each rule lives in one place, and everything else asks it: file names, frontmatter, the format's versions and `database.yaml`'s words and writer in the `kioku-format` crate, `database.yaml` read in `database::definition` and changed line by line in `database::edit`, Markdown in the `kioku-markdown` crate, an open page in its `PageCx`. Rust works out what a rule decides and the window shows it, so the window never parses Markdown, names a file or writes `database.yaml`.
- **Personal state stays off the workspace.** Open tabs, the theme, open toggles and how versions are made belong to one person on one device: settings in `settings.json` in the app's folder, which Rust owns, the view in the window's storage, and what a device knows about the files in git's own folder, never in the workspace's files, versions or sync.
- **Edits are reviewable and reversible.** Agents' and other apps' changes are credited and wait in Changes until a version; versions are ordinary git commits; nothing is lost without a way back.
- **Familiar, then simple.** Behavior follows Notion where it can, and VS Code for changes and review. Prefer one natural place for each action and the smallest design that holds; a difference from Notion is deliberate and written down in [behavior](docs/behavior.md#where-kioku-differs).

## Module map

Rust, a Cargo workspace at the app's root, whose crates and layers, and what each holds, are in [Rust](docs/architecture/rust.md):

- `src-tauri/src/`: the app, in the layers `cli/`, `app/`, `modules/` (one folder per feature), `environment/` and `common/`
- `crates/kioku-markdown/`: the page body's grammar; it is pure: no files, names or versions
- `crates/kioku-format/`: the workspace format's rules that need no disk, on `kioku-markdown`, and in `schemas/` the JSON Schemas of its YAML files
- `crates/kioku-interop/`: other tools' notes into a workspace in its format, on both

The window, React under `src/`:

- `src/environment/`: the app's identity in `configs/`, the generated bindings to Rust's commands and events, and the host they run through
- `src/components/`, `src/lib/` and `src/hooks/`: the UI library, see [the library](docs/library.md), helpers without UI and shared React hooks
- `src/ui/`: Kioku's own parts on the library, which another app wouldn't take: its marks, glyphs for its concepts and the page's frame
- `src/modules/`: `workspace` (one open folder, its tabs, open pages, versions and backup), `editor` (the block editor on ProseMirror), `database` (views and properties), `source-control` (Changes, History and review), `page` (what a tab shows), `shell` (the frame) and `design` (Settings › Components, the UI library in its states)

`tests/` holds the tests of the app as a whole: `e2e/`, the suites that drive the real app in WebKit against the real Rust commands, and `playground/`, the developers' workspace with one of everything, which the suites and Rust's query tests share. Unit tests sit beside their code, and Rust's tests in their crates and modules. The window's module boundaries are enforced by `pnpm lint`, and Rust's layers by a test; [architecture](docs/architecture.md) explains each part and how they talk.

## Where things are written down

- [docs/decisions/](docs/decisions/README.md): every lasting choice, with its reasons. A change that goes against one starts by updating it.
- [docs/architecture.md](docs/architecture.md): how the code is split and how its parts talk, one page per part under `docs/architecture/`.
- The file format: the specs of the [workspace format](crates/kioku-format/SPEC.md) and the [page body](crates/kioku-markdown/SPEC.md), each with its COMPATIBILITY, are its only normative source; [docs/workspace-format.md](docs/workspace-format.md) is an overview that links them.
- [docs/behavior.md](docs/behavior.md): the behaviors the app keeps, each with the test that holds it.
- [docs/extending.md](docs/extending.md): adding a block, a view layout, a property type, a command or a setting.
- [docs/testing.md](docs/testing.md): the kinds of tests and how to write a sturdy one.
- [docs/writing-ui.md](docs/writing-ui.md): the words the app shows.
- [docs/components.md](docs/components.md): the UI library, the rule that modules build from it, and Settings › Components, which shows it.

Docs and comments say how Kioku works now, in plain present-tense sentences, and stay at the level of concepts and rules: no line numbers, counts or lists of files that a small change makes stale. History belongs in commits.

## Checking a change

Run `pnpm check` after every change, the e2e suites of the surfaces you touched, and `pnpm check:full` before a merge, in the app's folder. [Testing](docs/testing.md) lists every check and how tests are written; [commands](docs/architecture/rust.md#commands) say when the generated bindings change and how they are kept.

- Don't edit the app's files while an e2e run is going: Vite reloads the window.
- No test or doc holds personal data.
