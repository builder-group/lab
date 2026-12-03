# The window

How the React window is organized: its modules and their boundaries, the open workspace and its parts, how it calls Rust and takes changes back, what it keeps on the device, and the frame around pages. The editor has [its own page](editor.md). Part of [architecture](../architecture.md).

## Structure

The window follows the [React app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md):

- `src/environment/`: the app's identity in `configs/`, the generated bindings to Rust and the host they run through, and the device's storage
- `src/modules/`: the app's areas, each a folder of concepts, such as the database's `properties/` or the shell's `sidebar/`
- `src/components/`: the UI library
- `src/lib/` and `src/hooks/`: helpers without UI and React hooks modules share

A module is used from outside only through its `index.ts`; inside it, files import each other directly. What another module needs goes into the index, and what only one module uses moves into it. Modules don't import each other in a cycle, counting type-only imports and tests, and what they build on, `components`, `lib`, `hooks` and `environment`, imports no module; only the entry, `main.tsx`, does. `kioku/module-boundaries` in `eslint.module-boundaries.js` enforces all three in `pnpm lint`, naming the cycle it finds. Inside the editor, `kioku/block-imports` keeps the block folders on the block core, see [blocks](../blocks.md#what-a-block-may-import).

The modules depend on each other in one direction:

```txt
workspace ← database ← source-control ← page ← shell
editor ← database, source-control, page
```

- **`workspace`** is one open folder: its files, pages, tabs, versions and backup.
- **`editor`** is the page editor, depending on no module at runtime.
- **`database`** draws views, rows and property editors, see [databases](databases.md#views-in-the-window).
- **`source-control`** is Changes, History and review, see [source control](source-control.md). It can't use `page`, which shows its review bars, so a review gets the page's renderer through `PageRenderContext`, which the shell fills.
- **`page`** owns what a tab shows for a path: a page or a database's page, each with its cover, icon and title.
- **`shell`** is the frame: the app, tabs, sidebar, top bar, ⌘K, settings, dialogs and the peek.
- **`design`**, in a development build, shows every shared component in its states under "Design system" in ⌘K. Only the shell loads it.

## The open workspace

`WorkspaceCx` is one open folder. It coordinates parts that each keep one concept, and every write goes through it:

- `FileTree`, `workspace.tree`, holds the files as Rust last listed them, with their orders, titles, icons and `kioku.yaml`, and drops a read older than one applied. It is the window's one source of titles: Rust's for every page and database, the last one read for a path gone since, and a plain folder's name.
- `PathFollower`, `workspace.paths`, follows pages through renames and moves: who a page is, where a page asked for by an old path is now, and the old paths lists still show.
- `LinkResolver`, `workspace.links`, keeps what links name, see [resolving links](writing-files.md#resolving-links).
- `OpenPages` holds the open pages, one `PageCx` each, which own a page's text, its typing on the way to disk and its reads: it writes their typing before a command, and has those a write changed read again.
- `ScreenPlaces` says which places a data change shows in and which are on screen, for undo.
- `NewPageHold` holds the keys typed for a new page until its title takes them, and `WorkspaceMedia` adds and reads the files pages link, by how a page links them: Rust finds the file, picks the folder a new one goes in and writes the link (`kioku_format::media`), and the `kioku-file:` protocol serves a page's link as its file.
- Beside them it holds the workspace's `TabsCx` with the peek, `VersionsCx`, `SyncCx` and `RepeatsCx`.
- The writes are grouped by what they write: `settings` (kioku.yaml's name, Favorites and property types, and the author name), `maker` (new pages and imports), `content` (what is inside a file: typing, properties, relations and links), `databases` (database.yaml and renames of a property or an option), `pages` (renames, moves, duplicates, deletes and restores, with the one relocation that tabs and open pages follow) and `changes` (reverts, discards and their undo). Callers name the group, such as `workspace.pages.rename`.
- Every group writes through one `WriteGateway`, which keeps each write in the order below, records its ⌘Z step as it is asked for, so a refused write leaves nothing to take back, and holds the pages that wait in memory until their first write. A group exists only where it holds rules of its own, never to forward.

### Calling Rust

The window calls Rust's commands from `@/environment`, by one rule each:

- **Commands that change files go through `WorkspaceCx`'s write groups and its `WriteGateway`.** It first writes the typing not saved yet of the pages a command changes, and gives a page waiting in memory its file, so the two never race, and ends every write in one refresh: the tree when the write made or removed files, before the write resolves, and the change list, which views follow rather than wait for. Callers refresh nothing themselves.
- **Versions and branches go through `VersionsCx`,** which writes all typing before a version, **and sync through `SyncCx`.**
- **Reads and commands that change no workspace file** are called from `@/environment` where they are needed, with `workspace.root`, never through a forward on `WorkspaceCx`: a database read or queried, a search, a file's text at a version, a page split or parsed into blocks, or answers that change a text without writing it, such as a view block's settings. `WorkspaceCx.read` is the one read of its own, since a page that waits in memory reads as its draft.

A new page opens as soon as its file is written, with the keys typed since it was asked for held for its title, then typed into its editor as if pressed then. A rename or move keeps the open page's view and editor, since tabs and the peek key a page by `PathFollower`'s identity, and while a title is typed, the tab, sidebar and rows show it before the rename lands.

### Undo for data

⌘Z and ⌘⇧Z outside text take back the window's changes to data: each write through `WorkspaceCx` records in `DataHistory` how to take it back and do it again through the same ops, with the places the change shows in, and ⌘Z only takes back a step with a place on screen. A toast's Undo runs the step its action recorded. The page editor keeps its own history for text. Which history takes what, and why, is [undo for data](../decisions/data-undo.md).

## What stays on the device

Every value the window keeps on this device, settings and view state alike, is a record of `src/environment/device-storage.ts`: defined once next to the code that owns it, with a name, a version and a validator, stored as `kioku:<name>` or scoped to one workspace, page or database. Reading runs the migrations of an older version and validates, and anything else reads as the record's fallback. Lint allows `localStorage` only in that module. What belongs there and why is [personal state stays on the device](../decisions/personal-state-stays-on-the-device.md).

## Components

`src/components/` is the UI library on Base UI, its classes drawn from the color roles and scales in `src/styles.css`, see [writing the UI](../writing-ui.md#color). `overlay/` holds every floating surface, popovers, menus, pickers, tooltips and dialogs, with how they give focus back. Icons come from `components/display/icons/`, Lucide's and Kioku's own drawn on Lucide's grid, and lint keeps `lucide-react` out of the rest, see [one icon module](../decisions/icons.md). They take their size from where they sit, shared by Lucide icons, emoji and image icons, so an emoji looks as big as a Lucide icon beside it.

Errors the person should see are told with `tellError` and `tryOrTell`, an action that can be taken back shows its Undo through `toastWithUndo`, and text goes to the clipboard through `copyText`, so every surface behaves alike. A page's text is split into its properties, frontmatter and body by Rust (`read_page_file`), which also writes frontmatter. The window reads and writes no YAML: a fenced block's settings, such as a bookmark's or a view block's, are read and changed by Rust, which answers the block's new text for the editor to write as typing.

## The frame

### Tabs and modes

Every tab has a mode, Home, Versions or Settings, read from its place: a page, database, folder or empty tab is Home, a review or `kioku:versions` Versions, and `kioku:settings/<section>` Settings. The sidebar shows the current tab's mode, so it never keeps a state of its own. `TabsCx` keeps one tab per mode besides Home, remembers each mode's last place, and saves only Home tabs, so a restart opens on the pages. See [every tab has a mode](../decisions/tabs-and-modes.md).

The sidebar's tree is the workspace's page tree, sorted by each folder's `order:`, with each database's views under it from the databases Rust reads, never its rows; the view a database shows is one state per database on the device (`database/views/shown-view.ts`), which the database's view bar and the sidebar both follow. Dragging a row places it through `WorkspaceCx`, and the expanded rows are kept per workspace on the device. The shell draws the peek, the page's own view in a [side surface](#side-surfaces) beside the tab's card or over it, or in a dialog as the center peek: a database view opens rows there, and any page opens there with ⌥-click. A page opening in the tab closes it.

Just above the sidebar's bottom bar, background work shows while it runs: a Notion import, a sync once it runs a moment or uploads, the index's refresh, and agents' bursts of writes read from the change list.

### Side surfaces

The page panel and the side peek are side surfaces: something beside a page in its pane. Their decisions are pure functions in `shell/side-placement.ts`, and one component, `SideSurface`, draws both.

- **One rule places them.** `sidePlacement`: a surface docks only if the page beside it keeps at least a page's normal column, `--w-page-column`, the width of a page that isn't full width, once the surface's own width is taken from the width the two share; otherwise it floats over the page, which keeps its width under it. So a side surface never squashes a page's text, and a full-width page narrows beside one only down to that column. The rule reads widths alone, never which surface or pane it is. `useSideFit` follows the shared width with a `ResizeObserver` and sets state only when the answer changes, so resizing the window never renders the page anew. Each surface keeps only its sizing: the panel's width where it floats in a narrow pane, and the peek's gap and the strip of page a floating peek leaves in view.
- **Their form follows from what they are.** `sideForm`: floating, both are the same card below their pane's 44px header, inset from its right and bottom. Docked, the panel describes its page, so it is an `inset` of that page's pane behind a separator line, and the peek is another page, so it is a `card` of its own beside the tab's card. The peek is a pane like the tab's, a temporary split view, not an overlay.
- **One component frames them.** `SideSurface` holds the frame of each form, the rail on its left edge that resizes it, the motion of its width, and its keys; `SideSurfaceBar` is its top row, 44px with Close on its left, which the panel fills with its views and the peek with its page's controls, as its pane's header. A surface stays open until it is closed: by Close, its shortcut, or an Escape that nothing else took with the keys in the innermost surface around them, and not typed into text. It listens on the window, after React's handlers, so a field, a menu or the editor takes its Escape first, and gives the keys back to where they came from. The panel and the peek give only their content and where they sit.
- **Every page pane has a panel of its own.** The tab's card and every peek, docked, floating or centered, show their own page panel by the same placement rule inside them, so in a floating peek it floats inside the peek below its bar. Each pane's panel opens and closes apart, and one rule, `isPanelShown`, says whether it shows: something closes only where two floating surfaces would collide. A floating peek, the center peek included, covers the tab's page, so the tab's panel waits under it, still open, and shows again once the peek closes; the tab's asking for its panel closes such a peek instead of stacking the two. A docked peek is a pane of its own beside the tab's card, so both show theirs. The side peek tells the shell where it sits, `ShellCx.$peekPlacement`, for the rule.
- **The room.** The tab's card and the side peek share a room in the window's main area, which the peek measures for its place: docked, it is the room's flex item beside the card; floating, it is placed over the card as the panel is over its pane, so the same frame lands in the same place.

### The page panel

Every page and database has the same page panel, Info and Contents, in the tab and in a peek alike.

- **The pane is the shell's.** `PagePane` is what the tab's card and the peek each hold: its header bar across the top, then the page scrolling, with the panel, a [side surface](#side-surfaces), on its right, placed against the pane's own page. The pane is a grid, so the one panel changes place without mounting anew: docked, it takes a column of its own the pane's full height, beside the header too, so the header's controls end at its edge; floating, it covers the page's right edge below the header, never the header's controls.
- **Its state.** `ShellCx.$pagePanel` holds whether each pane's panel is open, the tab's and the peek's, keyed by `TPanelPane`, and the view and width they share, the person's preference rather than a page's, all kept on the device. Where each shows is the [side surfaces' rule](#side-surfaces). Each header's Page info toggles its own pane's panel; ⇧⌘I and ⌘K's commands act on the pane with the keys, and the panel's Close and Escape close the panel they are in. Each pane tells its header whether it offers the panel and whether it shows there, so only a pane with a panel has Page info, pressed while its own panel shows. A request for a page's history, `openPageHistory`, names the page, so the pane showing it, the peek before the tab, brings History into view.
- **The body is the page's.** The pane hands its slot to the `PageView` or `DatabasePage` it shows, which renders the panel's body there through a portal. So the panel works with what the page already holds: its frontmatter, `PageCx.setProperties`, the writer every property change goes through, and its editor's handle. Its keys are handled by native listeners, since the portal's React events skip the frame.
- **Info** shows a plain page's properties, typed by the workspace's types for their names, else by their values, and a row's properties under its title; Edited, Created and Linked from from Rust; and the page's history, whose rows show an older version in place over the page, which stays mounted underneath. A database's Info has no properties or words, and its History rows open their review in Versions, since a database has no version in place.
- **Contents** reads the headings from the editor's handle a moment after typing pauses, so a long page's keys never wait, and follows the heading the reader is in as the page scrolls. A database has none, so its panel offers Info alone.
