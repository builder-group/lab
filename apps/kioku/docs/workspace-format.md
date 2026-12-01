# Workspace format

A Kioku workspace is a folder of plain files in a git repository. This document is the contract between the app, the index, agents and importers. Its normative parts are the specs of the [workspace format](../crates/kioku-format/SPEC.md) and the [page body](../crates/kioku-markdown/SPEC.md), each with what a reader also accepts from other tools in its COMPATIBILITY. Files are the truth. Everything computed (reverse relations, rollups, formulas, search) lives in the index, one of Kioku's [local records](versions-and-sync.md#local-records), and is never written back to files. How versions and sync use git is in [versions and sync](versions-and-sync.md), and how agents read and write in [agents](agents.md).

Parts marked _planned_ are designed but not built.

## Pages

- A page is a `.md` file, in any letter case. Its title is `title:` in its frontmatter, which Kioku writes in every page it makes, `title: ""` for an untitled one; a page without the key takes its title from a leading level-1 heading, else from its file name as it is. Its file name is the slug of its title, as the [workspace format's spec](../crates/kioku-format/SPEC.md#3-names) says: `garden-plan.md` for "Garden plan", `untitled.md` for no title, with `-2` added when the name, or the page's same-named folder, is taken. An attachment's name is the slug of its name with its extension in lower case, `beach-day.png`. When the title changes in Kioku, the file and its folder take the new title's slug, and every link and path that named them follows; a file renamed outside Kioku keeps its name until its title next changes.
- Optional YAML frontmatter holds properties: a first line `---`, a YAML mapping, and the next line that is `---`. `\r\n` line endings work too. YAML follows the 1.2 core schema, so `2026-11-27` stays text and `yes` stays a word.
- Changing a property, in the app or through `kioku mcp`, rewrites only that property's lines. Comments, the order of keys, quotes, line endings, block or flow lists and keys that are no property stay as written, and a changed value keeps its quotes, list style and comment. New properties go at the end. Kioku writes a list of links one per line and other lists as `[a, b]`, and quotes a string only where a YAML 1.1 or 1.2 reader would read it as something else, such as `"yes"` or `"10:30"`. Frontmatter that isn't a YAML mapping is never rewritten: its properties show read-only until it is fixed. See [frontmatter](architecture.md#frontmatter).
- A page outside a database has properties too, as in Obsidian: every frontmatter key but the page's own, such as `icon:` and `order:` below. Each key's type is the workspace's for that name, from `properties:` in `kioku.yaml` (see Settings), so every page's `Due` is a date; a name without one is typed by its value: `true`/`false` a checkbox, a number, `YYYY-MM-DD` a date, a web address, `[[Page]]` links, a list, else text. A property with no value is written `Due:`, as Obsidian writes one, so it keeps its place until it is deleted. A page outside a database can have the types that need no database: text, number, select, multi-select, date, checkbox, url, email and phone. See [the decision](decisions/plain-page-properties.md).
- Kioku keeps the bytes of every block the person didn't edit, at any depth, moved ones included. An edited block keeps its own formatting where it still fits, such as its list marker, and is otherwise written in Kioku's Markdown style (`-` bullets, `---` dividers, padded new tables); an edited table cell rewrites only its row. Opening a page never writes it. See the Markdown crate's [writing rules](../crates/kioku-markdown/README.md#writing).
- Folders group pages. Names starting with `.` are ignored. The root folder `.kioku/` is reserved for files a later version shares with the workspace, such as plugins and themes, never one person's state; Kioku creates nothing there yet.
- A page's subpages are the pages in the folder of its name beside it: `trips/lisbon.md`'s are in `trips/lisbon/`. `/page` makes one there and links it in the page's text as a line of its own, which follows it as it is renamed, see [the decision](decisions/subpage-is-a-link-line.md).
- `icon:` and `cover:` in the frontmatter give a page its icon and cover, as in Notion. `icon` is an emoji, or an image file's path relative to the page, such as `Lisbon/photo.png` or `Tools/favicon.ico`, shown wherever emoji icons show; a value with a `/` or a file extension is a path. An icon file that is gone or doesn't show as an image, in a format the window can't decode, shows the page glyph instead, never its path. `cover` is a built-in cover's name (`sand`, `dusk`, `sea`, `moss`, `ink`, `rose`, `sky`, `stone`), an image path relative to the page, like an image in the text, or an image's `https:` address, which the window's [content security policy](decisions/content-security-policy.md) loads where `http:` would be refused. `cover_position:` is where an image cover is cut, as Notion's Reposition sets it: a number from `0`, the image's top, to `1`, its bottom, the middle without it; another cover drops it. All three are reserved: they aren't database properties.
- `order:` lists the names of the page's subpages, the file names of pages without `.md` and the names of folders and databases in its folder, in the order the sidebar shows them; the top level's order is `order:` in `kioku.yaml`, see Settings. Listed ones come first, the rest after them by title, and a name that names nothing there is skipped. It is there once someone made a page there in Kioku or dragged one in the sidebar, or the Notion import kept Notion's order, and is the page's own like `icon:`, not a property. A drag lists only what its place needs: the names before it that the titles' order wouldn't put there, so the list stays absent while pages are in title order, and goes again once a page moved out leaves it saying nothing beyond that order. A page made in Kioku's window goes last in it, as in Notion; pages from agents, templates' repeats and other apps aren't added. A plain folder without a page of its name lists by title. See [the decision](decisions/order-in-the-parent.md).
- `created:` says when the page was made, a local `2024-08-26T10:00` or a day, and the page's Info shows it in place of the version that added the file. An import writes it from the source's own record, such as Notion's, see [the decision](decisions/created-from-the-source.md); Kioku never writes it otherwise. It is the page's own like `icon:`, not a property.
- `full_width: true` is Notion's Full width: the page's header and text take the panel's width, with Notion's even padding of 96px down to 48px, instead of the reading width. `locked: true` is Notion's Lock page: the app keeps the page's title, icon, cover, properties and text as they are, and the page's menu from deleting it, until it is unlocked; agents and other apps aren't held by it. Both are set from the page's ⋯ menu and left out when off, and a value Kioku doesn't write, such as `full_width: yes`, counts as off. Like `icon:`, they are the page's own, not properties; in a database, a property of the same name takes the key instead.
- An icon or cover uploaded in the app is copied into the folder of the page's name beside it, where the Notion importer puts a page's attachments and its subpages live: `Trips/Lisbon.md` gets `Trips/Lisbon/photo.png` and `icon: Lisbon/photo.png`. A name that is taken gets ` 2`, and a `%` in it is written `%25`, as in a Markdown link. A database's go in its own folder. Renaming or moving the page moves the folder with it and rewrites both keys, see "Renaming and moving".

### Renaming and moving

A rename or move, in the app or by an agent's `rename_page` or `move_page`, is one change: everything is worked out from the files as they are first, and a refusal leaves every file as it was.

- **What moves with it.** A page's folder of the same name beside it, with its subpages and images (`trips/lisbon.md` and `trips/lisbon/`), and a folder's page of the same name beside it (`pillars/` and `pillars.md`). A database's templates are in its folder, so they move with it.
- **What follows it.** Every link that named a page or database that moved or was retitled, and every link in a moved page that would name another page, is rewritten by the page's full path, as a writer writes links, keeping its heading and label; a link that still names its page stays as written, and so does a link to a page the change leaves alone, even one a new title or name makes ambiguous. Files the moved pages link by relative path, images and attachments in their text and an image `icon` or `cover`, are linked from the new place, keeping how each path segment was written; a link to a file that isn't there stays as written. `database:` in other `database.yaml` files and in ` ```kioku-view ` blocks follows a database. A template renamed in its folder stays its database's `templates: default` and keeps its repeat. `favorites:` in `kioku.yaml` follows, also for pages inside a moved folder, changing only the moved entries' lines. So does the parent's `order:`: a rename keeps its place there, and a move to another folder takes it out of the old list, which goes once what is left is the order by title.
- **What refuses it.** A name a file or folder has there; a folder of the new name that is already there; a page or folder moving into itself; and a change made outside Kioku, waiting for review, in any file that moves. A file whose links change and that has such a change keeps it, with the new links, for review.
- **What stays.** Files other pages link inside a moved folder by relative path aren't followed, and a link that named more than one page stays as written.

### Blocks beyond CommonMark

Most extra blocks use syntax that GitHub and Obsidian already render. Toggles are directives, `:::name` … `:::`, which other tools show as text.

| Block           | Markdown                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| Checklist       | `- [ ] task`                                                                                          |
| Callout         | `> [!note] Title` followed by `> body`; types `note`, `tip`, `important`, `warning`, `caution`        |
| Toggle          | `:::toggle Title` … `:::`, a toggle heading `:::toggle Title {level=2}`, see below                    |
| Colors          | `[text]{color=red}`, `==highlight==`, `{background=gray}` ending a block's first line, see below      |
| Embedded view   | a ` ```kioku-view ` fence, with `tabs:` for several, see below                                        |
| Code            | a ` ```lang ` fence; the language is the fence's name                                                 |
| Block equation  | `$$` on a line, the LaTeX, then `$$` on a line, as Notion exports it                                  |
| Inline equation | `$E = mc^2$` or `$$E = mc^2$$` in text                                                                |
| Mermaid diagram | a ` ```mermaid ` fence                                                                                |
| Image           | `![alt](Page/photo.png "caption")` alone in a paragraph, `{width=320 align=left}` after it, see below |
| Video           | an image's form naming a video file, `![alt](Page/clip.mp4 "caption")`                                |
| Audio           | an image's form naming an audio file, `![memo.m4a](Page/memo.m4a "caption")`                          |
| PDF             | an image's form naming a PDF, `![report.pdf](Page/report.pdf) {height=600}`                           |
| File            | `[report.zip](Page/report.zip "caption")` alone in a paragraph, a relative link to a file that isn't a page |
| Bookmark        | a ` ```kioku-bookmark ` fence with the link and what its page said, see below                         |
| Embed           | a ` ```kioku-embed ` fence with the link, see below                                                   |
| Table           | GFM's rows, `\| Item \| Qty \|`, a delimiter row, cells of inline Markdown with `\|` escaped          |
| Page link       | `[[Page]]`, `[[Folder/Page]]`, `[[Page#Heading]]` or `[[Page\|label]]` in text                        |
| Date mention    | `@2026-12-02`, `@2026-12-02T09:30` or `@2026-11-23/2026-11-29` in text, see below                     |
| Columns         | `::::columns` holding a `:::column` for each, see below                                               |
| Contents        | an empty ` ```kioku-contents ` fence, Notion's table of contents, see below                           |

Images and other files pasted, dropped or uploaded into a page are saved in the page's folder, `Trip.md`'s in `Trip/`, and linked relative to the page with each path segment URL-escaped, `Trip/beach%20day.png`. An edited table row keeps its spacing; a new table is padded so its columns line up.

**Images and videos.** The link's title is the caption, edited under the image in the app, and the alt text stays as written; an image without a caption has no title. `{…}` after the image, after a space, holds its look: `width`, in pixels, and `align`, `left` or `right`, centered without it. Kioku writes them in that order, sorted by key, and drops a width as wide as the page. A link to a file ending in `.mp4`, `.m4v`, `.mov`, `.webm` or `.ogv` is a video, which takes the same caption, width and alignment. An empty image or video is `![]()`, which reads back as an empty image.

**Audio and PDFs.** An image's form naming a file ending in `.mp3`, `.m4a`, `.aac`, `.wav`, `.ogg`, `.oga`, `.opus` or `.flac` is audio, shown as a player, and one ending in `.pdf` is a PDF, shown in the window's PDF viewer. Both take the caption as an image does, and a PDF its `{height=…}` in pixels, written only when it isn't the default. A plain link to either, `[report.pdf](…)`, is a file row instead. A pasted or dropped PDF or audio file becomes these blocks.

**Files.** A paragraph holding only a link to a file beside the page, a relative path with an extension other than `.md`, is a file block, as Notion's export writes attachments: `[Report 2026.zip](Trip/Report%202026.zip "Q3 numbers")`. The link text is the name it shows and the link's title is the caption. Its size is read from the disk when it shows, never written. Links to pages, to folders and to the web stay links in text. An empty file block is `[]()`. Uploading saves any file but a page or YAML beside the page.

**Large files.** GitHub warns about files over 50 MB and refuses a backup holding one over 100 MB. A file added over 50 MB is added with a note; one over 100 MB is refused while the backup is GitHub, and otherwise added with a note that it stays on this Mac, which its block keeps saying. A backup to another host takes what it takes.

**Bookmarks and embeds.** Both are fences of YAML whose only required key is `url:`, the link as pasted, so an agent can write one by hand. What the link's page said is fetched once, when the block is made from a link or its link changes, and on Refresh preview; opening a page never fetches, so the block reads the same offline.

````md
```kioku-bookmark
url: https://en.wikipedia.org/wiki/The_Great_Wave_off_Kanagawa
title: The Great Wave off Kanagawa - Wikipedia
description: A woodblock print by Hokusai.
image: Trip/en.wikipedia.org The_Great_Wave_off_Kanagawa.jpg
icon: Trip/en.wikipedia.org.ico
caption: For the poster
```

```kioku-embed
url: https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=42
title: Big Buck Bunny
image: Trip/youtube.com aqz-KE-bpKQ.jpg
caption: The opening
width: 560
height: 400
```
````

- `title:`, `description:`, `image:` and `icon:` are what the page said: its Open Graph or Twitter tags, else its `<title>` and description, and its icon. `image:` and `icon:` are files beside the page, written as plain paths relative to it, and follow a rename as images do. The image is kept only when it is a raster image of at most 1 MB, and the icon is named after the host, so bookmarks to one site in a page share it. A YouTube link keeps YouTube's thumbnail. A bookmark without a title shows the link's host.
- An embed keeps the link, never a frame's address: Kioku works out the frame from the link, so a file reads the same if that changes. Its `image:` is a video's poster. Its attributes, on the fence's opening line, are `width`, its width in pixels when it is narrower than the page, centered, and `height`, the height of a frame without a fixed shape, such as a map: ` ```kioku-embed@1 {width=560 height=315} `.
- Refresh preview keeps the `image:` file it had while the page's image is the same, and otherwise writes a new one and deletes the old, unless the page names that file more than once, as a duplicated block does.
- Kioku writes the keys in this order and keeps keys it doesn't know and comments as written.

```md
![Beach at dawn](Trip/beach.png 'The first morning') {align=left width=420}
```

**Columns.** Notion's columns are directives without titles: `columns` holding a `column` for each, the outer one with more colons. A column's `{ratio=…}` is its share of the row, 1 when left out, so `2` beside a column without one takes two thirds. The Notion importer through the API writes them, and dropping a block on another's left or right edge in the app makes them. 2, 3 or 4 columns from the `/` menu make a row of empty columns. A column left without blocks by a drag goes, and columns left with one give their blocks back to the page; a column written without blocks shows "Empty column" to write in.

```md
::::columns
:::column{width=2}
The wide column
:::

:::column
The narrow one
:::
::::
```

**Table of contents.** Notion's table of contents is an empty ` ```kioku-contents ` fence. It holds nothing, since what it shows is the page: its headings and toggle headings, also those in toggles, callouts and columns, in page order, indented by level from the page's shallowest one and kept up to date as the page changes. A click on one scrolls to it, opening the toggles it is in. "Table of contents" in the `/` menu adds one, and the Notion importer through the API writes one for each of Notion's, without its color. Other Markdown tools show an empty code block.

````md
```kioku-contents

```
````

Kioku writes a page link by the page's full path from the workspace's root, `[[Pillars/Health]]`, and a link names, without case or accents, the page with that path. Links other tools write by a file name alone, a path's end or a title are read too, as the format's [compatibility](../crates/kioku-format/COMPATIBILITY.md) says. Templates count only where no other page has the title. When more than one page fits, the link is ambiguous: the app shows a quiet chip after it, such as "2 pages", and clicking the link lists them; picking one writes the link by its full path, keeping its heading and label, in every link of the page that had that target. A link that names no page but a database, by its folder path or a folder name only one database has, such as a full-page database's link line, names the database and opens it. One resolver in Rust (`pages::resolve`) answers for the app and agents. A link to no page creates it at the top level when clicked. Page links, headings and date mentions in code, math or HTML are text: the index doesn't count them and a rename doesn't rewrite them.

Toggles nest like code fences: each outer fence is longer than the ones inside it, `::::toggle Outer` around `:::toggle Inner`, see the [crate's README](../crates/kioku-markdown/README.md#nesting-directives). They open and close in the app only. An HTML toggle, `<details><summary>Title</summary>` … `</details>`, such as older pages or other tools write, is read as HTML and shows as its source.

### Date mentions

Notion's @Today is `@` and an ISO 8601 date in text: a day `@2026-12-02`, a day and time `@2026-12-02T09:30`, or a range as ISO's interval, `@2026-11-23/2026-11-29`, each end with or without a time. Dates are in the person's time zone, as in properties. The app shows them as Today, Tomorrow or Yesterday on those days and as the day otherwise, such as "2 Dec 2026", so the file stays the same while the words follow the calendar. A page mention is a page link, `[[Page]]`.

- The `@` starts a word: after a letter, digit, `@`, `.`, `/` or `-` it is text, so `me@2026-12-02.com` stays an email. A date that doesn't exist, such as `@2026-02-30`, and `@2026` stay text, as does anything in code.
- In a template, `@{{date:iso}}` is a mention of the day a page is made for, since the template's `{{date:iso}}` fills it in: the day New is pressed, or a repeat's day, so each daily from a repeating template mentions its own day. Today in the @ menu of a page under `Templates/` writes it.
- The index keeps every mention by its first and last day, for a view of the pages mentioning a day, which is _planned_. Full-text search reads a mention's date as its numbers, so searching `2026-11-28` in ⌘K finds the pages that mention the day, with those whose title or properties hold it.

### Colors and attributes

Notion's text colors and backgrounds use Pandoc's attribute syntax, `{key=value}`, which Pandoc and Quarto read. The Markdown crate reads and writes it, and each block's spec names the keys it reads, see [blocks](blocks.md#the-fields). Fences, code, equations, tables and dividers have no `{…}`.

| Where                   | Markdown                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| Text                    | `[some text]{color=red}` or `[some text]{background=yellow}`; the text keeps its formatting     |
| Highlight               | `==some text==`, shown in Notion's yellow background                                            |
| Underline               | `<u>some text</u>`, see below                                                                   |
| Paragraph, heading      | `A line {color=blue}`, `## Plans {background=gray}`: after a space at the end of the first line |
| List item, to-do, quote | `- Item {color=green}`, `> Quoted {color=gray}`: the end of the item's or quote's first line    |
| Callout                 | `> [!note] Title {background=red icon=🌱}`, or `> [!note] {background=red}` without a title     |
| Toggle                  | `:::toggle More {color=purple}`                                                                 |

- Colors are Notion's: `default`, `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink` and `red`. Like Notion, the app gives a block or text a color or a background, not both; `default` clears it.
- A callout's kind stays in `[!note]`, which sets its emoji; `icon=` gives it another one. Without a background it shows as Notion's default callout, a hairline card with no fill.
- Read as well: Pandoc's class `.red` as `color=red`, and Obsidian's callout color `[!note|red]` as `background=red`, whose change is written back in the same form. Kioku writes `{color=…}` and `{background=…}` first, then other keys, then ids and classes.
- Keys Kioku doesn't know, ids (`#plans`) and other classes are kept as written. Values with spaces are quoted: `icon="a b"`.
- Braces that aren't attributes stay text: `Costs {5}`, and `[text]` without `{…}` after it. Attributes after a link, `[link](url){.wide}`, stay text too.
- As with every block, an unedited block keeps its text byte for byte, `.red` included; an edited one is written in Kioku's form.
- Reserved for inline blocks, _planned_: a span whose first class names a registered inline kind is that kind, such as a status `[Done]{.status value=done}`. A span whose kind isn't registered, as every span is today, keeps its text, classes and keys as written.

**Underline.** Markdown has no underline, so Kioku writes Notion's as HTML's `<u>…</u>`, which Obsidian, GitHub and Pandoc show the same. The Markdown crate reads a `<u>` and the `</u>` after it among the same text as one underline, holding any formatting, and the Notion import writes an underlined run the same way. A `<u>` without its `</u>`, or `<u>` and `</u>` that cross other formatting, such as `<u>**a</u>b**`, stay HTML, kept as written. A `</u>` typed as text is written `\</u>`.

A single `$` reads as math only the way Pandoc reads it: no space after the opening `$`, no space before the closing one and no digit after it. So "$5 and $10" stays text, while `$x$` is math. Kioku writes math back as it was written and never escapes a `$` in text.

## Databases

A folder with a `database.yaml` is a database. Its rows are the `.md` files directly inside it. Each row is a page whose properties live in its frontmatter.

A row's properties are its database's: keys in its frontmatter that `database.yaml` doesn't name, such as those a page had before it was moved in, are kept as written and never lost, but don't show as properties and aren't typed by `properties:` in `kioku.yaml`.

A row's Name is its `title:`, and two rows may have the same one: their file names differ by `-2`, and links and relations name rows by their path.

A new database made in the app is a folder named by the slug of its title, `untitled` until it has one, with the title as `title:` in its `database.yaml`, inside the page it was made from: `/database` in a page and a page's "New database inside" put it in the page's folder of subpages, and ⌘K's New database at the top level. An inline database shows in the page as a ` ```kioku-view ` block naming it; a full-page one is a link line, `[[Trip/Packing]]`, as a subpage is. It starts as Notion's does, with the title as its only property and one table view, and its title renames the folder:

```yaml
$kioku: database@1
title: Reading list
views:
  - name: Table
    type: table
```

A database's own `icon:`, `cover:` and `cover_position:` are top-level keys of its `database.yaml`, read as a page's are, with image paths relative to the database folder. `$kioku: database@1` names the file's format, see Format versions.

Changing a property, an option, a view or a template in the app rewrites only the lines of what changed: a new filter is its own few lines, and every other line, comments, key order, quotes and `[a, b]` or one-per-line lists included, stays as written. A new list is written one item per line.

```yaml
$kioku: database@1
properties:
  - name: Status
    type: status
    options:
      - { name: Not started, group: todo }
      - { name: In progress, group: doing }
      - { name: Done, group: done }
  - name: Pillar
    type: relation
    database: Pillars
    reverse: Goal Outcomes
  - name: Progress
    type: formula
    formula: prop("Completed") / prop("Goal")
    format: percent

views:
  - name: Active
    filter:
      - property: Status
        in_group: doing

templates:
  default: New goal
```

### Property types

| Type                    | Stored in frontmatter as                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                  | string                                                                                                                                             |
| `number`                | number; `format: number`, `percent` or `currency` (with `currency: USD`)                                                                           |
| `select`                | string, one of `options`; an option can be `{ name, color }`, see below                                                                            |
| `multi_select`          | list of strings; a single string counts as a list of one                                                                                           |
| `status`                | string; each option is `{ name, group }` with a `group` of `todo`, `doing` or `done`. `in_group: todo` also matches an empty status.               |
| `date`                  | `YYYY-MM-DD`, or `YYYY-MM-DDTHH:MM`. A range is `{ start, end }`. `format: full`, `short`, `relative` or `iso` sets how it shows, see below.       |
| `checkbox`              | `true` / `false`; missing means unchecked                                                                                                          |
| `url`, `email`, `phone` | string                                                                                                                                             |
| `relation`              | a wikilink `"[[Title]]"` or a list of them                                                                                                         |
| `files`                 | Notion's Files & media: a list of paths relative to the row's folder, such as `[Trip/ticket.pdf]`, or web addresses; one counts as a list of one   |
| `created`, `edited`     | not stored; the first and last version that touched the file. A file with changes since its last version, or none yet, uses its modification time. |
| `rollup`, `formula`     | not stored; computed. `format` works as for numbers.                                                                                               |

**Date formats.** Notion's Date format, on a `date`, `created` or `edited` property: `full` shows "30 November 2026", `short` "30/11/2026", `iso` "2026-11-30", and `relative` Today, Tomorrow or Yesterday on those days and the day otherwise. Without `format:` a date shows as "30 Nov 2026". A time follows in each, "09:30". Another word shows the default, with a notice.

**Files.** Uploading to a `files` property copies the file into the row's folder of subpages, as a pasted image is, under a free name. A path may be written with `%20` for spaces, as a Markdown link does, or plainly. A `files` property filters by whether it has files.

**Option colors.** Select, multi-select and status options can name a color, as Notion's do. The app shows them with Notion's tag fills and text, in light and in dark:

| `color:`  | Light fill / text  | Dark fill |
| --------- | ------------------ | --------- |
| `default` | 6% black / #32302C | 12% white |
| `gray`    | #E3E2E0 / #32302C  | #5A5A5A   |
| `brown`   | #EEE0DA / #442A1E  | #603B2C   |
| `orange`  | #FADEC9 / #49290E  | #854C1D   |
| `yellow`  | #FDECC8 / #402C1B  | #89632A   |
| `green`   | #DBEDDB / #1C3829  | #2B593F   |
| `blue`    | #D3E5EF / #183347  | #28456C   |
| `purple`  | #E8DEEE / #412454  | #492F64   |
| `pink`    | #F5E0E9 / #4C2337  | #69314C   |
| `red`     | #FFE2DD / #5D1715  | #6E3630   |

Dark text is white at 81%. An option without a color, or with another word, gets one picked from its name, the same on every device, never `default`. Options listed in `options` take different colors while the nine last: one whose pick an earlier option already has takes the next free color. A status option's dot shows its group by its fill: an empty ring for `todo`, half filled for `doing`, full for `done`.

```yaml
- name: Category
  type: multi_select
  options:
    - { name: Writing, color: blue }
    - Fitness # a color picked from the name
- name: Stage
  type: status
  options:
    - { name: Shipped, group: done, color: purple }
```

The title column is called `Name` in views, filters and formulas. It is the row's `title:`, the page's own key, so no property is called `title`.

The index reads `database.yaml` itself, so it knows every type, also the reverse sides other databases add. In query results, relations are lists of `{ path, title }` (`path` is `null` for a link that names no row), dates and ranges are as stored, and a computed value that fails is `{ error }`.

**Reading what doesn't fit.** One reader in Rust reads `database.yaml` for the app, the index, queries and agents, so they never disagree about a file. It reads tolerantly, and lists each thing that doesn't fit as a diagnostic:

- A key Kioku doesn't know, at the top, in a property, an option, a view or `templates:`, is kept in the file as written and listed.
- A property without a `name` is left out. An unknown `type` reads as `text`, an unknown `format` as a plain number, and a status option with an unknown `group` is in `todo`.
- A view that names a property the database doesn't have, an unknown operator, a value its operator can't take, such as `within: next_year`, or an unknown `type` shows without that part, with a short notice in its place saying what and why. A condition naming an unknown property stays in the file when the view is saved from the app; one with an unknown operator is left out.
- A repeat without `template` or a known `every` is left out.
- A file that doesn't read as YAML shows as an empty database with a notice until it is fixed.

Every write of a `database.yaml`, by the app or an agent, goes through the same reader first: a text that doesn't read as YAML is never written. An agent's write may also not add a problem the file didn't have, such as a view naming a property the database doesn't have; it is refused with the message the app's notice shows, naming the file and the view. The person's edits can make a view stale, such as changing a property's type a view filters by, and the view then says so.

### Relations

- **Storage.** A relation lives in the row that declares it: `Pillar: "[[Health]]"`, or `Pillars: ["[[Health]]", "[[Career]]"]`.
- **Target.** `database:` names the target database by folder path, or by folder name when only one database has it.
- **Link targets.** A link names a row of the target database by its file name, `[[health]]`, or by more of its path, `[[pillars/health]]`, else by its title, matched as names compare: NFC and case folded, accents kept. Kioku writes a row's file name. `#heading` and `|label` after the target are kept and ignored.
- **The other side.** `reverse: Goal Outcomes` adds a computed property with that name to the target database. It lists every row linking there, by title. A property the target declares itself wins over a reverse one with its name. Editing either side writes to the row that declares the relation, so the same link is never stored twice: adding a link from a pillar to a goal writes `Pillar` in the goal's file. Other frontmatter lines stay as written.
- **Renames.** Renaming, retitling or moving a page in Kioku rewrites every link to it that would no longer name it, in frontmatter and in page text, in the same operation, so the next version holds both, and every link the change would point at another page or at more than one. A link in a relation names a row of the relation's database first. A link that still names its page stays as written. Renaming a folder rewrites links to the pages in it, links to it when it is a database, such as a full-page database's link line, and when it holds databases, `database:` in every `database.yaml` and in ` ```kioku-view ` blocks, by the database's folder path. A file with a change from outside Kioku that waits for review gets the new links too but stays waiting, and a page or folder holding such a change can't be renamed until it is reviewed. _Planned:_ a rename made outside the app shows under review with an offer to update the links.
- **Date matches.** A relation can match by date instead of storing links: `match_date: Date`. It links each row to the target rows whose period contains the first day of this row's `Date`. A target row's period is its title when that is a period (`2026-W48`, `2026-11`, `2026-Q4`, `2026` or `2026-11-27`), otherwise its database's first `date` property, a day or a range. With this, weekly reviews find their month, quarter and year without anyone editing a template. Date-matched relations can't be edited, but they can have a `reverse:`.

### Rollups and formulas

```yaml
- name: Workouts
  type: rollup
  relation: Days
  property: Workout
  function: checked # count, count_values, sum, average, min, max, checked, unchecked, percent_checked, show
- name: Weekday
  type: formula
  formula: formatDate(prop("Date"), "dddd")
```

A rollup reads `property` of the rows linked through `relation`, which can be a relation, a reverse side or a date match. `count` counts the linked rows, `count_values` their non-empty values (list items one by one), `sum`, `average`, `min` and `max` use the numbers (`min` and `max` also dates), `checked` and `unchecked` count checkboxes, `percent_checked` is a number from 0 to 1, and `show` lists the values. `property: Name` reads the related rows themselves, so `show` of `Name` lists them as pages, like the relation does, and the app shows them as page chips.

Formulas are written as in Notion, in its formulas 2.0 with the older forms it still reads:

- property values: `prop("Name")`, including rollups, other formulas and the title as `prop("Name")`, and a related row's as `current.prop("Done")`
- numbers (`1.5`, `1e3`), text in quotes, `true`, `false`, lists `[1, 2, 3]`, and comments `/* … */`
- arithmetic `+ - * / % ^`, where `+` joins text; comparisons `== != < > <= >=`; `and`, `or`, `not` (or `&&`, `||`, `!`); `condition ? then : else`
- every function also as a method on its first argument: `prop("Name").upper()` is `upper(prop("Name"))`
- `let(name, value, body)` and `lets(a, 1, b, 2, body)` name values; in `map`, `filter` and the other functions taking an expression per item, `current` is the item and `index` its position from 0

The functions, with Notion's semantics:

| Kind    | Functions                                                                                                                                                                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Logic   | `if`, `ifs(c1, v1, c2, v2, …, else)`, `and`, `or`, `not`, `empty`, `equal`, `unequal`, and the older `larger`, `largerEq`, `smaller`, `smallerEq`                                                                                                                              |
| Numbers | `add`, `subtract`, `multiply`, `divide`, `mod`, `pow`, `unaryMinus`, `unaryPlus`, `abs`, `ceil`, `floor`, `round(x, places)`, `sqrt`, `cbrt`, `exp`, `ln`, `log10`, `log2`, `sign`, `min`, `max`, `sum`, `mean`, `median`, `toNumber`, `pi`, `e`                               |
| Text    | `length`, `substring(text, start, end)`, `slice`, `contains`, `test`, `match`, `replace`, `replaceAll`, `lower`, `upper`, `trim`, `repeat`, `padStart`, `padEnd`, `format`, `concat`, `join(list, separator)`, `split`, and `link`, `style` and `unstyle`, which keep the text |
| Dates   | `now`, `today`, `minute`, `hour`, `day` (1 for Monday to 7), `date`, `week` (ISO), `month` (1 to 12), `year`, `dateAdd`, `dateSubtract`, `dateBetween`, `dateRange`, `dateStart`, `dateEnd`, `timestamp`, `fromTimestamp`, `formatDate`, `parseDate`                           |
| Lists   | `at`, `first`, `last`, `slice`, `concat`, `sort`, `reverse`, `unique`, `includes`, `find`, `findIndex`, `filter`, `some`, `every`, `map`, `flat`, `count`                                                                                                                      |
| People  | `name`, as people are their names; `email` is empty                                                                                                                                                                                                                            |

- `empty` is true for no value, `""`, `[]`, `0` and `false`, as in Notion.
- `round` rounds halves up, so `round(-4.5)` is -4, and takes negative places: `round(1234, -2)` is 1200.
- `toNumber` reads the number text starts with, `true` as 1 and a date as its milliseconds since 1970.
- `format` and `+` with text write a number as it is, a date as "November 29, 2026" or "November 29, 2026 9:30 PM", a range with `→`, and a list with `, `.
- `dateAdd`, `dateSubtract` and `dateBetween` take `years`, `quarters`, `months`, `weeks`, `days`, `hours`, `minutes`, `seconds` and `milliseconds`. Adding months keeps the day, or takes the month's last; `dateBetween(a, b, unit)` is a minus b in whole units, counted toward zero.
- `test`, `match` and `replace` take regular expressions, and `replace` writes groups as `$1`.
- `formatDate` takes Moment's tokens, as Notion does: `YYYY`, `YY`, `Q`, `MMMM`, `MMM`, `MM`, `M`, `DD`, `Do` (29th), `D`, `DDDD` (day of the year), `dddd`, `ddd`, `dd`, `d` (0 for Sunday to 6), `E` (1 for Monday to 7), `WW` and `W` (ISO week), `ww` and `w` (weeks from Sunday, week 1 holding 1 January), `HH`, `H`, `hh`, `h`, `A`, `a`, `mm`, `m`, `ss`, `s`, `X` and `x` (seconds and milliseconds since 1970), and `L` (11/29/2026), `LL`, `LLL`, `LLLL` and `LT`. Text in `[brackets]` stays as written.
  An empty number counts as 0 in arithmetic, and dividing by zero gives an empty value, so `Progress` stays empty until a goal is set. Rollups can read rollups and formulas of the related rows. A property that depends on itself, directly or through other databases, and a formula that doesn't parse are errors shown in the cell, never failures of the query.

### Views

```yaml
views:
  - name: Inbox
    type: table # table, board, list or gallery
    filter:
      any:
        - property: Status
          is_empty: true
        - property: Name
          contains: '<<'
    sort:
      - property: Priority
        order: descending
    group_by:
      property: Bundle
      hide_empty: true
    columns: [Status, Priority, Pillar] # shown properties in order, default all
    wrap: [Pillar] # columns whose text wraps onto more lines
    open: center_peek # side_peek (default), center_peek or full_page
    widths: # columns dragged to a width, in px
      Name: 280
      Pillar: 140
    calculate: # the table's foot, by property
      Name: count
  - name: Pipeline
    type: board
    group_by:
      property: Status
      hidden: [Done, null] # columns left out, null for rows without a value
      sort: descending # manual (default, option order), ascending or descending by name
      colors: false # columns without their options' colors
    columns: [Priority] # on each card
    order: [Fix the gate, Order tiles] # order of cards dragged or added in a column, while there is no sort
  - name: Moodboard
    type: gallery
    preview: content # cover, content, none or a files property's name
    card_size: large # small, medium (default) or large
```

`type` is the layout: a table, a board of cards in a column per group, a list with one line per row, or a gallery of cards. `columns` lists the shown properties in order, reverse sides included; in a board and a gallery they are the properties on each card. `wrap` lists the columns, `Name` for the title, whose text and options wrap onto more lines in a table. `open` is where a row opens from the view, Notion's "Open pages in": a side peek beside the view, a center peek over it, or the full page; ⌘-click opens the full page in a tab either way. `widths` keeps the width in px of each table column whose edge was dragged, `Name` for the title, as Notion keeps them per view; a column without one takes a width by its type, and dragging writes only that column's line. `calculate` is a table's foot, Notion's Calculate: a function by property name, `Name` for the title, such as `Hours: sum`, worked out over every row the view matches. `count`, `count_values`, `empty` and `not_empty` take any property, `sum`, `average`, `min` and `max` a number, and `checked`, `unchecked` and `percent_checked` a checkbox. Without `columns` a table shows every property, a list or board the first three and a gallery the first four. A column naming no property doesn't show, and the view's Properties menu says which. Grouping works in every layout.

**Galleries.** `preview` is Notion's Card preview, the picture at the top of each card: `cover`, the row's `cover:`; `content`, the first image in the row's text, else its first lines; `none`; or the name of a `files` property, whose first image shows. Without it a card shows its cover where it has one and its content where not, since an import can't tell which Notion's view showed. Every card but with `none` has the picture's place, empty where a row has nothing to show, as in Notion. `card_size` sets how wide the cards are and how tall their picture.

**Boards.** A board's columns are its `group_by` groups, with their counts and option colors, the column without a value last, as Notion's "No Status" is. Unlike Notion's, that column is left out while it is empty, unless `show_no_value: true` keeps it, and `hide_empty` leaves out every empty one. Without `group_by`, a board groups by the first status property, else the first select, and with neither shows one column. `hidden` in `group_by` lists the values whose columns the board leaves out, `null` for the column without a value; they show in a drawer at the board's end. Dragging a card to another column sets the grouping property, for a select, status, multi-select or checkbox: a multi-select swaps the value of the column it left for the new one. A card with several options of a multi-select shows in each of their columns, like Notion's, and each column counts its own cards. `order` lists row titles in the order cards were dragged into, and a card added with a column's New last among its column's, as Notion keeps it where it was typed: these come first in each group, the rest after them in the usual order. It applies while the view has no sort, so within a column a card is only dragged while there is none. A title that no longer names a row is skipped.

**Filters.** `filter` is a list, and rows must match every item. An item can instead be `any:` or `all:` with its own list, nested to any depth. Each condition names a `property` and one operator:

| Operator                                         | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `is`, `is_not`                                   | equal, without case or accents. `is_not` keeps empty rows. On a multi-select or relation, `is` means `contains`.                                                                                                                                                                                                                                                                                                                                                                 |
| `contains`, `does_not_contain`                   | text contains; a multi-select, relation or `show` rollup has the value as an item. For a relation the value is a row's file name or title, its path from the root with or without `.md`, or `this`, the page showing the view. `does_not_contain` keeps empty rows.                                                                                                                                                                                                                                                                       |
| `starts_with`, `ends_with`                       | text, without case or accents                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `above`, `below`, `at_least`, `at_most`          | numbers: >, <, ≥ and ≤                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `after`, `before`, `on_or_after`, `on_or_before` | dates, by day: a `YYYY-MM-DD` day, or `today`, `yesterday` or `tomorrow`, which move with the person's day. `is` takes these days too. A range compares by its first day.                                                                                                                                                                                                                                                                                                        |
| `between`                                        | dates from `start` to `end`, both included, each a day as above: `between: { start: 2026-12-01, end: today }`. A range matches when it overlaps.                                                                                                                                                                                                                                                                                                                                 |
| `is_empty: true` / `false`                       | empty or not, for every type; an unchecked checkbox and a relation without links are empty                                                                                                                                                                                                                                                                                                                                                                                       |
| `in_group`                                       | a status group: `todo`, `doing` or `done`                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `within`                                         | a relative period: `today`, `yesterday`, `tomorrow`, `this_week`, `last_week`, `next_week`, `this_month`, `last_month`, `this_quarter`, `last_quarter`, `past_7_days`, `past_30_days`, `past_90_days`, `next_7_days`, `next_30_days`, `this_year`, `past_year`. Weeks start on Monday and quarters in January, April, July and October. "Past" and "next" periods include today, and `past_year` starts the day after the same day a year ago. A range matches when it overlaps. |

`is`, `is_not`, `contains` and `does_not_contain` also take a list of values, like the options ticked in Notion's filter: `is: [Reading, Done]` matches either, and `is_not` or `does_not_contain` with a list matches none of them.

```yaml
filter:
  - property: Date
    on_or_after: today # today and later
  - property: Date
    within: next_30_days
```

Filters on rollups, formulas, reverse sides, date matches and created or edited times work like filters on stored values. A filter without a value yet, such as `is: null` just added in the app, doesn't hide anything and isn't a problem in the file.

In the app, plain conditions show as Notion's chips under the view's tabs, and `any:` and `all:` groups as one "advanced filter" chip of rules. `this` without a page showing the view, as in the database's own table, doesn't hide anything either.

**Sorts.** Sorts apply in order. Select and status sort by option order. Empty values sort last in either direction. Computed values sort like stored ones.

**Groups.** `group_by` orders rows by group and reports each group's count: options in their order, then other values by text, then rows without a value. `sort: ascending` or `descending` orders the groups by name instead, rows without a value still last. Without `hide_empty`, every option shows, also without rows. A list property groups by its first item. `group_by: Status` is short for `group_by: { property: Status }`, and `group_by: none` groups by nothing.

### Templates

Database templates work like Notion's. The menu next to New lists them, "Empty page" and "New template"; each has a ⋯ menu with Set as default, Edit, Duplicate, Delete and Repeat.

- **Where they live.** Templates for a database are pages in its `_templates/` folder, `trips/_templates/daily.md`, and move with the database. As in Notion, they are reached from the database's New menu: the sidebar and ⌘K leave them out, and a link to a template opens it. A template's frontmatter presets the new row's properties, and its body becomes the row's body. Its page says "You're editing a template in <database>" and shows the database's stored properties as the presets; relations and computed values belong to each row and don't show there.
- **Settings.** `templates:` in `database.yaml` names the default template and the ones that repeat. Renaming a template in the app follows it there; deleting one drops it. Renaming a property or an option of the database renames it in its templates too, like in its rows.

  ```yaml
  templates:
    default: daily # New starts from <database>/_templates/daily.md
    repeat:
      - template: Daily
        every: day
      - template: Weekly review
        every: week
        on: [monday] # or several days
        at: '08:00' # optional, from the start of the day otherwise
      - template: Monthly review
        every: month
        on: 1 # the day of the month, the last day in a shorter month
        title: 'Review {{month}}' # optional
      - template: Weekly review
        every: week
        title: '{{start:DD.MM}} - {{end:DD.MM}}' # 23.11 - 29.11
  ```

- **Default.** New starts from `default`, or an empty page without one. As in Notion, a template titled `@Today` gives the page New makes the day's name and title, `2026-11-28`, with `-2` when the name is taken, and the day in the database's first `date` property; when it repeats, New opens the day's page its repeat makes. Another template starts the page untitled, for its title to be typed. `default_template: <name>` at the top level reads as the default too, and moves into `templates:` the first time the default is set in the app. The values the shown view filters for win over the template's.
- **Starting from a template.** A row page with no text, such as a new empty row, lists the database's templates under its properties: "Press Enter to continue with an empty page, or pick a template". Picking one gives the page the template's text and the presets it has no value for.
- **Repeating.** `every` is `day`, `week`, `month`, `quarter` or `year`. Kioku makes each repeat's page for today or the current period when it is due and the page isn't there yet: when the workspace opens in the app, at the next due moment and when the window gets focus, and before an agent's tool call through `kioku mcp`, at most once a minute. These pages are the person's own, not the agent's. A week's page is due from the latest `on` day of the week so far, a month's from its `on` day, a quarter's and a year's from their first day, each from `at` that day. Missed days and periods aren't made up for. The page is named by `title`, by default `{{date:iso}}`, `{{week}}`, `{{month}}`, `{{quarter}}` or `{{year}}`, and the database's first `date` property is set to the day, or to the period as a range: Monday to Sunday for a week, the first to the last day of a month, quarter or year. The page's `title:` is the filled-in `title`, and its name the title's slug, so "30.11 - 06.12" is `30-11-06-12.md`. Each device remembers the occurrences it made, in `repeats.json` among Kioku's [local records](versions-and-sync.md#local-records), so a page deleted after it was made doesn't come back.
- **The period's page.** A period's page is the row whose date property starts on the period's first day, the day itself for a day and Monday for a week, whatever its name: a title like "01.12 - 07.12" comes back every few years, and a page may be renamed, such as "30.11 - 06.12 <<" while its review is open. A page at the period's name with no date counts too. A page there, such as one synced from another device, is left as it is; a new one whose name an older period's page has gets `-2`. Repeats, ⌘J, `create_from_template` and links to a period's page all find it this way.
- **Today's page.** ⌘J, and "Open today's page" in ⌘K, open today's page of the first template that repeats every day, without a caret, as any page opens. Before its repeat makes it, such as before its `at`, the page opens from the template and is written on its first edit.
- **From agents.** `create_from_template` in `kioku mcp` makes a row the way New does, from the named template or the default. For a template that repeats and no `title`, it makes the page for today, or the day `at` names, as the repeat would, named and dated by the day or period; a page already there is left as it is. With a `title`, it makes a row of that title, named by its slug with `-2` added when the name is taken.
- **Variables.** `{{date}}` (27 November 2026), `{{date:iso}}` (2026-11-27), `{{weekday}}`, `{{week}}` (2026-W48), `{{month}}` (2026-11), `{{quarter}}` (2026-Q4), `{{year}}` (2026) and `{{title}}` fill in when a row is created, in frontmatter and body, from the day it is made for. `{{start}}` and `{{end}}` are the first and last day of the page's period, the repeat's week, month, quarter or year, or the day for a template that doesn't repeat. Unknown ones stay as written. In frontmatter a variable needs no quotes: `Date: {{date:iso}}` is read with the variable as text and filled in after, and a value that would read differently once filled in, such as a title `Plan: Q4`, is written quoted. The template's comments and the form of its other values stay.
- **Date formats.** `{{date:…}}`, `{{start:…}}` and `{{end:…}}` format their day with the tokens of Notion's `formatDate`, Moment's in English: `YYYY`, `YY`, `Q`, `MMMM` (November), `MMM` (Nov), `MM`, `M`, `DD`, `D`, `Do` (30th), `dddd` (Monday), `ddd`, `WW` and `W` (the ISO week) and the rest that formulas take. In a format, text in `[brackets]` is kept as written, as is any character that is no token. `{{start:DD.MM}} - {{end:DD.MM}}` names a week "30.11 - 06.12", `{{start:MMMM YYYY}}` a month "December 2026" and `KW {{date:W}}` a week "KW 49".
- **Links to a period's page.** `{{day:title}}`, `{{week:title}}`, `{{month:title}}`, `{{quarter:title}}` and `{{year:title}}` in a relation's preset are the full path of the related database's page for that period, see "The period's page", as writers write links, so a daily template's `"*Week": "[[{{week:title}}]]"` links each day to its week. When the page isn't there yet, it is made with the row, as that database's repeat by the period makes it, or else from its default template and named like a repeat without `title`, so the day's week is there from the week's first day even before its own repeat is due. A page that link makes doesn't make the pages its own links name. ⌘J's page before its repeat made it names the week's page it would be.
- **This page.** A ` ```kioku-view ` block in a template that filters on `this` keeps the word `this`, so it means the new page.

### Wrapper pages _(planned)_

A Notion database often sits on a page that introduces it with text and linked views. The planned convention is a page next to the folder with the same name, `Pillars.md` beside `Pillars/`, shown above the database's table. The Notion importer writes a wrapper page's text that way, see Imports.

## Settings

`kioku.yaml` at the workspace root is optional, and starts with `$kioku: workspace@1` when Kioku makes it, see Format versions. Daily and weekly pages come from repeating templates, see Templates. A new workspace starts with a `Journal` database whose Daily template repeats every day and a `Reviews` database whose Weekly review repeats every Monday.

`favorites:` lists the pages and databases in the sidebar's Favorites, in order: pages by file path and databases by folder. The star in a page's top bar adds and removes them, and dragging in the sidebar adds and reorders them, keeping the file's other keys and comments. Renaming or moving a page or folder in the app updates the list.

`order:` lists the names at the top level in the order the sidebar shows them, like a page's `order:` for its subpages, see Pages.

`name:` names the workspace in the sidebar and Settings, in place of its folder's name. Settings writes it, keeping the file's other lines.

`properties:` types the properties of pages outside a database by name, for every page that has one, as Obsidian does for a vault. An entry is a type, or a type with a select's or multi-select's options in order, each a name or `{ name, color }` as in `database.yaml`. Kioku writes an entry when a type is picked in Add a property or a property's menu, and an option when one is made in a select's picker; a name without one is typed by its value, see Pages.

```yaml
properties:
  Due: date
  Mood: { type: select, options: [Good, Okay, { name: Bad, color: red }] }
```

The person's own settings, such as the theme, never go here; they stay on the device, see [the decision](decisions/personal-settings-on-the-device.md).

```yaml
name: Garden notes
favorites:
  - LifeOS.md
  - Projects
order:
  - LifeOS
  - Projects
  - Archive
```

## Embedded views

Any page can show a view of any database. This is Notion's linked database view.

````md
```kioku-view
database: Daily Tracking
view: This week
filter:
  - property: Daily
    contains: this
group_by:
  property: Status
  hide_empty: true
columns: [Status, Energy]
```
````

- `database` is the database's folder path, or its folder name when only one database has it.
- `view` names a saved view. Without it, the block shows all rows, laid out as the database's first view that filters none out, when it has one.
- `filter` adds to the saved view's filter. `sort`, `type`, `group_by`, `columns` and `order` replace the view's, for this block only, and are written as in views. `widths` sets columns' widths for this block over the view's. `group_by: none` turns the view's grouping off, and `columns: []` hides every property.
- `this` is the page that contains the block.
- `limit` is how many rows the block shows before "Load more", which adds as many again, like Notion's load limit; without it the block shows 10, so a page with several big views opens fast. In the app the menu beside "Load more" sets it to 10, 25, 50 or 100.
- In the app the block shows the database's name as a heading, which renames the database, its views as tabs, and the rows with New and "New page" at the end. A table's header has the same menus, `+` and column edges as the database's page. Its filter and sort chips stay hidden until its Filter or Sort is clicked, a table wider than the page's column scrolls sideways, and in a narrow column its Filter, Sort, Group and Properties fold into one View settings menu and New becomes "+". Choosing another view, or changing the filter, sort, grouping or shown properties, rewrites only this block's YAML and keeps its other keys and comments. Only what changed is written, and a sort, grouping or set of columns that matches the view's again is removed from the block. "Database view" in the `/` menu adds one after asking for the database.

**Tabs.** A block can hold several views as tabs, like a Notion linked view with tabs. `tabs:` lists them, each with the keys above and `name:`, its label; a tab without `database:` shows the block's.

````md
```kioku-view
database: Tasks
tabs:
  - name: Today
    view: Today
  - name: Board
    type: board
    group_by: Status
  - name: Reading
    database: Reading list
    filter:
      - property: Status
        is: Reading
```
````

- A tab without `name:` is called by its `view`, else by its database. Two tabs with one name show as `Board` and `Board 2`.
- Besides `database:`, keys at the top of a block with `tabs:`, such as `filter:`, apply to no tab.
- In the app the tabs show where a one-view block shows the database's saved views, and a click switches them, as on the database's page. Which tab shows is remembered on the device, for the page and the block's tab names, and never written. The filter, sort, grouping and shown properties of the shown tab are written into that tab only.
- A block of one view stays as it is: it has no `tabs:`, and its tabs are the database's saved views.

Other Markdown tools show the block as code, so nothing is lost outside Kioku.

## Imports

Importers write the format above: every page with its `title:`, named by its title's slug, databases as folders with their `title:` in `database.yaml` and their templates in `_templates/`, links by full paths and attachments by their slugs. The Notion importers, in the [`kioku-interop`](../crates/kioku-interop/README.md) crate, add these conventions. The import through Notion's API follows the same layout and names, and reads what the export leaves out from Notion itself, see [moving from Notion](moving-from-notion.md#through-notions-api):

- **A page with children** is `name.md` with its children, and the files it embeds, in the folder `name/` beside it. A page and a folder of the same name are claimed together, so neither gets a `-2` alone. The import through Notion's API writes the children's order in Notion, their place in the page's content, as the page's `order:` where it isn't their order by title. A template's children go in the folder beside it in its database's `_templates/`.
- **A page that only holds a database**, like the wrapper pages of a PPV setup, becomes the database folder `name/`, titled like the page, and its text, if it has any beyond the database, stays as `name.md` beside it. A database page's own text goes there too.
- **Names** are the slugs of titles, as the app names pages, and a name taken, as names compare, gets `-2`, `-3`, also against what the workspace held before. Databases and properties lose a trailing ` (DB)`, a common Notion naming for databases and the relations to them, unless another property of the database already has that name. A property called Name or Title is `Name (Notion)` or `Title (Notion)`, since Name is the row's title and `title` its key.
- **Two-way relations** are stored on the side whose rows have fewer links on average, with the other side as `reverse:`. On a tie, the side whose database folder and property name sort first is stored. The stored side gets the links of both, in case they disagree.
- **Layouts** aren't in Notion's export: neither the CSVs nor the pages say whether a view was a board, a gallery or a table, or what a board grouped by. Imported views are tables; set `type: board` to bring a board back.
- **Embedded views** name the database Notion's linked view showed and its sort. A filter is only written when the property it names is a relation to the page showing the view, as `contains: this`; other filter properties are listed in a YAML comment. The import through Notion's API writes the views' filters, and one on a relation naming a row names it by its full path, `contains: work/tasks/write-report`, as a link would.
- **Callouts**, which Notion exports as `<aside>` html, become `> [!kind]` callouts without a title, written as the editor writes them. Their first emoji stays their emoji: one that means a kind, such as ⚠️ for `warning` or ⛔ for `caution`, sets the kind, and an emoji other than the kind's own is kept as `{icon=…}`. Notion's default 💡 is a plain `> [!note]`, and 🌱 is `> [!note] {icon=🌱}`.
- **Date mentions**, which Notion exports as the date it shows, such as `@December 2, 2026`, `@December 2, 2026 9:30 AM` or `@December 1, 2026 → December 5, 2026`, become `@2026-12-02`, `@2026-12-02T09:30` and `@2026-12-01/2026-12-05`. Relative ones, `@Today`, `@Yesterday`, `@Tomorrow`, `@Last Monday` and `@Next Friday`, are read from the day of the export, which the zip records; an extracted folder doesn't, so there they stay as written. Mentions in code stay as written.
- **Toggles**, which Notion's export writes as bullets, become `:::toggle` where the export tells them apart. It writes a toggle as `- Title`, a line holding only the indent, then the toggle's blocks. It writes a bullet's own blocks the same way unless the first of them is a list item, which then follows on the next line. So a bullet followed by a blank line and a list is a toggle; one followed by a blank line and text, an image or a callout can be either, and stays a bullet. Toggle headings are exported as plain headings with their blocks after them, so they stay headings. The toggles are written through `kioku-markdown`'s writer, and the report counts them.
- **Daily pages** titled with only a mention of their day, such as `@December 30, 2023`, are titled and named by the day, `2023-12-30`, like the pages a daily template makes, and links to them follow.
- **When pages were made.** The import through Notion's API writes each page's and row's `created:` from Notion's `created_time`, see Pages, except for templates and rows of a database with a property of that name.
- **Daily templates.** Notion's API doesn't say when a template repeats. The import through it sets `repeat:` for a database whose default template, or only one, is titled @Today and that has a date property, by the first word of the database's or template's name that names a period: Daily, Day or Journal repeats every `day`, Weekly every `week`, Monthly every `month`, Quarter every `quarter`, Annual or Yearly every `year`. Names that say none get no repeat. A database such a one relates to whose name says a longer period and that has a date property repeats too, from its default template or its only one whatever its title, such as the weekly reviews a daily's `*Week` links to. A relation from a repeating @Today template's database to another that repeats by the same or a longer period is preset in the template to that period's page, `"[[{{day:title}}]]"` for a daily's tracking and `"[[{{week:title}}]]"` for its week, as Notion's automations or the person link them. A repeat's `title:` is read from the database's rows: when more than half of its latest ten rows by date share one shape of title, such as "23.11 - 29.11", where marks after the last letter or digit such as a trailing ` <<` don't count, new pages are named the same way, `{{start:DD.MM}} - {{end:DD.MM}}`; otherwise, and when the shape is Kioku's own such as `2026-11-30`, there is no `title:`. The report lists each repeat, link and title it set, and the repeats whose rows share no shape.
- **Files, bookmarks and embeds.** The import through Notion's API writes a PDF, audio or uploaded video block as `![name](page/file.pdf "caption")` when its file ends in an extension Kioku shows, and otherwise, like a file block, as a row, `[name](page/file.zip "caption")`. A bookmark or link preview becomes a ` ```kioku-bookmark ` and an embed a ` ```kioku-embed `, each with `url:` and `caption:` only, since the import fetches nothing beyond Notion; a video Notion embeds from YouTube, Vimeo or another site that isn't a video file is a ` ```kioku-embed ` too.
- **When pages were last edited.** The import through Notion's API sets each page's file modification time to Notion's `last_edited_time`, which ⌘K ranks by, until the page is edited.
- **Option colors** aren't in Notion's export, neither in the CSV nor in the row pages, so imported options get colors picked from their names. Setting `color:` in `database.yaml` brings Notion's back.
- **The report**, `imported-from-notion.md` at the root, titled "Imported from Notion", lists counts, each database's inferred types, left-out properties and links that couldn't be resolved.

## Agents

`AGENTS.md` at the workspace root tells agents how the workspace is organized and how to change it. Agents change files through `kioku mcp` with the same rules as the app, and the agents' changes not in a version yet are recorded in `attribution.json`, see [agents](agents.md).

## Versions

A version is an ordinary git commit on the workspace's current branch. A version of agents' files carries a `Kioku-Agent:` and a `Kioku-Session:` trailer for each agent. When versions are made and how they sync is in [versions and sync](versions-and-sync.md).

## Format versions

The YAML files Kioku reads name their format with a `$kioku:` key at the top: `$kioku: database@1` in a `database.yaml` and `$kioku: workspace@1` in `kioku.yaml`. The workspace's version covers every page, so pages and rows carry none. See [the decision](decisions/format-versions.md).

- **Written on create.** Kioku writes the tag when it makes the file: a new workspace's databases, a Notion import, the first favorite, and an agent's `create_page` of one of these files, unless its text has a tag.
- **Untagged is current.** A file without a tag, and a workspace without `kioku.yaml`, read as the current version, so files written by hand need nothing. A tag naming another kind of file, or without a version number, reads as the current version and is listed as a diagnostic.
- **Newer versions.** A file whose version is newer than this build of Kioku knows is read as well as it can be and never written: the database shows a notice, "This database is in a newer format, database@2, than this version of Kioku reads, so it can't be changed here. Update Kioku to change it.", and every write of the file is refused with that message, the person's and agents' alike. A `kioku.yaml` in a newer version refuses every write in the workspace the same way.
- **Versions and the update step.** Every family, `workspace`, `database` and `view`, is at version 1, and `kioku_format::versions` holds each one's migrations, none yet. An update step comes with the first breaking change after release: one explicit step the person runs, which moves every older file through its migrations and becomes one version Restore undoes. Workspaces from before this format aren't converted.
