# The index and events

How Kioku keeps its index of pages current, how search works, and how Rust tells the window what changed: events, the watcher and who listens. Part of [architecture](../architecture.md).

## The index

Files stay the truth; `index.sqlite` among the [local records](../versions-and-sync.md#local-records) is a cache of every page's properties, as written and in words, page links, headings, date mentions, block anchors, embeds, the databases its view blocks name, and its text, read through `kioku-markdown`. It is never committed and rebuilds itself when deleted (`modules/index`). Where the pages and databases are is remembered between queries, and a folder is listed again only once it changed. Database queries run over it, see [queries](databases.md#queries).

- **Connections.** The index has one write connection and a few read connections, which SQLite's WAL mode lets read while it writes. Writes and refreshes take turns on the write connection (`index::with_index`). A read (`index::read`), such as a view's query, search, titles and icons, first brings the pages it needs up to date on the write connection, which commits, and then reads on a read connection, which sees every write committed before its read began and none that commits meanwhile, so it never sees half a write. A read never holds the write connection while it reads, so a write, such as a new row's, never waits behind a long query, and reads run side by side. Read connections are opened as reads need them, and a few are kept for the next ones.
- **Refreshing.** A refresh that finds many pages to read, such as the first open of a big workspace, parses them on several threads a batch at a time while the batch before is written and committed, so it takes about as long as its writes, `kioku mcp` can query between batches, and a failure keeps what was read. A big refresh sends `IndexProgress`, which the opening screen shows. A page the Markdown engine fails on is indexed by its title alone, so one bad page never stops search. Debug builds optimize the dependencies and the Markdown crate, since parsing and SQLite's full-text index are most of a first open.
- **When pages were made.** A view without a sort lists rows in the order they were made, by the index's `created` times (`index/created.rs`). Kioku saves by writing a new file and renaming it, so a file's birth time is its last save, and `git log` per query is too slow: the index looks each page up once, when it first sees the file, in one `git log` for every page a refresh read, the version that first added it, else its file's birth time then. `pages::apply`'s renames and moves give the new path the old one's time before the files move, so the index never sees a moved page as new. The query's one rule for rows nothing else orders is `unsorted_order` in `database/query.rs`.
- **Search.** ⌘K searches titles, headings, property values and page text with SQLite's full-text search, by word prefix and without accents, a word in the title counting most, then a heading, a property and the text. A date mention is searchable by its date's numbers. Words of one and two letters have lists of their own, so a short last word doesn't merge the lists of every word it starts. The window ranks titles itself, from a list of pages it works out once per file list, and asks the index for text matches once typing pauses.
- **Ranking.** Within a kind of match (`rankMatch`, how every search field in the window matches), pages opened lately come first, then the pages edited last, and pages put away last: those below a folder whose name says archived or deprecated, and those whose frontmatter says so. ⌘K's actions are two lists, the window's and the workspace's, `WINDOW_COMMANDS` and `WORKSPACE_COMMANDS`, where an action that is a menu item shares its shortcut, see [commands in search](../decisions/commands-in-search.md).

## Events

Events go from Rust to the window. One is a type deriving `tauri_specta::Event`, listed in the command table. A module sends one with `environment::events::emit`, which reaches the window in the app and the bridge's `/events` stream under `kioku serve`, and goes nowhere in tests and `kioku mcp`.

| Event             | Sent by                     | Means                                                                   |
| ----------------- | --------------------------- | ----------------------------------------------------------------------- |
| `FilesChanged`    | `pages::apply`, the watcher | Files and folders changed on disk; `external` when the watcher saw them |
| `VersionsChanged` | the watcher                 | `HEAD` or a branch moved: a version, a checkout, a pull or a fetch      |
| `ImportProgress`  | the Notion import           | How far an import got                                                   |
| `IndexProgress`   | the index's refresh         | How far a big refresh got, such as a first open                         |
| `BackupProgress`  | sync                        | How far the first backup's upload got                                   |
| `AppClosing`      | closing or quitting the app | The window should write its typing before the closing version           |
| `AppMenu`         | the app menu                | The person picked a menu item that acts in the window                   |

The native menu's items that act in the window, such as ⌘W closing the current tab, arrive as `AppMenu` events. Shortcuts without a menu item, such as ⌘1 to ⌘9, are read from keydown in both builds. In a debug build, `KIOKU_TRACE_EVENTS=1` prints every event to stderr.

### The watcher

`files::watcher` follows each workspace a window opened, started when events have an outlet, so `kioku serve` has one and `kioku mcp` and tests don't. It runs FSEvents over the workspace's folder, leaving out hidden files and folders, and over the git refs that move with every version, checkout, pull and fetch, leaving out git's index, objects and lock files and Kioku's own refs, which every save moves.

- Changes are batched into one burst until 100 ms pass without one, at most 300 ms, so a pull or an agent's rename of many files is one event. A burst waits while an `apply` call runs, up to 2 seconds, so its writes are recorded first.
- Each file `apply` writes is recorded by its git blob id, hashed in the process. The watcher reports a file only when it is no longer what was last written or reported, so the window hears of its own writes once, from `apply`, and a write that changed nothing not at all. Files over 64 MB aren't hashed and always count as changed.
- FSEvents can fall seconds behind on a busy Mac without saying so. While someone may be looking, with the window active, for a minute after an outside change or an agent's write through `kioku mcp`, the watcher writes a probe every 2 seconds in a temp folder of its own on the same stream, and while a probe is overdue, it walks the workspace and the git refs for entries whose change time moved since FSEvents last caught up, which it reports as it reports events. So an outside change shows within a few seconds however late FSEvents is, see [the watcher checks that FSEvents keeps up](../decisions/the-watcher-checks-it-keeps-up.md).
- When FSEvents says it dropped events, the next query reads every file's stamp once, and `FilesChanged` names the whole workspace. The watcher ends when the workspace's folder is gone, and when the app's window opens another workspace, since it shows one at a time; the dev bridge, which serves many windows, keeps each followed.

### The index and the watcher

Without a watcher, as in `kioku mcp`, which runs for hours as its own process, every query checks every page's and folder's stamp, so MCP sees the person's edits and other apps'. While a watcher follows a workspace, `files::fresh` keeps the paths it and `apply` named, and a query re-reads only those; with nothing named, it does no file work. Parsed `database.yaml` files are kept the same way. The first query after the watcher starts checks every stamp, and git commands of the app that change files, switching branch, a pull and an import, ask for that check once, since the window reads right after them.

### In the window

The window subscribes through the owners of what changes, rather than polling, and each change has one way in:

- **Open pages** read their file again only after a write they didn't make: `WorkspaceCx` tells its open pages the paths a write changed, from the watcher's `external` `FilesChanged` and from its own writes, leaving out the page whose write it was. So typing saves read nothing back, and an agent's write reaches the page it names, see [outside changes](editor.md#outside-changes).
- **The file tree** is read again when files come or go outside the app, from the watcher's `external` `FilesChanged`. Reads are serialized, and an answer older than one applied is dropped, so the tree never goes back in time. The app's own writes that make, move or delete pages answer how the list changed, with the titles and icons of what they list, which the tree takes at once without reading the list again; a write that changes only what is in files reads only titles, icons and `kioku.yaml` again, see [the open workspace](window.md#the-open-workspace). The watcher hears the app's own writes too, but reports them once, not as `external`, so they read nothing more.
- **Database views** query again only when a change touches what they read, see [databases](databases.md#views-in-the-window).
- **The change list** is read again by `VersionsCx` on every `FilesChanged`, and on `VersionsChanged` also the sync status and the history. Breaks for versions are timers set from the last edit, not checks on an interval. Only a workspace without a watcher polls the change list, which then also tells open pages of outside changes.
- Components listen to every `FilesChanged` through `useFilesChanged` from the workspace module.
