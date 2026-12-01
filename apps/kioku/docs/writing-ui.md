# Writing the UI

The words Kioku shows, so every surface names the same thing the same way, the floating bar for modes and selections, and the color roles it draws with, so every surface looks the same way. Notion's word wins where Notion has one; Kioku's own parts, versions and agents, use the words below. A person who has never used git never needs a git word.

## Style

- Kioku uses American English everywhere, as Notion does: the UI (Favorites, color, license), docs, comments, identifiers, tests and file names. Settings search keeps British words as aliases, so "colour" finds Theme.
- Sentence case for labels, buttons, menu rows and titles: "Move to Trash", "New page", "Version history". Trash and Favorites keep their capitals as names.
- An action that asks for more before it happens ends in "…": "Move to…", "Back up…", "Open another workspace…". One that happens at once doesn't.
- A search field in a menu or picker ends its placeholder in "…": "Search actions…", "Filter by…", "Search options…". A field that stays on screen doesn't: "Search", "Search pages in Trash".
- Straight apostrophes, "Couldn't", "Today's page". Curly quotes around a name in a sentence: Couldn't open “Notes”.
- A failure says what didn't happen, "Couldn't move the page", and the reason after it when there is one.
- Dates, times and numbers are written by `src/lib/wording.ts`, one style on every device whatever its region: American English names, the day before the month and a 24-hour clock, "2 Dec 2026", and a moment with its time as "30 Nov 2026 at 12:54". A recent moment is relative: "just now", "5 min ago". Numbers group thousands with commas: "1,234 pages".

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

A temporary mode or a selection on a page shows one bar, floating at the bottom center of the page's card or the peek's, as Linear's and Capy's bulk bars do. It is `FloatingBar` in `src/components/layout/FloatingBar.tsx`, and every such bar uses it, so they share one look and one place.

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

## Color

Color comes in two layers, in `src/styles.css`. The palette holds raw colors named by hue and lightness, and only the themes read it. Each theme, light and dark, is one block that gives every role a color from the palette. Components use roles only, so a fork rethemes Kioku by editing those two blocks.

| Role                             | For                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `base-100`                       | cards, inputs and buttons on the page                                                                                                |
| `base-200`                       | the page's panel                                                                                                                     |
| `base-300`                       | the window behind it: the sidebar and tabs, and code and table headers on the page                                                   |
| `base-content`                   | text on every surface, and the tint of hovers, borders and washes                                                                    |
| `overlay`                        | menus, popovers and dialogs, which in dark sit lighter than `base-100`                                                               |
| `neutral`, `neutral-content`     | a quiet solid fill that isn't a surface: an avatar, an off switch, a chip in running text                                            |
| `primary`, `primary-content`     | actions, selection and focus                                                                                                         |
| `primary-ink`, `link`            | primary as text or an icon on a surface, such as an active filter, and link buttons                                                  |
| `secondary`, `secondary-content` | who made a change, its margin bar and the graph's dots, until an agent's own hue takes over                                          |
| `accent`, `accent-content`       | what waits for the person, such as a change made outside Kioku                                                                       |
| `info`, `info-content`           | neutral news                                                                                                                         |
| `success`, `success-content`     | what worked, and added text in a diff                                                                                                |
| `warning`, `warning-content`     | favorites and search matches; `warning-ink` is its color as text                                                                     |
| `error`, `error-content`         | destructive actions and failures; `error-ink` is its color as text: deleted text in a diff, an error message, a destructive menu row |

A `-content` role is the text on its fill. An `-ink` role or `link` exists where the fill's color doesn't read as text on a surface, and dark makes it lighter than the fill. Three quieter text colors are worked out from `base-content` and `base-300` the same way in every theme: `muted` for secondary text, `subtle` for hints, meta and group labels, and `faint` for icons, placeholders and the faintest marks.

- Hovers, washes and borders are `base-content` with an opacity, so they work on any surface: `hover:bg-base-content/7` for a row or a ghost button, `/6` for a menu row, `/10` for a soft button's hover, `/4` for a quiet section. Borders are `/9` between rows, `/13` around controls and cards, `/17` where an edge must hold. A checkbox is a 1px border at `/72`, the to-do's and Notion's, everywhere: a to-do, a checkbox property and a menu's check, so an unchecked box reads on any surface; Capy's 0.5px at `/17` disappeared on the page's warm background.
- Focus shows one way, and only from the keyboard (`:focus-visible`): 2px of `primary` at full strength, Notion's ring, which reads at 3:1 or more on every surface in both themes. Rows, cells and tabs draw it inside their edge, `outline-ring-inset`; buttons, checkboxes and switches 1px outside it, `outline-ring`, so it never sits on their fill. A text field with the caret has its own 1px edge, `outline-field`, by click too.
- Tints of a color are the role with an opacity: `bg-primary/20` for selected text, `bg-error/20` for a destructive row's highlight, `bg-success/20` for added words. Where a light tint disappears in dark, dark takes about twice as much: `bg-primary/8 dark:bg-primary/20`, or `light-dark()` in CSS.
- A hover on a surface that has its own fill mixes the tint into the fill, since an opacity would replace it: `hover:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]`.
- An arbitrary color value names its type, `border-[color:var(--intent-border,…)]`, so `cn` never mistakes it for a width and drops the real one.
- Component props name colors by role too: `intent="primary"` and `intent="error"` on buttons and menu rows, `color="success"` on a badge.
- Page content keeps its own colors, apart from the roles: `--content-*` in `src/modules/editor/view/content-colors.css` for the colors people pick for text and blocks, see [content colors](#content-colors), and `--option-*` in `src/modules/database/properties/option-colors.css` for database options.

## Content colors

A page's colors keep Notion's names, default, gray, brown, orange, yellow, green, blue, purple, pink and red, since pages store them and the Notion import maps onto them. Each is a text color and a background; a callout without a color is a border without a fill, as Notion's is, and a gray one is filled. Body text, headings, code, tables and property names reuse the shell's roles, so they follow a retheme.

The hues are Notion's, read from its app's CSS: the hue of each text color, and of each background, in each theme. Notion's own text colors mostly fall short of 4.5:1, and its dark theme keeps the light theme's text colors, so Kioku sets lightness and chroma by one rule per theme instead:

- **Text:** one oklch lightness for every hue, 54% in light and 70% in dark, with Notion's chroma, lowered only where sRGB can't show it, as for orange and yellow in light. Every text color reads at 4.5:1 or more on the page.
- **Background:** 95% lightness in light and 34% in dark, with 16% of the hue's text chroma in light and 36% in dark, so every tint is as strong as the others and body text on it stays above 9:1. Light yellow is the exception and keeps Notion's own, `oklch(96.3% 0.031 94.9)`: by the rule it read as beige, and yellow is the most used highlight. Backgrounds carry no text contrast rule of their own, since body text on each stays above 9:1.
- **Callout:** a gray callout is filled halfway in lightness between the page and the gray background; one without a color has a `base-content` border at 13% and no fill.

Contrast is WCAG's, text on the page (`base-200`) for text colors, and body text on the fill for backgrounds. The values are `oklch()` in the file; the table gives them in hex.

| Text   | Light: old    | Notion now    | New           | Dark: old     | Notion now    | New           |
| ------ | ------------- | ------------- | ------------- | ------------- | ------------- | ------------- |
| gray   | `#787774` 4.3 | `#7d7a75` 4.1 | `#716e69` 4.9 | `#9b9b9b` 6.3 | `#7d7a75` 4.1 | `#a19e99` 6.6 |
| brown  | `#9f6b53` 4.3 | `#9f765a` 3.9 | `#8d6549` 4.9 | `#ba856f` 5.6 | `#9f765a` 4.3 | `#bf9477` 6.4 |
| orange | `#d9730d` 3.1 | `#d27b2d` 3.0 | `#a55801` 5.0 | `#c77d48` 5.4 | `#d27b2d` 5.5 | `#de863a` 6.3 |
| yellow | `#cb912f` 2.6 | `#cb9434` 2.6 | `#936500` 4.9 | `#ca9849` 6.8 | `#cb9434` 6.5 | `#ca9333` 6.5 |
| green  | `#448361` 4.3 | `#50946e` 3.5 | `#3a7f5a` 4.6 | `#529e72` 5.4 | `#50946e` 4.8 | `#6bb088` 6.8 |
| blue   | `#337ea9` 4.3 | `#387dc9` 4.1 | `#2a70bb` 4.9 | `#379ad3` 5.6 | `#387dc9` 4.1 | `#5da2f1` 6.6 |
| purple | `#9065b0` 4.3 | `#9a6bb4` 3.9 | `#86589f` 5.1 | `#9d68d3` 4.5 | `#9a6bb4` 4.3 | `#b888d3` 6.3 |
| pink   | `#c14c8a` 4.3 | `#c14c8a` 4.3 | `#b03c7b` 5.3 | `#d15796` 4.6 | `#c14c8a` 3.9 | `#e76fac` 6.1 |
| red    | `#d44c47` 4.1 | `#cf5148` 4.1 | `#ba3e37` 5.2 | `#df5452` 4.6 | `#cf5148` 4.1 | `#f27165` 6.1 |

| Background | Light: old     | New            | Dark: old      | New            |
| ---------- | -------------- | -------------- | -------------- | -------------- |
| gray       | `#f1f1ef` 14.8 | `#efeeed` 14.4 | `#2f2f2f` 11.2 | `#383836` 9.9  |
| brown      | `#f4eeee` 14.5 | `#f5ede8` 14.4 | `#4a3228` 9.9  | `#42352d` 9.9  |
| orange     | `#fbecdd` 14.4 | `#faece0` 14.4 | `#5c3b23` 8.4  | `#4b311c` 10.0 |
| yellow     | `#fbf3db` 15.0 | `#f9f3dc` 15.0 | `#564328` 7.9  | `#42371b` 9.8  |
| green      | `#edf3ec` 14.8 | `#e6f2eb` 14.5 | `#243d30` 9.9  | `#293d32` 9.8  |
| blue       | `#e7f3f8` 14.8 | `#e2f1fc` 14.5 | `#143a4e` 10.1 | `#253951` 9.9  |
| purple     | `#f6f3f9` 15.2 | `#f3ebf8` 14.3 | `#3c2d49` 10.6 | `#3f3249` 10.0 |
| pink       | `#faf1f5` 15.1 | `#fde8f2` 14.3 | `#4e2c3c` 10.1 | `#4f2b3c` 10.1 |
| red        | `#fdebec` 14.5 | `#ffe9e6` 14.3 | `#522e2a` 9.9  | `#522b28` 10.2 |
| callout    | `#f9f8f7` 15.7 | `#f5f4f3` 15.2 | `#282829` 12.4 | `#292827` 12.4 |
