# Rust

How the Rust side is split into crates and layers, how the window and the terminal reach it through commands, and how errors and per-workspace state work. Part of [architecture](../architecture.md).

## Crates

The Rust code is a Cargo workspace at `apps/kioku`, with one `Cargo.lock` and one `target/` at the app's root:

```txt
src-tauri (the app) → kioku-interop → kioku-format → kioku-markdown
                    → kioku-format
                    → kioku-markdown
```

- **`kioku-markdown`** is the page body's grammar: it parses a body into blocks and inline nodes with byte spans, and writes an edited tree back so only what changed changes, behind a write guard. Everything that reads a page's Markdown reads it through this crate, so the index, link rewriting, `kioku mcp`'s checks, the importers and the editor agree on what a page holds. See [its README](../../crates/kioku-markdown/README.md) and [one Markdown engine](../decisions/one-markdown-engine.md).
- **`kioku-format`** is the workspace format's rules that need no disk: names, titles, a link's target and which page it names, a new block anchor's id, frontmatter edited line by line, date values, the files a page links, YAML read and merged, a template's variables, the format's own files and versions, and the sidebar's order. See [its README](../../crates/kioku-format/README.md).
- **`kioku-interop`** brings other tools' notes in, Notion's export and, behind a feature, its API. It writes a workspace's files into a staging folder and hands the moved paths to the app to save as a version. See [its README](../../crates/kioku-interop/README.md).

The crates do no I/O beyond what they are for, keep no state, have no Tauri types and return their own typed errors, whose words for a person the app writes: `common::format_words` for `kioku-format`'s and `modules::import` for `kioku-interop`'s. `kioku-format`'s `specta` feature, which the app turns on, gives the types it sends the window their TypeScript type; `kioku-markdown`'s gives its trees theirs, which only the app's tests turn on, see [commands](#commands). A crate never depends on the app, and `kioku-markdown` on no other crate. `pnpm test:rust` runs `cargo test --workspace`. Tauri finds the workspace through `src-tauri/tauri.conf.json`, so `tauri dev` and `tauri build` run from the app's root.

## Layers

`src-tauri/src` follows the [Rust app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-rust.md). Code depends downwards only:

```txt
main.rs       → cli, app
cli           → app (`kioku serve` runs the dev bridge), modules, environment, common
app           → modules, environment, common
modules       → environment, common
environment   → common
common        → nothing in the app
```

A test, `layers.rs`, holds the code outside tests to these layers, and the modules to their order, see below.

- **`app`** is the Tauri shell: the builder, the command table, the dev bridge, the menu, the window, and closing and quitting.
- **`cli`** is the commands `kioku` runs in a terminal: `kioku mcp`, `kioku app` (a new app, and its check), `kioku serve` in debug builds and the Notion imports. `main.rs` hands the process's arguments to `cli::run`, which answers an exit code when they name a command, and opens the window otherwise. Each command parses its arguments and calls a module's plain function, never a Tauri wrapper, since it runs without a window.
- **`modules`** holds one folder per feature, in the order below: `device_settings`, `files`, `index`, `apps`, `database`, `changes`, `trash`, `pages` (with `apply`), `templates`, `history`, `link_previews` (bookmarks and embeds), `markdown`, `sync`, `agents` (the MCP server), `workspace` and `import` (Notion, around `kioku-interop`).
- **`environment`** is what every module runs on and holds no feature's behavior: the app's identity in `configs/`, with its folder in Application Support (`app::state_dir`), the registry of open workspaces and its lock, where events go, the log (`log`), running git, reading and writing Kioku's own records of a workspace, and the system's settings the window follows, such as the Mac's sidebar size.
- **`common`** holds only what every layer shares without belonging to one: `KiokuError`, waiting for a program with a deadline, the words for `kioku-format`'s refusals (`format_words`), the debug builds' timing of a command's steps (`timing`, see [timing an action](../testing.md#timing-an-action)), the time and the day the window sends (`clock`), and work on many files spread over a few threads (`parallel`).

Every other helper belongs to the module that uses it. The modules depend on each other in one order, each using only those before it:

```txt
device_settings → files → index → apps → database → changes → trash → pages
      → templates → history → link_previews → markdown → sync → agents → workspace → import
```

- **`device_settings`** keeps the person's settings in `settings.json`, see [below](#device-settings).

- **`files`** reads and lists files, keeps the trust record and what changed on disk since a reader looked (`files::fresh`), and runs the watcher.
- **`index`** keeps the SQLite index of pages and the folder walk, on `files`.
- **`apps`** lists the workspace's apps under `.kioku/apps/`, keeps what this device allowed each, serves their frames on the loopback server and makes their requests to the web, see [apps](../apps.md).
- **`database`** reads `database.yaml` and edits it line by line, and queries rows over the index.
- **`changes`** lists changes not in a version yet, splits them into parts, and credits agents and Outside Kioku (`changes::agent_edits`); **`trash`** lists what was deleted, and its commands bring it back.
- **`pages`** holds `pages::apply`, the one write pipeline, whose ops call into the features before it: it checks schemas, records what Discard took and credits agents' writes. Its commands write, rename and move pages, and list them as the sidebar shows them.
- **`templates`** makes pages from templates and repeats through `pages::apply`; **`history`** saves and reads versions over the changes; the modules after them are the app's outer features.

The pure rules those modules share, such as a link's target or a template's variables, live in `kioku-format`, so a module never reaches up for them. A command that changes files builds ops for `pages::apply`, so a module's `commands.rs` may also use `pages`; nothing else reaches up. Tests may use any module.

## Workspaces

`environment::workspace` keeps a registry of the workspaces a process used, one `Workspace` per canonical root, made on first use by a command, `kioku mcp` or a test. A module keeps its state for a workspace there with `Workspace::state::<T>()`, under a type private to the module, such as the index's connection, the parsed schemas or a running sync's stop flag. So no module keeps a static of its own, and there are no session ids: commands take the root path, and the same path always finds the same entry.

`modules::workspace::open` opens a folder for the window, the dev bridge and the imports in a terminal: it refuses a folder that holds the home folder, the disk's root or a folder right in it, makes a missing folder only in a parent that is there, makes the folder a git repository if it is in none, sets it up as its first version if it has none, marks it as opened, so commands take it as their root and its media is served, and starts the watcher. Kioku's own records of a workspace live in the checkout's git folder, `Workspace::local_dir`, see [local records](../versions-and-sync.md#local-records).

## Commands

A command is a plain function in its module's `commands.rs`, or in `app/` for what only the app's window does, such as Reveal in Finder (`app/menu.rs`) and the answer to closing (`app/closing.rs`), marked `#[tauri::command]` and `#[specta::specta]`. Most take the workspace's path as `root_path`, and every one returns `Result<_, KiokuError>`. Rust tests and `kioku mcp` call it like any other function.

The window names its workspace in every call, so a command takes as its root only a folder opened as a workspace in this run, through `modules::workspace::open` (`environment::workspace::root`), and refuses any other with `invalid`; and `open` refuses the home folder and the folders holding it, so a script in the window can't name one. The window's reads, such as `read_text`, refuse hidden paths (`files::resolve_shown`) as `pages::apply` refuses to change them, so a `.env` reaches it only once git lists it as changed, for its review (`read_change_text`), and `.git/` never does.

`app/commands.rs` lists every command and event once, and four things come from that table:

- **The Tauri handler.**
- **The TypeScript bindings,** `src/environment/host/bindings.gen.ts`: `commands.*`, `events.*` and a type for each Rust type they use. `cargo test export_bindings`, part of `test:rust`, writes them and fails when the file it found was stale, so a change to a command, an event or a type they use fails once; run it again and commit the file. Prettier never formats it.
- **Constants** both runtimes read, so the window can't offer what Rust doesn't take, such as the filter operators, the relative dates of a date filter, the app menu's shortcuts for the browser build and the names of the format's own files. What the window would otherwise work out again comes with a command's answer instead, such as a relation's database folder or a repeat's page name.
- **The dev bridge's routes.** `kioku serve` calls a command by its name, with its arguments read by the names specta records, so the bridge has no list of its own.

The window imports `commands` and `events` from `@/environment`. In the app they go through Tauri. In a plain browser, `src/environment/host/bridge.ts` installs Tauri's IPC mock, which sends each command to the bridge and re-emits its event stream, so the desktop app, the browser build, the e2e tests and the Rust tests run the same code through the same client.

The Markdown engine's trees, what `parse_page` answers and what `serialize_page` takes and answers, cross as JSON text: their optional fields and flattened kinds read differently from how they are written, which the bindings' one type per Rust type can't hold. Their TypeScript types are generated apart, as serde writes and reads them, from `kioku-markdown`'s `specta` feature into `src/modules/editor/markdown/ast.gen.ts`; `cargo test export_bindings` writes and checks them with the bindings.

To add a command:

1. Write it in the owning module's `commands.rs` with `#[tauri::command]` and `#[specta::specta]`, and its tests beside it. `commands::answer` runs it on a thread of its own, or on the main thread in the order calls arrive when `IN_ORDER` names it, and answers a panic with an error, so no call waits for good. Types it takes or returns derive `specta::Type`.
2. Add it to the table in `app/commands.rs`.
3. Run `cargo test export_bindings` and call it from the window as `commands.<name>`.

A command that changes files builds ops for `pages::apply` and never writes itself, see [writing files](writing-files.md). One that changes only Kioku's records or works through git, such as keeping a reviewed change, saving a version, switching branches or pulling, runs under the same lock, `environment::workspace::locked`, and so do setting up a new workspace and moving an import's files in.

### The dev bridge

In a debug build, `kioku serve [--port 1461] [--origin http://localhost:1460] [folder]` serves the command table over HTTP: `POST /invoke/<command>` with Tauri's camelCase arguments answers with the result, or `{"error": …}` and a non-2xx status, `GET /events` streams the events Rust sends the window, and `GET /file/` serves a workspace's images. It listens on 127.0.0.1 only and refuses requests from other origins or with another `Host`, so web pages can't reach it. It answers some commands its own way: launching opens the folder `serve` was given, opening doesn't remember the folder for `kioku mcp`, connecting an agent doesn't change Claude Code's settings, and the person's settings are kept per browser profile, see [device settings](#device-settings). Release builds leave it out.

## Device settings

`modules::device_settings` owns the person's settings on this device, `settings.json` in the app's folder, `app::state_dir`: `~/Library/Application Support/com.buildergroup.kioku`, the folder Tauri's `app_data_dir` names for the release app, `com.buildergroup.kioku.dev` for a debug build, or `KIOKU_STATE_DIR`. Why settings live there and view state in the window is [personal state stays on the device](../decisions/personal-state-stays-on-the-device.md).

```json
{
  "version": 1,
  "theme": "dark",
  "codeWrap": false,
  "versions": {
    "/Users/me/Notes": { "isAutomatic": true, "idleMinutes": 15, "isBackupAfterVersion": true }
  }
}
```

- **What Rust checks.** The file's shape: a JSON object with a `version`. Each value is its setting's owner's in the window, which validates it, so Rust reads a key only where it needs one, such as `theme` for a new window's background.
- **Reading.** A file that doesn't read or has no version Kioku knows reads as no settings and is set aside as `settings-unreadable-<unix seconds>.json`, said in the log. A newer version's file reads as far as its keys go.
- **Writing.** `set_device_setting` changes one key, or one workspace's value under it, of the file as it is on disk, so keys Kioku doesn't know and edits by hand are kept, and writes a new file renamed over the old one. It never writes a newer version's file. Calls may arrive out of order, so each change carries the window's count of its changes, and one that arrives after a later change of the same setting from the same window is dropped. A kept change raises `DeviceSettingChanged`, which the other windows take; the event names the window that made the change, which ignores it.
- **A new window** gets the settings before its first paint: `app/window.rs` reads the file, gives them to the page as `window.__KIOKU_SETTINGS__` and sets the window's theme and background by the chosen theme. The window asks `device_settings` after a reload and in the browser build.
- **The dev bridge** keeps the browser build's settings per browser profile, named by an id the window keeps in its storage and sends with these two commands and its `/events` stream, in a folder of the `kioku serve` run: under `KIOKU_STATE_DIR`, which the e2e config makes for each run, or a temporary one. A change goes only to that profile's streams. So each e2e test, a browser context of its own, starts from the defaults, and the bridge never touches the app's settings.

## Errors

Every command's error is a `KiokuError`: a `kind` and a `message` written for whoever made the call, the person in the app or the agent over MCP.

| Kind               | When                                                                         |
| ------------------ | ---------------------------------------------------------------------------- |
| `changedSinceRead` | The file changed since the caller read it, and the edit overlaps that change |
| `createdMeanwhile` | A file is where the call means to make one                                   |
| `deletedSinceRead` | The file the caller edited was deleted since it read it                      |
| `notFound`         | No file or page at the path                                                  |
| `invalid`          | The call doesn't fit, such as a path outside the workspace                   |
| `io`               | Files or the index failed                                                    |
| `git`              | A git command failed                                                         |

Module code below the commands mostly returns `Result<_, String>`, which becomes `io` at the command, and history's commands mark git's as `git`. A refusal the window or an agent can act on gets its kind where it is found, mostly in `pages::apply`. The window throws each error as a `CommandError` with its `kind`, and call sites branch with `isErrorKind(error, kind)`. `kioku mcp` answers an agent with the message alone. See [typed commands](../decisions/typed-commands.md).

Diagnostics go to Kioku's log through `log::note`, never `eprintln!`: one file in `~/Library/Logs/<identifier>/`, or under `KIOKU_STATE_DIR`, that starts again past about 1 MB, keeping the file before. Panics and the window's errors, render errors and those no code caught, go there too, and Help › Reveal Logs and ⌘K's Reveal logs show it in Finder.

## Link previews

`modules/link_previews` reads what a web link's page says about itself, for bookmarks, embeds and mentions: its Open Graph or Twitter tags, else its `<title>` and description, and its icon. It fetches when a block is made from a link, when its link changes and on Refresh preview, never when a page opens, so a page reads the same offline. A preview's image is kept beside the page only when it is a raster image of at most 1 MB, and its icon is named after the host, so bookmarks to one site share it; Refresh preview keeps the image file while the page's image is the same. The module also serves the local page that plays YouTube, see [embeds and link previews](../decisions/embeds-and-link-previews.md).
