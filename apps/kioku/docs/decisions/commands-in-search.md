# Actions Mix into ⌘K's Results, Kept to a Screen by One Chip

Date: 2026-11-30
Last reviewed: 2026-12-10
Status: accepted

## Context

⌘K finds pages, and the app has commands people reach for by name: New page, Versions, the page's panel, Markdown mode, the appearance. They need one place to be found, with their shortcuts shown, so typing a few letters is enough even for someone who doesn't know the keys.

The three apps Kioku follows answer this differently:

- **Notion** has no command palette. Its search lists recent pages before typing and only pages for a query: "dark" and "version history" find pages that mention the words, checked in Notion on 30 November 2026. Settings and the appearance are reached from the sidebar.
- **The desktop reference** has one command menu, "Type a command or search threads…": an Actions group with shortcuts, then the matching threads.
- **VS Code** keeps two modes: Quick Open lists files, and typing `>` switches it to commands, with recent commands first and their keybindings beside them.

## Options Considered

### A `>` prefix, like VS Code

Pages and commands never crowd each other, and a command list can be long. But it is a mode to learn: someone who types "dark mode" or "versions" without the prefix finds nothing, and Notion's users don't know it.

### Commands mixed in with the pages, like the desktop reference

One field finds everything, in the same words a person would use. The cost is that commands could push pages down, and pages could push a command the person asked for out of sight, as "versions" once listed a dozen pages before Versions.

### Where ⌘K is opened: boost its kind, or keep to it with a chip

⌘K is opened from a page, a database, Versions, either scope of settings and Home. Putting the screen's own kind first, as Kioku did, still lists everything else below, so a search in Settings for "dark" showed pages after the setting and the rows read alike. Notion's search keeps to one teamspace or database by a chip at the field's start, removed by its × or ⌫. A chip says what is searched; boosting doesn't, and moves a result between screens.

## Decision

Actions mix into ⌘K's results without a prefix, and what ⌘K shows before typing and which chip it opens with follow the screen it is opened on.

- **One chip at most.** ⌘K opens with Settings' chip in either scope of settings and Versions in Versions and a review; where it searches the pages, on a page, a database, an empty tab and Home, it has none. A database had one until 10 December, and a search there then missed every page outside it, which is what ⌘K is for, in Notion too. The chip filters typed results to its kind and never boosts: a result ranks the same with the chip and without it. ⌫ on the empty field or the chip's × removes it, and with a query the last row is "Search everywhere for "…"", so a search in a scope never ends without a way on. There is no filter row and no sort.
- **Before typing, by screen.** A page: Recent, up to 6 without the open page, then "This page": Copy link, Move to… and Version history. A database: "This database": New row, Filter… and Add view…, then "Recent rows", up to 6. Versions: "Changes": Save version while something waits, then "Waiting", the changed pages, and "Latest versions", up to 5; Discard all changes… only for someone who types it. Settings: "Sections" and "Common settings". Home: "Workspaces", then "Recent" across workspaces, each with its workspace as trail.
- **Typed, in one order.** For a query of three letters or more that starts an action's name, one of the other words it is found by, or a word of either, such as "dark", "markdown", "versions" or "chang" for Show versions by "changes", the person asked for the action, so the matching actions come first, as the desktop reference lists its Actions first, then the pages matching by title. Otherwise the actions come after those pages. On a database its own rows come before the other pages, and its own actions always after them. Then settings, changes and versions, then pages matching by their text. A name that is the whole query comes first.
- **Rows tell kinds apart.** A page shows its icon and where it is; an action a monochrome glyph, a verb-first name and its shortcut on the right, under "Actions"; a setting its section's icon, its name, where it lives, "Kioku settings › Appearance" or "<workspace> › Versions and backup", and its current value muted on the right.
- **Keys.** ↑↓ and ⌃P/⌃N move, ↵ runs, ⌘↵ opens a page in a new tab and on anything else is ↵, ⌥↵ opens a page in the side peek, ⌫ on the empty field removes the chip, esc closes, ⌘K toggles, and Tab does nothing. The foot names them for the highlighted row: ↑↓ Navigate, ↵ with its verb, Open, Run or Go to setting, ⌘↵ New tab only on a page, ⌫ Search everywhere while a chip shows and nothing is typed, and esc Close.
- **Preview.** The highlighted row's preview shows beside the results by default, as Notion's search does, and the toggle at the field's right end hides it, remembered as one of Kioku's settings on this device. A page shows itself; an action and a setting show what they do, so the preview is never blank.

⌘K is the window's, `WindowCx` owns whether it is open, so it works on Home and in Kioku settings with no workspace open. Its actions are two lists in `src/modules/shell/palette/app-commands.ts`, the window's and the open workspace's, each naming the screen it belongs to; the page's three are the page menu's own. An action that is also an app menu item names it, runs through `WindowCx.run` as its shortcut does, and shows the shortcut Rust gives the menu (`MENU_SHORTCUTS`), so ⌘K, the menu and the keys can't disagree. The sidebar's search field, in every mode and in Kioku settings, opens ⌘K as ⌘K does, with the chip of that screen, and says its words, such as "Search settings".

## Consequences

- A new action is one entry in a list, with a verb-first name and a description; giving it a menu item gives it a shortcut in ⌘K too, and naming its screen suggests it there.
- Actions that only make sense on a page, such as Edit as Markdown, say when they are available, and show only then.
- An action runs once ⌘K has closed and given focus back, so a popup it opens keeps focus; going to a page or a workspace happens at once. A database's Filter… and Add view… open its toolbar's own popups, asking the shown database page as they run, `askToolbar`: a toolbar folded too narrow for Filter opens View settings at Filter instead, and a request no page takes is dropped, never kept for later.
- One search field, in the same place on every sidebar, rather than a search of its own in Settings.
- If the list grows past what fits below the pages, a `>` mode can be added on top without changing how commands are declared.
- How pages rank is in [architecture](../architecture/index-and-events.md#the-index) and [behavior](../behavior.md#sidebar-and-search).
