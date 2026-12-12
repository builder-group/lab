# Kioku workspace format

This is the normative spec of a Kioku workspace: a folder of pages and databases, how its files and folders are named, a page's title and frontmatter, databases with their properties, views and templates, which page a link names and where paths start, the format's versions, its reserved names and the workspace's settings. A page's body is the [body spec](../kioku-markdown/SPEC.md). How a reader takes files other tools made, without `title:`, with other names, or with short and title links, is in [COMPATIBILITY](COMPATIBILITY.md).

## 1. Conformance

- **Levels.** A reader needn't support every view, as the [body spec](../kioku-markdown/SPEC.md#the-idea) says of a page:
  - **Views** are a table or a list, its columns, filter and sort (sections 7.1 to 7.3, 7.5 and 7.6). What a view sets beyond that, such as another layout or groups, is kept as written and shown as a plain table.
  - **Computed** are rollups and formulas (7.4). A reader without them shows their columns as not worked out, and a filter or sort by one as a condition it doesn't read (7.1).

  [views/](views/README.md) has views with the rows each must show, to test a reader by.
- MUST, MUST NOT, SHOULD and MAY, a **writer** and a **reader** are as the body spec's section 1 defines them. A writer writes what this spec says, and a reader also reads what COMPATIBILITY names.
- **Unknown things are kept.** A reader keeps a frontmatter key, a key in Kioku's YAML files, and a file or folder it doesn't know, as written. A writer that changes a file MUST NOT drop them.
- **Examples.** Each example is a fenced block after an anchor, here and in COMPATIBILITY, so a test can extract it. A `Workspace:` line after it may list the pages around it, each path with its title in quotes.
  - `ex-…` marks what a writer writes. The `Writes:` line after it says from what.
  - `read-…` marks input a reader reads. The `Reads:` line after it says how, in statements separated by `;`.

## 2. Files and folders

- A workspace is a folder, usually a git repository. Its `kioku.yaml` at the root is the workspace's manifest: its format's version (section 9) and the settings its people share (section 11). A workspace without one is in version 1 and has no settings.
- A page is a UTF-8 file whose name ends in `.md`, in any letter case. Its body is by the body spec.
- A file or folder whose name starts with `.` isn't part of the workspace.
- The root folder `.kioku/` is reserved for files the workspace shares beyond its pages, never one person's state. `.kioku/apps/<id>/` holds the workspace's apps (section 12); the rest of `.kioku/` is reserved for a later version, such as themes.
- **Subpages.** A page's subpages, databases and attachments live in the folder of its file name, `garden-plan/` beside `garden-plan.md`.
- **A folder that is both.** A folder holding a `database.yaml` is a database. A page beside it with the same name is that database's page, shown with it, and has no subpages of its own.
- **Moves.** Moving or renaming a page's file, or any folder, moves the folder of its name with it and rewrites every reference that names what moved (section 8). It also rewrites the moved page's own relative paths that lead outside it.

## 3. Names

Every file and folder a writer names is a slug, and the names people see are data: a page's title in its `title:`, a database's in its `database.yaml`.

- **The slug** of a title, by its words with its days as written (section 4), or of an attachment's name without its extension, is made when the file or folder is made, and again when its title changes:
  1. Apply NFC and Unicode's simple lowercase mapping.
  2. Keep the characters of the general categories L, M and Nd. Turn every other character into `-` and runs of `-` into one, drop `-` at the ends, and apply NFC again.
  3. Cut the name to 100 bytes at a character boundary, and drop `-` at its end. A name left empty is `untitled`.
  4. When the name clashes, add `-2`, or `-3` and so on. A page's name is its file name without `.md`, and it holds the folder of that name too. So a name clashes with any file or folder in the same folder whose name, without `.md`, equals it, and with Windows' `con`, `prn`, `aux`, `nul`, `com0` to `com9` and `lpt0` to `lpt9`.
  5. An attachment's extension follows, lowercased: `beach-day.png`.
- **Comparing names.** Two names are equal when they are equal after NFC and Unicode's simple case folding, wherever names are compared. Nothing folds accents, so `がっこう` and `かっこう` are two names.
- **The file name follows the title.** When a change of the title is made, not at each keystroke, the writer renames the page's file and folder to the slug of the new title, against which its own name doesn't clash, and in the same change rewrites every link, path and `order` that named them (section 2). A file renamed outside Kioku keeps its name until its title next changes.

| `title:` | File name |
| --- | --- |
| `Garden plan` | `garden-plan.md` |
| `Q1: plan` | `q1-plan.md` |
| `C# notes` | `c-notes.md` |
| `日本語のページ` | `日本語のページ.md` |
| `हिन्दी` | `हिन्दी.md` |
| `İstanbul` | `istanbul.md` |
| `2026-12-01` | `2026-12-01.md` |
| `@2026-12-01` | `2026-12-01.md` |
| empty | `untitled.md` |

"Garden plan" is `garden-plan-2.md` when `garden-plan.md` or `garden-plan/` is taken.

**Elsewhere.** GitHub and Obsidian list the slugs. GitHub shows `title` in the frontmatter's table. Obsidian shows it as a property, and its inline title is the file name.

## 4. Titles

- **The title** is the page's name as people see it, and a database row's Name. It is one line of the body's inline syntax, read and written as a line of text in a body is, holding text, [date mentions](../kioku-markdown/SPEC.md#71-date-mentions) and [page links](../kioku-markdown/SPEC.md#61-page-links). A writer escapes what would read as either by the body spec's [escaping](../kioku-markdown/SPEC.md#11-escaping), `\@2026-12-01` for the text. Every other inline form, such as emphasis, code or a span, is text in a title, as written: `title: Notes *draft*` is titled "Notes \*draft\*", the asterisks included, which a writer writes `Notes \*draft\*`.
- A writer writes it as `title:` in every page it makes, by section 6, so `title: "Q1: plan"` and `title: "@2026-12-01"` are quoted. An untitled page has `title: ""`, which a reader shows as "Untitled".
- A reader takes `title:` when the key is present, even if it is empty. A page without the key is another tool's, and COMPATIBILITY says where its title comes from.
- **The title isn't a block.** Changing it rewrites only the `title:` line, and every block of the body keeps its bytes.
- **Its words** are how a title reads as text, in a list, a tab, a file name, a link by title and a version's message: its text, a page link as its label, else as the words of the title of the page it names, whose own links read as their label or target, else as its target as written, and a date mention as its date. A reader shows the date in its words, as the body's mentions show, so on December 1, 2026 `@2026-12-01` shows as "Today". A file name, a link by title and the title order take the date as written, `2026-12-01`, a range's ends joined by ` → `, so they don't change as the days pass. A template's mention of the day a page is made from it, `@{{date}}`, reads as "Today".
- **A database's title** is `title:` in its `database.yaml`, and all of this holds for it too. Without the key it is the folder's name, as text.

<a id="ex-title-mentions"></a>

```md
---
title: "@2026-12-01"
---
```

Writes: the title with the words "2026-12-01", named `2026-12-01.md`

<a id="ex-title-link"></a>

```md
---
title: Review of [[van/wiring]] for @2026-12-01
---
```

Workspace: `van/wiring.md` "Wiring"

Writes: the title with the words "Review of Wiring for 2026-12-01", named `review-of-wiring-for-2026-12-01.md`

## 5. Frontmatter

The body spec says where frontmatter starts and ends. A page without keys has none.

- The YAML MUST be a mapping, written by section 6. A reader reads it as YAML 1.2 with the core schema. Frontmatter that isn't a mapping is kept, and none of its keys are read.
- **The page's own keys** say how the page looks or sorts. They aren't properties:
  - `title`: the page's title, on every page (section 4)
  - `icon`: an emoji, or an image's path relative to the page; a value with a `/` or a file extension is a path
  - `cover`: a built-in cover's name, `sand`, `dusk`, `sea`, `moss`, `ink`, `rose`, `sky` or `stone`, an image's path relative to the page, or an `https:` address
  - `cover_position`: where an image cover is cut, from `0`, its top, to `1`, its bottom, the middle without it
  - `order`: the names in the page's folder of subpages, pages without `.md`, in the order the sidebar shows them, matched as names compare (section 3). Listed names come first, and a name that names nothing there is skipped. The rest follow in title order, without case or accents, so `Évora` sorts among the E's, and equal titles by name; titles sort by their words with their days as written (section 4), so a title that is a day, `2026-12-01` or `@2026-12-01`, sorts as its text, as any other. A folder sorts by its page's title, else its name, a database by its title, and an untitled page by its name. A writer lists only what a place needs, the names the titles' order wouldn't put before it, and leaves the key out while that is nothing.
  - `created`: when the page was made, a day `2026-11-27` or a local time `2026-11-27T10:00`, written by an import from its source's record, or by a repeat (section 7.7). A reader takes it over anything else it knows of when the page was made, such as the version that added the file: a `created` property shows it, and rows sorts tie come in its order (section 7.5). A value that isn't one day or moment counts as none.
  - `full_width`: `true` for the full width, left out otherwise
  - `locked`: `true` while the page is locked, left out otherwise; it holds the person's edits in an app, not other writers
  - `aliases`: other names for the page, see COMPATIBILITY
  - `lang`: reserved for the page's language, a BCP 47 tag such as `en` or `pt-BR`. A reader keeps it and reads nothing from it yet.
- These are all the page's own keys without a `$`. A key a later version gives a page starts with `$` (section 10), such as `$id`, reserved for an id a page keeps through renames.
- Any other value of `full_width` or `locked`, such as `yes`, is off.
- `title` is always the page's own key, in a database too (section 7.2). In a database's row, a property of the database with one of the other names takes the key instead.
- **Properties** are every other key. A row's type comes from its database (section 7.2). A page outside a database takes the type the workspace's `properties:` gives it (section 11), else one by its value: `true` or `false` a checkbox, a number, `YYYY-MM-DD` a date, a web address a url, a list of page links a relation, another list a multi-select, and otherwise text. Such a page has only the types that need no database: `text`, `number`, `select`, `multi_select`, `date`, `checkbox`, `url`, `email` and `phone`.
- **Text** holds [date mentions](../kioku-markdown/SPEC.md#71-date-mentions) and [page links](../kioku-markdown/SPEC.md#61-page-links) among its words, as a title does, written as in a body: `Note: Call [[ana]] on @2026-12-04`. Nothing else in a text value is syntax, so it reads the same in any YAML reader: `*`, `_` and `C:\temp` are themselves. A `\` right before a date mention or a page link makes it text, `\@2026-12-04`, and only there do two, `\\`, read as one. Its words are read as a title's are (section 4). Values of every other type, a select's, a number's, a url's, an email's and a phone's among them, hold no mentions.
- **Order.** A writer writing frontmatter whole writes the page's own keys in the order above, then properties in their database's order, then other keys. A key added to existing frontmatter goes at its end.
- **Editing.** Changing a key rewrites only that key's lines. Comments, key order, other keys and the form of unchanged values stay as written.

<a id="ex-frontmatter"></a>

```md
---
title: Garden plan
icon: 🌱
Status: Planning
Due: 2026-12-04
Tags: [garden, spring]
Owner:
  - "[[ana]]"
  - "[[ben]]"
Note: "Plan: Q4"
---
Beds go in after the last frost.
```

Writes: its title and properties, one key at a time

<a id="ex-text-value"></a>

```md
---
title: Pond
Note: Call [[people/ana]] on @2026-12-04, *not* \@2026-12-05
Next: "@2026-12-07 at the latest"
---
```

Writes: its title and properties, one key at a time

**Elsewhere.** GitHub shows frontmatter as a table above the page. Obsidian shows it as the page's properties.

## 6. YAML values

These rules hold for frontmatter, Kioku's YAML files and the YAML of fenced blocks.

- **Types.** A value of a key whose type is a number, a date or a checkbox, by its property or by the block's schema, is written plain: `Due: 2026-12-04`, `Rating: 4`, `Done: true`. A property without a type takes it from its value, so its date is written plain too. A value of a list type, such as a relation, is always a list, also with one item. Every other value is a string, and the page's own keys `title`, `icon`, `cover`, `aliases` and `order` hold strings. A reader goes by the key's type, so `Done: "true"` on a checkbox property is checked, and a string-typed key reads its scalar's source text, so `title: 1.50` is "1.50".
- **Strings** are written plain unless YAML 1.1 or 1.2 would read them as something else, or not at all. Then they are written in double quotes. Such strings include:
  - a page link, `"[[ana]]"`, which would otherwise read as a list
  - a string starting with `@`, `` ` ``, `!`, `&`, `*`, `|`, `>`, `%`, `{`, `}`, `[`, `]`, `,`, `'`, `"`, `#`, or `-`, `?` or `:` before a space
  - a string starting or ending with a space, holding `: `, ` #`, U+0085, U+2028 or U+2029, or ending in `:`
  - a string YAML reads as another type, such as `yes`, `n`, `off`, `null`, `~`, `4`, `010`, `0x1F`, `1_000`, `.inf`, `2026-12-04` or `10:30`
  - the empty string, `""`
  - in a list written `[a, b]`, also a string holding `,`, `[`, `]`, `{` or `}`
- **Keys** follow the same rules: `"Due date: final": 2026-12-04`.
- **In double quotes,** only `"`, `\`, control characters and U+0085, U+2028 and U+2029 are escaped: `\"`, `\\`, `\t`, `\n`, else `\xNN` or `\uNNNN`. Everything else, emoji and other scripts included, is written as itself.
- **Text with line endings** is a block scalar: `|-`, `|` when it ends in one line ending, or `|+` when it ends in more, with an indentation indicator, as `|2-`, when its first line starts with a space.
- **Lists.** A list of page links, `order` and a new list in Kioku's YAML files are written one item per line, so a change of one item is one line, but for a property's `options` of names alone and a repeat's `on`, which are written `[a, b]`. Any other list is written `[a, b]`. A writer keeps the form of a list it changes. A reader reads either anywhere.
- A key without a value is written `Due:`.
- **Paths** in YAML, such as `icon`, `cover` or a block's `image`, are written as they are, never URL-escaped.

<a id="ex-yaml-values"></a>

```md
---
title: "2026-11-30"
Due: 2026-12-04
Rating: 4
Done: true
Answer: "yes"
Start: "10:30"
Note: "Plan: Q4"
Steps: |-
  Sand it

  Varnish it: twice
Tags: [garden, "b, c"]
Owner:
  - "[[people/ana]]"
Empty: ""
---
```

Writes: its title and properties, one key at a time

## 7. Databases and templates

- A database is a folder named by the slug of its title, holding a `database.yaml` (section 7.1). Its rows are the pages directly inside it, each a page whose properties are in its frontmatter. Its folder follows its title as a page's file does (section 3).
- Its templates are pages in the `_templates/` folder inside it: `trip/packing/_templates/daily.md`. No slug starts with `_`, so the folder never clashes with a row, and it moves with the database.
- **Naming a database,** as a view's `database:` does, uses its folder path from the workspace's root, `trip/packing`. A reader also takes the folder's name alone, `packing`, when only one database has it.
- **Rows.** A row's Name is its `title:`, and two rows may have the same one, since their file names differ (section 3). A row's frontmatter keys that its database doesn't name, such as those a page had before it moved in, are kept and aren't its properties.

### 7.1 The database file

`database.yaml` is a YAML mapping, written by section 6. Its keys:

- `title`: the database's title, read and written as a page's (section 4)
- `icon`, `cover` and `cover_position`: as a page's own keys (section 5), with paths relative to the database's folder
- `properties`: its properties in order (section 7.2)
- `page`: how a row's page shows them (below)
- `views`: its views in order (section 7.5)
- `templates`: its default template and its repeats (section 7.7)

A new database holds its title and one table view, so its only column is the title:

```yaml
title: Reading list
views:
  - name: Table
    type: table
```

- **A row's page** lists every property of its database, reverse sides (section 7.3) last, unless `page` says otherwise. Its three keys are lists of properties by name: `order`, the first properties on the page, the others after them; `hide_when_empty`, properties the page leaves out while the row has no value; and `hide`, properties it always leaves out, also when both name one. A name no property has is skipped. Views have their own `columns` and read none of it.

  ```yaml
  page:
    order:
      - Status
      - Due
      - Area
    hide_when_empty:
      - Due
    hide:
      - Area
  ```

- **Editing.** A writer changes only the lines of what changes: a new filter is its own few lines, and every other line, comments, key order, quotes and list style included, stays as written.
- **Reading what doesn't fit.** A reader reads the file tolerantly and says what doesn't fit, so a person can fix it:
  - a key it doesn't know, at the top, in a property, an option, `page`, a view or `templates`, is kept as written
  - a property without `name` is left out; an unknown `type` reads as `text`, an unknown number `format` as a plain number, and a status option with an unknown `group` is in `todo`
  - a view that names a property the database doesn't have, an operator it doesn't know, a value its operator doesn't take, such as `within: next_decade`, or an unknown `type` shows without that part, and says so where the view shows, since a view without one of its conditions shows rows it would leave out. Of a filter that part is the whole condition, or the whole `any:` or `all:` group holding it. A writer that changes the rest of the filter keeps it
  - a repeat without `template` or a known `every` is left out
  - a file that doesn't read as YAML is an empty database until it is fixed
- A writer MUST NOT write a `database.yaml` that doesn't read as YAML.

### 7.2 Properties

Each property is a mapping with a `name` and a `type`. `key` is reserved for the frontmatter key a row stores the property under where it differs from `name`, so a property can be renamed without rewriting its rows. No writer writes it yet, and a reader keeps it and reads rows by `name`, so the first version to write it raises the format's version (section 9). The title column is the row's `title:`, and views, filters, rollups and formulas call it `title`, as the file does, so no property is named `title`: one that is, is left out. An app may show the column as Name.

| `type` | A row's value |
| --- | --- |
| `text` | a string, which may hold date mentions, page links (section 5) and line breaks |
| `number` | a number; `format: number`, `percent` or `currency`, with `currency: USD` |
| `select` | a string, one of `options` |
| `multi_select` | a list of strings; one string counts as a list of one |
| `status` | a string, one of `options`, each `{ name, group }` with a `group` of `todo`, `doing` or `done` |
| `date` | a day `2026-11-30`, a day and time `2026-11-30T09:30`, or a range of either, `2026-11-30/2026-12-02`, as a date mention writes one |
| `checkbox` | `true` or `false`; none is unchecked |
| `url`, `email`, `phone` | a string |
| `relation` | a list of page links (section 7.3); one link counts as a list of one |
| `files` | a list of paths relative to the row's folder, or web addresses; one counts as a list of one |
| `created`, `edited` | none. `created` is the first version that held the file; `edited` is the file's modification time, or the last version that changed it where that is earlier and holds it as it is, such as after a clone. Without a version, both are the file's. `created` shows the page's `created:` where it has one (section 5) |
| `rollup`, `formula` | none: worked out by the reader (section 7.4), never written |

- **Options.** A `select`, `multi_select` or `status` option is a name or `{ name, color }`. `color` is one of `default`, `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink` and `red`. An option without one, or with another word, takes a color picked from its name, the same for every reader and never `default`; listed options take different colors while the nine last, and a `status` option without one takes its group's: gray for `todo`, blue for `doing`, green for `done`. A writer that renames an option without a `color` writes the color it showed in, so a rename doesn't change it. A value that isn't one of the property's options shows in `default`.
- **Date values.** A writer writes a range with a time at either end with a time at both, and a range whose ends are the same as that one day or moment. A reader also reads a space before the time, `2026-11-30 09:30`, and seconds, which it doesn't show. A time is local, as a mention's is; a time zone after it, `Z`, `+01:00` or `-05:00`, is reserved for a later version, and a writer writes none.
- **Date formats.** `format` on a `date`, `created` or `edited` property is how a reader shows it: `full` "November 30, 2026", `short` "11/30/2026", `iso` "2026-11-30", or `relative`, which says Today, Tomorrow or Yesterday on those days and the day otherwise. Without it a date shows as "Nov 30, 2026". A time follows in each, "09:30".
- **Files.** A path in a `files` value MAY be written with `%20` for a space, as a Markdown link does, or plainly.

```yaml
properties:
  - name: Status
    type: status
    options:
      - { name: Not started, group: todo }
      - { name: In progress, group: doing }
      - { name: Done, group: done, color: purple }
  - name: Category
    type: multi_select
    options:
      - { name: Writing, color: blue }
      - Fitness # a color picked from the name
```

### 7.3 Relations

- **Storage.** A relation is stored in the rows of the database that declares it, as a list of page links in their frontmatter, also with one link (section 6):

  ```yaml
  Pillar:
    - "[[pillars/health]]"
  ```

- **Target.** `database:` names the target database (section 7).
- **Link targets.** A relation's link names a row of its target database first, by its file name, by more of its path, or by its title, as names compare (section 3); other pages after that, as links resolve (section 8). `#heading` and `|label` are kept and ignored. A reader shows a relation as the rows its links name, so a link that names no row, such as one to a deleted row or a template's variable left as written, is no value: no filter matches it, and it counts as empty. It stays in the file, so the row shows again when a page it names comes back.
- **The other side.** `reverse: Goal Outcomes` adds a property of that name to the target database, listing every row that links there. A property the target declares itself wins over a reverse one of its name. A writer that edits either side writes the link into the row that declares the relation, so a link is never stored twice. A template is the one exception: it holds its reverse sides' presets itself (section 7.7).

```yaml
- name: Pillar
  type: relation
  database: pillars
  reverse: Goal Outcomes
```

### 7.4 Rollups and formulas

A **rollup** reads `property` of the rows linked through `relation`, which is a relation or a reverse side, by `function`:

- `count`: the linked rows; `count_values`: their non-empty values, a list's items one by one
- `sum`, `average`, `min` and `max`: the numbers, and for `min` and `max` also dates
- `checked`, `unchecked`: checkboxes; `percent_checked`: their share, from 0 to 1
- `show`: the values. `property: title` reads the related rows themselves, so `show` lists them as pages.

A **formula** is an expression, worked out for each row. The language is Notion's formulas 2.0, so a formula copied from there works here:

- property values `prop("Hours")`, rollups, other formulas and the title, `prop("title")`, included, and a related row's as `current.prop("Done")`
- numbers (`1.5`, `1e3`), text in quotes, `true`, `false`, lists `[1, 2, 3]`, and comments `/* … */`
- `+ - * / % ^`, where `+` joins text; `== != < > <= >=`; `and`, `or`, `not`, also `&&`, `||` and `!`; `condition ? then : else`
- every function also as a method on its first argument, `prop("Area").upper()`
- `let(name, value, body)` and `lets(a, 1, b, 2, body)`; in `map`, `filter` and the other functions taking an expression per item, `current` is the item and `index` its place from 0

| Kind | Functions |
| --- | --- |
| Logic | `if`, `ifs`, `and`, `or`, `not`, `empty`, `equal`, `unequal`, `larger`, `largerEq`, `smaller`, `smallerEq` |
| Numbers | `add`, `subtract`, `multiply`, `divide`, `mod`, `pow`, `unaryMinus`, `unaryPlus`, `abs`, `ceil`, `floor`, `round`, `sqrt`, `cbrt`, `exp`, `ln`, `log10`, `log2`, `sign`, `min`, `max`, `sum`, `mean`, `median`, `toNumber`, `pi`, `e` |
| Text | `length`, `substring`, `slice`, `contains`, `test`, `match`, `replace`, `replaceAll`, `lower`, `upper`, `trim`, `repeat`, `padStart`, `padEnd`, `format`, `concat`, `join`, `split`, `link`, `style`, `unstyle` |
| Dates | `now`, `today`, `minute`, `hour`, `day`, `date`, `week`, `month`, `year`, `dateAdd`, `dateSubtract`, `dateBetween`, `dateRange`, `dateStart`, `dateEnd`, `timestamp`, `fromTimestamp`, `formatDate`, `parseDate` |
| Lists | `at`, `first`, `last`, `slice`, `concat`, `sort`, `reverse`, `unique`, `includes`, `find`, `findIndex`, `filter`, `some`, `every`, `map`, `flat`, `count` |
| People | `name`, a person being their name; `email`, which is empty |

Where a name doesn't say it all:

- `empty` is true for no value, `""`, `[]`, `0` and `false`. An empty number counts as 0 in arithmetic, and dividing by zero gives an empty value.
- `round` rounds halves up, `round(-4.5)` is -4, and takes negative places, `round(1234, -2)` is 1200.
- `day` is 1 for Monday to 7, `week` the ISO week and `month` 1 to 12. `toNumber` reads the number a text starts with, `true` as 1 and a date as its milliseconds since 1970.
- `format` and `+` with text write a date as "November 29, 2026" or "November 29, 2026 9:30 PM", a range with `→` and a list with `, `.
- `dateAdd`, `dateSubtract` and `dateBetween` take `years`, `quarters`, `months`, `weeks`, `days`, `hours`, `minutes`, `seconds` and `milliseconds`. Adding months keeps the day, or takes the month's last; `dateBetween(a, b, unit)` is a minus b in whole units, counted toward zero.
- `test`, `match` and `replace` take regular expressions, and `replace` writes groups as `$1`.
- `formatDate` takes Moment's English tokens: `YYYY`, `YY`, `Q`, `MMMM`, `MMM`, `MM`, `M`, `DD`, `Do`, `D`, `DDDD`, `dddd`, `ddd`, `dd`, `d` (0 for Sunday), `E` (1 for Monday), `WW` and `W` (the ISO week), `ww` and `w` (weeks from Sunday), `HH`, `H`, `hh`, `h`, `A`, `a`, `mm`, `m`, `ss`, `s`, `X`, `x`, `L`, `LL`, `LLL`, `LLLL` and `LT`. Text in `[brackets]` is kept.
- A text property reads as its words with their days as written (section 5), as the title does.
- A property that depends on itself, directly or through other databases, and a formula that doesn't parse are errors, shown as the value, never failures of a query.

```yaml
- name: Workouts
  type: rollup
  relation: Days
  property: Workout
  function: checked
- name: Progress
  type: formula
  formula: prop("Completed") / prop("Goal")
  format: percent
```

### 7.5 Views

A view is a mapping. Every layout reads:

- `name`: its name
- `type`: its layout, `table` (without `type`), `board`, `list` or `gallery`. `calendar` and `timeline` are layouts too, whose `date` names the date property their rows are placed by and `end_date` a second one they end at, and so is another owner's, by a name as a block of theirs has (body spec, section 9.2), such as `acme.map`. A reader without a view's layout keeps every key of it and shows it as a table, saying so.
- `filter` (section 7.6) and `sort`, a list of `{ property, direction }` with `direction` `ascending`, also without it, or `descending`
- `group_by`: `{ property, hide_empty, hide, sort, colors }`, or a property's name alone
- `sub_group_by`: groups inside each group by a second property: `{ property, hide_empty, hide, sort }`, or a property's name alone, read as `group_by`'s keys. It is read only with `group_by` and by another property.
- `columns`: the shown properties in order, reverse sides included, in a board or gallery those on each card. Without it a table shows every property, a list or board the first three, and a gallery none, its cards showing their title only. `columns: []` shows none.
- `order`: the rows' file names without `.md`, in the order they were placed by hand, matched as names compare (section 3): they come first in their group, in this order, while the view has no sort, and order the rows its sorts tie; a name that names no row is skipped, and so is a name a second time. One list serves every group, so a group's order is its rows' places in it. A writer lists only what a drop needs, as a page's `order` (section 5): the names it held, the rows placed and the rows they passed, up to where the rest of their group, or of their tie, follows the order rows tie in anyway, and it leaves out names of rows that are gone.
- `open`: where a row opens, `side_peek` (without `open`), `center_peek` or `full_page`
- `limit`: how many rows show before "Load more". Without it, a view block shows 10 and the database's own page all of them.

A table also reads `wrap`, the columns whose text wraps, `title` for the title, or `true` for every column; `show_vertical_lines`, `false` for no lines between its columns; `show_page_icon`, `false` for no page icon before a row's title, each shown without it and written only as `false`; `widths`, each dragged column's width in pixels; `frozen_columns`, how many columns, counted from the title among those shown, stay in place while the others scroll sideways, 1 without it, the title alone, and `0` for none; and `calculate`, a function by property, such as `Hours: sum`, over every row the view matches. `count`, `count_values`, `empty` and `not_empty` take any property, `sum`, `average`, `min` and `max` a number, and `checked`, `unchecked` and `percent_checked` a checkbox. A gallery reads `preview`, the picture on each card: `cover`, the row's `cover`; `content`, the first image in the row's body, else its first lines; `none`; or a `files` property's name, its first image; without it, the cover where a row has one and the content elsewhere. It also reads `card_size`, `small`, `medium` (without it) or `large`. A view whose `type` is an app's layout reads `settings`, a mapping of that layout's settings by the keys its `app.yaml` declares (section 12); a key it doesn't declare is kept and ignored. A view keeps the keys of other layouts for when it switches back.

- **Sorts** apply in order. Text sorts by its words with their days as written (section 5), as titles do. Select and status sort by option order, a relation or reverse side by its pages' titles in order, comparing the whole list, so a row linking only Craft comes before one linking Craft and Garden, and empty values last in either direction. Rows they tie come in `order`, then in the order they were made, by `created:` or else the version that added them, then by title. So a drop among rows that tie with the dropped rows on every sort writes `order` and keeps the sort, and a drop that would put rows where the sorts don't is a choice for the person: a writer keeps the sort, or takes it out and writes the rows as they showed, with the drop, as `order`.
- **Groups** come in order: options in their order, then other values by text, then rows without a value. A text property groups by its value as written. `sort: ascending` or `descending` orders them by name instead, rows without a value still last. Every option is a group, also without rows, and so is the group of rows without a value, last, unless `hide_empty`. Without `hide_empty`, a table, list or gallery hides its empty groups and a board shows them as columns to drag pages into; `hide_empty: false` shows a table's, and `hide_empty: true` hides a board's. A checkbox has no such group, and a status has it only while a row has no status. A row with several values, a multi-select's options or a relation's pages, is in the group of each, so a view can list it more than once. `hide` lists the groups a view leaves out, `null` for rows without a value.
- **Boards** show a column per group. A board without `group_by` groups by its first `status` property, else its first `select`, else shows one column. `colors: false` shows the columns without their options' colors.
- **Sub-groups** come in each group in the order groups do, the same rules for empty and hidden ones applied to `sub_group_by`'s keys; rows order by their group, then their sub-group, then the sorts. A table or list shows each group's sub-groups nested in it; a board shows them as rows across its columns, each row a sub-group holding the cards of every column that have its value; a gallery shows none.

```yaml
views:
  - name: Inbox
    filter:
      - property: Status
        is_empty: true
    sort:
      - property: Priority
        direction: descending
    group_by:
      property: Bundle
      hide_empty: true
    columns:
      - Status
      - Priority
    widths:
      title: 280
    calculate:
      title: count
  - name: Pipeline
    type: board
    group_by:
      property: Status
      hide:
        - Done
        - null
    sub_group_by: Area
    order:
      - fix-the-gate
      - order-tiles
```

A page shows a database, or views of its own with these keys, through a view block, the [body spec's](../kioku-markdown/SPEC.md#104-view) section 10.4.

### 7.6 Filters

`filter` is a list, and a row must match every item. An item is a condition, or `any:` or `all:` with a list of its own, nested to any depth. A condition names a `property` and one operator:

| Operator | Matches |
| --- | --- |
| `is`, `is_not` | an equal value, without case or accents. On a multi-select or relation, `is` means `contains`. |
| `contains`, `does_not_contain` | text holding the value; a multi-select, relation or `show` rollup with the value as an item |
| `starts_with`, `ends_with` | text, without case or accents |
| `above`, `below`, `at_least`, `at_most` | numbers: >, <, ≥ and ≤ |
| `after`, `before`, `on_or_after`, `on_or_before` | dates, by day |
| `between` | dates from `start` to `end`, both included: `between: { start: 2026-12-01, end: today }` |
| `is_empty: true` or `false` | an empty value or not, of any type; an unchecked checkbox and a relation without links are empty |
| `in_group` | a status group, `todo`, `doing` or `done`; `todo` also matches an empty status |
| `within` | a period relative to today: `today`, `yesterday`, `tomorrow`; `this_`, `last_` or `next_` and `week`, `month`, `quarter` or `year`, such as `last_quarter`; or `past_` or `next_` and `7_days`, `30_days`, `90_days` or `365_days`, such as `past_30_days` |

- Text matches by its words with their days as written (section 5), as a title does, so `contains: Wiring` finds a row whose note holds a link to the page titled Wiring.
- `is_not` and `does_not_contain` match empty values.
- `is`, `is_not`, `contains` and `does_not_contain` take a list of values too: `is: [Reading, Done]` matches either, and `is_not` or `does_not_contain` with a list matches none.
- **Days.** A date operator takes a day, `2026-12-01`, or a day relative to the reader's day: `today`, `yesterday`, `tomorrow`, `one_week_ago`, `one_week_from_now`, `one_month_ago` or `one_month_from_now`. A month ago or from now is the same day of that month, or its last day when it is shorter. A range compares by its first day, and matches `between` and `within` when it overlaps. A week, month, quarter or year is the calendar's, from its first to its last day, weeks starting on Monday, and a period of `_days` counts today as one of them.
- **Relations.** A relation's value names a row as the relation's links do (section 7.3), by its file name, more of its path with or without `.md`, or its title, or it is `$this`, the page holding the view block, also when an embed shows it elsewhere (body spec, section 10.4). A row matches when one of its links names that same row. A reverse side filters alike, by the rows whose links name the row, so a view of the rows related to the page showing it reads `contains: $this` on either side, and so does a `show` rollup that lists pages, the related rows or their relation's, by the pages it lists. A view showing on no page, such as the database's own, reads `$this` as no filter.
- Computed values filter like stored ones. A condition without a value yet, such as `is: null`, hides nothing.

### 7.7 Templates and repeats

```yaml
templates:
  default: daily
  repeat:
    - template: daily
      every: day
    - template: weekly-review
      every: week
      on: [monday]
      at: "08:00"
```

- **Default.** `default` names the template a new row starts from, by its file name without `.md`; without it a new row is empty.
- **A new row** takes the template's body and the frontmatter values it has no value for, with its variable filled in. A row added in a view takes the values its filters ask for, which win over the template's: an `is` value, a date's relative day as the day, a status's `in_group` as the group's first option, a multi-select's or relation's `contains` as an item, `$this` as a link to the page holding the view block; the first of several values, and none from `any:`. A reverse side's `is` or `contains` links it from the row it names, `$this` the page holding the view block when that is a row of the database declaring the relation: the link is written in that row, which stores the relation (section 7.3), so the new row shows in the view of the rows related to that page. A row added in a group, such as a board's column, takes the group's value over the filters'; the group without a value adds none. A new row's values come only from these and the template's.
- **Presets from the other side.** A template's frontmatter MAY hold a value for a reverse side of its database (section 7.3), under its name: links to rows of the database declaring the relation. Only a template holds such a key. A new row from the template doesn't take it: each link that names a row of that database is written into that row's relation, in the same write as the new row, so the new row shows the link on its reverse side. A writer editing the reverse side of a template writes the template's key, never the rows it names.

  ```md
  ---
  title: Weekly review
  Goals:
    - "[[goals/run-a-marathon]]"
  ---
  ```

  Here `goals/database.yaml` declares a relation to the template's database with `reverse: Goals`, and a new row from the template is listed in `goals/run-a-marathon.md`'s relation.
- **Titles.** A new row takes its template's title and is named by its words: `weekly-review.md` from one titled Weekly review. Where the title holds the mention of the day a page is made from it, `@{{date}}`, the day is filled in: `@2026-11-28`, named `2026-11-28.md`. From an untitled template, or none, it is untitled.
- **Repeats.** `template` names the template as `default` does. `every` is `day`, `week`, `month`, `quarter` or `year`. `on` is a week's days, such as `[monday]`, or a month's day, the last day in a shorter month. `at` is a local time, the start of the day without it. A repeat is due from its period's first day, a week's latest `on` day so far or a month's `on` day, at `at`. A reader that makes repeats makes the page of the current period once it is due and isn't there, and doesn't make up missed periods.
- **A repeat's page** is titled by its template, the day it is made for filled in, and named by that title's slug: `2026-11-27.md` from a template titled `@{{date}}`, `weekly-review.md`, then `weekly-review-2.md`, from one titled Weekly review. Its database's first `date` property is the day, or the period as a range: Monday to Sunday, or a month's, quarter's or year's first to last day. In a database without one, the page's `created:` (section 5) is the day.
- **The period's page** is the row whose date is the period, the day or its first to last day, whatever its title. For a week or longer, a row whose date is just the period's first day counts after those, unless the database also repeats daily, where that day is a daily page. In a database without a `date` property, it is the row created on a day of the period, by its `created:`, with the title the template gives that day. A repeat finds its page this way, so it makes one for a period.
- **A new row from a repeat's template**, as an app's New makes one, is a new page each time, as any template's: one titled with the day's mention is titled and named by the day, and a second one that day gets a `-2` (section 3).
- **The day.** `{{date}}` fills in when a row is made, in frontmatter and body, as the day it is made for, `2026-11-27`. In text it stands in a date mention, `@{{date}}`, see the [body spec](../kioku-markdown/SPEC.md#71-date-mentions).
- **Variables.** Every `{{name}}` and `{{name.part}}` in a template is reserved as a variable: one a reader doesn't know stays as written, and a later version may fill it in. In frontmatter a writer writes a value holding one in quotes, `Due: "{{date}}"`, since unquoted it reads as a mapping in other YAML readers, and the property's type, not the quotes, says what the value is (section 6). A reader also reads one unquoted.
- **`$this`** in a view block in a template stays as written, so it means the new page.
- Renaming a template, a property or an option renames it in `templates:` and in every template too.

## 8. Links and paths

- **Paths.** Page links name pages from the workspace's root. Images and files are relative to the page, as everywhere in Markdown, so GitHub and other viewers show them.
- **Writing a link.** A writer writes a page link's target as the page's path from the workspace's root without `.md`, `[[work/meeting]]`, and a database's as its folder path, wherever it writes a link: in text, a title and a text value, and in frontmatter as a quoted value, `"[[people/ana]]"`. The body spec's section 6.1 has the link's grammar.
- **Reading a link.** A link names the page at its path from the root, compared as names (section 3), whatever any other page is titled. When no page is there, it names the database whose folder is there. COMPATIBILITY gives the whole order a reader resolves a link by, which also reads other tools' forms and says when a link is ambiguous.
- **Keeping links true.** A writer that moves, renames or retitles a page or database, or changes a page's `aliases`, rewrites by its full path, keeping its heading and label, every link to it, in titles too, whose reading the change would alter or break, and every link of a moved page that would name another page. Every other link stays as written, also one that a new title or name makes ambiguous. Making a page rewrites no link.
- **References.** These name a path, a file name or a database, and a writer that moves, renames or retitles keeps each true, by the rules of its section:
  - page links and embeds, in text, titles and text values (this section)
  - relations' links in rows' frontmatter (section 7.3)
  - paths relative to a page: Markdown links, media and file blocks, paths in fenced blocks, an image `icon` or `cover` (this section)
  - `database:` in `database.yaml`, a relation's and a view's (sections 7.3 and 7.5)
  - `database:` in view blocks (body spec, section 10.4)
  - a view's `order:` of rows by file name, in `database.yaml` and in view blocks (section 7.5)
  - a page's and `kioku.yaml`'s `order:` of what is in its folder (sections 5 and 11)
  - `favorites:` in `kioku.yaml` (section 11)
  - a template's name in `templates:`, its `default` and a repeat's `template` (section 7.7)
- **After a merge.** A writer that merges two devices' versions keeps the references true across them: each side's moves since their last common version rewrite the references the other side added or changed that name what moved and nothing there now. A rewrite of a reference that names something leaves it as written, so it is safe to run again.
- **Links to blocks.** A link or an embed whose heading part is `^id`, `[[van/wiring#^fuses]]` or `![[van/wiring#^fuses]]`, names the block holding that anchor in the page its target names, the first in page order, comparing ids without case (body spec, section 8.4). An embed is a link, so the rules above keep it true, with its `#^id`.
  - A writer that moves an anchored block to another page moves its anchor with it, adding `-2` or more when that page has its id, and in the same change rewrites by that page's full path every link and embed naming the block.
  - A link naming an id that no block of its page holds names the page, and a reader says the block is missing. When one other page holds the id, a reader may offer to point the link there.

<a id="ex-page-links"></a>

```md
Ask [[ana]] about the [[van/wiring#Fuses|fuse list]], and see [[q1-plan]].
```

Workspace: `ana.md` "Ana", `van/wiring.md` "Wiring", `wiring.md` "Wiring at home", `q1-plan.md` "Q1: plan"

Writes: links to `ana.md`, `van/wiring.md` and `q1-plan.md`

## 9. Versions

- **One version.** `format: N`, the first key of `kioku.yaml`, is the version of every file of the workspace: its pages' Markdown and frontmatter, its databases and its settings. This spec is version 1. A workspace without `kioku.yaml` or without the key is in version 1.
- **When it changes.** Only when an older reader would misread or lose something: a key or form removed or renamed. An old name never gets a new meaning, so at worst a removed form shows as unknown, kept as written.
- **A fenced block has its own.** What a block such as ` ```kioku.view@1 ` holds is in the version after its `@` (the body spec's [identities](../kioku-markdown/SPEC.md#92-identities)), so a change to it changes only that. A reader that doesn't know a block's version keeps and shows that block as one it doesn't know, and writes the rest of the workspace.
- **Adding never changes it.** A new key, attribute, block or form is read by newer readers and kept by older ones.
- **Newer than the reader.** A reader shows a workspace in a version it doesn't know as well as it can, says so, and MUST NOT write any file of it, nor merge other versions of its files in from another device. A `format` that isn't a whole number from 1 reads as a version it doesn't know.
- **Older than the reader.** A reader upgrades an older workspace as it opens it: all its files or none, as one change of its own that can be undone. It MUST NOT change a folder without `kioku.yaml` for being opened, since such a folder may be another tool's. There is no version before this one.
- **Written on create.** A writer writes the key first in a `kioku.yaml` it makes, and keeps one the file has.

## 10. Reserved names

The body spec reserves the names inside a body. In the workspace:

- **Files:** `kioku.yaml` at the root, and `database.yaml` in a folder.
- **Folders:** `.kioku/` at the root (section 2), with `.kioku/apps/` for apps (section 12), and `_templates` in a database's folder.
- **Names starting with `_`,** of any file or folder: a slug never starts with one, so a name a later version gives a file of its own clashes with no page.
- **Frontmatter:** the page's own keys `title`, `icon`, `cover`, `cover_position`, `order`, `created`, `full_width`, `locked`, `aliases` and `lang`, and every key starting with `$`, with which a later version's new keys start, so no property's name does.

## 11. Settings

`kioku.yaml` holds the settings everyone working in the workspace shares. The settings of one person on one device, such as the theme, never go here. Its keys:

- `format`: the format's version (section 9)
- `name`: the workspace's name, shown in place of its folder's
- `favorites`: the pages and databases people marked, in order, each as a page link's target is written (section 8): a page's path without `.md`, a database's folder path. A move or rename rewrites only the entries it moves (section 2).
- `order`: the names at the top level in the order a sidebar shows them, read as a page's `order` (section 5)
- `properties`: the properties of pages outside a database, a list as a database's (section 7.2) with the types such a page has (section 5). A reader leaves out an entry of another type.

```yaml
format: 1
name: Garden notes
favorites:
  - garden-plan
  - projects
order:
  - garden-plan
  - projects
  - archive
properties:
  - name: Due
    type: date
  - name: Mood
    type: select
    options: [Good, Okay, { name: Bad, color: red }]
```

## 12. Apps

An app adds blocks to pages, layouts to databases' views and jobs that run in the background. Each app is a folder `.kioku/apps/<id>/`, shared with the workspace like its pages, holding its manifest `app.yaml` and the files its blocks and views show, such as HTML, scripts, styles and images. `crates/kioku-format/schemas/app.json` describes the manifest.

- **Id.** `<id>` is an identity as a block's (body spec section 9.2), `owner.name`, without a version, and is the manifest's `id:`.
- **Manifest.** `id`, `name`, `version` (the app's own, free text), `description` and `api`, the host API it was written for, `1`; optionally `author` and `icon`, one emoji or the path of a square PNG, SVG or WebP image relative to the app's folder, a value with a `/` or a file extension being a path, as a page's. A block's and a view's own `icon` is a name from Kioku's icon set. `databases:` maps a key to a shape of database the app works with: its `label`, `description` and `properties`, a mapping of property names to types, which is also the template of a new database for it; a database fits the shape when it has a property of each of those types, whatever their names. A template's types are those a new property can have: `text`, `number`, `select`, `multi_select`, `status`, `date`, `checkbox`, `url`, `email`, `phone` and `files`. `blocks:` and `views:` list what it adds, each with a `name`, a `label` and its `entry`, the page it shows, relative to the app's folder; a block also has a `description` and `examples`, whole blocks as a page holds them, and the databases it works with, `database: <key>` or `databases: [<key>, …]`. A block or view may declare `settings:`, a mapping of keys to settings, each with a `type`, `text`, `number`, `select`, `toggle`, `date` (`YYYY-MM-DD`) or `property`, a `label`, and optionally a `description`, a `default` of its type, or `required: true` for a setting without a default that the block waits for. A `select` lists its `options`, each a `value` and a `label`. A `property` names a property of a connected database: `types:` limits which, `database: <key>` says which of the block's databases when it has several, and `multiple: true` makes its value a list of names. `permissions:` lists what it may do, each with a `reason`: `database: <key>` with `can:` some of `read`, `update` and `create`, or `network: <origin>`, such as `https://api.example.com` or `https://*.example.com`.
- **Jobs.** `jobs:` lists code that runs without a page in view, each with a `name`, a `label`, optionally a `description`, its `entry`, a JavaScript module (`.js` or `.mjs`) whose default export is the job, the databases it works with as a block's, its `settings:` as a block's, and at least one trigger: `schedule:`, an interval written `30m`, `1h` or `1d`, from 15 minutes to 7 days; `change: <key>`, one of its databases, whose change runs it; or `manual: true`, run by the person or an agent. Each job is also a permission of the app's: adding one, or changing its triggers, widens what the app can do.
- **The app's settings.** `settings:` at the manifest's top are the settings its blocks, views and jobs share, as a block's are written, kept on each device rather than in the workspace; a part reads them with its own, and none of its keys may be one of them. Two types are the app's settings' only, each required unless it says `required: false`: `database`, whose key is one of `databases:`, and whose value is a database's folder, which no block's body then holds; and `secret`, a value the app needs but never holds, such as an API token, whose key is its name, upper case letters, digits and `_` starting with a letter, with a `label`, optionally a `help` URL (`https`), and the `origin` it is sent to, which a `network` permission declares, without a wildcard. A request names a secret as `{{secret.<name>}}` after its origin, in its URL or a header; a writer never stores a secret's value in the workspace.
- **Files.** A `.kiokuapp` file is a zip of an app's folder, its files at the zip's top or in one folder there, without hidden files; it adds or updates the app whose `id:` its manifest has.
- **Blocks.** An app's block is a fenced block whose identity is `<id>.<name>@<version>` (body spec section 9), and whose body is YAML: its own data, its settings' values by their keys among it, and the databases a person connected it to that aren't the app's settings, by folder: `database: <folder>` for a block of one database, or `databases:`, a mapping of the manifest's keys to folders, for a block of several. A setting without a value takes its `default`. When the app keeps something for one block alone on a device, such as a running timer, a writer gives the block an anchor (body spec section 8.4) and the block's id is its page and anchor, as a link to it names it.
- **Views.** A database's view whose `type:` is `<id>.<name>` (section 7.5) shows in the app's layout, with its settings' values under the view's `settings:`; a reader without the app shows it as a table and keeps the `type:` and `settings:`.
- **Approval.** What a person allows an app, a job's setup and runs, and a secret's value belong to their device, never to the workspace.

```yaml
id: example.habits
name: Habits
version: 0.1.0
description: A habit's days as a heatmap.
api: 1
databases:
  days:
    label: Daily log
    properties:
      Date: date
      Read: checkbox
blocks:
  - name: heatmap
    label: Habit heatmap
    description: A habit's days in the last weeks.
    entry: heatmap.html
    database: days
    settings:
      habit:
        type: property
        label: Habit
        types: [checkbox]
        required: true
      weeks:
        type: number
        label: Weeks
        default: 26
    examples:
      - "```example.habits.heatmap@1\ndatabase: habits/days\nhabit: Read\n```\n"
views:
  - name: year
    label: Year
    entry: year.html
    database: days
permissions:
  - database: days
    can: [read, update]
    reason: Shows the days and checks one off.
```
