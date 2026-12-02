# Architecture

How Kioku's code is split between Rust and the window, how they talk, and how files are written. The file format it reads and writes is in [workspace format](workspace-format.md); versions and sync are in [versions and sync](versions-and-sync.md). Why it is built this way is in [decisions](decisions/README.md).

## Code map

The window is React 19 under `src/`, the Rust side a Cargo workspace at the app's root with `target/` beside `package.json`.

- `src/environment/`: the app's identity in `configs/`, the Rust commands, events and types as `bindings.gen.ts` generates them, typed command errors, the browser's route to the dev bridge, the native window's helpers, and `deviceRecord`, the one way the window keeps a value in its storage on this device
- `src/components/`: the UI library on Base UI with the color roles and scales of `src/styles.css`, its popovers, menus, pickers, tooltips and dialogs together in `overlay/`, and the shared date picker
- `src/lib/`: helpers without UI, such as relative times, error text (`errorMessage`) and how every search field matches (`rankMatch`)
- `src/hooks/`: React hooks shared across modules, such as the time kept current (`useNow`) and a scrolling box's faded edges (`useScrollEdges`)
- `src/modules/workspace/`: `WorkspaceCx`, one open folder, coordinating its parts: its files, icons and favorites (`FileTree`), links (`LinkResolver`), pages followed through renames (`PathFollower`), open pages (`OpenPages`), templates and repeats, the page ops it asks Rust for, its tabs (`TabsCx`, in `tabs/`) and peek, its versions (`VersionsCx`) and its backup (`SyncCx`)
- `src/modules/editor/`: the editor kernel, Kioku's own editor on ProseMirror: one folder per block, the inline nodes, and the block chrome: gutter, drag, block menu, `/` menu and selection toolbar, see [blocks](blocks.md); and a page's file as text in CodeMirror for Markdown mode
- `src/modules/database/`: tables, boards, lists and galleries, property editors, filters, embedded views, and templates with their repeats; the definition and the views' frame at its top, and a folder each for `layouts/`, `properties/`, `filters/`, `views/` (the view bar and embedded views), `rows/` and `templates/`
- `src/modules/source-control/`: the Versions sidebar with Changes and History, the review in the Versions tab, the screen for pages changed on both devices, and the bar on a page changed outside Kioku; who made a change and what there is to review at its top, and a folder each for `changes/`, `history/`, `review/` and `diff/`, how a change is drawn
- `src/modules/page/`: a page and a database's page: their header, cover and uploaded images, properties, saving and reading outside changes into the editor, Markdown mode, and the page panel's Info and Contents
- `src/modules/shell/`: the app frame: the tab strip, top bar, peek and page panel at its top, and a folder each for `sidebar/`, ⌘K (`palette/`), `settings/`, `backup/`, the page menu (`page-menu/`), `start/` (opening a workspace), `setup/`, `import/` and `agents/`
- `src/modules/design/`: in a development build, "Design system" in ⌘K shows every shared component in its states
- `src-tauri/src/app/`: the Tauri shell: the command table, the dev bridge, the menu, the window and closing
- `src-tauri/src/common/`: thin helpers: `KiokuError`, the error every command answers with, and waiting for a program Kioku starts
- `src-tauri/src/environment/`: the app's identity in `configs/`, the registry of open workspaces, the lock every change of files runs under, where events go, running git, and Kioku's own records of a workspace
- `src-tauri/src/modules/workspace/`: opening a folder as a workspace and setting a new one up from `seed/`, and the images the window shows
- `src-tauri/src/modules/files/`: reading files inside a workspace, free names on disk, the trust record and the watcher
- `src-tauri/src/modules/pages/`: `apply`, the one pipeline that changes files, with its ops' bodies in `apply/` by group, and the commands that write, the frontmatter writer, page links, renames and moves
- `src-tauri/src/modules/database/`: `database.yaml`'s reader, queries, filters, computed values and formulas
- `src-tauri/src/modules/templates/`: rendering templates, periods and repeats
- `src-tauri/src/modules/index/`: the SQLite index of pages, links and text, and search
- `src-tauri/src/modules/history/`: versions and their messages, branches, blame and agents' attribution
- `src-tauri/src/modules/sync/`: backing up to a git remote: connecting, merging another device's versions, YAML merged by entries, pushing and conflicts
- `src-tauri/src/modules/changes/`: changes not in a version yet, their parts and who made each, keep and discard
- `src-tauri/src/modules/trash/`: Trash, read from history and the trust record, restoring through `pages::apply` and `trash.json`, see [Trash](versions-and-sync.md#trash)
- `src-tauri/src/modules/agents/`: `kioku mcp`, the MCP server, and connecting an agent
- `src-tauri/src/modules/import/`: the Notion imports in the app: moving `kioku-interop`'s staged files in as a version, the commands, the integration's secret and the progress events, through Notion's API in `notion_api/`
- `src-tauri/src/modules/markdown/`: the editor's calls into `kioku-markdown`
- `src-tauri/src/modules/link_previews/`: what a web link's page says about itself, for bookmarks, embeds and mentions, and the local page that plays YouTube
- `src-tauri/src/cli/`: the commands `kioku` runs in a terminal: `kioku mcp`, `kioku serve` and the Notion imports, each parsing its arguments and calling a module's plain function
- `crates/kioku-format/`: the workspace format's rules that need no disk: file names, titles, links, the format's own files and their versions, editing frontmatter, merging YAML and the sidebar's order, see [its README](../crates/kioku-format/README.md) and [spec](../crates/kioku-format/SPEC.md)
- `crates/kioku-markdown/`: the page body's grammar, which parses a body into blocks with byte spans and writes edits back, see [its README](../crates/kioku-markdown/README.md) and [spec](../crates/kioku-markdown/SPEC.md)
- `crates/kioku-interop/`: other tools' notes into a workspace in its format, Notion's export and, behind a feature, its API, see [its README](../crates/kioku-interop/README.md)
- `e2e/`: Playwright tests in WebKit against the real Rust commands, and their fixtures

## Rust

The Rust code is a Cargo workspace at `apps/kioku` with four members:

- `src-tauri`, the app.
- `crates/kioku-format`, the workspace format's rules: how files are named, a page's title, which page a link names, the format's own files and their versions, frontmatter edited line by line, YAML merged by entry and the sidebar's order list. It does no I/O, has no Tauri or specta types and returns its own errors, so `src-tauri` adds what reads the disk, such as `files::names::free_path`.
- `crates/kioku-interop`, the imports. It reads another tool's notes, Notion's export or its API, and writes them as a workspace's files, named and titled by `kioku-format`, into a staging folder, and `Staged::move_in` moves them in and hands the paths to the app to save as a version. It has no Tauri or specta types: the app keeps the commands, the integration's secret in the Keychain, mirrors of its progress and summary for the window, and the lock, the version, the index and the trust record around the move. What a database's formulas read and how a repeat names its pages, the import asks the app's database engine through `notion::api::Rules`.
- `crates/kioku-markdown`, the Markdown engine. It does no I/O and keeps no state. Everything in `src-tauri` that reads a page's Markdown reads it through the crate, so they agree on what a page holds and nothing in code counts: the index's links, headings, date mentions and search text (`modules/index`), the link rewrite on rename (`pages/links.rs`), `kioku mcp`'s checks of ` ```kioku-view ` blocks, and the editor's `parse_page` and `serialize_page` (`modules/markdown`). Writes that turn blocks into other blocks go through the crate's serializer and write guard too: the Notion importer's toggles, and every page the import through Notion's API writes (`kioku-interop`'s `notion/api/build.rs`). Frontmatter has its own reader and writer, `kioku_format::frontmatter`. The importer reads Notion's export, which is Notion's own Markdown, line by line.

They share one `Cargo.lock` and one `target/` at the app's root. `pnpm --filter @repo/kioku test:rust` runs `cargo test --workspace`. Tauri finds the workspace through `src-tauri/tauri.conf.json`, so `tauri dev` and `tauri build` run from the app's root, and the bundle lands in `target/release/bundle/`.

`src-tauri/src` follows the [Rust app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-rust.md):

```txt
src-tauri/src/
├── main.rs        `kioku`: a command of cli/ when the arguments name one, else the window
├── lib.rs         declares the folders and exports what main.rs runs
├── app/           the Tauri shell: builder, command table, dev bridge, menu, window, closing
├── cli/           `kioku mcp`, `kioku serve` in debug builds, `kioku import-notion`, `kioku import-notion-api` and `kioku notion-record`
├── common/        thin helpers: `KiokuError`, the error of every command, and waiting for a program
├── environment/   the app's identity in configs/, the workspace registry and its lock, where events go, git, and the store of Kioku's own records
└── modules/       workspace, files, pages, database, templates, index, history, changes, sync, trash, agents, import, markdown, link_previews
```

`common/` holds only thin helpers every layer shares without belonging to one: the error type and waiting for a program with a deadline. The app's identity is configuration, in `environment/configs/`. Every other helper belongs to the module that uses it; names and paths of files belong to the `kioku-format` crate, and what reads them on disk to `files`, see "Names".

### Layers

Code depends downwards only: `app` on `modules`, `modules` on `environment`, and everything on `common`. Tests may use any module, as `environment`'s open a workspace and write to it.

```txt
app           → modules, environment, common
modules       → environment, common
environment   → common
common        → nothing in the app
```

`environment` is what every module runs on and holds no behavior of a feature:

- `workspace.rs`, the registry, `local_dir` and the lock, see "Workspaces"
- `events.rs`, where events go
- `git.rs`, running git: where a folder sits in git, making a repository, which files differ from the last version, and storing and reading blobs
- `keep.rs`, reading and writing the records in `local_dir`, with the refs that keep the blobs they name

Among the modules, the top is one-way: `import` and `markdown` use `workspace` to open a folder, and `workspace` uses `agents` to remember an opened workspace for `kioku mcp`. No other module uses these four. The rest is one cluster whose modules use each other: `pages::apply` checks schemas, fills templates and credits agents' writes, the index reads pages and schemas and hears from `files`' watcher what changed, database queries run over the index, and the review (`changes`) and versions (`history`) read the trust record and agents' attribution.

### Commands

A command is a plain function in its module's `commands.rs`, marked `#[tauri::command]` and `#[specta::specta]`. Most take the workspace's path as `root_path`, and every one returns `Result<_, KiokuError>`. Rust tests and `kioku mcp` call it like any other function. The rest of the module holds what the commands are built from, such as the trust record in `files/trust.rs` or saving versions in `history/git.rs`. Opening a workspace and the folder to open on launch are commands of `modules/workspace`.

`app/commands.rs` lists every command and event once. Three things come from that table:

- **The Tauri handler**, in `app/mod.rs`.
- **The TypeScript bindings**, `src/environment/host/bindings.gen.ts`: `commands.*`, `events.*` and a type for each Rust type they use, under its Rust name. `cargo test export_bindings` writes them, and fails when the file it found was stale, so `test:rust` catches a binding that wasn't committed.
- **Constants** both runtimes read, so the window can't offer what Rust doesn't take: `FILTER_OPERATORS`, the relative dates of a date filter (`WINDOWS` and `RELATIVE_DAYS`, `database/dates.rs`), the app menu's shortcuts for the browser build (`MENU_SHORTCUTS`, `app/menu.rs`) and the names of the workspace format's own files (`DATABASE_FILE`, `SETTINGS_FILE` and `TEMPLATE_FOLDER`, `kioku_format::layout`). What the window would otherwise work out again comes with a command's answer, such as a relation's `databaseFolder` in `read_database` or a repeat's page name from `repeat_title`.
- **The dev bridge's routes**, in `app/bridge.rs`. `kioku serve` calls a command by its name, with its arguments read by the names specta records, so the bridge has no list of its own. It answers three commands its own way: `launch_workspace` with the folder `serve` was given, `open_workspace` without remembering the folder for `kioku mcp`, and `connect_agent` without changing Claude Code's settings.

The window imports `commands` and `events` from `@/environment`. In the app they go through Tauri. In a plain browser, `src/environment/host/bridge.ts` installs Tauri's IPC mock, which sends each command to the bridge, re-emits the bridge's `/events` stream to the generated listeners, points `convertFileSrc` at the bridge's `/file/` and answers native dialogs as canceled. So the desktop app, the browser build, the e2e tests and the Rust tests run the same code through the same client.

A command resolves to its value or throws. Large integers are typed as `number`: they are Unix seconds, counts and request ids.

### The dev bridge

In a debug build, `kioku serve [--port 1461] [--origin http://localhost:1460] [folder]` (`cli/serve.rs`) serves the command table over HTTP (`app/bridge.rs`): `POST /invoke/<command>` with Tauri's camelCase arguments as JSON answers with the result, or `{"error": …}` and a non-2xx status, `GET /events` streams the events Rust sends the window, and `GET /file/` serves a workspace's images. It listens on 127.0.0.1 only and refuses requests from other origins or with another `Host`, so web pages can't reach it. Release builds leave it out.

### Errors

Every command's error is a `KiokuError` (`common/error.rs`): a `kind` and a `message` written for whoever made the call, the person in the app or the agent over MCP.

| Kind               | When                                                                         |
| ------------------ | ---------------------------------------------------------------------------- |
| `outsideChanged`   | The file has a change made outside Kioku waiting for review                  |
| `changedSinceRead` | The file changed since the caller read it, and the edit overlaps that change |
| `createdMeanwhile` | A file is where the call means to make one                                   |
| `deletedSinceRead` | The file the caller edited was deleted since it read it                      |
| `notFound`         | No file or page at the path                                                  |
| `invalid`          | The call doesn't fit, such as a path outside the workspace                   |
| `io`               | Files or the index failed                                                    |
| `git`              | A git command failed                                                         |

Module code below the commands mostly returns `Result<_, String>`. Such a message becomes `io` at the command through `From<String>`, and history's commands mark git's as `git`. There is no conversion back: code returning `String` that calls a command drops the kind in plain sight, with `.message`. A refusal the window or an agent can act on gets its kind where it is found, mostly in `pages::apply`.

On the window's side, `typedError` in `src/environment/host/errors.ts` throws each error as a `CommandError` with its `kind`, and `isErrorKind(error, kind)` is how call sites branch, such as a save of today's page waiting in memory retrying when its file was made meanwhile. On the bridge's side, `answer` in `app/bridge.rs` sends the same object as `{"error": …}`. `kioku mcp` answers an agent with the message alone.

A command that changes files goes through `pages::apply`, see "Writing files". One that changes only the records or works through git, such as keeping a reviewed change, saving a version, switching branches or pulling, runs under the same lock, `environment::workspace::locked`. So does setting a new workspace up, which writes its files and their first version without `apply`. So does the Notion import when it moves its finished files in from its staging folder and saves them as a version.

To add a command:

1. Write it in the owning module's `commands.rs` with `#[tauri::command(async)]` and `#[specta::specta]`, and its tests beside it. Plain `#[tauri::command]` runs it on the main thread in the order calls arrive. Types it takes or returns derive `specta::Type`.
2. Add it to the table in `app/commands.rs`.
3. Run `cargo test export_bindings` and call it from the window as `commands.<name>`.

### Workspaces

`environment::workspace` keeps a registry of the workspaces this run used, one `Workspace` per canonical root, made on first use by a command, `kioku mcp` or a test. A module keeps its own state for a workspace there with `Workspace::state::<T>()`, typed by a struct private to the module, such as the index's connection, the parsed schemas or a running sync's stop flag. So no module keeps a static of its own, and a module's state stays its own. The one process-wide value is the Notion secret that tests and a debug build keep in memory instead of the Keychain (`import/notion_api/secret.rs`). There are no session ids: commands take the root path, and the same path always finds the same entry.

`modules::workspace::open` opens a folder as a workspace for the window, the dev bridge and the CLI's `import-notion` and `import-notion-api`: it makes the folder a git repository if it is in none, sets it up as its first version if it has none (`set_up.rs`, with the example workspace in `seed/`), and starts the watcher. Tests only need `environment::workspace::init`, the repository.

### Local records

Kioku keeps what it knows about a workspace's files, and never commits, in the checkout's git folder: the index, the trust record, agents' attribution, the repeats this device made, `records.lock`, an import's staging folder and the answers a running or stopped import through Notion's API has read. `Workspace::local_dir` names the folder, see [local records](versions-and-sync.md#local-records).

### Modules

- A module never uses `app`, and `environment` never uses a module, see "Layers".
- State a module keeps for a workspace lives in the registry under a type of its own, see "Workspaces".
- The commands of `cli/`, such as `kioku mcp` (served by `modules/agents/mcp.rs`) and the imports, run without a window, so they call module code directly, never the Tauri wrappers.
- Command tests share their workspaces and agents' writes through `modules/testing.rs`, built only for tests.

## Writing files

Kioku changes a workspace's files one way: `pages::apply(root, author, ops)` in `src-tauri/src/modules/pages/apply/`. Its `mod.rs` holds the ops, the pipeline and `run`, the table that hands each op to its body; the bodies sit beside it by group: writing and creating, properties, renames and moves, removing and bringing back, and `kioku.yaml`'s settings. The app's commands and `kioku mcp`'s tools both call it, so the person and agents get the same checks, merges, renames and records. `author` is `You` or `Agent { agent, reason, summary }`; the ops are:

- `Write { path, text, base, merge }`: new text for a file. `base` is what the caller read: `New` for a file it creates, the text as the app sends it, or a blob id as `read_page` gives agents. A new page in a database under a title one of its rows has, without case or accents, is refused with `invalid` (`rename::title_taken`).
- `Create { folder, title, text }`: a new page named for its title under a free name, see "Names". The window's New and a link to no page make pages this way (`create_page`).
- `CreateDatabase { folder, title }`: a new database, a folder named for its title under a free name with its `database.yaml`, as [workspace format](workspace-format.md#databases) says (`create_database`).
- `Add { folder, name, bytes }`: a file under a free name, such as an image, never a page or YAML.
- `Rename { from, to }` and `Move { from, folder }`: a page or folder with what belongs to it, see "Renames and moves". `Move` keeps the name under a free name. A page renamed to a name without `.md` is refused with `invalid`, since it would drop out of every list.
- `Retitle { from, title }`: a `Rename` of a page, or a database's folder, to the name its new title gets, for the window's title fields (`retitle_page`). An empty title names it `Untitled` under a free name, and leaves a page named `Untitled` or `Untitled 2` as it is.
- `Delete { path }`: a page or folder, answering the files it deleted, which the Undo of a delete brings back. A folder holding a hidden file or folder, such as a nested repository's `.git`, or a link is refused with `invalid`, since Changes couldn't bring it back.
- `Restore { files }`: files written back byte for byte at exactly their paths, such as Trash's, all or nothing: every path must be free, and a write that fails takes the ones before it away again.
- `Duplicate { path }`: a copy of a page with its folder of subpages and images, or of a database with its rows, files and templates, beside it under a free name. It plans a rename to that name (`rename::plan`) and writes the files the rename would move at their new paths, with the new texts it worked out for them, through `Restore`, so the copy's links, relative paths and `database:` names point inside the copy, the original and every other file stay as they are, and the copy is whole or not there.
- `Revert { path, scope }`: everything since the last version, only the agents' change, an outside change back to the person's text, or only a deleted file brought back as it was deleted (`Revert::Deleted`, for the Undo of a delete). Only the person reverts.
- `SetProperties { path, set, remove, empty, rename, base }`: properties of one page, set, removed, kept with no value or renamed in place, see "Frontmatter".
- `RenameProperty { database, from, to, schema }` and `RenameOption { database, property, from, to, schema }`: a property's or an option's name in every row of a database and in `database.yaml`, whose new text the window makes in `schema`, in one op.
- `SetFavorite { path, is_favorite, before }`: a page or database added to `favorites:` in `kioku.yaml` before the favorite `before` or at the end, or taken out, through the frontmatter writer over the file (`pages/favorites.rs`), as a rename points favorites at the new place (`set_favorite`).
- `SetPropertyType { name, change }`: the type or an option of a property of pages outside databases, in `properties:` of `kioku.yaml`, the one writer of that list, through the frontmatter writer over the file.
- `SetSettings { set }`: top-level keys of `kioku.yaml` such as `name:`, written like favorites through the frontmatter writer over the file, a `null` taking a key out (`set_workspace_name`).
- `Place { from, folder, others, index }`: the sidebar's drag (`place_path`). A `Move` into `folder` when the page is elsewhere, then the folder's `order:` written as `others` with the page's new name at `index`, in the folder's page or `kioku.yaml` (`pages::order`, with the list's rules in `kioku_format::order`). The order's file is checked before the move, so a list that can't be written moves nothing. A folder without an order gets none while the list is in title order. A rename keeps a page's place in its parent's `order:` and a move takes it out of the old one, in `rename::plan` beside the favorites.

The ops of one call run in order and stop at the first refusal. Those before it stay applied and recorded, and an op that fails partway records what it changed, so no file is left changed without a record.

No op changes a path with a hidden part, such as `.git/config`, whose settings can run commands, another app's `.obsidian/` or the workspace's `.gitignore`: the person is refused with `invalid`, and an agent is told the path is hidden from it. Setting a new workspace up writes its `.gitignore` itself, see [versions](versions-and-sync.md#versions).

### Names

`kioku_format::names` is the one owner of how files are named, for every writer: the window's ops, `kioku mcp`, templates, the repeats and both Notion importers. The window names no file itself; it sends the title and gets the path back.

- **A page** is a file ending in `.md` in any case, so `Notes.MD` is one too (`is_page`). Its title is its name without `.md` (`title_of`), and `strip_md`, `parent`, `name_of` and `join` take paths apart the same way everywhere.
- **A database's file** is `database.yaml` in a folder (`is_database_file`, `database_of`, `database_file`); one at the top level makes no database. `files::names::is_database` asks the disk whether a folder is one.
- **What the window lists.** `list_files` gives each file and folder with its `kind` (page, folder, database or attachment), its `companion`, the page's folder of subpages or the folder's page whether it is there or not, and `isHidden` for the files at the root that are for the workspace's tools, such as `AGENTS.md` (`HIDDEN_AT_ROOT`). The sidebar, ⌘K, link search and the template menus take these as they come, and `WorkspaceCx.entry` looks one up by path.
- **A title's file name** is `file_name`: NFC, characters that break paths or wikilinks (`\ / : * ? " < > | # ^ [ ]`) and control characters become spaces, runs of spaces one, leading dots go, and names are cut to 200 bytes at a whole character, leaving room for ` 2` and `.md` under the disk's 255. Nothing left is `Untitled`. `asset_name` does the same for an attachment's stem and lowers its extension. An agent's `create_page` with a database and a title names the page this way too, so a `/` in the title stays in the name.
- **Free names** are `free_name`: the name, or with ` 2`, ` 3` and on before its extension, compared without case or accents (`fold`), as macOS disks compare names and as a database's titles are unique. A page's name is free only when its companion's is too, the folder of the same name that would hold its subpages, and a folder's only when the page of its name is free, so a new page never takes over a folder that isn't its own. `free_path` asks the disk; the importers' `Names` in `kioku-interop` reads a folder once and keeps the names it claimed in memory, since it writes the files later. `Create`, `Add`, `Move`, `Retitle` to `Untitled`, a template's row with a title and the importers all pick names this way. A `Write` of a new page and a `Rename` take the path as given, and refuse a title its database has (`rename::title_taken`).

### Guarantees

Each op holds `records.lock` in the workspace's local records (see "Local records") from its first check to its last record. It is a file lock, so the app, the dev bridge, tests' threads and every `kioku mcp` process wait for each other alike. Under it:

- **No write overwrites one it didn't see.** A write whose base is no longer the file merges three ways with it (`git merge-file`). Where both change the same or neighboring lines, `Merge::Refuse` refuses with `changedSinceRead`, `Merge::KeepNew` lets the new text take those lines and answers `replaced`, and `Merge::Never` refuses whenever the file moved on. Typing saves with `KeepNew` (`save_page`), agents' edits with `Refuse`, and discarding parts of a change with `Never`, since those parts were worked out against the text the person saw. A property edit is checked by property instead, see "Frontmatter".
- **An outside change waits for the person.** A write to a file with a change made outside Kioku is refused with `outsideChanged`, since recording it would make that change the author's. So is renaming or moving it, and an agent's delete. The person can delete it, and bring it back from Changes, where it waits for review again. A file whose links a rename rewrites keeps its outside change, with the new links, for review.
- **Every change is recorded.** Each file an op changed goes into the trust record (`files/trust.rs`) as the author's, so it is no outside change. An agent's change is also credited to its session in `attribution.json` with its reason and the file as it was before (`history/agent_edits.rs`), which is how Discard takes only the agent's change out and how versions split by author.
- **A delete can be brought back.** A deleted file's entry keeps its blob, so Revert restores it byte for byte as it was deleted, also a file never in a version, until the next version. See [deleted files](versions-and-sync.md#deleted-files).
- **The records' blobs stay.** Each record write keeps the blobs it names reachable from a ref, so git's gc never prunes them, and a record that doesn't read is set aside instead of saved over, see [local records](versions-and-sync.md#local-records).
- **An op is whole or not done, or recorded as far as it got.** Its checks come before its first write. A rename, a rename across a database's rows and a restore from Trash that fail at a later step, such as on a disk error, undo the steps before it in reverse, so no file is left half moved, renamed or restored, and nothing is recorded. A delete the disk stops halfway, and a sidebar move whose order can't be written after the move, can't be undone that way, so what they changed is recorded as a whole op's would be: the files gone keep their blobs for Changes and Trash, and the moved page stays the person's.
- **Nothing changes that doesn't need to.** A write that leaves a file as it is answers `unchanged`, writes nothing and credits nobody.
- **A file is never cut off.** `files::write_bytes` writes the bytes to a hidden file in the same folder, syncs it to the disk and renames it over the file. A crash, a power loss or a reader in another process, such as the window reading while `kioku mcp` writes or the watcher hashing, finds the file as it was or as it is now. The file keeps its name as on disk, whatever the case of the path written, and its permissions. A read-only file, or one in a folder that can't be written, is refused as an in-place write would be.

After the lock is released, `apply` emits `FilesChanged` for the files it changed, with `external: false`. Under the lock it also tells the workspace's watcher what each file is now, so the watcher doesn't report the app's own writes again, see "Events". `kioku mcp` runs without a window, so the app learns of agents' writes from its watcher.

### Saving from the window

The editor writes a page 300 ms after typing stops, and at once before the page reloads, is deleted or reverted, before any page or database is renamed or moved, or the window closes. A rename rewrites links and views in the files as they are on disk, so a link typed a moment before has to be there first. A page that closes, such as on a tab switch, counts as open until its last typing is written. A close or Quit waits for it: `app/closing.rs` holds the close, sends `AppClosing`, waits up to 2 seconds for the window to write its typing, then runs `close_version`.

Every write the window makes carries the text it was made from, so `apply` merges it with a write that landed since, such as an agent's: typing takes the lines both changed and the page says so (`save_page`, `Merge::KeepNew`), any other write is refused there (`write_text`), and a cell's value only when the same property changed since to another value (`set_properties`). A property edit carries the values the person saw of the properties it changes, rather than a text, since a table's rows have none; `set_properties` makes the base from the page as it is with those values. A save refused because the page was deleted meanwhile keeps the typing in the editor while its tab is open, and in a toast that writes the page again. One refused because the page changed outside Kioku meanwhile keeps the typing in such a toast too, to write once that change is kept or discarded, while the page shows the change read-only. Opening a page never rewrites it, and the editor keeps every untouched block's bytes, see "Reading and saving" under "Editor".

### Frontmatter

Properties have one writer, `kioku_format::frontmatter`, and every change of them goes through it: a cell or a property on a row's page (`set_properties`), a page's icon and cover, linking rows (`link_row`), renaming a property or an option (`rename_property`, `rename_option`), and `kioku mcp`'s `edit_page` and `create_page` with `properties`. So the same edit makes the same diff whether the person or an agent makes it. The window only reads frontmatter (`parsePageFile`); a page it hasn't written yet, such as a new row or a page from a template waiting in memory, gets its properties from `with_properties`, which runs the same writer without writing.

The writer changes the frontmatter line by line. Only the lines of the properties it sets, removes or renames change; comments, key order, quoting, `\r\n` line endings, block or flow lists and keys no property names stay byte for byte. A changed value keeps its form where it can hold the new one: its quotes, its list style, the spacing after its colon and a comment after it. In a block list, items that stay keep their lines, and a renamed item keeps its place, quotes and comment. A new property goes at the end of the frontmatter, which is made when the page has none and taken away when its last property is. A list of links is written one per line, other lists as `[a, b]`, and a string is quoted only when it would read back as something else, also for YAML 1.1 readers (`yes`, `10:30`, `0x1F`, and a date such as `2026-11-30` in a key whose value is text, such as `title:`). Both Notion importers write their strings with the same rule (`yaml::string_scalar`), so an imported file quotes as the app's own writes do. The crate answers a refusal as a typed error, and the app words it for the person and agents in `common::format_words`. A `null` value removes the property; a property kept with no value, `empty` in `set_properties`, is written `Name:` in its place, and `rename` renames one on its page in its place (`rename_key`).

Each change is read back before it is written: the properties must be the old ones with only that change, and the body the same. Otherwise, such as for YAML the writer doesn't take apart, like a flow mapping at the top, the change is refused with `invalid` rather than written. A frontmatter that doesn't read as properties is refused with `invalid` too, since writing it could drop what is there. Both messages name the page.

The frontmatter is the text between a first line `---` and the next line that is `---`; Rust's `frontmatter::split` and the window's `parsePageFile` split it the same way. A byte order mark before it, as Windows editors write, belongs to the opening line, and stays first when a frontmatter is made or taken away.

- **`SetProperties`** is made from `base`, the text the caller read. A property that changed since to another value than the op sets is refused with `changedSinceRead`; other changes since, of other properties or the text, stay, since the op is applied to the file as it is.
- **Bulk renames** read every row of the database, the pages directly in its folder, and its templates in `Templates/<database name>/` under one lock. A template's frontmatter is read with its `{{…}}` variables masked by plain words (`templates::render::with_variables_masked`), so `Date: {{date:iso}}` reads and stays as written. Every new text is worked out before any is written. A row with an outside change, or one whose unreadable frontmatter names the property, refuses the whole op. The rename also writes `schema`, the `database.yaml` the window renamed it in, keeping comments (`withPropertyRenamed` in `database/schema-edit.ts`, which renames what its views, rollups and formulas name too, and `withOptions` for an option): it is merged with the file and checked like any write of it (see "Database files") before any row is written, and written after them. The two halves must stay in step: `corpus/rename-before.yaml` and `rename-after.yaml` in `src-tauri/src/modules/database/` are `withPropertyRenamed`'s input and output, which `schema-edit.test.ts` checks, and `definition.rs` checks that Rust reads the output with no new problem and that an agent's rename with it goes through. A write that fails puts back the files written before it (`write_whole`), so the rename is whole or not done. A computed property other than a relation has no values in rows, so only `database.yaml` changes. A value already under the new name gives way to the renamed one. Rows are recorded as trusted in one batch.

### Renames and moves

A rename or move is one op, the same for the window (`rename_path`, `move_path`) and agents (`rename_page`, `move_page`), in `pages/rename.rs`. What moves with a page and what follows it is in [renaming and moving](workspace-format.md#renaming-and-moving).

- **Plan, then carry out.** `rename::plan` works out under the lock, from the files as they are, every move (the page or folder, its companion and a database's templates) and the new text of every file that changes. Each file is read once and changed in turn (`Texts`): links to the moved pages, found through the index's `links` table and rewritten by `links::rewrite`; relative paths in the moved pages (`pages/images.rs`); `database:` names; a renamed template's name in `templates:` (`links::rewrite_template_names`); and `favorites:` in `kioku.yaml`, through the frontmatter writer over the file. Any refusal comes here, so nothing has moved. `apply` then checks that no moving file has an outside change and that rewritten YAML files keep their format, and `rename::carry_out` moves the folders and files and writes the new texts. A step that fails undoes the ones before it in reverse, the folders a move made included. A rename's `database.yaml` rewrites get only the format check, since they name folders that don't exist until the move.
- **Links.** A link is rewritten only where `kioku_markdown` reads one: each block's text is scanned again for `[[…]]` outside code, math and HTML, since the crate's inline spans are the least certain ones, and an occurrence counts when its target is the next one the crate read in that block.
- **What the window gets.** `Relocated`: the new path, the moves, for tabs to follow, and the files rewritten in place, so an open page among them reloads. `WorkspaceCx.relocate` writes the typing of every open page first, since any of them may link or show what moves, and runs the repeats after a template moved; it changes no file itself.

### Resolving links

`pages::resolve` is the one reading of what a `[[link]]` names, behind the window's `resolve_links`, and `kioku mcp`'s guide states the same rule: by path, then by title among the rows of the linking page's database, then by title anywhere, without case or accents, with templates only where nothing else has the title. It reads the index's `pages.key`, the folded title. More than one page is `Ambiguous` with all of them. The window's `LinkResolver`, `workspace.links`, keeps the answers until pages or databases come, go or move, and sends the links asked for in one moment as one call; its `watch` feeds a link's icon, or its ambiguity chip, to the editors through `TBlockHost.watchLinkIcon`. Picking a page for an ambiguous link rewrites it through `with_link_pointed`.

`backlinks(path)` reads the same rule the other way round, for the page panel's Linked from (`pages::resolve::backlinks`): the index's `links` rows keyed by the page's folded title, each resolved from its source page, so only links that name this page count, an ambiguous one not. A page counts once, the most recently changed first, with the property its link is in. A row's backlinks leave out pages that its database's reverse relations already show among its properties.

### Adding a change

A new kind of change of files is a new `Op`, never a command that writes on its own. Its checks go in `run`'s match, worded for both authors through `refused`, and it returns the files it touched so `apply` records them. A command or tool around it only builds the op and reads the `Done` it gets back.

### Database files

`database.yaml` has one reader, `database::definition` (`src-tauri/src/modules/database/definition.rs`), and everything reads it through it: the index's schemas (`database::schema`, made from its `Definition`), queries, `kioku mcp` and the window.

- **The window** calls `read_database` for one database and `read_databases` for all, and gets a typed `Database`: its own properties, `reverse` (the sides other databases add), views, `defaultTemplate`, `repeats`, `icon`, `cover`, `version`, `isReadOnly` and `diagnostics`. TypeScript names these `TDatabaseSchema`, `TProperty` and `TView` in `src/modules/database/database.ts`. `check_database` reads a text as a database's file would read, for the review's words about a version of it.
- **Diagnostics** list what the reader kept or left out, by `kind`: `syntax`, `format`, `unknownKey`, `property`, `view` (with the view's name) and `template`. Every kind but `unknownKey` is a problem. A view's problems come from `filter_input::view`, the same check `query_database` applies to an agent's filters. The window shows a view's problems, and the file's `syntax` and `format` ones, as a notice in the view (`ViewProblems` in `DatabaseContent.tsx`).
- **Caching.** Parsed files are kept per workspace in the registry with the stamp they were read at. While a watcher follows the workspace, a file is read again only once the watcher or `apply` named it or a folder above it; otherwise once its stamp changed. Diagnostics of views are worked out on each read, since they depend on other databases' reverse sides.
- **Writes.** `apply` checks every write of a `database.yaml` or `kioku.yaml` (`check_config` in `pages/apply/write.rs`): neither the file as it is nor the new text may be in a newer format (`kioku_format::versions::check_write`), and the new text must read as YAML. For a `database.yaml`, `definition::check` lists the problems the new text adds to the file's, compared by view too; an agent's write that adds one is refused with `definition::refusal`, the notice's message naming the file and view. The person's isn't, see [reading what doesn't fit](workspace-format.md#property-types). The window edits the file's text itself (`schema-edit.ts`, `withViews`, `template-settings.ts`), so these checks are what keep it and agents from writing a file the reader would take differently.
- **Minimal edits.** Every window edit of `database.yaml` goes through `editYaml` (`database/yaml-edit.ts`) and changes only the lines of what it changes, so a version shows a new filter as its own few lines. The `yaml` library edits the parsed document, and `mergeValue` sets a view or option list into the nodes part by part, so values that stay keep their nodes, quotes and flow or block style. The library's text is then put back into the file's own lines: a line the edit didn't touch stays byte for byte even where the library would write it differently, and only where both touch the same lines does the library's text win. A result that doesn't read as the library's text falls back to it. A new list is written one item per line, so a later change of one item is one line; a list the file has keeps its own style.
- **Blocks.** A ` ```kioku-view ` block's own settings are read in the window by `readBlockView` in `embed.ts`, with the operator words Rust exports as `FILTER_OPERATORS`, since the block's edits are worked out from what it shows as the person types. `definition::check_block` checks a block for `kioku mcp`.
- **Format tags** are `kioku_format::versions`: `Tag::read` takes a file's `$kioku:` tag tolerantly, `check_write` refuses a newer version, and `Family::tag_line` is what a new file starts with. See [format versions](workspace-format.md#format-versions).

## Templates and repeats

Rust renders templates and makes their pages for the window and agents alike (`modules/templates`), so New, the empty row's template picker, the repeats and `create_from_template` make the same page: its variables filled in, its presets set where the page has no value, and the template's comments kept. A page from a template that isn't written yet, such as today's page that ⌘J opens before its repeat made it, comes back as text the window keeps in memory until its first edit, or until its file is made, by its repeat, `kioku mcp` or a pull. Typing then merges with that file from the text kept in memory, also when the first save is refused with `createdMeanwhile`.

The repeats run in Rust once per due page and device (`templates/repeats.rs`, recorded in `repeats.json`). The window's `RepeatsCx` asks for them when the workspace opens, at the next due moment and when the window gets focus, passing its local time. Opening runs them before it first reads the tree, so the first open of a day reads it once, with the day's pages in it, and shows today's page without waiting for the change list, which follows; `kioku mcp` runs them before an agent's tool call, so today's page is there while the app is closed.

## The index

Files stay the truth; `index.sqlite` among the local records is a cache of every page's properties, wikilinks, headings, date mentions and text, read through `kioku-markdown`, that is never committed and rebuilds itself when deleted (`modules/index`). Where the pages and databases are is remembered between queries, and a folder is listed again only once it changed. Sorting, filtering, grouping and counting run in SQL. ⌘K searches titles, headings, property values and page text with SQLite full-text search, by word prefix and without accents, a word in the title counting most, then one in a heading, a property and the text. Words of one and two letters have lists of their own, so the short last word of "weekly r" doesn't merge the lists of every word it starts. The window ranks titles itself, from a list of pages it works out once per file list, and makes rows only for the results it shows; text matches come from the index once typing pauses for 80 ms. Within a kind of match (`rankMatch`) the pages opened lately, `WorkspaceCx.$recent`, come first (`rankPages`), then the pages edited last, which `pages_by_edit` orders by their files' modification time and a database by its latest row (`index::by_edit`), and pages put away come last: `retired_pages` answers those below a folder whose name says archived or deprecated and those whose frontmatter says so (`index::retired`), read once as ⌘K opens. ⌘K's commands are one list, `APP_COMMANDS` in `shell/palette/app-commands.ts`: a command that is also an app menu item runs through `ShellCx.run` and shows the shortcut `MENU_SHORTCUTS` gives it, so ⌘K, the menu and the keys never disagree. Why they mix in, and when they come above the pages, is in [commands in search](decisions/commands-in-search.md). How the index learns of changes is under "The index and the watcher".

A refresh that finds many pages to read, such as the first open of a big workspace, reads and parses them on several threads a batch at a time, while the batch before is written on the one connection and committed on its own, so it takes about as long as its writes, `kioku mcp` can query between batches, and a failure keeps what was read. A big refresh sends `IndexProgress` as it goes, which the opening screen shows as "Reading 7,539 pages…". A page the Markdown engine fails on is indexed by its title alone, so one bad page never stops search. Debug builds optimize the dependencies and the Markdown crate (`[profile.dev.package]` in `Cargo.toml`), since parsing and SQLite's full-text index are most of a first open and the app runs from source in a debug build.

The index reads `database.yaml` itself, see "Database files". Relations are wikilinks in frontmatter; reverse sides, date matches, rollups, formulas and created and edited times are worked out per query and never written to files (`database/query.rs`, `compute.rs`). Each database a query touches loads once, rows parse their frontmatter on first use, and values are cached per row, so a rollup over 10,000 linked rows reads each once. Only computed values that a filter, sort or group reads are worked out for every row, into a temporary table SQL then filters; the rest only for the rows shown.

The window asks only for rows near what it shows: a table or list renders the rows near the visible part and fetches those plus 100 on either side, and an embedded view shows its first 10 rows, or its block's `limit`, with "Load more" adding as many again, like Notion's load limit. A board asks once for the groups and their counts without rows (`limit: 0`), then for each shown column its window of the rows, which follow in group order, so a column's rows start where the counts of the groups before it end: 50 cards, and 50 more for each "Load more". A view's dragged `order` goes to the query as titles, which come first in their group through a lookup in a bound JSON list.

## Events

Events go from Rust to the window. One is a type deriving `tauri_specta::Event`, listed in `collect_events!`. A module sends one with `environment::events::emit`, which reaches the window in the app and the bridge's `/events` stream under `kioku serve`, and goes nowhere in tests and `kioku mcp`. In the browser, `src/environment/host/bridge.ts` re-emits the stream to the same generated listeners, so the browser build and the e2e tests get every event the app does.

| Event             | Sent by                     | Means                                                                   |
| ----------------- | --------------------------- | ----------------------------------------------------------------------- |
| `FilesChanged`    | `pages::apply`, the watcher | Files and folders changed on disk; `external` when the watcher saw them |
| `VersionsChanged` | the watcher                 | `HEAD` or a branch moved: a version, a checkout, a pull or a fetch      |
| `ImportProgress`  | the Notion import           | How far an import got                                                   |
| `IndexProgress`   | `index::refresh`            | How far a refresh of 500 pages or more got, such as a first open        |
| `AppClosing`      | `app/closing.rs`            | The window should write its typing before the close version             |
| `AppMenu`         | `app/menu.rs`               | The person picked a menu item that acts in the window                   |

The native menu's items that act in the window, such as ⌘W closing the current tab and ⇧⌘W the window, arrive as `AppMenu` events. Shortcuts without a menu item, such as ⌘1 to ⌘9 and ⌘[, are read from keydown in both builds, see `ShellCx`.

### The watcher

`files::watcher` follows each workspace a window opened, started by `workspace::open` when events have an outlet, so `kioku serve` has one and `kioku mcp` and tests don't. `WorkspaceInfo.isWatched` tells the window. It runs FSEvents through `notify` over:

- the workspace's folder, leaving out hidden files and folders, `.git` with Kioku's local records among them;
- `HEAD` of the checkout's git folder, and `refs/` and `packed-refs` of the repository's common one, which move with every version, checkout, pull and fetch, also outside the app. Git's index, objects, logs and lock files are left out, and so are Kioku's own refs under `refs/kioku/`, which every save moves, so neither Kioku's own `git status` nor a save wakes it.

Changes are batched into one burst until 100 ms pass without one, at most 300 ms, so a pull or an agent's rename of many files is one event. A burst waits while an `apply` call is in progress, up to 2 seconds, so its writes are recorded first.

Each file `apply` writes is recorded by its git blob id, hashed in the process without spawning git (`files::blob_id`), with the folders around it. The watcher reports a file only when it is no longer what was last written or reported, so the window hears of its own writes once, from `apply`, and a write that changed nothing, such as an editor saving the same text, not at all. Files over 64 MB aren't hashed and always count as changed.

When FSEvents says it dropped events, the next query reads every file's stamp once, and `FilesChanged` names `""`, the whole workspace. The watcher ends when the workspace's folder is gone.

### The index and the watcher

Without a watcher, as in `kioku mcp`, which runs for hours as its own process, and when the watcher couldn't start, every query checks every page's and folder's stamp, so MCP sees the person's edits and those of other apps. While a watcher follows a workspace, `index::fresh` collects the paths it and `apply` named, and a query re-reads only those, checking no other stamps; with nothing named, it does no file work at all. The parsed `database.yaml` files are kept the same way, by their own list of named paths (`Reader::Schemas`). A folder named means everything below it. The first query after the watcher starts checks every stamp, for what changed before. Git commands of the app that change files, switching branch, a pull and an import, ask for the same check of every stamp once (`fresh::rescan`), since the window reads right after them, before the watcher's report.

### In the window

The window subscribes through the owners of what changes, rather than polling, and each change has one way in:

- **Open pages** read their file again only after a write they didn't make: `WorkspaceCx` tells its open pages (`PageCx`) the paths a write changed, from the watcher's `external` `FilesChanged` and from `afterWrite` for its own writes, leaving out the page whose write it was. So typing saves read nothing back, and an agent's write reaches the page it names, see "Outside changes" under "Editor".
- **The file tree** is read again when files come or go: on an `external` `FilesChanged`, and after a write of the app's that made or removed files. Reads are serialized, and an answer older than one applied is dropped, so the tree never goes back in time.
- **Database views** query again when a change touches a database their last answer read (`RowPage.reads`), and a schema when its `database.yaml` changed, so a save elsewhere queries nothing. Without a watcher, the polled change list stands in.
- **The change list** is read again by `VersionsCx` on every `FilesChanged` of its workspace, once more if one arrives during a read, and on `VersionsChanged` also the sync status and `$history`, which lists of versions load again on. Breaks for versions are timers set from the last edit, not checks on an interval. Only a workspace without a watcher polls the change list, which then also tells open pages of outside changes. The next version's name and a page's last edit are read only when what they are made from changed.
- Every `FilesChanged` goes on to `onFilesChanged` listeners. Components use `useFilesChanged(listener)` from the workspace module.

## Source control

What changed since the last version, versions and review are one window module, `src/modules/source-control`, over two Rust modules: `changes` for changes not in a version yet and their parts, and `history` for git, versions and agents' attribution.

### Changes

`changes` lists every file that differs from its last version (`trust::changes`), and deletions of files never in a version, which only the trust record knows of. A file is the person's, which includes agents' writes through `kioku mcp` since `pages::apply` records them as trusted, or has an outside change waiting for review. Each entry names the blob spec its change is against: `HEAD:<path>` for the person's, the deleted blob for a deletion whose entry keeps it, the person's own last text (the trusted blob) for an outside change. Agents' entries carry their sessions from `attribution.json`.

A rename or move of the person's shows as one change. Git sees renames only among staged files and Kioku never stages, so `changes/renames.rs` pairs a deleted file with an added one itself, like git's detection: the added file's text is the deleted one's last version, or at least half its lines are the same, among a few hundred files at most and only between files of the same kind. A pair whose shared lines, in any order, can't make half isn't diffed, so unrelated files, most of the pairs, cost one pass over their lines. The new side's entry names the old path in `renamedFrom` and has `HEAD:<old path>` as its base, so its parts are what the text changed; the old side names the new path in `renamedTo`. A file moved outside Kioku stays a deletion and a new file, each kept or undone on its own. A version that only renames one page says so, "Renamed Garden plan to Garden notes".

Whole files are acted on by `discard_change` (only the agents' change, taken out by a three-way merge, or `Tangled` where it overlaps the person's edits), `revert_change` (back to the last version, or a deleted file back as it was deleted), `undo_change` (an outside change back to the person's text) and `keep_changes` (outside changes become the person's while each file is still what was reviewed). All but `keep_changes` are `Revert` ops of `pages::apply`.

### Parts

`change_parts(path)` splits one file's change into pieces in order, unchanged stretches and parts (`changes/parts.rs`), and returns them with `seen`, the blob id of the file it split:

- **Splitting.** A frontmatter change is one part, `isProperties`, which the review shows as property changes. The body splits by lines on `similar`'s Myers diff (`changes/diff.rs`), which works in linear space and settles for a slightly longer edit on huge or very different texts or after half a second, so a rewrite of a 10,000-line page or a line-ending change splits in milliseconds. Neighboring removals and additions are one part, and each ` ```kioku-view ` block is a part of its own, `isView`, so the review can say what the view becomes. Joining the pieces' texts before gives the old text, their texts now the new one.
- **Ids.** A part's id is a hash of its two texts, with a count where the same change repeats. So a part has the same id on every read, and keeps it while the parts around it are discarded or kept.
- **Authors.** Each part has the kind `yours`, `agent` or `outside` and its authors, agents first. They come from following lines along the texts the file went through: the last version, the file without the agents' writes (`Attribution::before`), the file as the newest session wrote it, and the file now. A line belongs to the step that brought it in, and a removed line to the step that took it out; the first and last steps are the person's, the middle one the agents'. An agent's line goes to the first session whose last write has it. Without `before`, each part is every session's, and the person's too when the file moved on since the agents wrote. Every part of an outside change is `outside`.

`discard_parts(path, seen, ids)` discards parts by id, as the review showed them for `seen`: it puts those parts back to their text before, as a `Write` through `pages::apply` from the text it split with `Merge::Never`, then drops credits that no longer apply. An outside change is kept or discarded as a whole, so a file with one is refused with `outsideChanged`. A file that is no longer `seen`, or no longer has one of the parts, is refused with `changedSinceRead`. The window then reads the parts again and shows the file as it is.

### Versions

`versions(path, before, limit)` (`history/commands.rs`) lists up to `limit` versions newest first, of the workspace or of one page followed through its renames, from `git log --name-status` (`history/git.rs::log`). `before`, a version's id, lists the ones after it: its place is found in a list of ids only, then the page is read with `--skip`, so versions merged from another branch keep the order the first page had them in, and a version no longer in the history ends the list. Each version has its agents from its `Kioku-Agent:` trailers and counts all its files, `fileCount` and `added`, `modified` (renames included) and `deleted`, but lists only its first 100 in `files`, since an import changes thousands. `version(id, path)` reads one version with all its files, or with `path` as that page's history has it, holding the page by the path it had then.

### Who last edited

`last_edit` (`history/commands.rs`) names who last changed a page for the top bar: the agent whose write is the change not in a version yet, from the attribution, or the newest version's `Kioku-Agent:` agents or its author. `page_created` answers in the same shape who made it, for the page panel: the version that added the file, `git log --follow --diff-filter=A`, oldest first, so a clone or a pull, which resets files' times, keeps it; a page in no version yet counts from its file's creation time, unsaved. `block_edit` does the same for the block menu's foot, by `git blame` over the blocks' lines of the page as the editor holds it: lines not in a version are "You · unsaved", or the agent's when its last write has them, and saved lines are credited to their version's agents or author.

### In the window

- **`VersionsCx`** keeps the change list and makes versions at natural breaks, see "In the window" under "Events". It lives in the workspace module, and `WorkspaceCx` holds it as `workspace.versions`, since pages, databases, the shell and source-control's views read the change list. It also keeps since when some of your edits haven't been in a version, which the top bar, the Versions tab's dot and the sidebar's rows mention once it is overdue while versions are made only by hand (`isOverdue`). Keeping, undoing, discarding and reverting a change are `WorkspaceCx`'s, beside its other writes.
- **`SyncCx`**, `workspace.sync`, backs up: it syncs on open, focus, every few minutes and after each version, tries again while offline, and keeps the files changed on both devices with the person's choices for them until each has one, see [sync](versions-and-sync.md#sync).
- **Parts.** `useChangeParts(path, revision)` reads a file's parts again whenever its entry in the change list changes. `parts.ts` only renders: `partsOf` turns Rust's pieces into the parts `RenderedDiff` draws, each led by its first author, `partsText` joins a side for the Markdown and `database.yaml` views, and `partIds` gives Discard the ids of the sections it acts on. Diffs nothing acts on, a version against the one before or against now and a view's YAML, are split by `split_texts(before, after)`, the same split without a workspace or credit (`useSplitTexts`).
- **Renames.** `reviewItems` shows a rename as one item under its new path with `from`, Changes as old name → new name and the review with the old title struck through. Discard renames it back through `renameTo`, which points the links the rename changed back at it, then reverts its text.
- **The Versions sidebar.** `VersionsTab` stacks `ChangesView`, the change list as a tree, while there are changes, above `HistoryView`, each under a `SidebarSection` title; Each folds, Changes by `ShellCx.$isChangesOpen` and History by `$isHistoryOpen`, kept per device. While both show, Changes takes at most `$changesHeight`, dragged on the edge between them and kept per device, about half the height until then. The shell puts the backup badge (`BackupBadge`) on the right of History's title. `useHistory` loads the versions 50 at a time and loads them again, as many as were shown, when `$history` moves or the change list changes length, as a version empties it. `historyDays` groups them by local day and folds runs. Rows of both sections take VS Code's tree keys from `onTreeKeyDown` (`tree-keys.ts`). Versions is always the whole workspace: a page's own history is `PageHistory` in its panel, which `ShellCx.openPageHistory` opens, see "The page panel" under "Window"; a database has no panel, so its newest edit opens in the Versions tab (`openLatestEdit`).
- **Review.** A review's place is a `review:` string beside page paths in the tabs (`workspace/tabs/review-place.ts`), which makes its tab the Versions tab, see "Tabs and modes" under "Window". The review renders a page as the page does through `PageRenderContext`, which the shell fills from the page module: its header and `PagePart`, the page's own renderer, read-only. The review (`ReviewView`) and a page's outside change in place (`usePageReview`, `PageReviewBar`, `PageChanges`) render the parts through `RenderedDiff`. It groups the change's lines into the page's top-level blocks as `parse_page` reads both texts (`usePageBlocks`, `diff-rows.ts`), so a changed line inside a toggle, callout or list item shows its whole block, and the window never reads Markdown itself. A section that is only the properties or a view block reads in words. Text that isn't a page, a view's YAML included, shows as plain lines with words marked (`TextDiff`). Each changed section's bar takes the color of who made its first part (`authorTint`). Discard per part shows on a file of the person's with more than one part; an outside change is kept or discarded as a whole there and on the page's bar.

## Window

The window's code follows the [React app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md): `src/environment/` for the generated bindings and the host, `src/modules/` for the app's areas, `src/components/` for the UI library, `src/lib/` for helpers without UI and `src/hooks/` for the React hooks modules share. Within a module, a folder holds one concept, such as the database's `properties/` or the shell's `sidebar/`, and files import each other directly; only the module's `index.ts` is an entry.

### Module boundaries

A module under `src/modules/` is used from outside only through its `index.ts`, as `../database` or `@/modules/database`, never by a file inside it. Within a module, imports are direct. What another module needs goes into the index; what only one module uses moves into it. Modules don't import each other in a cycle, counting type-only imports and tests.

`kioku/module-boundaries`, a rule in `eslint.module-boundaries.js`, enforces both in `pnpm lint`, which fails on any warning. For cycles it reads every module's imports into a graph and reports an import whose module already reaches the importing one, naming the cycle. `ALLOWED_DEEP_IMPORTS` there lists, by file, imports allowed past a module's index; it stays empty. Inside the editor, `kioku/block-imports` keeps its block folders on the block core, see [blocks](blocks.md#what-a-block-may-import).

The modules depend on each other in one direction, each only on those before it:

```txt
workspace ← database ← source-control ← page ← shell
editor ← database, source-control, page
```

The editor depends on no module at runtime, only its dry run's test on `workspace`. The database uses its clipboard writer for copied cells. `design` stands alone, and only the shell loads it.

- **`workspace`** is one open folder, `WorkspaceCx`: files, icons, favorites, links, templates and repeats, the page ops it asks Rust for, and the pages open in it. It holds the folder's `VersionsCx` as `versions`, its `TabsCx` as `tabs` and one `PageCx` per open page, all classes of this module. Other modules navigate through `workspace.tabs` and the workspace's peek, and reach an open page through `openPage` or, for the tab's, `useTabPage`. `WorkspaceCx` coordinates parts that each keep one concept, and is itself the gateway for every write, with today's page waiting in memory until its first edit:
  - `FileTree` holds the files as Rust last lists them, with their orders, titles, icons and `kioku.yaml`, and drops a read older than one applied. `WorkspaceCx` shows its states as its own (`$files`, `$tree`, `entry`).
  - `PathFollower`, `workspace.paths`, follows pages through renames and moves: who a page is (`pageKey`), where a page asked for by an old path is now (`pathAfterMoves`), and the old paths lists still show.
  - `LinkResolver`, `workspace.links`, keeps what links name, see "Resolving links".
  - `OpenPages`, `workspace.openPages`, holds the open `PageCx`es: it writes their typing before a command (`flushBelow`), and has those a write changed read again (`reload`).
  - `ScreenPlaces`, `workspace.places`, says which places a data change shows in and which are on screen, for `DataHistory`.
  - `NewPageHold` holds the keys typed for a new page until its title takes them, and `WorkspaceMedia`, `workspace.media`, adds and reads the files pages link.
- **`database`** draws views, rows and property editors, and edits `database.yaml`'s text, its `templates:` section included (`template-settings.ts`). A view opens a row through `useOpenRow`: as a full page, or in the workspace's peek. Its New opens the new row the same way, passing `useOpenRow`'s answer to `createRow` as `open`, so the row's title takes the keys typed since the click wherever it shows.
  - **Layouts.** Each layout is a folder under `database/layouts/` whose descriptor, a `TLayout` in `LAYOUTS`, says what differs by layout: its component, how it fetches rows (`useViewRows`), how it groups, where New page goes, how many properties it shows and its parts of the view menu. `DatabaseContent` hands every layout the same props and the foot under its rows. Only the code that picks a layout imports `LAYOUTS`; the parts layouts build on, such as the column menus, get the shown layout from `TViews.layout`, so no import runs in a circle. Rust's `ViewType` names the same layouts, see [a view layout](extending.md#a-view-layout).
- **`page`** owns what a tab shows for a path: `PageView` for a page and `DatabasePage` for a database, each with the page's cover, icon and title (`PageHeader`). A database's views and rows below its title are database's `DatabaseBody`.
- **`source-control`** can't use `page`, which shows its review bars, so a review gets the page's renderer through `PageRenderContext`, filled by the shell.
- **`shell`** is the frame: `App`, `Workbench`, the tab strip, sidebar, top bar, ⌘K and dialogs. The sidebar's tree is `workspace.$pageTree`, sorted by each folder's `order:` (`page_orders`, `sortChildren` in `workspace/tree.ts`); dragging a row (`shell/sidebar/tree-drag.ts`) places it through `WorkspaceCx.place` or `setFavorite`, and the expanded rows are `ShellCx.$expanded`, kept per workspace on the device. It draws the peek, `workspace.$peek`, as the page's `PageView` in a panel of its own beside the tab's or over it. A database view puts its rows there, and any page opens there with ⌥-click (`isPeekClick`, `peekPage`) from the page's links, the sidebar and ⌘K. A page opening in the tab closes it.

### Commands

The window calls Rust's commands from `@/environment`, by this rule:

- **Commands that change files go through `WorkspaceCx`.** It first writes the typing not saved yet of the pages a command changes, so the two never race, and ends every write in `afterWrite`, the one refresh after a write: the tree when the write made or removed files, before the write resolves, and the change list, which views follow through `versions.$changes` rather than waiting for. Callers don't refresh anything themselves. This covers acting on changes too: `keep`, `undoOutsideChange`, `discard`, `discardParts` and `revert` sit together there. A run of repeats, whose pages Rust makes when they are due, reads both after it in `RepeatsCx`. A new page to open, from ⌘N, New or the sidebar, opens as soon as its file is written, counting as there until the tree's read lists it, with the keys typed since it was asked for held for it: one `KeyHold` from asking until its editor takes them, released by the editor rather than a timer. Keys held past an Enter are typed into its editor as if pressed then, through its text input and key handlers (`KernelEditorCx.focus`), so Markdown shortcuts and the `/` menu apply. A rename or move keeps the open page's view and editor: the tab and the peek key `PageView` by `PathFollower.pageKey`, which follows the page to its new path, the view reads and saves by its path now, and saves of typing during the rename wait for it and go to the new path (`savePage`). While a title is typed, `$titles` holds it, so the tab, sidebar, breadcrumb and rows show it before the rename lands (`useShownTitle`).
- **Data changes record their undo.** `setProperties`, a `.yaml` write, the renames, moves, duplicates and `remove` record in `WorkspaceCx.history` how to take the change back through the same ops, for ⌘Z and ⌘⇧Z outside text, with the places the change shows in. An action of several writes is one step (`joined`, `action`), and one taken back as a whole, such as Discard, records its own (`recordAction`). `DataHistory` owns the rule that ⌘Z only takes back a step with a place on screen, and `ScreenPlaces.isShown` says what is on screen: the current tab's place, the peek's page and the databases their views show. A toast's Undo takes back its action's recorded step, `DataHistory.toast` for data, and the page editor's step for a block's Move to and Turn into Page, which ties the change to another file to that step. [Undo for data](decisions/data-undo.md) says which history takes what.
- **Versions and branches go through `VersionsCx`,** which writes all typing before a version, **and sync through `SyncCx`**.
- **Reads and commands that change no workspace file are called where they are needed**, such as a file's text at a version (`read_blob`), the list of versions, a page parsed into blocks (`parse_page`), `with_*` answers that change a text without writing it, Reveal in Finder and connecting an agent.

`src/components/` is the UI library on Base UI, its class strings and variants drawn from the color roles and scales in `src/styles.css`, in `display/`, `input/`, `layout/`, `overlay/` and `provider/`, with the shared date picker in `date-picker/`. `overlay/` holds every floating surface, popovers, menus, pickers, tooltips and dialogs, with the classes they share (`OVERLAY_ROW` and the rest) and how they give focus back. Kioku's own icons, where Lucide has none, such as where a row opens and the page panel, are drawn on Lucide's grid with `createLucideIcon` in `display/icons/`, and rows of a list keep 1px between them through the `list-row` style in `src/styles.css`, which menus' rows (`OVERLAY_ROW`) take. Icons come from `components/display/icons/`, Lucide's under their `…Icon` names and Kioku's own product marks and glyphs beside them, typed `TIconProps`; `pnpm lint` keeps `lucide-react` out of the rest, see [one icon module](decisions/icons.md). They take their size from where they sit, `--icon-inline`, `-row`, `-crumb`, `-link`, `-title` and `-header`, shared by Lucide icons, emoji and image icons through `PageIcon` and the `icon-glyph` box, which scales an emoji or image to look as big as a Lucide icon of that size. In a development build, "Design system" in ⌘K (`src/modules/design`) shows every shared component in its states, for comparing with the desktop reference's component gallery.

Errors the person should see are told with `tellError` and `tryOrTell` from `@/components`, beside the toasts they show. An action that can be taken back shows its Undo through `toastWithUndo`, always running the step the action recorded, see "Data changes record their undo", text goes to the clipboard through `copyText`, and popovers, menus and dialogs give focus back to what had it when they close, with a ring only where it had one, so every surface behaves the same. YAML is read and written with `yaml` only: `parse` with the core schema where only the values matter, and `parseDocument` where a file is edited keeping its comments and formatting, such as `database.yaml`. The window never reads `database.yaml` itself: it gets each database from Rust, see "Database files". A page's frontmatter is only read in the window; Rust writes it, see "Frontmatter". So are the favorites in `kioku.yaml` (`readFavorites`, `set_favorite`).

### Tabs and modes

Every tab has a mode, Home, Versions or Settings, read from its place by `modeOf` (`workspace/tabs/tab-mode.ts`): a page, database, folder or empty tab is Home, a `review:` place or `kioku:versions` Versions, and `kioku:settings/<section>` Settings. `TabsCx.$mode` is the current tab's, and the sidebar shows it, so the sidebar never keeps a state of its own. `TabsCx` keeps one tab per mode besides Home: `openMode`, `openReview` and `openSettings` select it or open it after the current tab, `openMode` closes the mode left and `goHome` closes it for the Home tab current last, and `clearReview` leaves it on its empty state once its change is gone. It remembers each mode's last place for opening it again, and saves only Home tabs, so a restart opens on the pages. `ShellCx.showMode` is what the modes in the sidebar's bottom bar, ⇧⌘G and ⌘, call. Settings' tab is `SettingsView` and its sidebar `SettingsNav`; ⌘K lands on a setting through `ShellCx.$settingsFocus` and the entries in `settings-entries.ts`, and ranks the mode's own kind first (`CommandPalette`). See [every tab has a mode](decisions/tabs-and-modes.md).

Just above the sidebar's bottom bar, `BackgroundWork` shows background work while it runs: `NotionApiImportCx`'s import, whose phase and count `notion_api_status` also answers for a window that opened while it runs, `SyncCx`'s sync once it runs a moment or uploads, the index's `IndexProgress`, and `AgentActivityCx`, which reads agents' bursts of writes from the change list's `AgentEdit`s.

### The page panel

The right side of a page tab holds the page panel, the side peek, or both where the window has room.

- **The frame is the shell's.** `ShellCx.$pagePanel` holds whether it is open, its view (`info` or `contents`) and its width, kept per device as `kioku:page-panel`; `togglePagePanel` (⇧⌘I, `toggle_page_panel` in `app/menu.rs`), `showPagePanel` and `hidePagePanel` change it. `Workbench` draws `PagePanelFrame` inside the page's card beside the page column while the tab shows a page and the panel is open. It measures its main area: where it holds the page at 420px, the panel and the side peek at 360px (`hasRoomBesidePeek`), the side peek leaves the panel's width to the page's card; where it doesn't, the peek keeps its width (`ShellCx.$hasRoomBesidePeek`). Below 420px for the page beside it, the frame opens over the page's right edge as a popover instead, so no panel ever closes the peek. The peek has its own panel for the peeked page, `ShellCx.$peekPanel`, open and on which view while the app runs, at the page panel's width: `RowPeek` draws a `PagePanelFrame` beside the peeked page and widens by the panel's width where there is room. `togglePagePanel` acts on the peek's while the peek has the keys or is a center peek, on the tab's otherwise.
- **The body is the page's.** The frame hands its body element to the tab's `PageView` as `panel`, and the page renders `PagePanel` into it through a portal. So the panel works with what the page already holds: its frontmatter and `changeProperties`, the writer every property change goes through, and its editor's handle. The peek's `PageView` gets the peek's panel the same way.
- **Info.** A page outside a database shows its frontmatter in `PlainPropertyList` (database module): each key typed by the workspace's type for its name, `properties:` in `kioku.yaml` as `WorkspaceCx.$settings` holds it (`readPlainTypes`), else by its YAML value (`plainProperty`), and edited with the row page's `PropertyField`. Its changes go through the page's `changeProperties` as `PropertyChanges`, whose `empty` keeps a property with no value and `rename` renames one in its place; types and options go to `kioku.yaml` through `WorkspaceCx.setPropertyType`, the `SetPropertyType` op. A row's properties stay under its title in `PropertyList`, whose names open the database's property menu without the view's part (`PropertyName`). Edited and Created come from `last_edit` and `page_created`, words from the editor, Linked from from `backlinks`, read again a moment after files other than the page change, and History is source-control's `PageHistory`, the page's `versions` 10 at first and then all, read again as `useHistory` does. A row other than the newest shows its version in place of the page: `PageView` keeps the version's id while its panel shows and renders source-control's `PageVersionInPlace` over the page, which stays mounted underneath with its editor and scroll, through `PageRenderContext` and the page module's `PAGE_RENDER`. Its bar is a `FloatingBar`, which the page's card and the peek host with `FloatingBarHost`. The newest row, Escape and the bar's × show the page again. The Versions tab shares the version's texts, marks and Restore through `usePageVersion`.
- **Contents.** The editor's handle gives the headings and words as typed (`outline`, `words`, from `model/outline.ts`) and calls `onDocChange` after each change; the panel reads them again 150 ms after typing pauses (`useEditorValue`), so a long page's keys never wait. `reveal(pos)` opens the toggles a heading is in and scrolls its block 24px under the top of the page's scrolling panel (`data-page-scroll`) without touching the selection. The heading the reader is in follows that panel's scroll, once a frame.
- **"Edited …" and Version history** call `ShellCx.openPageHistory(path)`, which opens the panel on Info and bumps `$historyFocus`, so History comes into view with its newest row selected. The count is forgotten when the panel closes, the tab changes or the peek opens, so a later opening doesn't jump to History.

## Editor

Pages are edited by the editor kernel, `src/modules/editor`, Kioku's own layer straight on ProseMirror. It holds to the [editor behavior checklist](behavior.md), and the [dry run](testing.md#the-dry-run) checks its save path over real pages.

```txt
src/modules/editor/
├── KernelEditor.tsx     the page's editor with its chrome
├── KernelEditorCx.ts    one page's view: saving through the engine, outside changes, paste
├── markdown/            the crate's JSON shapes (`ast.ts`) and the two calls (`host.ts`)
├── markdown-text/       a page's file as text in CodeMirror, for Markdown mode
├── spec/                the block core: block specs (`types.ts`), the registry that looks them up, and `index.ts`, all a block imports
├── blocks/              the built-in blocks, one folder each with their React parts, see blocks.md
├── inline/              what the / menu inserts into text, and the views of page links, dates and equations
├── model/               the schema, reading the crate's tree, writing the edit tree, applying a save's answer and outside changes
├── ops/                 block operations, the keys, and web links typed and pasted (`links.ts`)
├── state/               view and device state outside the file: open toggles, code blocks' wrap
├── view/                the block view, `BlockPortals` for React parts, inline views, placeholders, link rows and numbering, tables' handles and source preview, and code's colors
├── chrome/              the block chrome in `block/`, the / menu, selection toolbar, link card and page search, and the menus' catalog
├── clipboard/           what a copy writes and how a paste reads other apps' HTML
└── testing/             the crate's answers for unit tests
```

### The document

One `block` node for every kind of block, holding its first line (`line`, rich text), its code (`code_text`), an atom or a `table`, then optionally a `group` of nested blocks. The kind is an attribute, so moving, nesting, selecting and dragging are one code path for list items, toggles, callouts and quotes alike. Which kinds may hold blocks comes from their specs, limited to the forms Markdown can nest under; Tab and drops refuse elsewhere. Lists exist only in the file: consecutive items are sibling blocks.

A table is a `table` node of `table_row`s of `table_cell`s, the header row first, with each column's alignment on the table. A cell is a line of rich text, and rows and cells keep their spans like lines.

A block the kernel has no spec for, such as raw HTML, is a `source` block: it shows its bytes, moves like any block and is written back as it was. Page links, date mentions and inline equations are inline nodes of their own, and Notion's colors and highlights are marks, each written as read while its fields are the same. Inline nodes the kernel doesn't edit, such as embeds and inline HTML, are atoms kept as written.

Blocks with React parts, such as a code block's toolbar or rendered math, render them through `BlockPortals`; see [parts](blocks.md#parts). A part renders once its block comes within a screen of the visible part of the page, see [performance](testing.md#performance).

### Reading and saving

The kernel never parses or writes Markdown itself; `kioku-markdown` does both, through `parse_page` and `serialize_page` (`src-tauri/src/modules/markdown`). The page view saves the file through `save_page`, so every write keeps the merge and trust rules of "Writing files".

- **Reading** (`model/read.ts`) builds the document from the crate's tree. Every block and line keeps its span and the revision of the text it refers to; every top-level inline piece of a line carries an `origin` mark: where it stood, relative to the line, and the form it was read as.
- **Saving** (`model/write.ts`) builds the crate's edit tree once typing pauses for 300 ms. A block that is still the node read or saved last is `{span}`, at any depth, so its bytes are copied: ProseMirror keeps an untouched node the same object through every edit around it, and a moved block keeps its node. A changed block is written out naming its origin, with its untouched children and inline pieces kept. A changed table sends its untouched rows as `{span}` and a changed row as its cells, each naming the cell it was read as, so an edited cell rewrites only its row and keeps the row's spacing. A block turned into another Markdown form keeps nothing of its origin's form, whose bytes the new form can't hold, and names it only so the blank lines around it stay. `serialize_page` runs the crate's write guard before it answers, so a serializer bug can't change a block the person didn't touch. A panic in the crate answers `parse_page` or `serialize_page` with `invalid`, so the save fails rather than waiting for an answer.
- **The answer** (`model/place.ts`) gives every block's new span in the edit tree's shape, and a written table row's cells. The kernel takes them into the document in one step outside the undo history, without parsing the new text, mapped past typing done meanwhile. A line or cell keeps its pieces' origins while its bytes are the same, and moves to a fresh key otherwise, which makes them count as new. The step is an `AttrsStep` (`model/attrs-step.ts`), which sets the attributes of every node it names at once without moving a position; outside changes move spans with one too. Lines, rows and cells have views of their own (`view/line-view.ts`), so a save changing their bookkeeping redraws nothing.
- **Bytes** (`model/bytes.ts`): the crate's spans count UTF-8 bytes and JavaScript strings UTF-16 units, so every slice of the page's text by a span goes through `sliceBytes` and `spanText`.
- **Revisions** (`model/page-source.ts`): spans count only for the text they were read from or saved as. A node that undo brings back from before a save carries an older revision, so it is written out rather than copied from where it used to be.
- **A refused save** means the document's spans no longer fit the text, whichever bug broke them, and every later save would be refused for them too. The crate refuses a tree naming one origin at two depths, and an answer whose places its output doesn't read as, at the save that would make them. The kernel then recovers once, inside the same save: it reads the page again (`PageCx.bodyOnDisk`, which writes the page's last typing first) and takes it in as an outside change whose blocks are matched by what they show (`oursByContent`) rather than by their spans. Blocks the person didn't change take the new reading's spans and origins in steps that move nothing (`model/rebind.ts`), the person's edits keep no ties and are written out new, and the save runs again. Where the page on disk changed the same blocks, the person's text stays and the page's write merges it as any typing's, see "Saving from the window". A save refused again is told, and the edits stay in the document for the next change to save.
- **Flush on close**: the page's flush (`PageCx.flush`) waits for the kernel's save (`settle`) before it writes.

### Outside changes

An agent's write through `kioku mcp`, another editor or git reaches the open page as a `FilesChanged` from the watcher naming it. The page (`PageCx` in the workspace module) then writes what the editor reported, so `save_page` merges the person's typing with the change on disk, reads the file and hands its body to `KernelEditorCx.receive`. Its other reasons to read again, such as a write of the app's elsewhere that changed it, an undo or a refused write, take the same path, one read at a time. The editor stays mounted; `initial` is read only when it mounts.

`receive` parses the text and works out, per top-level block, what changed between three lists (`model/external.ts`): the blocks of the text the editor last read or saved (`PageSource.blocks`), the blocks of the new text, and the editor's blocks, each with the block it was read or saved as and whether the person changed it since.

- A block the new text keeps stays the same node, with its spans moved, also when the person typed in it since the last save.
- A block the new text changed, removed or added is replaced, in one step outside the undo history, unless the person changed, removed or added blocks in the same place. A run of as many changed blocks as new ones counts block by block, so typing in one leaves its neighbors to change.
- Where both changed the same blocks, the person's text stays and `receive` answers `conflict`. The page view then writes the next save from the text it had before, so `save_page` merges with the change and the typing takes those lines, answering `replaced`, which the page tells in a warning, as for any typing that replaces an agent's edit.

Until the text is in, the editor starts no save, and it waits while an IME composes, for up to a minute. If it reported a save between the page view's read and its own turn, it answers `stale` without applying, since the file read may lack that typing; the page view writes it and reads again. The text the page view's saves are merged from moves on only once the editor took the new text, so a save of the older text merges with the change rather than writing over it.

Undo: the history plugin maps the person's own steps through the outside step, so ⌘Z undoes only the person's typing, never an agent's. An agent's change is taken back through review's Discard.

### Markdown mode

A page tab can show its file as text instead of its editor: the whole file, frontmatter included, in CodeMirror 6 (`markdown-text/`, see [CodeMirror for Markdown mode](decisions/codemirror-for-markdown-mode.md)). The mode is one setting for every page tab on the device, `$isMarkdownMode` in `page/markdown-mode.ts`, kept as `kioku:page-mode`; ⇧⌘\ (`toggle_markdown_mode` in `app/menu.rs`) and the page's menu flip it. Only a tab's page follows it (`canEditAsMarkdown`), not the side peek's.

- **Entering and leaving** go through the page's reads (`PageCx`), one at a time with the reads for outside changes. Entering writes the editor's typing, reads the file and shows that text as it is. Leaving writes the text's typing, reads the file and hands its body to `KernelEditorCx.receive`, so blocks whose bytes didn't change keep their nodes. The page editor stays mounted, hidden, and falls behind the file while the mode shows, so the page's flush skips it.
- **Bytes**: CodeMirror ends lines only at `\n`, so a `\r` stays in the text, and nothing is parsed or written on the way in or out. A page whose bytes the editor would write otherwise, such as one with extra blank lines, leaves the mode as it came in.
- **Saving**: each change goes to the page view's pending write, written 300 ms after typing stops through `save_page` with the text it was typed from, as the editor's are. The page then parses the text it writes, so the panel's properties follow the frontmatter as typed.
- **Outside changes**: a read while the mode shows hands the file to the text instead (`TMarkdownTextHandle.receive`), as a line diff outside CodeMirror's undo history (`markdown-text/text-changes.ts`), so the selection stays unless its own lines changed. A write answered `merged` or `replaced` reads the file again at once. A property changed in the panel writes the text's typing first, then changes the file's lines through `set_properties` and reads it again. An outside change waiting for review keeps the text read-only.
- **Look**: Lezer's Markdown and YAML tags take the colors the code blocks' Shiki themes give the same TextMate scopes (`markdown-text/highlight.ts`), as `light-dark()` pairs, and the frontmatter's lines sit on `--section`. CodeMirror loads with the first use, the text showing plain until it does.

### Tables

Tables are edited cell by cell (`ops/table.ts`), as Notion's simple tables: a click puts the caret in a cell, Tab and Shift+Tab go to the next and previous cell and add a row after the last, Up and Down move between rows from a cell's first or last line, and Enter goes to the cell below, adding a row at the end. A cell holds one line: Shift+Enter does nothing, pasted lines are joined by spaces, Backspace and Delete never join two cells, and a row that a cut across cells leaves short gets its empty cells back. The table's view (`view/table-view.ts`) draws a grip above the hovered column and left of the hovered row, each with its menu (insert, delete, a column's alignment), and `+` bars below and right of the table, a React part, `view/TableHandles.tsx`. A column's alignment shows through a style rule for its table, since styles on the cells would read back as an edit.

A table whose rows hold more than their cells, such as cells beyond the header's, which writing its cells back would drop, is read as its source instead: it shows rendered with a note saying so and is edited as Markdown.

### Review

The review's Page mode and a page's in-place review render each part through the page's editor, read-only (`PagePart` in `page/PageView.tsx`). A changed part's editor gets the part's text before the change and marks what changed with the review's `pageMarkDecorations`: new words highlighted, removed ones struck through, "Changed" for formatting, removed blocks behind a marker (`view/changes.ts`). Both documents are compared as they show, without their spans and origins. The parts and Keep and Discard per part are the review's own, see "Source control".

An outside change applied to an open page tints the blocks it brought in the review's color for a moment (`view/arrivals.ts`), unless it brought more than twelve, such as a page rewritten whole or a pull.

### Images

A file pasted or dropped into the page, from Finder too, or uploaded from an empty media block's popover, is saved beside it through `add_file_bytes`, the file's bytes as the request's raw body, in the page's folder, after `file_size_for_backup` says how its size stands with the backup; a pasted or dropped one goes in below the caret's or the drop's block, in place of an empty line, as the first block whose spec accepts it: an image, a video, audio, a PDF, or a file row for anything else, see [blocks](blocks.md#the-fields). The window turns Tauri's drag-and-drop handler off so Finder's drops reach the page. The handles on the image's side edges set its width, written as `{width=…}` in pixels after the image, the toolbar's Align writes `align`, and the caption under it is the link's title, see [workspace format](workspace-format.md#blocks-beyond-commonmark).

### Clipboard

A paste is read in `KernelEditorCx.paste`, first match first: files become blocks; in code, plain text; a page's Copy link a link to the page; a web address alone links the selected text or goes in as a link; in a table cell, plain text on one line; text copied in this window, with everything it had; Markdown from Kioku's copied blocks or Notion; a web page's HTML; plain text with more than one line, or a block's syntax, as Markdown; anything else as it reads. Markdown is read by the engine as a file would be, without spans, so pasted blocks are new to the page; a single paragraph goes into the line at the caret.

- **Other apps' HTML** (`clipboard/from-html.ts`) becomes Markdown in Kioku's grammar: headings to level 3, lists with their nesting and to-dos, quotes, code with its language from `language-…` or GitHub's `highlight-source-…`, simple tables, rules, web images, and bold, italic, strikethrough, code, highlights and links in text, also from Google Docs' and Word's styles. The HTML is parsed with `DOMParser`, which runs no script and loads nothing, and only its structure and text are read: styles, attributes, scripts, forms, embeds and links other than `http`, `https` and `mailto` never reach the page. Text that would read as syntax is escaped.
- **Copies** (`clipboard/clipboard.ts`) write plain text and HTML (`clipboard/to-html.ts`), as Notion's do. Selected blocks write their Markdown as the file has it, which a paste in Kioku reads instead of the HTML; ⌘C on them writes through the async clipboard with the Markdown as a promise, since the engine may still be writing it. Selected text is kept as copied, so the next paste of it in this window keeps page links, dates and colors; its spans count no longer, as for any pasted block.
- **Web links** (`ops/links.ts`): an address before a typed space or Enter, or in pasted text, takes a link mark marked `autolink`, which the crate writes as the bare address where it reads back as one. A click opens a link through `TBlockHost.openUrl`, the `open_url` command in the app, which takes only web, email and phone links.

### View state

Which toggles are open is a plugin's set of block positions, mapped through every transaction (`state/view-state.ts`). A new toggle opens, and the others show as they were last left on this device. A toggle an outside change replaced, such as one an agent wrote a line into, is found again by its key: per level, its kind, its first line's text and how many blocks before it in the same place have the same. The open ones are kept by those keys per page, by workspace and path, in memory and in the device record `open-toggles` (the last 300 pages) a moment after they change and when the editor closes, so blocks added above them meanwhile don't open another. A part of a page in review keeps none. Nothing is written to the file.

### Chrome

`chrome/` holds the block chrome in `chrome/block/`, `SlashMenuCx` (the `/` menu) and `SelectionToolbarCx`, each a plugin on the editor with state its popup reads, `SlashMenu` and `SelectionToolbar`. `LinkSearch` is the page search `[[` and `@` open; its popup is the page module's `LinkSearchPopup`, which lists pages and dates through `TLinkSearch`. The toolbar's link field is the page module's `LinkPicker` through `TBlockChromeHost`, opened by its Link button, by ⌘K with text selected (the shell sends `LINK_KEY_EVENT` to the focused editor before it opens search) and by the Edit of `LinkCard`, the card `LinkCardCx` shows under a web link the pointer rests on. `PasteMenuCx` is Notion's "Paste as" menu under a web address pasted alone on an empty line: Mention, URL, then a row for each spec with `fromUrl`, the bookmark's and the embed's. `/page` makes a page through `TBlockChromeHost.createSubPage`, see [a subpage is a link line](decisions/subpage-is-a-link-line.md). The menus list the specs through `MenuCatalog` (`chrome/catalog.ts`), one `TMenuEntry` per `/` menu id, such as `h2`, and run a picked entry through the spec it came from. The popups place themselves through `chrome/placement.ts`, inside the content area, so they never cover the blocks they act on, the page's title, the sidebar or the top bar.

`BlockChromeCx` puts the block chrome together as one plugin and wires the gutter's buttons to its parts, each with one job. `BlockSelection` is the blue selection of runs of blocks, the plugin's state, and `BlockHistory` adds to each step of the editor's history the blocks to select again on undo and redo and, for Move to and Turn into Page, the change on the other page that the step takes back and does again. `BlockGutterCx` places the hover gutter, `BlockDragCx` owns dragging blocks by the handle and files from Finder, `PagePressCx` the presses around the text and the selection rectangle, `BlockMenuCx` whether the block menu shows, `BlockActions` what the menu, the keys and the toolbar do to blocks, and `BlockKeys` the keys. Where the gutter sits, where a drop lands and what a rectangle selects are rules over the blocks' boxes, `TBlockLayout`, in `block-layout.ts` and `block-drop.ts`: `ViewLayout` measures them in the window, and unit tests lay a page out by hand. `BlockGutter` and `BlockMenu` draw the parts' state.

### Performance and tests

The editor's performance budgets, its unit tests against the crate's recorded answers and the dry run over real pages are in [testing](testing.md).
