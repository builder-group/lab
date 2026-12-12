# Writing the UI

The words Kioku shows, so every surface names the same thing the same way, the floating bar for modes and selections, and the color roles it draws with, so every surface looks the same way. Notion's word wins where Notion has one; Kioku's own parts, versions and agents, use the words below. A person who has never used git never needs a git word.

## Style

- Kioku uses American English everywhere, as Notion does: the UI (Favorites, color, license), docs, comments, identifiers, tests and file names. Settings search keeps British words as aliases, so "colour" finds Theme.
- Sentence case for labels, buttons, menu rows and titles: "Move to Trash", "New page", "Version history". Trash and Favorites keep their capitals as names.
- An action that asks for more before it happens ends in "…": "Move to…", "Back up…", "Open another workspace…". One that happens at once doesn't.
- A search field in a menu or picker ends its placeholder in "…": "Search actions…", "Filter by…", "Search options…". A field that stays on screen doesn't: "Search", "Search pages in Trash".
- Straight apostrophes, "Couldn't", "Page's icon". Curly quotes around a name in a sentence: Couldn't open “Notes”.
- A failure says what didn't happen, "Couldn't move the page", and the reason after it when there is one.
- An empty list says "No … yet", with a hint after it when there is something to do: "No pages yet", "No deleted pages yet", "No versions yet. Save one with ⌘S." A search that finds nothing says "No results", and a database whose filters hide every row "No pages match the filters", Notion's words. A state that isn't a list says what it is, such as "No changes".
- Dates, times and numbers are written by `src/lib/wording.ts`, one style on every device whatever its region: American English, the month before the day, "Dec 2, 2026", "Dec 2" in the current year, and a 24-hour clock, a moment with its time as "Nov 30, 2026 at 12:54". A recent moment is relative: "just now", "5 min ago". Numbers group thousands with commas: "1,234 pages". A date mention in a title, which Rust words for the sidebar, follows the same rule.

## Words

| Say                           | For                                                                                         | Not                         |
| ----------------------------- | ------------------------------------------------------------------------------------------- | --------------------------- |
| Page                          | any page, also a database's row opened as a page                                            | note, document, file        |
| Database, view, property      | a database, one of its tables, boards, lists or galleries, and one of its columns           | collection, field, column   |
| New page, New                 | making a page; New in a database's toolbar, as Notion's                                     | Add page, Create            |
| Move to Trash, Moved to Trash | a page or row going to Trash; the toast that follows says what happened in the same words   | Delete, Remove              |
| Restore, Delete forever       | Trash's two actions on a page                                                               | Undelete, Purge             |
| Delete                        | something that doesn't go to Trash: a block, a template, a property                         | Remove, Trash               |
| Remove                        | taking something out of a list without deleting it: from Favorites, a sort, a filter        | Delete                      |
| Page, Markdown, YAML          | a page or database and its file's text; "Edit as Markdown" and "Edit as YAML" switch        | Rendered, Source, Raw       |
| Edited                        | the last change to a page: "Edited 2 min ago by you", Edited in the page panel's Info       | Modified, Updated, Changed  |
| Version                       | a saved state of the workspace, made by hand or at a natural break                          | commit, snapshot, revision  |
| Save version                  | making a version; the Versions view's main button, and its ▾'s "Save with a name…"          | Commit, Save (alone)        |
| Version history, History      | a page's versions in the page panel, and the workspace's in Versions                        | Log, Timeline               |
| Changes                       | edits that aren't in a version yet                                                          | Uncommitted, Working copy   |
| Not in a version yet          | a change, page or edit waiting for a version                                                | unsaved, uncommitted, dirty |
| Discard                       | dropping a change that isn't in a version yet                                               | Revert, Reset               |
| New, Edited, Deleted, Renamed | what happened to a file in Changes, shown as N, E, D and R                                  | Added, Modified, Removed    |
| Outside Kioku                 | a change made by another app                                                                | external, on disk           |
| Back up, backup               | connecting the workspace to a copy elsewhere, and that copy; Settings › Versions and backup | push, remote, origin        |
| Sync, Syncing, Backed up      | exchanging versions with the backup, and how that stands                                    | pull, fetch, push           |
| Only on this Mac              | a workspace without a backup                                                                | local only, no remote       |
| Agent                         | Claude Code or another app editing through `kioku mcp`                                      | bot, AI, assistant          |

Git's own words show only to people who use git: a branch's name when the workspace is on one other than its main branch, and "repository" where the person makes one on GitHub to back up to.

## Settings

The two scopes are named by context. Where a name stands alone, it is whole: "Kioku settings" and "Workspace settings" in a tab's title, a tooltip, a screen reader's name, ⌘K's rows and chips, a menu, the Shortcuts list and these docs, since the strip holds both scopes' tabs and a tab's title is read without what is around it. Where the workspace is visibly around it, the short name does: the sidebar's mode segment shows "Settings" beside the workspace's avatar, which says whose, while its tooltip and accessible name say "Workspace settings".

Settings' sections are nouns, grouped by where they apply: General and Appearance on this Mac; Workspace and Versions and backup of this workspace; Shortcuts and About of Kioku. Each section's groups are nouns too, "Appearance", "Connections", and the most used row comes first in each. Each setting and each action set once, such as backing up, connecting an agent or importing from Notion, has one place there, and menus don't repeat it. A setting's label names what it sets, "Start week on Monday", and its hint says when it matters in one short sentence. A choice of one value reads as its whole answer, "After a break of 15 min", rather than splitting into a second row that shows for one answer of the first. A section is laid out as System Settings' panes: its name is the bar's title, with no line under it, its groups are borderless cards of rows, a single setting that applies at once is a switch, and a setting with settings under it a check box.

## Floating bar

A temporary mode or a selection on a page shows one bar, floating at the bottom center of the page's card or the peek's. It is `FloatingBar`, the library's one `Toolbar` placed there, so it looks as every bar of tools does, and every such bar uses it, so they share one place too.

Use it for:

- a mode the person entered that changes what the page shows: an old version shown in place, with who and when, Compared with, Restore version and ×
- a selection with actions on all of it: selected rows in a database, "2 selected", Edit property, Move to Trash and ×
- something on the open page that waits for the person's choice: "Changed on both devices" with Choose

Don't use it for a single object's actions, which belong in its ⋯ and right-click menu, nor for news, which is a toast. Selected blocks keep Notion's way, the ⋮⋮ handle's menu and right-click, since a bar would only repeat that menu.

What it holds, left to right: what is going on, a mark and a short line or "N selected", in the secondary tone, which gives way first in a narrow window; the actions, ghost buttons with a word, at most three; the one action that finishes, filled, such as Restore version or Choose; then × when the bar can be left.

- **One at a time.** When several want to show, the most pressing does, by the app's `BAR_PRIORITY`: an old version, over selected rows, over a conflict. The others show as soon as it goes.
- **Escape closes it**, as × does: it leaves the version or clears the selection. A bar that waits for a choice has no × and stays until the choice is made.
- **It never covers the caret's line.** While it shows, the page gets room under its end, and a caret that would go under the bar scrolls the page up.
- Its words follow the rest of this page: "Restore version", "Move to Trash", "Clear selection" for ×'s name.

## Color

Color comes in two layers, in the UI library's `src/components/tokens/tokens.css`. The palette holds raw colors named by hue and lightness, and only the themes read it. Each theme, light and dark, is one block that gives every role a color from the palette. Components use roles only, so a fork rethemes Kioku by editing those two blocks.

| Role                             | For                                                                                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base-100`                       | cards, inputs and buttons on the page                                                                                                                                                           |
| `base-200`                       | the page's panel, page content's paper: Notion's white in light and its `#191919` in dark                                                                                                       |
| `base-300`                       | the window behind it: the sidebar and tabs, and code blocks on the page                                                                                                                         |
| `base-content`                   | text on every surface, and the tint of hovers, borders and washes                                                                                                                               |
| `overlay`                        | menus, popovers and dialogs, which in dark sit lighter than `base-100`                                                                                                                          |
| `neutral`, `neutral-content`     | a quiet solid fill that isn't a surface: a chip in running text, a scroll bar's thumb                                                                                                           |
| `avatar`, `avatar-content`       | the tile of an avatar without a picture and of an agent's logo, a step darker than `neutral` in light so it reads on the sidebar as on the page                                                 |
| `primary`, `primary-content`     | actions, selection and focus                                                                                                                                                                    |
| `primary-ink`, `link`            | primary as text or an icon on a surface, such as an active filter, and link buttons                                                                                                             |
| `secondary`, `secondary-content` | the tint a block an outside change just brought takes for a moment in the open page                                                                                                             |
| `accent`, `accent-content`       | what waits for the person                                                                                                                                                                       |
| `info`, `info-content`           | neutral news, and what changed in a review: a changed section's bar; `info-ink` is its color as text: an edited file's letter in Changes                                                        |
| `success`, `success-content`     | what worked, and what was added in a review: added text, a new section's bar; `success-ink` is its color as text or a check: an added line's number, a new file's letter                        |
| `warning`, `warning-content`     | favorites and search matches; `warning-ink` is its color as text                                                                                                                                |
| `error`, `error-content`         | destructive actions and failures, and what was removed in a review; `error-ink` is its color as text: deleted text in a diff, a deleted file's letter, an error message, a destructive menu row |

A `-content` role is the text on its fill. An `-ink` role or `link` exists where the fill's color doesn't read as text on a surface, and dark makes it lighter than the fill. Three quieter text colors are worked out from `base-content` and `base-300` the same way in every theme: `muted` for secondary text and icons, also the line under a setting, as macOS's forms draw a subtitle, `subtle` for other hints, meta and group labels, and `faint` for placeholders and the faintest marks.

- States are one token each, AppKit's system fills, black in light and white in dark at one strength: `fill-subtle` for a quiet static fill, `fill-hover` under the pointer, `fill-pressed` for a press and an open popup's trigger, `fill-selected` for the selected row, tab or button, the same while the window is in the background. In a set with a current item, tabs and the sidebar's rows, hover is `fill-current-hover` or `fill-sidebar-hover`, half the current one's, so it never reads as the current state. A card's own fill under the pointer is `surface-hover`, and an accent fill's under the pointer and pressed `primary-hover` and `primary-pressed`, darker in light and lighter in dark. Lines are `separator` between rows and around cards and popups, and `separator-strong` around a field or a check box. Never an opacity of `base-content` of its own. Page content keeps Notion's values, such as a table's lines at 9% and 13%, a code block's fill at 7%, a link's underline at 17% and an empty block's placeholder at 27%, Notion's on the white page.
- A row highlighted in a menu, a picker, a select or a list with a search is highlighted one way, by the pointer and the keys alike, as Notion's: the hover fill with the row's own colors. Blue stays for what is chosen, on, focused or selected.
- Focus shows one way, macOS's ring, and on a control only from the keyboard (`:focus-visible`): 3px of the accent at half strength, `focus-ring`, flush outside the control's edge and following its radius, `outline-ring`, on buttons, switches, check boxes and segmented controls. A text field that edits a value shows the same ring while it has the caret, by click too, `outline-field`; a field that filters a list, such as a popup's search, shows none. Rows, cells and tabs draw the same ring inside their edge, `outline-ring-inset`, so a list or a scrolling box never clips it.
- Tints of a color are the role with an opacity: `bg-primary/20` for selected text, `bg-error/20` for a destructive row's highlight, `bg-success/20` for added words. Where a light tint disappears in dark, dark takes about twice as much: `bg-primary/8 dark:bg-primary/20`, or `light-dark()` in CSS.
- An arbitrary color value names its type, `border-[color:var(--intent-border,…)]`, so `cn` never mistakes it for a width and drops the real one.
- Component props name colors by role too: `intent="primary"` and `intent="error"` on buttons and menu rows, `color="success"` on a badge.
- Page content reads as Notion's paper and the chrome as a Mac app's: the page, `base-200`, is white beside macOS's under-page gray, and in dark Notion's #191919 inside the chrome's #202020, Notion's sidebar step. The chrome's accent, `primary`, is the Mac's accent color, the system blue where the web view can't tell; selected blocks and text in a page keep Notion's blue.
- Page content keeps its own colors, apart from the roles: `--content-*` in `src/modules/editor/view/content-colors.css` for the colors people pick for text and blocks, see [content colors](#content-colors), and `--option-*` in `src/modules/database/properties/option-colors.css` for database options.

## Content colors

A page's colors keep Notion's names, default, gray, brown, orange, yellow, green, blue, purple, pink and red, since pages store them and the Notion import maps onto them. Each is a text color and a background; a callout without a color is gray, as Notion's are, and one set to Default background is a border without a fill. Body text, headings, code, tables and property names reuse the shell's roles, so they follow a retheme. Tables have no fill of their own, as Notion's don't: a Markdown table's header row is a tint of `base-content` and a database's header and rows paint what they sit on, the page or the background of a callout or colored block around them, so a table inside a callout doesn't stand out.

The hues are Notion's, read from its app's CSS: the hue of each text color, and of each background, in each theme. Notion's own text colors mostly fall short of 4.5:1, and its dark theme keeps the light theme's text colors, so Kioku sets lightness and chroma by one rule per theme instead:

- **Text:** one oklch lightness for every hue, 54% in light and 70% in dark, with Notion's chroma, lowered only where sRGB can't show it, as for orange and yellow in light. Every text color reads at 4.5:1 or more on the page.
- **Background:** 95% lightness in light and 34% in dark, with 16% of the hue's text chroma in light and 36% in dark, so every tint is as strong as the others and body text on it stays above 9:1. Light yellow is the exception and keeps Notion's own, `oklch(96.3% 0.031 94.9)`: by the rule it read as beige, and yellow is the most used highlight. Backgrounds carry no text contrast rule of their own, since body text on each stays above 9:1.
- **Callout:** a gray callout, also one without a color, has Notion's fill, in light a step lighter than the gray background and in dark the gray background; one set to Default background, `background=default`, has a `base-content` border at 13% and no fill.

Contrast is WCAG's, text on the page (`base-200`) for text colors, and body text on the fill for backgrounds. The values are `oklch()` in the file; the table gives them in hex.

| Text   | Light: Notion | Light: Kioku  | Dark: Notion  | Dark: Kioku   |
| ------ | ------------- | ------------- | ------------- | ------------- |
| gray   | `#7d7a75` 4.1 | `#716e69` 4.9 | `#7d7a75` 4.1 | `#a19e99` 6.6 |
| brown  | `#9f765a` 3.9 | `#8d6549` 4.9 | `#9f765a` 4.3 | `#bf9477` 6.4 |
| orange | `#d27b2d` 3.0 | `#a55801` 5.0 | `#d27b2d` 5.5 | `#de863a` 6.3 |
| yellow | `#cb9434` 2.6 | `#936500` 4.9 | `#cb9434` 6.5 | `#ca9333` 6.5 |
| green  | `#50946e` 3.5 | `#3a7f5a` 4.6 | `#50946e` 4.8 | `#6bb088` 6.8 |
| blue   | `#387dc9` 4.1 | `#2a70bb` 4.9 | `#387dc9` 4.1 | `#5da2f1` 6.6 |
| purple | `#9a6bb4` 3.9 | `#86589f` 5.1 | `#9a6bb4` 4.3 | `#b888d3` 6.3 |
| pink   | `#c14c8a` 4.3 | `#b03c7b` 5.3 | `#c14c8a` 3.9 | `#e76fac` 6.1 |
| red    | `#cf5148` 4.1 | `#ba3e37` 5.2 | `#cf5148` 4.1 | `#f27165` 6.1 |

| Background | Light          | Dark           |
| ---------- | -------------- | -------------- |
| gray       | `#efeeed` 14.4 | `#383836` 9.9  |
| brown      | `#f5ede8` 14.4 | `#42352d` 9.9  |
| orange     | `#faece0` 14.4 | `#4b311c` 10.0 |
| yellow     | `#f9f3dc` 15.0 | `#42371b` 9.8  |
| green      | `#e6f2eb` 14.5 | `#293d32` 9.8  |
| blue       | `#e2f1fc` 14.5 | `#253951` 9.9  |
| purple     | `#f3ebf8` 14.3 | `#3f3249` 10.0 |
| pink       | `#fde8f2` 14.3 | `#4f2b3c` 10.1 |
| red        | `#ffe9e6` 14.3 | `#522b28` 10.2 |
| callout    | `#f9f8f7` 15.7 | `#383836` 9.9  |
