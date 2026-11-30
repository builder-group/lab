# Writing the UI

The words Kioku shows, so every surface names the same thing the same way, the floating bar for modes and selections, and the colour roles it draws with, so every surface looks the same way. Notion's word wins where Notion has one; Kioku's own parts, versions and agents, use the words below. A person who has never used git never needs a git word.

## Style

- American spelling in the UI, as Notion's: Favorites, color, license. Docs and comments keep their own spelling.
- Sentence case for labels, buttons, menu rows and titles: "Move to Trash", "New page", "Version history". Trash and Favorites keep their capitals as names.
- An action that asks for more before it happens ends in "…": "Move to…", "Back up…", "Open another workspace…". One that happens at once doesn't.
- A search field in a menu or picker ends its placeholder in "…": "Search actions…", "Filter by…", "Search options…". A field that stays on screen doesn't: "Search", "Search pages in Trash".
- Straight apostrophes, "Couldn't", "Today's page". Curly quotes around a name in a sentence: Couldn't open “Notes”.
- A failure says what didn't happen, "Couldn't move the page", and the reason after it when there is one.
- A date with its time is written one way, `fullTime` in `src/lib/relative-time.ts`: "30 Nov 2026 at 12:54". A recent one is relative: "just now", "5 min ago".

## Words

| Say                           | For                                                                                       | Not                         |
| ----------------------------- | ----------------------------------------------------------------------------------------- | --------------------------- |
| Page                          | any page, also a database's row opened as a page                                          | note, document, file        |
| Database, view, property      | a database, one of its tables, boards, lists or galleries, and one of its columns         | collection, field, column   |
| New page, New                 | making a page; New in a database's toolbar, as Notion's                                   | Add page, Create            |
| Move to Trash, Moved to Trash | a page or row going to Trash; the toast that follows says what happened in the same words | Delete, Remove              |
| Restore, Delete forever       | Trash's two actions on a page                                                             | Undelete, Purge             |
| Delete                        | something that doesn't go to Trash: a block, a template, a property                       | Remove, Trash               |
| Remove                        | taking something out of a list without deleting it: from Favorites, a sort, a filter      | Delete                      |
| Page, Markdown                | the two ways to see a page; "Edit as Markdown" switches                                   | Rendered, Source, Raw       |
| Edited                        | the last change to a page: "Edited 2 min ago by you", Edited in the page panel's Info     | Modified, Updated, Changed  |
| Version                       | a saved state of the workspace, made by hand or at a natural break                        | commit, snapshot, revision  |
| Save version                  | making a version; the button under Changes, and its ▾'s "Save with a name…"               | Commit, Save (alone)        |
| Version history, History      | a page's versions in the page panel, and the workspace's in Versions                      | Log, Timeline               |
| Changes                       | edits that aren't in a version yet                                                        | Uncommitted, Working copy   |
| Not in a version yet          | a change, page or edit waiting for a version                                              | unsaved, uncommitted, dirty |
| Discard                       | dropping a change that isn't in a version yet                                             | Revert, Reset               |
| New, Edited, Deleted, Renamed | what happened to a file in Changes, shown as N, E, D and R                                | Added, Modified, Removed    |
| Outside Kioku                 | a change made by another app                                                              | external, on disk           |
| Back up, backup               | connecting the workspace to a copy elsewhere, and that copy; Settings › Backup            | push, remote, origin        |
| Sync, Syncing, Backed up      | exchanging versions with the backup, and how that stands                                  | pull, fetch, push           |
| Only on this Mac              | a workspace without a backup                                                              | local only, no remote       |
| Agent                         | Claude Code or another app editing through `kioku mcp`                                    | bot, AI, assistant          |

Git's own words show only to people who use git: a branch's name when the workspace is on one other than its main branch, and "repository" where the person makes one on GitHub to back up to.

## Settings

Settings' sections are nouns, grouped by where they apply: Preferences on this Mac; Workspace and Backup of this workspace; About Kioku. A setting's label names what it sets, "Start week on Monday", and its hint says when it matters in one short sentence.

## Floating bar

A temporary mode or a selection on a page shows one bar, floating at the bottom centre of the page's card or the peek's, as Linear's and Capy's bulk bars do. It is `FloatingBar` in `src/components/layout/FloatingBar.tsx`, and every such bar uses it, so they share one look and one place.

Use it for:

- a mode the person entered that changes what the page shows: an old version shown in place, with who and when, Compared with, Restore version and ×
- a selection with actions on all of it: selected rows in a database, "2 selected", Set property, Move to Trash and ×
- something on the open page that waits for the person's choice: "Changed outside Kioku" with Open diff, Discard and Keep, or "Changed on both devices" with Choose

Don't use it for a single object's actions, which belong in its ⋯ and right-click menu, nor for news, which is a toast. Selected blocks keep Notion's way, the ⋮⋮ handle's menu and right-click, since a bar would only repeat that menu.

What it holds, left to right: what is going on, a mark and a short line or "N selected", which gives way first in a narrow window; the actions, ghost buttons with a word, at most three; the one action that finishes, filled, such as Restore version or Choose; then × when the bar can be left.

- **One at a time.** When several want to show, the most pressing does, by `BAR_PRIORITY`: an old version, over selected rows, over a conflict, over an outside change. The others show as soon as it goes.
- **Escape closes it**, as × does: it leaves the version or clears the selection. A bar that waits for a choice has no × and stays until the choice is made.
- **It never covers the caret's line.** While it shows, the page gets room under its end, and a caret that would go under the bar scrolls the page up.
- Its words follow the rest of this page: "Restore version", "Move to Trash", "Clear selection" for ×'s name.

## Colour

Colour comes in two layers, in `src/styles.css`. The palette holds raw colours named by hue and lightness, and only the themes read it. Each theme, light and dark, is one block that gives every role a colour from the palette. Components use roles only, so a fork rethemes Kioku by editing those two blocks.

| Role                             | For                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `base-100`                       | cards, inputs and buttons on the page                                                                                                 |
| `base-200`                       | the page's panel                                                                                                                      |
| `base-300`                       | the window behind it: the sidebar and tabs, and code and table headers on the page                                                    |
| `base-content`                   | text on every surface, and the tint of hovers, borders and washes                                                                     |
| `overlay`                        | menus, popovers and dialogs, which in dark sit lighter than `base-100`                                                                |
| `neutral`, `neutral-content`     | a quiet solid fill that isn't a surface: an avatar, an off switch, a chip in running text                                             |
| `primary`, `primary-content`     | actions, selection and focus                                                                                                          |
| `primary-ink`, `link`            | primary as text or an icon on a surface, such as an active filter, and link buttons                                                     |
| `secondary`, `secondary-content` | who made a change, its margin bar and the graph's dots, until an agent's own hue takes over                                           |
| `accent`, `accent-content`       | what waits for the person, such as a change made outside Kioku                                                                        |
| `info`, `info-content`           | neutral news                                                                                                                          |
| `success`, `success-content`     | what worked, and added text in a diff                                                                                                 |
| `warning`, `warning-content`     | favorites and search matches; `warning-ink` is its colour as text                                                                     |
| `error`, `error-content`         | destructive actions and failures; `error-ink` is its colour as text: deleted text in a diff, an error message, a destructive menu row |

A `-content` role is the text on its fill. An `-ink` role or `link` exists where the fill's colour doesn't read as text on a surface, and dark makes it lighter than the fill. Three quieter text colours are worked out from `base-content` and `base-300` the same way in every theme: `muted` for secondary text, `subtle` for hints, meta and group labels, and `faint` for icons, placeholders and the faintest marks.

- Hovers, washes and borders are `base-content` with an opacity, so they work on any surface: `hover:bg-base-content/7` for a row or a ghost button, `/6` for a menu row, `/10` for a soft button's hover, `/4` for a quiet section. Borders are `/9` between rows, `/13` around controls and cards, `/17` where an edge must hold, such as a checkbox.
- Tints of a colour are the role with an opacity: `bg-primary/20` for selected text, `bg-error/20` for a destructive row's highlight, `bg-success/20` for added words. Where a light tint disappears in dark, dark takes about twice as much: `bg-primary/8 dark:bg-primary/20`, or `light-dark()` in CSS.
- A hover on a surface that has its own fill mixes the tint into the fill, since an opacity would replace it: `hover:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]`.
- An arbitrary colour value names its type, `border-[color:var(--intent-border,…)]`, so `cn` never mistakes it for a width and drops the real one.
- Component props name colours by role too: `intent="primary"` and `intent="error"` on buttons and menu rows, `color="success"` on a badge.
- Page content keeps its own colours: `--content-*` for the colours people pick for text and blocks, and `--option-*` for database options, both as Notion has them, in each theme's block.
