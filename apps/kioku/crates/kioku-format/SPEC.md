# Kioku workspace format

This is the normative spec of a Kioku workspace: a folder of pages and databases, how its files and folders are named, a page's title and frontmatter, databases and templates, which page a link names and where paths start, the format's versions and its reserved names. A page's body is the [body spec](../kioku-markdown/SPEC.md). How a reader takes files other tools made, without `title:`, with other names, or with short and title links, is in [COMPATIBILITY](COMPATIBILITY.md). The [workspace format](../../docs/workspace-format.md) describes the rest of the files, such as `database.yaml`'s properties and views, and how the app uses them.

## 1. Conformance

- MUST, MUST NOT, SHOULD and MAY, a **writer** and a **reader** are as the body spec's section 1 defines them. A writer writes what this spec says, and a reader also reads what COMPATIBILITY names.
- **Unknown things are kept.** A reader keeps a frontmatter key, a key in Kioku's YAML files, and a file or folder it doesn't know, as written. A writer that changes a file MUST NOT drop them.
- **Examples.** Each example is a fenced block after an anchor, here and in COMPATIBILITY, so a test can extract it. A `Workspace:` line after it may list the pages around it, each path with its title in quotes.
  - `ex-…` marks what a writer writes. The `Writes:` line after it says from what.
  - `read-…` marks input a reader reads. The `Reads:` line after it says how, in statements separated by `;`.

## 2. Files and folders

- A workspace is a folder, usually a git repository. Its `kioku.yaml` at the root is the workspace's manifest: its format version (section 9) and the settings its people share, as the [workspace format](../../docs/workspace-format.md#settings) lists them. A workspace without one reads as the current version without settings.
- A page is a UTF-8 file whose name ends in `.md`, in any letter case. Its body is by the body spec.
- A file or folder whose name starts with `.` isn't part of the workspace.
- The root folder `.kioku/` is reserved for files a later version shares with the workspace, such as plugins and themes, never one person's state. Kioku creates nothing there yet.
- **Subpages.** A page's subpages, databases and attachments live in the folder of its file name, `garden-plan/` beside `garden-plan.md`.
- **A folder that is both.** A folder holding a `database.yaml` is a database. A page beside it with the same name is that database's page, shown with it, and has no subpages of its own.
- **Moves.** Moving or renaming a page's file, or any folder, moves the folder of its name with it and rewrites every path that passes through it: page links (section 8), Markdown links, media and file blocks, `icon`, `cover` and paths in fenced blocks, views' `database`, and the parent's `order`. It also rewrites the moved page's own relative paths that lead outside it.

## 3. Names

Every file and folder a writer names is a slug, and the names people see are data: a page's title in its `title:`, a database's in its `database.yaml`.

- **The slug** of a title, or of an attachment's name without its extension, is made when the file or folder is made, and again when its title changes:
  1. Apply NFC and Unicode's simple lowercase mapping.
  2. Keep the characters of the general categories L, M and Nd. Turn every other character into `-` and runs of `-` into one, drop `-` at the ends, and apply NFC again.
  3. Cut the name to 100 bytes at a character boundary, and drop `-` at its end. A name left empty is `untitled`.
  4. When the name clashes, add `-2`, or `-3` and so on. A page's name is its file name without `.md`, and it holds the folder of that name too. So a name clashes with any file or folder in the same folder whose name, without `.md`, equals it, and with Windows' `con`, `prn`, `aux`, `nul`, `com0` to `com9` and `lpt0` to `lpt9`.
  5. An attachment's extension follows, lowercased: `beach-day.png`.
- **Comparing names.** Two names are equal when they are equal after NFC and Unicode's simple case folding, wherever names are compared. Nothing folds accents, so `がっこう` and `かっこう` are two names.
- **The file name follows the title.** When a change of the title is made, not at each keystroke, the writer renames the page's file and folder to the slug of the new title, against which its own name doesn't clash, and in the same change rewrites every link and path that named them (section 2). A file renamed outside Kioku keeps its name until its title next changes.

| Title | File name |
| --- | --- |
| `Garden plan` | `garden-plan.md` |
| `Q1: plan` | `q1-plan.md` |
| `C# notes` | `c-notes.md` |
| `日本語のページ` | `日本語のページ.md` |
| `हिन्दी` | `हिन्दी.md` |
| `İstanbul` | `istanbul.md` |
| `2026-12-01` | `2026-12-01.md` |
| empty | `untitled.md` |

"Garden plan" is `garden-plan-2.md` when `garden-plan.md` or `garden-plan/` is taken.

**Elsewhere.** GitHub and Obsidian list the slugs. GitHub shows `title` in the frontmatter's table. Obsidian shows it as a property, and its inline title is the file name.

## 4. Titles

- **The title** is the page's name as people see it, and a database row's Name. It is plain text.
- A writer writes it as `title:` in every page it makes, by section 6, so `title: "Q1: plan"` is quoted. An untitled page has `title: ""`, which a reader shows as "Untitled".
- A reader takes `title:` when the key is present, even if it is empty. A page without the key is another tool's, and COMPATIBILITY says where its title comes from.
- **The title isn't a block.** Changing it rewrites only the `title:` line, and every block of the body keeps its bytes.
- A database's title is `title:` in its `database.yaml`.

## 5. Frontmatter

The body spec says where frontmatter starts and ends. A page without keys has none.

- The YAML MUST be a mapping, written by section 6. A reader reads it as YAML 1.2 with the core schema. Frontmatter that isn't a mapping is kept, and none of its keys are read.
- **The page's own keys** say how the page looks or sorts. They aren't properties:
  - `title`: the page's title, on every page (section 4)
  - `icon`: an emoji, or an image's path relative to the page
  - `cover`: a built-in cover's name, an image's path relative to the page, or an `https:` address
  - `cover_position`: where an image cover is cut, from `0`, its top, to `1`, its bottom
  - `order`: the file names of the page's subpages, without `.md`, in the order the sidebar shows them
  - `created`: when the page was made, a day `2026-11-27` or a local time `2026-11-27T10:00`
  - `full_width`: `true` for the full width, left out otherwise
  - `locked`: `true` while the page is locked, left out otherwise
  - `aliases`: other names for the page, see COMPATIBILITY
- `title` is always the page's own key: in a database it is the Name column, and no other property is called `title`. In a database's row, a property of the database with one of the other names takes the key instead. The [workspace format](../../docs/workspace-format.md#pages) says more about each.
- **Properties** are every other key. A property's type comes from its database or from the workspace's `properties:`, else from its value.
- `$kioku` is reserved and a page has none, since pages carry no version (section 9). A reader keeps a `$kioku` key in a page and reads nothing from it.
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
- **Lists.** A list of page links is written one item per line. Any other list, `aliases` and `order` included, is written `[a, b]`.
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
Tags: [garden, "b, c"]
Owner: "[[people/ana]]"
Empty: ""
---
```

Writes: its title and properties, one key at a time

## 7. Databases and templates

- A database is a folder named by the slug of its title, holding a `database.yaml` with `$kioku: database@N`, its `title:`, its properties and its views. Its rows are the pages directly inside it. Its folder follows its `title:` as a page's file does (section 3). The [workspace format](../../docs/workspace-format.md#databases) describes the file.
- Its templates are pages in the `_templates/` folder inside it: `trip/packing/_templates/daily.md`. No slug starts with `_`, so the folder never clashes with a row, and it moves with the database.
- **Naming a database,** as a view's `database:` does, uses its folder path from the workspace's root, `trip/packing`.

## 8. Links and paths

- **Paths.** Page links name pages from the workspace's root. Images and files are relative to the page, as everywhere in Markdown, so GitHub and other viewers show them.
- **Writing a link.** A writer writes a page link's target as the page's path from the workspace's root without `.md`, `[[work/meeting]]`, and a database's as its folder path, wherever it writes a link: in text, and in frontmatter as a quoted value, `"[[people/ana]]"`. The body spec's section 6.1 has the link's grammar.
- **Reading a link.** A link names the page at its path from the root, compared as names (section 3). When no page is there, it names the database whose folder is there. COMPATIBILITY gives the whole order a reader resolves a link by, which also reads other tools' forms and says when a link is ambiguous.
- **Keeping links true.** A writer that moves, renames or retitles a page, or changes its `aliases`, rewrites by its full path, keeping its heading and label, every link to it whose reading the change would alter or break, and every link of a moved page that would name another page. Every other link stays as written, also one that a new title or name makes ambiguous. Making a page rewrites no link.

<a id="ex-page-links"></a>

```md
Ask [[ana]] about the [[van/wiring#Fuses|fuse list]], and see [[q1-plan]].
```

Workspace: `ana.md` "Ana", `van/wiring.md` "Wiring", `wiring.md` "Wiring at home", `q1-plan.md` "Q1: plan"

Writes: links to `ana.md`, `van/wiring.md` and `q1-plan.md`

## 9. Versions

- **Pages carry no version.** The workspace's `kioku.yaml` holds `$kioku: workspace@N` as its first key, and that version covers every page: its frontmatter, its Markdown and its containers. This spec is `workspace@1`. A `database.yaml` carries its own, `$kioku: database@N`, and a fenced block its own `@N`, since their contents change on their own.
- **The family registry.** The families are `workspace`, `database` and `view`, each at version 1, with its chain of migrations in `kioku_format::versions`.
- **Untagged is current.** A workspace without `kioku.yaml` or without the key, and a file or fence without its version, read as the current version.
- **Adding never changes a version.** A new key, attribute, block or form is read by newer readers and kept by older ones.
- **Removing or renaming does,** and the update step rewrites the old form. If a view's `limit` were renamed `page_size`, views would become `view@2`, and the update step would rewrite `limit` in every `view@1` block.
- **Old names keep their meaning.** A key or form never gets a new meaning. So a page out of its workspace or an untagged fence is never misread: at worst a removed form shows as unknown, kept as written.
- A workspace or file in an older or newer version than the reader knows is read-only until it is updated, as the [workspace format](../../docs/workspace-format.md#format-versions) says.

## 10. Reserved names

The body spec reserves the names inside a body. In the workspace:

- **Files:** `kioku.yaml` at the root, and `database.yaml` in a folder.
- **Folders:** `.kioku/` at the root (section 2), and `_templates` in a database's folder.
- **Frontmatter:** `$kioku`, which pages don't hold, and the page's own keys `title`, `icon`, `cover`, `cover_position`, `order`, `created`, `full_width`, `locked` and `aliases`.
- **Kioku's YAML files:** `$kioku`, with the families `workspace` and `database`.
