# The window

How the React window is organized: its modules and their boundaries, the open workspace and its parts, how it calls Rust and takes changes back, what it keeps on the device, and the frame around pages. The editor has [its own page](editor.md). Part of [architecture](../architecture.md).

## Structure

The window follows the [React app structure](https://github.com/builder-group/community/blob/develop/docs/conventions/project-structure-react.md):

- `src/environment/`: the app's identity in `configs/`, the generated bindings to Rust and the host they run through, the person's settings and the device's storage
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
- **`design`** is Settings › Components, the UI library in its states with the rule each follows, listed while Developer tools is on in Preferences. Only the shell loads it, and each of its categories loads when it first shows.

## The open workspace

`WorkspaceCx` is one open folder. It coordinates parts that each keep one concept, and every write goes through it:

- `FileTree`, `workspace.tree`, holds the files as Rust lists them, in the sidebar's order, with their titles, icons and `kioku.yaml`. It is the window's one answer to what is at a path and what it is (`has`, `entry`, `isPage`). A write that makes, moves, places or deletes pages and folders answers how it changed the list (`pages::listing`): the paths gone, and the entries there, each placed after the one before it in its folder, with their titles and icons; a page placed among its siblings is one of them, so the list never shows it back in its old place while it is read. The tree takes that at once, its titles and icons following the moves, so what the write did shows without reading the list again, about 200 ms and megabytes of JSON in a big workspace, and a read asked before it is dropped as older. A rename or move then reads only the titles, icons and `kioku.yaml` again, for titles that link a renamed page and favorites. It is the window's one source of titles too: Rust's for every page and database, the last one read for a path gone since, and a plain folder's name.
- `PathFollower`, `workspace.paths`, follows pages through renames and moves: who a page is, where a page asked for by an old path is now, and the old paths lists still show.
- `LinkResolver`, `workspace.links`, keeps what links name, see [resolving links](writing-files.md#resolving-links).
- `OpenPages` holds the open pages, one `PageCx` each, which own a page's text, its typing on the way to disk and its reads: it writes their typing before a command, and has those a write changed read again.
- `ScreenPlaces` says which places a data change shows in and which are on screen, for undo.
- `NewPageHold` holds the keys typed for a new page until its title takes them, and `WorkspaceMedia` adds and reads the files pages link, by how a page links them: Rust finds the file, picks the folder a new one goes in and writes the link (`kioku_format::media`), and the `kioku-file:` protocol serves a page's link as its file.
- Beside them it holds the workspace's `TabsCx` with the peek, `VersionsCx`, `SyncCx` and `RepeatsCx`.
- The writes are grouped by what they write: `settings` (kioku.yaml's name, Favorites and property types, and the author name), `maker` (new pages and imports), `content` (what is inside a file: typing, properties, relations and links), `databases` (database.yaml and renames of a property or an option), `pages` (renames, moves, duplicates, deletes and restores, with the one relocation that tabs and open pages follow) `changes` (reverts, discards and their undo) and `references` (what refers to a block: anchors, synced blocks, their unsync and deletion, blocks moved with their anchors and a view an embed shows, changed in its original). Callers name the group, such as `workspace.pages.rename`.
- Every group writes through one `WriteGateway`, which keeps each write in the order below, records its ⌘Z step as it is asked for, so a refused write leaves nothing to take back, and holds the pages that wait in memory until their first write. A group exists only where it holds rules of its own, never to forward.

### Calling Rust

The window calls Rust's commands from `@/environment`, by one rule each:

- **Commands that change files go through `WorkspaceCx`'s write groups and its `WriteGateway`.** It first writes the typing not saved yet of the pages a command changes, and gives a page waiting in memory its file, so the two never race, and ends every write in one refresh: of the tree only what the write's answer didn't say, the whole list before the write resolves when it made or removed files without saying how, and the change list, which views follow rather than wait for. Callers refresh nothing themselves.
- **Versions and branches go through `VersionsCx`,** which writes all typing before a version, **and sync through `SyncCx`.**
- **Reads and commands that change no workspace file** are called from `@/environment` where they are needed, with `workspace.root`, never through a forward on `WorkspaceCx`: a database read or queried, a search, a file's text at a version, a page split or parsed into blocks, or answers that change a text without writing it, such as a view block's settings. `WorkspaceCx.read` is the one read of its own, since a page that waits in memory reads as its draft.

A new page opens as soon as its file is written and listed, with the keys typed since it was asked for held for its title, then typed into its editor as if pressed then. A rename or move keeps the open page's view and editor, since tabs and the peek key a page by `PathFollower`'s identity, and while a title is typed, the tab, sidebar and rows show it before the rename lands.

A move shows at once, as Notion's does. Every move, a sidebar drag, Move to from a page's menu or a row's, and their ⌘Z, goes through `PageFiles.relocate`, which first has `FileTree.showMove` show the page or folder in the tree where it goes, marked as moving: at the drop's place, or where the title order puts it, as Rust places a page moved into a folder. Its path stays the old one until Rust answers; the tree then drops the shown move and takes the answer's `TreeChange` in the same moment, so the row never shows twice. A move that fails drops it, which puts the row back, and its caller's toast says why. A row still moving after 300 ms dims with a spinner, and the rows that hold the open page open to show where it goes. The file list changes only with Rust's answer, so nothing else, such as a tab, a breadcrumb or a view, works from a path the window guessed.

### Undo for data

⌘Z and ⌘⇧Z outside text take back the window's changes to data: each write through `WorkspaceCx` records in `DataHistory` how to take it back and do it again through the same ops, with the places the change shows in, and ⌘Z only takes back a step with a place on screen. A toast's Undo runs the step its action recorded. The page editor keeps its own history for text. Which history takes what, and why, is [undo for data](../decisions/data-undo.md).

## What stays on the device

What the window keeps on this device is of two kinds, each defined once next to the code that owns it, with a validator and a fallback, and read and written only through that owner. Which is which and why is [personal state stays on the device](../decisions/personal-state-stays-on-the-device.md).

- **Settings**, what the person sets on purpose and expects to keep, are a `deviceSetting` of `src/environment/device-settings.ts`, kept by Rust in `settings.json`, see [device settings](rust.md#device-settings). The window holds them in memory and reads them synchronously: a new app window has them from Rust before its first paint, and after a reload or in the browser build the settings module awaits Rust's answer as it loads, with a top-level `await`, so every module that reads a setting as it loads waits for it, while the browser still fetches the modules all at once. A write shows at once, goes to Rust at once with the window's count of its changes, and reaches the other windows as an event; an owner whose state another window can change follows it with `listen`. The UI library takes them through `TLibraryStorage.setting`, as the theme and the emoji's skin tone.
- **View state**, such as tabs, open toggles and widths, is a device record of `src/environment/device-storage.ts`, stored in `localStorage` as `kioku:<name>` or scoped to one workspace, page or database, with a version. Reading validates a value of the current version, and anything else reads as the record's fallback. Lint allows `localStorage` only in that module.

## Components

`src/components/` is the UI library on Base UI, its classes drawn from the color roles and scales in its own `tokens/tokens.css`, see [writing the UI](../writing-ui.md#color); what it holds and the rule that modules build from it are [components](../components.md). `overlay/` holds every floating surface, popovers, menus, pickers, tooltips and dialogs, with how they give focus back. Icons come from `components/display/icons/`, Lucide's and Kioku's own drawn on Lucide's grid, and lint keeps `lucide-react` out of the rest, see [one icon module](../decisions/icons.md). They take their size from where they sit, shared by Lucide icons, emoji and image icons, so an emoji looks as big as a Lucide icon beside it.

Errors the person should see are told with `tellError` and `tryOrTell`, an action that can be taken back shows its Undo through `toastWithUndo`, and text goes to the clipboard through `copyText`, so every surface behaves alike. A page's text is split into its properties, frontmatter and body by Rust (`read_page_file`), which also writes frontmatter. The window reads and writes no YAML: a fenced block's settings, such as a bookmark's or a view block's, are read and changed by Rust, which answers the block's new text for the editor to write as typing.

## The frame

### Home

Home is the place above workspaces, `shell/home/`, see [Home is above workspaces](../decisions/home.md). The app owns the flows it starts, the remembered workspaces and opening one, and hands them to Home as `THomeActions`; the workbench adds the open workspace, which Home goes back to rather than opens. `ShellCx.$isHomeShown` says whether Home shows, and a change of the tab shown hides it, as do ⌘[ and Escape. While it shows, `HomeBand` takes the tab strip's place, and the sidebar and the tab's card stay mounted and hidden, so going back is instant. `useGlimpses` reads each listed workspace through `workspace_glimpse` whenever Home shows, after writing the open pages' typing, and the pages visited come from `recent-pages`, one device record across workspaces.

### Tabs and modes

Every tab has a mode, Pages, Versions or Settings, read from its place: a page, database, folder or empty tab is Pages, a review or `kioku:versions` Versions, and `kioku:settings/<section>` Settings. The sidebar shows the current tab's mode, so it never keeps a state of its own. `TabsCx` keeps one tab per mode besides Pages, remembers each mode's last place, and saves only Pages tabs, so a restart opens on the pages. See [every tab has a mode](../decisions/tabs-and-modes.md).

The sidebar's tree is the workspace's page tree, sorted by each folder's `order:`, with each database's views under it from the databases Rust reads, never its rows; the view a database shows is one state per database on the device (`database/views/shown-view.ts`), which the database's view bar and the sidebar both follow. Dragging a row places it through `WorkspaceCx`, and the expanded rows are kept per workspace on the device. The shell draws the peek, the page's own view in a [side surface](#side-surfaces) in the tab's card or over it, or in a dialog as the center peek: a database view opens rows there, and any page opens there with ⌥-click. A page opening in the tab closes it.

Just above the sidebar's bottom bar, background work shows while it runs: a Notion import, a sync once it runs a moment or uploads, the index's refresh, and agents' bursts of writes read from the change list.

### Kept tabs

Switching to a tab shown lately is instant, as switching back to a browser tab is: `TabPanes`, in the tab's card, keeps the Pages tab shown and the few shown before it mounted, each in a pane of its own, and hides the others rather than reading and drawing them again. Versions, Settings and a review show over the Pages tabs, in an element of their own, and the Pages tabs stay mounted underneath. A test that searches what the tab shows looks in `shownPane`, which leaves the hidden tabs out.

- **What it keeps.** The tab shown, and the hidden tabs shown last, at most `KEPT_HIDDEN` and `HIDDEN_ELEMENTS` elements together, which bounds the memory they hold (`kept-tabs.ts`). A moment after a switch, the hidden tabs past the bound unmount, the one shown longest ago first, and a closed tab's pane goes with it. A tab outside the bound opens as a new tab does.
- **How it hides one.** A hidden pane stays laid out, at the size it had, out of sight, `inert` and `aria-hidden`, so it takes no pointer, keys or focus and the screen reader and a search of the page by role never meet it; the card changing size, such as for the side peek, doesn't lay it out again. It shows again as it was left: scrolled where it was, and with the keys where they were if they were in it. The panes keep one order, by tab id, since moving a pane's element in the page would lose its scroll and lay it out anew.
- **Staying current.** A hidden tab's page is an open page like any other, so a write or an outside change reaches its `PageCx` and its editor at once. Its views, which only show what they read, wait: a change that touches one is read once its tab shows again (`useChangesTo` in `use-database.ts`).
- **No work while hidden.** `PaneShownContext` holds whether the pane around shows, as a state each pane keeps for its life, so showing or hiding a pane renders nothing of its page. What listens on the window or the document for the screen does it through `useWhileShown`, so a hidden tab's ⌘F, Escape for its floating bars, Enter of a template choice and the editor's gutter and block presses are off while it is hidden, and its views don't count as on screen for ⌘Z.

### Side surfaces

The page panel and the side peek are side surfaces: something beside a page in its pane. Their rules are pure functions in `shell/side-placement.ts`, and one component, `SideSurface`, draws both.

- **They always dock.** As Notion's do, so neither covers its page. The panel's pane header ends at its edge; under the side peek the tab's header keeps the card's whole width, which `PagePane` follows, and runs on under the peek, whose bar is then the one toolbar at the top right, as Notion's peek covers its top bar, the actions under it inert. `sideWidth` keeps a surface at its own width unless the pane has no room for it beside `PAGE_BESIDE_SURFACE`, the strip of page that keeps the header's actions in reach, or a peek's `PEEK_BESIDE_PANEL`, which keeps its bar's controls in reach. `sidePeekWidth` sizes the side peek in the tab's card: it keeps its width while the tab's page narrows to `PAGE_BESIDE_PEEK`, then both pages narrow to their least, and then the two panels share what is left. Before the tab's page narrows, the sidebar gives way: `sidebarGivesWay` says when the window is too narrow for the sidebar and a readable page, `PAGE_BESIDE_SIDEBAR`, or for the sidebar, a page and the peek, and `ShellCx.fitSidebar`, which follows the window's width and the room the peek tells it it takes, collapses the sidebar as the window crosses that line and brings it back as it crosses back, only when it collapsed it, without writing the person's choice to the device. Between crossings the person's own choice stands. The window's least width, in Rust's `app/window.rs`, keeps the page's strip beside a peek at its first width. `useSideWidth` follows the pane's width with a `ResizeObserver` and sets state only when the answer changes, so resizing the window never renders the page anew. The page beside a surface narrows, except that the tab's page beside the side peek narrows only to a normal page's width, `--w-page-column`, whether full width or not, and then scrolls sideways: `PagePane`'s `BESIDE_PEEK_LAYOUT` holds the rule, on the page's layout, a size container inside its scroll area, so what the page sizes by its width follows the width it lays out at. The scroll area scrolls both ways, as Notion's does, so its bars stay at the edges in view. Beside the peek its bars take `scrollbar-x`, and since WebKit keeps the bars an element was first drawn with, `PagePane` draws them anew as that changes. A database's own page is left out, since its views scroll sideways themselves.
- **One frame.** Each is part of the card it opens from, behind a separator line: the panel of its page's pane, and the peek of the tab's card, beside the tab's pane, since it is opened from the tab's page and walks the view it came from. A card of its own is kept for a pane equal to the tab's and independent of it. The peek is a pane like the tab's, docked, not an overlay.
- **One component frames them.** `SideSurface` holds their frame, the rail on its left edge that resizes it, the motion of its width, and its keys; `SideSurfaceBar` is its top row, 44px with Close on its left, which the panel fills with its views and the peek with its page's controls, as its pane's header. A surface stays open until it is closed: by Close, its shortcut, or an Escape that nothing else took with the keys in the innermost surface around them, and not typed into text. It listens on the window, after React's handlers, so a field, a menu or the editor takes its Escape first, and gives the keys back to where they came from. The panel and the peek give only their content and where they sit.
- **Every page pane has a panel of its own.** The tab's card and every peek, the side peek and the center peek, show their own page panel docked inside them. The side peek widens by its panel while that shows, so its page keeps its width. Each pane's panel opens and closes apart, and `ShellCx.showsPanel` says whether it shows: the tab's while it is open, the peek's while it is open and a peek is.
- **The tab's card holds the peek.** The tab's card in the window's main area is a row of the tab's pane, `data-tab-pane`, and the side peek, which measures the card for its width.

### The page panel

Every page and database has the same page panel, Info and Contents, in the tab and in a peek alike.

- **The pane is the shell's.** `PagePane` is what the tab's card and the peek each hold: its header bar across the top, then the page scrolling, with the panel, a [side surface](#side-surfaces), on its right in a column of its own the pane's full height, beside the header too, so the header's controls end at its edge.
- **Its state.** `ShellCx.$pagePanel` holds whether each pane's panel is open, the tab's and the peek's, keyed by `TPanelPane`, and the view and width they share, the person's preference rather than a page's, all kept on the device. Where each shows is the [side surfaces' rule](#side-surfaces). Each header's Page info toggles its own pane's panel; ⇧⌘I and ⌘K's commands act on the pane with the keys, and the panel's Close and Escape close the panel they are in. Each pane tells its header whether it offers the panel and whether it shows there, so only a pane with a panel has Page info, pressed while its own panel shows. A request for a page's history, `openPageHistory`, names the page, so the pane showing it, the peek before the tab, brings History into view.
- **The body is the page's.** The pane hands its slot to the `PageView` or `DatabasePage` it shows, which renders the panel's body there through a portal. So the panel works with what the page already holds: its frontmatter, `PageCx.setProperties`, the writer every property change goes through, and its editor's handle. Its keys are handled by native listeners, since the portal's React events skip the frame.
- **Info** shows a plain page's properties, typed by the workspace's types for their names, else by their values, and a row's properties under its title; Edited, Created and Linked from from Rust; and the page's history, whose rows show an older version in place over the page, which stays mounted underneath. A database's Info has no properties or words, and its History rows open their review in Versions, since a database has no version in place.
- **Contents** takes the headings from the editor's handle, which tells it only when a heading changes, so typing elsewhere on a long page costs it nothing, and follows the heading the reader is in as the page scrolls. A database has none, so its panel offers Info alone.
