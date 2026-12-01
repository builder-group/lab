# Kioku page format

This is the normative spec of a Kioku page: a Markdown file in a Kioku workspace. It is for everyone who reads or writes pages, whether Kioku, another app, an agent or a person. The rest of a workspace, such as databases, settings and how the app behaves, is in the [workspace format](../../docs/workspace-format.md). [Appendix A](#appendix-a-a-whole-page) shows a whole page.

A page is built in layers, and a construct takes the lowest layer that can hold it:

1. CommonMark and GFM (sections 4, 5)
2. Forms GitHub and Obsidian both render: callouts, math and diagrams (6)
3. Obsidian's forms: page links and highlights (7)
4. Kioku's inline forms and attributes (8, 9)
5. Kioku's blocks, in two envelopes: containers and fenced blocks (10, 11)

## 1. Conformance

- MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.
- A **writer** is anything that writes a page. Every construct has one **canonical form**. A tool that writes pages, such as Kioku, an importer or an agent, MUST write it, and a person SHOULD.
- A **reader** is anything that reads a page by this spec, Kioku among them. A reader accepts every canonical form and the other inputs this spec names under each construct. It reads anything else as CommonMark does.
- **Unknown things are kept.** A reader keeps what it doesn't know, such as a block, an attribute key, a frontmatter key or a key in a block's YAML, as written. A writer that changes the page MUST NOT drop it.
- **Reserved forms are kept, not yet read.** Some forms other tools give a meaning are reserved, so a later version may read them without giving an old form a new meaning. A reader knows where each ends, keeps it byte for byte and shows it as its source. A writer writes none and keeps them in their form. They are:
  - a footnote reference, `[^1]`, and a footnote definition: a line starting `[^1]: `, with the lines after it indented four spaces, as GFM reads it
  - Obsidian's comments: in a line, from `%%` to the next `%%` on it; as a block, from a line starting with `%%` to the next line ending with `%%`. An unpaired `%%` is text.
  - the tags `<details>` and `<summary>`, which are HTML; the Markdown between them is read (section 12)
  - Obsidian's embeds of a page, `![[Page]]`; an embedded file is a media block (section 5)
  - an anchor line: a line holding only `^` and an anchor id, after a blank line (section 9.4)
- **Unedited blocks keep their bytes,** by the rules of section 2.3.
- **Examples.** Each example is a fenced `md` block after an anchor, so a test can extract it:
  - `ex-…` marks canonical text. A reader reads it as the text around it says, and a writer writing the same blocks writes it byte for byte.
  - `read-…` marks input that only a reader accepts, or that reads differently from how it may look. The `Tree:` line after it says what it reads as: each block by kind, a title in quotes, attributes in braces, and what a block holds in brackets.
- **Grammars** are in ISO EBNF. `? … ?` is a rule said in words. `letter` and `digit` are ASCII. `" "` is one space in what a writer writes, and one or more spaces or tabs in what a reader accepts.
- **Fallbacks.** Each construct says what GitHub and Obsidian show for it. GitHub's were checked on its renderer. Obsidian's come from its documentation and weren't run.

## 2. A page

### 2.1 File, title and file name

- A page is a UTF-8 file whose name ends in `.md`, in any letter case. A reader accepts a byte order mark and `\r\n` line endings. A writer writes `\n`, except in a page whose first line ends in `\r\n`, where new lines get `\r\n` too. It keeps a byte order mark, and changes the page's final line ending only with its last block.
- A file or folder whose name starts with `.` isn't part of the workspace.
- **The title** is the page's name as people see it, and a database row's Name. It is plain text. A writer writes it as `title:` in every page it makes, by section 3, so `title: "Q1: plan"` is quoted. In a page whose title comes from a heading or its file name, it writes `title:` only when the title changes. An untitled page has `title: ""`, which a reader shows as "Untitled".
- **Reading the title.** A reader takes the first of these:
  1. `title:`, when the key is present, even if it is empty
  2. a level-1 heading, ATX or setext, that is the body's first block, which then isn't shown as a block
  3. the file name without `.md`, as it is, so Obsidian's `Garden plan.md` reads as "Garden plan"
- With `title:` present, a leading heading is an ordinary heading. When a title read from a heading changes, the heading moves into `title:`, as its text without inline syntax or attributes. That is a change of the title, not of a block (section 2.3).

A README from another tool keeps its heading and gets no frontmatter when only its text is edited:

<a id="read-title-heading"></a>

```md
# Project

Install with `make`.
```

Tree: title "Project", `paragraph`. After the paragraph is edited:

<a id="ex-title-heading-edited"></a>

```md
# Project

Install with `make install`.
```

- **Names.** Every file and folder a writer names is a slug, and the names people see are data: a page's title in its `title:`, a database's in its `database.yaml` (section 2.4). The slug of a title, or of an attachment's name without its extension, is made once, when the file or folder is made:
  1. Apply NFC and Unicode's simple lowercase mapping.
  2. Keep the characters of the general categories L, M and Nd. Turn every other character into `-` and runs of `-` into one, drop `-` at the ends, and apply NFC again.
  3. Cut the name to 100 bytes at a character boundary, and drop `-` at its end. A name left empty is `untitled`.
  4. When the name clashes, add `-2`, or `-3` and so on. A page's name is its file name without `.md`, and it holds the folder of that name too. So a name clashes with any file or folder in the same folder whose name, without `.md`, equals it, and with Windows' `con`, `prn`, `aux`, `nul`, `com0` to `com9` and `lpt0` to `lpt9`.
  5. An attachment's extension follows, lowercased: `beach-day.png`.
- **Comparing names.** Two names are equal when they are equal after NFC and Unicode's simple case folding, wherever names are compared. Nothing folds accents, so `がっこう` and `かっこう` are two names.
- **Renames.** While a page's file name is the untitled name it got while its title was empty, such as `untitled-2`, it follows the title. Otherwise changing the title changes only the `title:` line. Renaming the file to match the title is a separate, explicit action.
- **Moves.** A page's subpages, databases and attachments live in the folder of its file name, `garden-plan/` beside `garden-plan.md`. Moving or renaming a page's file, or any folder, moves that folder with it and rewrites every path that passes through it: page links, Markdown links, media and file blocks, `icon`, `cover` and paths in fenced blocks, views' `database`, and the parent's `order`. It also rewrites the moved page's own relative paths that lead outside it.
- **A folder that is both.** A folder holding a `database.yaml` is a database. A page beside it with the same name is that database's page, shown with it, and has no subpages of its own.

| Title | File name |
| --- | --- |
| `Garden plan` | `garden-plan.md` |
| `Q1: plan` | `q1-plan.md` |
| `C# notes` | `c-notes.md` |
| `日本語のページ` | `日本語のページ.md` |
| `हिन्दी` | `हिन्दी.md` |
| `İstanbul` | `istanbul.md` |
| `2026-12-01` | `2026-12-01.md` |
| `Garden plan`, when `garden-plan.md` or `garden-plan/` is taken | `garden-plan-2.md` |
| empty | `untitled.md` |

**Elsewhere.** GitHub and Obsidian list the slugs. GitHub shows `title` in the frontmatter's table. Obsidian shows it as a property, and its inline title is the file name.

### 2.2 Frontmatter

- A page MAY start with frontmatter: a first line `---`, YAML, and the next line that is `---`. A page without keys has none.
- The YAML MUST be a mapping, written by section 3. A reader reads it as YAML 1.2 with the core schema. Frontmatter that isn't a mapping is kept, and none of its keys are read.
- **The page's own keys** say how the page looks or sorts. They aren't properties:
  - `title`: the page's title, on every page (section 2.1)
  - `icon`: an emoji, or an image's path relative to the page
  - `cover`: a built-in cover's name, an image's path relative to the page, or an `https:` address
  - `cover_position`: where an image cover is cut, from `0`, its top, to `1`, its bottom
  - `order`: the file names of the page's subpages, without `.md`, in the order the sidebar shows them
  - `created`: when the page was made, a day `2026-11-27` or a local time `2026-11-27T10:00`
  - `width`: `full` for the full width, left out otherwise
  - `locked`: `true` while the page is locked, left out otherwise
  - `aliases`: other names for the page, which page links match as they match its title, each a valid link target
- `title` is always the page's own key: in a database it is the Name column, and no other property is called `title`. In a database's row, a property of the database with one of the other names takes the key instead. The [workspace format](../../docs/workspace-format.md#pages) says more about each.
- **Properties** are every other key. A property's type comes from its database or from the workspace's `properties:`, else from its value.
- `$kioku` is reserved and a page has none, since pages carry no version (section 15). A reader keeps a `$kioku` key in a page and reads nothing from it.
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

**Elsewhere.** GitHub shows frontmatter as a table above the page. Obsidian shows it as the page's properties.

### 2.3 Blocks

- **The block tree.** A block is a leaf or holds blocks:
  - Leaves: a paragraph, heading, divider, code block, fenced block, block equation, HTML block, link reference definition, footnote definition, block comment, anchor line, media block, file block, and a table's row.
  - Holders: a list holds items, and a table holds rows. An item, a quote, a callout and a container hold blocks.
  - Frontmatter isn't a block, so a page's first block is the first one after it.
- **Separators.** The body starts on the line after the frontmatter's closing `---`, and the page ends with one line ending. Between blocks:
  - of the body, a quote, a callout or a container: one blank line, `>` in a quote or callout
  - of a list, or of an item: none in a tight list, one blank line in a loose one (section 4)
  - of a table: none
  - Section 10.5 adds the rule for a container's own lines.
- **The title isn't a block.** Changing it rewrites only the `title:` line, or moves a leading title heading into it (section 2.1), and every other block keeps its bytes.
- **A changed block** is one whose own text changed: a leaf's text, or a holder's own lines, such as an item's marker, a callout's first line or a container's opening and closing lines. A holder whose blocks changed hasn't changed itself.
- A writer that changes a page:
  1. keeps the bytes of every unchanged block and of the separators next to it. A new block takes the separator its siblings use, and deleting a block keeps the separator before it, or after it when it is first.
  2. moves a block with its bytes, changing only its line prefixes, such as `> ` or an item's indent. An item that moves into another list takes that list's marker.
  3. writes a changed or new block in the forms its siblings and parent use, such as their bullet character, number delimiter and indent, and in canonical form where they don't decide. So an edited item of a `*` list stays `*`, and an edited callout of an unknown kind keeps its kind. In a changed leaf, the source of each inline construct the edit didn't touch is kept, and only new or edited ones take canonical form. An edited paragraph keeps its line breaks, and new text is one line per paragraph. A changed or new table row has no padding.
  4. keeps numbered items' numbers as written, except as follows. The first item's number is the list's start, and a reader counts from it. A new or moved item takes one more than the item before it, or the start when it goes first. Deleting or moving the first item gives the new first item the start. In a list whose items all have one number, a new item takes it too.
  5. rewrites a holder's own lines only when they changed, when rule 4 renumbers an item, or when it puts a container inside another (section 10.4). It never corrects colon counts it finds.

### 2.4 Databases and templates

- A database is a folder named by the slug of its title, holding a `database.yaml` with `$kioku: database@N`, its `title:`, its properties and its views. Its rows are the pages directly inside it. Renames follow the page rule of section 2.1: a title change edits `title:`, and renaming the folder is an explicit action that rewrites what names it. The [workspace format](../../docs/workspace-format.md#databases) describes the file.
- Its templates are pages in the `_templates/` folder inside it: `trip/packing/_templates/daily.md`. No slug starts with `_`, so the folder never clashes with a row, and it moves with the database.
- **Naming a database,** as a view's `database:` does, uses its folder path from the workspace's root, `trip/packing`. A reader resolves it by the steps of section 7.1.

## 3. YAML values

These rules hold for frontmatter and for the YAML of fenced blocks.

- **Types.** A value of a key whose type is a number, a date or a checkbox, by its property or by the block's schema, is written plain: `Due: 2026-12-04`, `Rating: 4`, `Done: true`. A value of a list type, such as a relation, is always a list, also with one item. Every other value is a string. A reader goes by the key's type, so `Done: "true"` on a checkbox property is checked, and a string-typed key reads its scalar's source text, so `title: 1.50` is "1.50".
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

## 4. The base: CommonMark and GFM

- The base is [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) with GFM's tables, task list items, strikethrough and extended autolinks. Where this spec says nothing, CommonMark decides.
- GFM's other extensions aren't part of the format. Footnotes are reserved (section 1). A link reference definition is a leaf Kioku never changes.

The canonical forms:

- **Headings:** `#` to `######`, a space, then the text, with no closing `#`s.
- **Inline:** `*emphasis*`, `**strong**`, `~~strikethrough~~`, and `\` at the end of a line for a hard line break.
- **Items:** `- ` for a bullet, `- [ ] ` and `- [x] ` for a to-do, and `1. ` for a number, each one more than the one before. An item's blocks are indented to its content: 2 spaces under `- ` and `- [ ] `, 3 under `1. `, 4 under `10. `.
- **Lists:** looseness means nothing in Kioku and is kept as written. A new list is tight, unless an item holds a container, which makes it loose.
- **Quotes:** `> ` before every line, `>` alone on a blank one.
- **Dividers:** `---`, or `***` when it is the first block of a page without frontmatter, since `---` there would start frontmatter.
- **Links:** `[text](url "title")`. A web address that GFM reads back as the same link is written as itself, else `<url>`.
- **Tables:** GFM's rows with one space around each cell, `| a | b |`, and a delimiter row `| --- | :-: |`, without padding.

A reader also accepts CommonMark's other forms, such as `*` and `+` bullets, `)` after numbers, setext headings, `[X]`, `~~~` fences and indented code.

<a id="ex-base"></a>

```md
## Shopping

- [x] Bread
- Fruit
  - Apples
- [ ] Tomatoes

| Item | Qty |
| --- | --- |
| Hooks | 4 |
```

**Elsewhere.** GitHub and Obsidian render all of it, and render footnotes too.

## 5. Media and files

An **image block** is a paragraph holding only an image, optionally followed by a space and attributes:

```ebnf
media-line = "![" , alt , "](" , path , [ " " , '"' , caption , '"' ] , ")" , [ " " , attributes ] , [ anchor ] ;
```

- **Paths** are relative to the page. In each segment, a space, `%`, `(`, `)`, `<`, `>`, `#`, `?` and control characters are percent-encoded, so a space is `%20`. Everything else, other scripts included, is written as itself. A media block MAY instead link an `https:` address.
- A path's **extension** is the one to five letters or digits after the last `.` of its part before any `?` or `#`, at least one of them a letter, in any letter case. It says which block a media line is:
  - video: `mp4`, `m4v`, `mov`, `webm`, `ogv`, which takes `align` and `width`
  - audio: `mp3`, `m4a`, `aac`, `wav`, `ogg`, `oga`, `opus`, `flac`, which takes no attributes
  - PDF: `pdf`, which takes `height`
  - image: any other, which takes `align` and `width`
- The link's title is the caption. A block without a caption has no title. The alt text is kept as written, and a new block's alt is its file's name.
- An empty image block is `![]()`.
- A **file block** is a paragraph holding only a link to a relative path with an extension other than `.md`: `[name](path "caption")`. The link text is the name it shows, and the title is the caption. The empty file block is `[]()`. Otherwise a link to a path without an extension, ending in `/`, ending in `.md`, or to a web address is a link in text.
- A reader reads Obsidian's `![[photo.png|300]]`, whose target has an extension other than `.md`, as the media block of that file, with `|300` as `width=300`. A writer writes the forms above.

<a id="ex-media"></a>

```md
![Beach at dawn](garden-plan/beach-day.png "The first morning") {align=left width=420}

![report.pdf](garden-plan/report.pdf) {height=600}

[tickets.zip](garden-plan/tickets.zip "Both ways")
```

**Elsewhere.** GitHub and Obsidian show images, with the attributes after them as text, and file blocks as links. What they show for video, audio and PDFs wasn't checked.

## 6. Forms GitHub and Obsidian both render

### 6.1 Callouts

```ebnf
callout-line = "> [!" , kind , [ "|" , metadata ] , "]" , [ "+" | "-" ] , [ " " , title ] , [ " " , attributes ] , [ anchor ] ;
kind         = letter , { letter | digit | "-" } ;
metadata     = ? any text without "]" ? ;
title        = ? inline Markdown up to the attributes or anchor ? ;
```

- A quote is a callout when its first line, after `>` and one optional space, is a `callout-line`. Anything else is a quote, such as `> [!note]text`, `> [!]`, `> \[!note]`, or `[!note]` on a later line.
- The callout's blocks follow on lines starting with `> `, and `>` alone on blank lines.
- A writer writes one of the kinds `note`, `tip`, `important`, `warning` and `caution`, in lowercase, and no metadata or fold. The kind sets the callout's emoji.
- The title is optional. A callout without a title but with attributes is `> [!note] {background=red}`. The title and attributes are split as a container's are (section 10.3).
- A callout takes `color`, `background` and `icon`.
- A reader reads the kind without case, and shows a kind it doesn't know as `note`, keeping it as written. Metadata and a fold are kept and mean nothing.

<a id="ex-callout"></a>

```md
> [!tip] Budget {background=green icon=💶}
> 600 € for both.
>
> The trains are booked.
```

<a id="ex-callout-untitled"></a>

```md
> [!note]
> Never in the dishwasher.
```

<a id="read-quote-not-callout"></a>

```md
> [!note]text stays a quote.
```

Tree: `quote [paragraph]`

**Elsewhere.** GitHub shows a callout of one of the five kinds as an alert only when `[!kind]` is alone on its line. With a title or attributes, it shows a plain quote starting with "[!tip] Budget". Obsidian shows callouts of every kind with their titles, and attributes as text in the title.

### 6.2 Math

- **Inline math** is `$…$`, in LaTeX. A `$` opens math when no whitespace follows it. A reader then takes the first `$` on the same line that has no whitespace before it and no digit after it as the closer. A `$` without a closer is text.
- **Display math in a line** is `$$…$$`. A reader reads `$$` before `$`, and the next `$$` on the same line closes it, whitespace inside allowed.
- Inline math binds like a code span: nothing inside it is read as other syntax.
- **A block equation** is a line `$$`, the LaTeX, and a line `$$`. A paragraph holding only `$$…$$` on one line is a paragraph with display math.
- A writer escapes a `$` as `\$` only where the text would otherwise read as math, and then escapes the opening `$`. So `$5 and $10` is written as typed.

<a id="ex-math"></a>

```md
The area grows with $r^2$, and it costs $5 and $10.

$$
A = \pi r^2
$$
```

<a id="read-math-currency"></a>

```md
It costs $5, and the area is $r^2$. Copy $SRC/$DST.
```

Tree: `paragraph [text, math "5, and the area is $r^2", text, math "SRC/", text]`. A writer writes the text the person typed as:

<a id="ex-math-escaped"></a>

```md
It costs \$5, and the area is $r^2$. Copy \$SRC/$DST.
```

**Elsewhere.** GitHub and Obsidian render both.

### 6.3 Code and diagrams

````ebnf
code-open = fence , [ language , [ " " , info-rest ] ] , [ anchor ] ;
fence     = "```" , { "`" } ;
language  = ? the first word of the info string ? ;
info-rest = attributes | ? any other text up to the anchor, kept as written ? ;
````

- The language is a [GitHub Linguist](https://github.com/github-linguist/linguist/blob/main/lib/linguist/languages.yml) name or alias, so `js` and `javascript` both work. A writer writes the language the person chose. Without a language, the code is plain text.
- The rest of the info string is kept as written. When it reads as attributes, they are the block's, though no key is registered for code yet. A code block with attributes MUST have a language, `text` if nothing else, since braces in first place break the language on GitHub.
- A writer makes the fence longer than any run of backticks starting a line inside, and uses `~~~` when the info string holds a backtick.
- A ` ```mermaid ` block is a Mermaid diagram.
- A fence whose first word is a block's identity, such as `kioku-view@1`, is a block, not code (section 10.7).

<a id="ex-code"></a>

````md
```bash
rsync -a ~/Notes /Volumes/Backup/Notes
```
````

**Elsewhere.** GitHub and Obsidian highlight by the first word and don't show the rest. Both render Mermaid.

## 7. Obsidian's forms

### 7.1 Page links

```ebnf
page-link = "[[" , [ target ] , [ "#" , heading ] , [ "|" , label ] , "]]" ;
target    = ? a page's file path from the workspace's root, or its end, without ".md"; or a title ? ;
heading   = ? a heading's plain text in that page ? | "^" , anchor-id ;
label     = ? inline Markdown ? ;
```

- A target MUST NOT hold `]]`, `|`, `#` or a line ending. A link without a target names its own page: `[[#Fuses]]`.
- **Writing.** A writer writes the shortest end of the page's path, without `.md`, that names only that page: `[[garden-plan]]`, or `[[ideas/garden-plan]]` when another `garden-plan` exists. People and agents SHOULD link so too. A writer writes a label only for text the person chose, since a link without one shows the page's title. In a table cell, a page link's `|` is written `\|`.
- **Two forms.** A target in **file form** has no uppercase letter and holds only characters of the categories L, M and Nd, `-` and `/`. Any other target, such as `[[Garden plan]]`, is in **title form**.
- **Matching** compares names as section 2.1 says. A file-form target matches by the first of these steps that finds a page:
  1. the page at that path from the workspace's root
  2. in a database's row, a row of the same database with that file name
  3. a page whose path ends with the target after a folder separator, where a template counts only when no other page does
- A title-form target matches a page whose title, or one of whose `aliases`, is the target. When none does, it matches as a file-form target, as other tools' links such as `[[Van/Wiring]]` need.
- More than one page in the same step makes the link **ambiguous**. A reader says so and doesn't pick one. When no page matches, the same steps find a database by its folder path, its folder name or its title.
- A heading part names the first heading in the page whose plain text equals it, compared as names are. After `#`, a part starting with `^` names a block's anchor, never a heading: `[[van/wiring#^fuses]]` (section 9.4).
- **Keeping links true.** A writer that makes a page, changes a title or `aliases`, or moves or renames a file, so that an existing link would name another page, no page, or more than one, rewrites that link in file form, keeping its heading and label.
- A link without a label shows its page's title, or its target as written when it matches nothing.
- A Markdown link to a `.md` file, `[Wiring](van/wiring.md)` or `[Fuses](van/wiring.md#fuses)`, its path relative to the page and percent-decoded, is a page link to that page, kept in its form.
- Obsidian's `![[Page]]` is reserved (section 1). Section 5 covers `![[photo.png]]`.
- In frontmatter, a link is a quoted value, `"[[ana]]"`.

<a id="ex-page-links"></a>

```md
Ask [[ana]] about the [[van/wiring#Fuses|fuse list]], and see [[q1-plan]].
```

Both of these name `garden-plan.md`, whose title is "Garden plan", while no other page has that file name or title:

<a id="read-page-link-title"></a>

```md
[[garden-plan]] and [[Garden plan]]
```

Tree: `paragraph [page link to garden-plan.md, text, page link to garden-plan.md]`

`meeting.md` was retitled "Standup", and a new page titled "Meeting" became `meeting-2.md`. A title-form link follows the title, and a file-form link the file:

<a id="read-page-link-renamed"></a>

```md
[[Meeting]] and [[meeting]]
```

Tree: `paragraph [page link to meeting-2.md, text, page link to meeting.md]`

**Elsewhere.** GitHub shows the brackets as text. Obsidian resolves links by file name and shows the target as written unless the link has a label. It doesn't resolve a link by `title:` or an alias it doesn't read.

### 7.2 Highlights

```ebnf
highlight = "==" , ? inline Markdown, delimited by the rules of "~~" for strikethrough ? , "==" ;
```

A highlight is a yellow background on its text: the same as `[text]{background=yellow}`, which a writer writes as `==text==`.

<a id="ex-highlight"></a>

```md
Bring ==the receipt== to the shop.
```

**Elsewhere.** GitHub shows the `==` as text. Obsidian highlights.

## 8. Kioku's inline forms

### 8.1 Date mentions

```ebnf
mention = "@" , moment , [ "/" , moment ] ;
moment  = day , [ "T" , hour , ":" , minute ] ;
day     = digit , digit , digit , digit , "-" , digit , digit , "-" , digit , digit ;
```

- A mention is a day, `@2026-12-02`, a day and time, `@2026-12-02T09:30`, or a range, `@2026-11-23/2026-11-29`, whose ends MAY have times. The hour is 00 to 23 and the minute 00 to 59, and a day that doesn't exist, such as `@2026-02-30`, is text. Times are in the reader's time zone.
- The `@` starts a word: after a letter or digit of any script, `_`, `@`, `.`, `/`, `-` or `\` it is text. The mention ends a word: followed by a letter or digit, `_`, `/`, `-`, a `.` and a letter or digit, or a `:` after a time or before a digit, it is text. So `me@2026-12-02.com` is an email address, and `@2026-12-02: bring the plan` is a mention.
- A reader shows a mention as a date in its own words, such as "Today" or "2 Dec 2026", so the file stays the same while the words follow the calendar. A mention has no label, and the words it was made from, such as Notion's "@December 2, 2026", aren't kept.
- In a database's template, `@{{date:iso}}` is a mention of the day a page is made for.

<a id="ex-date-mentions"></a>

```md
Booked for @2026-12-09, from @2026-12-09T09:30 to @2026-12-11.

Kickoff @2026-12-02: bring the plan.
```

<a id="read-date-mention-text"></a>

```md
Write to me@2026-12-02.com. @2026-02-30 and @2026 are text.
```

Tree: `paragraph [text]`

**Elsewhere.** GitHub and Obsidian show the text as written.

### 8.2 Spans

```ebnf
span = "[" , ? inline Markdown ? , "]" , attributes ;
```

- A span takes `color` or `background`, and a yellow background is written as a highlight (section 7.2).
- A `[` right before `[[` opens a span, so a page link can be colored.
- **Inline blocks,** reserved for a later version: a span whose first class is an identity, `.kioku-<name>` or `.<owner>-<name>@N` (section 17), is an inline block. A reader keeps one it doesn't know as written and shows its text.

<a id="ex-span"></a>

```md
Mostly plain, with a [red word]{color=red}, a [blue one]{background=blue} and [[[ana]]]{color=purple}.
```

**Elsewhere.** GitHub and Obsidian show the brackets and braces as text.

### 8.3 Underline

`<u>text</u>` underlines its text, which may hold other formatting. A `<u>` and the next `</u>` in the same run of text pair up. A tag without its pair, or a pair crossing other formatting such as `<u>**a</u>b**`, is HTML (section 12).

<a id="ex-underline"></a>

```md
Read the <u>small print</u> first.
```

**Elsewhere.** GitHub drops the tags and keeps the text. Obsidian underlines in its reading view.

## 9. Attributes

Attributes are a block's or a span's presentation. **The test:** another tool could drop them and lose no content. What a block shows is content and goes in its body.

### 9.1 Syntax

```ebnf
attributes = "{" , [ ws ] , entry , { ws , entry } , [ ws ] , "}" ;
entry      = key , "=" , value | "." , identifier , [ "@" , version ] | "#" , identifier ;
key        = identifier ;
identifier = ( letter | "_" ) , { letter | digit | "_" | "-" } ;
value      = bare | double | single ;
bare       = ? one or more characters, except whitespace, quotes and braces ? ;
double     = '"' , { ? any character except '"', "\", braces and line endings ? | '\"' | "\\" } , '"' ;
single     = "'" , { ? any character except "'", braces and line endings ? } , "'" ;
ws         = ? spaces or tabs ? ;
```

- A writer writes a value bare when it can, else in double quotes, with one space between entries and no `ws` inside the braces: `{ icon="🌱"  color=red }` is written `{color=red icon=🌱}`. A reader accepts single quotes too.
- A value can't hold braces or a line ending.
- Keys are case-sensitive. When a key is repeated, the last one counts. When a block or span has both `color` and `background`, `background` counts.
- Braces that don't read as attributes are text: `Costs {5}`, `{a b}`.

### 9.2 Placement

- **On a block:** after a space at the end of its lead text, on that text's last line, before an anchor if the block has one (section 9.4):
  - a paragraph's or heading's text
  - a list item's first paragraph, and the attributes are the item's
  - a quote's first paragraph, and the attributes are the quote's
  - a callout's first line
  - an image block's or file block's line
  - a container's opening line, or a fence's opening line after its identity or language
- A lead text that is only attributes is empty text with those attributes: `{color=red}` alone is an empty red paragraph, and `- {color=red}` an empty red item.
- When nested blocks' lead texts end at the same place, the attributes belong to the outermost: in `> - Sharpen {color=green}` they color the quote.
- **On a span:** right after the `]`, as in section 8.2.
- Tables, dividers, block equations and frontmatter take none. Braces after a link, `[link](url){.wide}`, are text.

<a id="read-attributes-nested"></a>

```md
> - Sharpen {color=green}
```

Tree: `quote {color=green} [list [item [paragraph]]]`

### 9.3 The registry

These keys are the whole vocabulary. A writer writes them in this order, then other keys as they were written, then ids, then classes. A key is added here once the app uses it, which doesn't change the version (section 15).

- `color`, `background`: `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink` or `red`, none by default. On a span, paragraph, heading, list item, to-do, quote, callout or toggle.
- `icon`: an emoji, the kind's by default. On a callout.
- `level`: 1 to 6. On a toggle, which makes it a toggle heading.
- `ratio`: a number above 0, without a trailing `.0`, such as `2` or `1.5`, 1 by default. On a column.
- `align`: `left` or `right`, centered by default. On an image, video or embed.
- `width`: pixels, the page's width by default. On an image, video or embed.
- `height`: pixels, the block's own by default. On a PDF or embed.

Then:

- A writer leaves out a key at its default, such as `ratio=1`.
- A value a key doesn't take, such as `align=center`, reads as the default and is kept.
- A key on a block that doesn't take it, an unknown key and a class are kept as written and mean nothing. An id, `#intro`, is kept and not shown, means nothing yet, and a writer writes none. The other entries apply.
- The registry's keys have no `-`. Keys with one are third parties' (section 17).

<a id="ex-attributes"></a>

```md
## Plans {background=gray}

A calm paragraph. {color=blue}

{color=red}

- Done soon {color=green}
- Plain
- {color=red}
```

<a id="read-heading-id"></a>

```md
## Intro {color=red #intro}
```

Tree: `heading "Intro" {color=red #intro}`, red.

**Elsewhere.** GitHub and Obsidian show attributes as text. On GitHub they also change a heading's anchor, `#plans-backgroundgray`.

### 9.4 Block anchors

Reserved for block links and comments in a later version. Kioku writes no anchors yet, and keeps one it finds.

```ebnf
anchor    = " ^" , anchor-id ;
anchor-id = ( letter | digit ) , { letter | digit | "-" } ;
```

- An anchor names one block, so a link's `#^id` can point at it (section 7.1). It ends the line its attributes go on (section 9.2), after them: `text {color=red} ^fuses`. That is a paragraph's last line, as Obsidian and Foam write it, and the first line of most other blocks.
- A reader keeps an anchor and doesn't show it, as Obsidian does. Titles and info strings end before it.
- A writer adds an anchor only when something comes to refer to the block, and keeps it with the block when the block is edited or moved.
- `^id` is the one form. An id in attributes, `{#id}`, isn't an anchor. A list, quote or table may instead be followed, after a blank line, by an anchor line, which is reserved (section 1).
- A `^` is an anchor only there: after a space, at the very end of the line, followed by letters, digits and `-`. Anywhere else, as in `2^10` or `x ^y z`, it is text.

<a id="ex-anchor"></a>

```md
The fuse list is behind the seat. ^fuses
```

<a id="read-toggle-anchor"></a>

```md
:::toggle Plan {color=red} ^plan

Book the van.

:::
```

Tree: `toggle "Plan" {color=red} ^plan [paragraph]`

**Elsewhere.** Obsidian links to the anchor and hides it. GitHub shows it as text.

## 10. Kioku's blocks

### 10.1 Two envelopes

A Kioku block takes one of two envelopes, chosen by one question: does it hold Markdown a person writes?

- **Yes: a container,** opened and closed by lines of colons. Its body is Markdown.
- **No: a fenced block,** a code fence whose body is YAML, or empty. It holds data, settings, or nothing when what it shows is worked out.

### 10.2 Identity and version

A block's **identity** names it, on its opening line. A Kioku container's identity is a bare name. A Kioku fenced block's identity is `kioku-`, its family and `@` with the family's version. Third parties' identities are in section 17.

| Block | Envelope | Identity |
| --- | --- | --- |
| Toggle | container | `toggle` |
| Columns | container | `columns` |
| Column | container | `column` |
| View | fenced block | `kioku-view@1` |
| Embed | fenced block | `kioku-embed@1` |
| Bookmark | fenced block | `kioku-bookmark@1` |
| Table of contents | fenced block | `kioku-contents@1` |

- `@1` is the version of the block's format, not a count or an id. A writer writes the current version listed here and never changes it by hand. A reader reads a Kioku fence without `@N`, ` ```kioku-view `, as the current version.
- A Kioku container has no version of its own. The workspace's version covers it, as it covers the rest of the page (section 15).

### 10.3 Containers

```ebnf
container-open     = colons , container-identity , [ " " , title ] , [ " " , attributes ] , [ anchor ] ;
container-close    = colons ;
colons             = ":::" , { ":" } ;
container-identity = name , [ "@" , version ] ;
name               = letter , { letter | digit | "-" } ;
title              = ? inline Markdown up to the attributes or anchor ? ;
```

- Names are case-sensitive, so `:::Toggle` is an unknown block. An identity with `@N` is a third party's when it has the form of section 17. Any other, such as `toggle@1` or `kioku-x@1`, is an unknown block. Kioku avoids names other tools give a meaning, such as `tip`, `note` and `details`, unless it means the same.
- An opening line is three or more colons with the identity right after them. A closing line is colons alone. A reader also accepts one space between the colons and the identity, `::: toggle`, attributes right after the identity, up to three spaces before either line, and spaces after it.
- An opening line, and a closing line that closes something, interrupt a paragraph and are never a lazy continuation line. A line of colons that closes nothing is text, and continues a paragraph before it.
- Inside a list item or a quote, every line of the container carries the item's indent or the quote's `> `, as any block there does.
- A code block, HTML block, block comment or block equation inside a container ends at its own closing line. Only when none follows before the end of the nearest list item, quote or callout around it, or of the page, does it end at the first line that closes a container around it.
- **Title and attributes.** When the line ends in a space and `{…}` that reads as attributes, those are the attributes. The title is the text between the identity's space and the attributes, the anchor or the line's end. So:
  - A title is never quoted. A `"` in it is a quote mark.
  - A title that would end in a space and braces that read as attributes writes its `{` as `\{`.
  - A title may hold colons, bold, links and page links.
- A writer MUST close every container it writes, and closes an unclosed one before it adds a block after it. A container that is never closed runs to the end of its parent.

<a id="ex-toggle-title"></a>

```md
:::toggle The "good" knives {color=purple}

- Sharpen monthly

:::
```

<a id="read-toggle-title-braces"></a>

```md
:::toggle Costs {5}

Nothing yet.

:::
```

Tree: `toggle "Costs {5}" [paragraph]`

A code sample holding colon lines stays code, in the toggle:

<a id="read-container-code-colons"></a>

````md
:::toggle How to write a tip

```md
::: tip
Careful
:::
```

:::

## Next section
````

Tree: `toggle "How to write a tip" [code], heading`

So does a commented-out toggle:

<a id="read-container-comment"></a>

```md
:::toggle Plan

<!--
:::toggle Old idea
Dropped.
:::
-->

Current plan.

:::
```

Tree: `toggle "Plan" [html, paragraph]`

So does an Obsidian comment:

<a id="read-container-percent-comment"></a>

```md
:::toggle Plan

%%
:::
%%

Current plan.

:::
```

Tree: `toggle "Plan" [comment, paragraph]`

So does a colon line longer than any open count:

<a id="read-container-code-long-colons"></a>

````md
:::toggle Sample

```md
:::::columns
```

:::
````

Tree: `toggle "Sample" [code]`

Only an unclosed code block ends at the toggle's closing line:

<a id="read-container-ends-code"></a>

````md
:::toggle Setup

```js
let x = 1

:::

After.
````

Tree: `toggle "Setup" [code], paragraph`

### 10.4 Nesting

- **Reading.** A closing line closes the innermost open container with exactly as many colons, with everything open inside it. When none has as many, it closes the outermost open container with fewer. When none has fewer, it is text. Only containers open around the line count, up to the nearest list item or quote.
- **Writing.** Count from the inside out. A container with no container inside it gets three colons. A container with others inside it gets one colon more than the most colons any of them has. Containers inside a list item or quote within it don't count.
- **Columns.** A writer writing a columns container whole gives all its columns the count of the one that needs the most. A column added later gets the most colons of the columns beside it, or more when it needs more. So an edited row of columns may hold columns of different counts, which is as valid as the even form.
- **Adding a level.** When a container goes inside one that has as many colons, the writer raises that one's opening and closing lines by one colon, and every container around it that then needs more. Every other container keeps its bytes, sibling columns too. This is the only time a writer changes a count.

Adding a toggle inside `ex-toggle` (section 11.1):

<a id="ex-nesting-after"></a>

```md
::::toggle Questions for the landlord {color=purple}

- Who services the boiler?
- Is there a bike shed?

:::toggle Answers

None yet.

:::
::::
```

Columns, one of which holds a toggle:

<a id="ex-nesting-columns"></a>

```md
:::::columns
::::column
:::toggle Knives

- Chef's knife

:::
::::

::::column

> Measure twice.

::::
:::::
```

Equal counts read as the nesting they look like:

<a id="read-nesting-same-count"></a>

```md
:::toggle A
:::toggle B
:::
:::
```

Tree: `toggle "A" [toggle "B"]`. A writer writes it as:

<a id="ex-nesting-same-count"></a>

```md
::::toggle A
:::toggle B
:::
::::
```

<a id="read-stray-closer"></a>

```md
A paragraph.
:::
```

Tree: `paragraph`

### 10.5 Blank lines in containers

- A writer puts a blank line between a container's line and Markdown content next to it: after an opening line, and before a closing line.
- An opening line followed by the opening line of its first block, and a closing line followed by the closing line around it, have no blank line between them. An opening line followed by its own closing line, an empty container, has none either.
- A reader accepts containers with or without these blank lines, and blank lines between any two container lines.
- **Why.** Without them, GitHub runs the lines into one paragraph, and Prettier moves a closing line after a list item or callout into it.

<a id="read-container-tight"></a>

```md
:::toggle Before we leave
- [ ] Pay the deposit
:::
```

Tree: `toggle "Before we leave" [list [item [paragraph]]]`. A writer writes it as:

<a id="ex-toggle-blank"></a>

```md
:::toggle Before we leave

- [ ] Pay the deposit

:::
```

### 10.6 Fenced blocks

```ebnf
fence-open     = fence , fence-identity , [ " " , attributes ] , [ anchor ] ;
fence-identity = "kioku-" , name , [ "@" , version ] | party-identity ;
version        = ? a digit from 1 to 9 ? , { digit } ;
```

- A fenced block's fence is backticks, made longer than any run of backticks starting a line inside, as for code. A `~~~` fence is always code.
- The body is a YAML mapping, written by section 3, or empty.
- A block with an empty body is written with its closing fence on the next line, with no blank line inside.
- A writer writing a body whole writes its keys in the order the block lists them (section 11), then other keys. Editing a body follows frontmatter's rule (section 2.2).
- A body that doesn't read as a YAML mapping is kept and shown as its source.

### 10.7 Blocks a reader doesn't know

- A backtick fence whose first word has the form of an identity, `kioku`, `kioku-…` or `<owner>-<name>@N`, is a block, whether a reader knows it or not. Any other first word is a language, and the fence is code.
- A reader keeps a block it doesn't know byte for byte. It shows an unknown container as a frame labeled with its identity and title, its body rendered as Markdown, and an unknown fenced block as its source.

**Elsewhere,** for every Kioku block:

- **Containers.** GitHub and Obsidian show the opening and closing lines as text, and the body as Markdown, given the blank lines of section 10.5. A toggle doesn't fold, columns stack, and a toggle heading isn't a heading.
- **Fenced blocks.** GitHub and Obsidian show a plain code block holding the YAML. GitHub doesn't show the attributes. A table of contents is an empty code block.

## 11. The blocks

### 11.1 Toggle

A block that opens and closes: a title, then Markdown inside. The title is optional. A toggle takes `color` or `background`. Whether it is open is never written.

<a id="ex-toggle"></a>

```md
:::toggle Questions for the landlord {color=purple}

- Who services the boiler?
- Is there a bike shed?

:::
```

<a id="ex-toggle-untitled"></a>

```md
:::toggle {background=red}

Nothing yet.

:::
```

### 11.2 Toggle heading

A toggle with `level` is a toggle heading: its title shows as a heading of that level, which counts in the page's outline, and it folds what is inside.

<a id="ex-toggle-heading"></a>

```md
:::toggle Week 49 {level=2}

Nothing planned yet.

:::
```

### 11.3 Columns

- A columns container holds two or more column containers side by side, and a writer puts nothing else in it. A reader keeps anything else there as written.
- Each column holds Markdown and MAY be empty. A column's `ratio` is its share of the row: `ratio=2` beside a column without one takes two thirds.
- Columns and columns containers take no title.

<a id="ex-columns"></a>

```md
::::columns
:::column {ratio=2}

The wide column.

:::

:::column

The narrow one.

:::
::::
```

### 11.4 View

Rows of a database shown in a page, as Notion's linked view. It takes no attributes. Its body:

- `database`, required: the database's folder path from the workspace's root, resolved as section 2.4 says. When it is ambiguous, the block says so and shows no rows.
- `view`: the name of one of the database's saved views. Without it, the block shows all rows, laid out as the database's first view that filters none out.
- The keys of a saved view, except `name`, as in the [workspace format](../../docs/workspace-format.md#views), for this block only: `filter` adds to the saved view's filter, and the others replace the saved view's. `group_by: none` turns grouping off, and `columns: []` hides every property.
- `limit`: how many rows show before "Load more". 10 without it.
- `tabs`: several views shown as tabs. Each tab is a mapping of `name`, its label, and the keys above. A tab without `database` shows the block's. With `tabs`, the block's top-level keys other than `database` and `tabs` apply to no tab, and a writer writes none.
- **Order:** `database`, `view`, `type`, `filter`, `sort`, `group_by`, `columns`, `wrap`, `open`, `widths`, `calculate`, `order`, `preview`, `card_size`, `limit`, `tabs`. In a tab, `name` comes first.
- In a filter, the value `$this` is the page holding the block. A relation to this page is `contains: $this`. The word `this` is only a word.

<a id="ex-view"></a>

````md
```kioku-view@1
database: work/projects
view: Active
filter:
  - property: Owner
    contains: $this
sort:
  - property: Due
    order: ascending
limit: 25
```
````

<a id="ex-view-tabs"></a>

````md
```kioku-view@1
database: tasks
tabs:
  - name: Today
    view: Today
  - name: Board
    type: board
    group_by: Status
  - name: Reading
    database: reading-list
    filter:
      - property: Status
        is: Reading
```
````

### 11.5 Embed

A web page, video or map shown in a frame. Its attributes are `align`, `width` and `height`. Its body, in this order:

- `url`, required: the link as pasted. A reader works out the frame from it.
- `title`: what the linked page called itself.
- `image`: a poster, a file beside the page, its path relative to the page.
- `caption`.

<a id="ex-embed"></a>

````md
```kioku-embed@1 {align=left width=560 height=315}
url: https://www.youtube.com/watch?v=aqz-KE-bpKQ
caption: The opening scene
```
````

### 11.6 Bookmark

A link shown as a card. It takes no attributes. Its body, in this order:

- `url`, required: the link as pasted.
- `title`, `description`, `image` and `icon`: what the linked page said, filled in by Kioku once, when the block is made or its link changes. `image` and `icon` are files beside the page, their paths relative to the page.
- `caption`.

A writer MAY write only `url` and `caption`.

<a id="ex-bookmark"></a>

````md
```kioku-bookmark@1
url: https://www.gov.uk/council-tax
title: Council Tax - GOV.UK
caption: For the new flat
```
````

### 11.7 Table of contents

The page's headings and toggle headings, at any depth, in page order and kept up to date. Its body is empty, and it takes no attributes.

<a id="ex-contents"></a>

````md
```kioku-contents@1
```
````

## 12. HTML

- A writer writes no new HTML, except `<u>…</u>` for underline (section 8.3). HTML already in a page is kept, by section 2.3.
- An HTML block is kept byte for byte and shown as its source. Nothing in it is read.
- In text, only the tags are HTML: they are kept and shown as their source, and the text between them is Markdown, as in CommonMark.

<a id="read-html"></a>

```md
<span style="color: red">Due @2026-12-02</span>
```

Tree: `paragraph [html, text, mention, html]`

**Elsewhere.** GitHub renders a safe subset of HTML and Obsidian renders HTML, so a page holding HTML looks different there.

## 13. Escaping

A writer escapes a character with `\` only where the text would otherwise read as syntax. Prose such as `snake_case`, `5 * 3`, `$5 and $10`, `[note] here` and `a ~ b` is written as typed. Beyond CommonMark's own cases, a writer escapes:

| Text | Written |
| --- | --- |
| a line of text starting with three colons | `\:::` |
| a `$` that would open math | `\$` |
| an `@` that would start a date mention | `\@` |
| `==` that would highlight | `\==` |
| `[` that would open a page link or a span | `\[` |
| a space and braces ending a lead text, or braces that are all of it, that would read as attributes | ` \{…}`, `\{…}` |
| `<u>` or `</u>` typed as text | `\<u>`, `\</u>` |
| a `^` that would read as a block anchor | `\^` |
| text that would read as a reserved form (section 1), such as `%%` or `[^` | `\%%`, `\[^` |

These can't be written, so a writer refuses them or says them another way:

- a page link with a target section 7.1 forbids
- a date mention right after a letter or digit
- inline math with whitespace at either end or holding a `$`, and a block equation holding a `$$` line
- an attribute value holding braces or a line ending
- a container's title over more than one line
- attributes of their own on a quote's first paragraph, on a list's first item when the list opens a quote, or on the first item of a list that opens an item, as in `- - a`

## 14. Precedence

Where one input could read as two constructs:

1. **Code, math, HTML blocks, block comments and footnote definitions** come first: nothing in them is Kioku's syntax. Only an unclosed one ends at a container's closing line (10.3).
2. **Frontmatter against a divider:** a first line `---` with another `---` line later starts frontmatter, so a divider that is the first block of a page without frontmatter is `***`.
3. **`@` mentions against `@N` versions:** an identity is never read as text, and a mention needs a whole day after a word boundary (8.1).
4. **Span, link and page link:** `[[` opens a page link, but a `[` right before it opens a span (7.1, 8.2).
5. **`^` against a block anchor:** a `^` is an anchor only after a space at the very end of the line its block's attributes go on, and a link's `#^` names an anchor, never a heading (9.4, 7.1).
6. **Reserved forms against text:** footnotes, `%%…%%`, `<details>`, `![[Page]]` and anchor lines end where section 1 says, and are kept and shown as source (1).
7. The others are stated where their constructs are: callout and quote in 6.1, `$` and currency in 6.2, container lines and text in 10.3 and 10.4, title and attributes in 10.3, block fences and code in 10.7, attributes and braces in 9, and media and inline in 5.

In a page without frontmatter:

<a id="ex-divider-first"></a>

```md
***

The page starts with a divider.
```

## 15. Versions

- **Pages carry no version.** The workspace's `kioku.yaml` holds `$kioku: workspace@N` as its first key, and that version covers every page: its frontmatter, its Markdown and its containers. This spec is `workspace@1`. A `database.yaml` carries its own, `$kioku: database@N`, and a fenced block its own `@N`, since their contents change on their own.
- **Untagged is current.** A workspace without `kioku.yaml` or without the key, and a Kioku fence without `@N`, read as the current version.
- **Adding never changes a version.** A new key, attribute, block or form is read by newer readers and kept by older ones.
- **Removing or renaming does,** and the update step rewrites the old form. If a view's `limit` were renamed `page_size`, views would become `view@2`, and the update step would rewrite `limit` in every `view@1` block.
- **Old names keep their meaning.** A key or form never gets a new meaning. So a page out of its workspace or an untagged fence is never misread: at worst a removed form shows as unknown, kept as written.
- A workspace or block in an older or newer version than the reader knows is read-only until it is updated, as the [workspace format](../../docs/workspace-format.md#format-versions) says.

## 16. Reserved names

- **Frontmatter:** `$kioku`, which pages don't hold, and the page's own keys `title`, `icon`, `cover`, `cover_position`, `order`, `created`, `width`, `locked` and `aliases`.
- **Kioku's YAML files:** `$kioku`, with the families `workspace` and `database`.
- **Folders:** `_templates` in a database's folder.
- **Container names:** every name without a `-`, in use `toggle`, `columns` and `column`, and every name starting with `kioku-`.
- **Fence words:** `kioku`, and every word starting with `kioku-`, in use `kioku-view`, `kioku-embed`, `kioku-bookmark` and `kioku-contents`.
- **Attribute keys:** every key without a `-`, owned by the registry of section 9.3.
- **Callout kinds:** `note`, `tip`, `important`, `warning` and `caution`.
- **Span classes:** a first class `.kioku-…` or `.<owner>-<name>@N`, for inline blocks.
- **Filter values:** `$this`.
- **Anchors:** `^id` at the end of a block's line, and `#^` in a link (section 9.4).
- **Forms kept, not yet read:** those listed in section 1.

## 17. Blocks from third parties

Kioku has no third-party blocks yet. When it does, they follow this pattern, so no name they take can clash with Kioku's:

```ebnf
party-identity = owner , "-" , name , "@" , version ;
owner          = letter , { letter | digit } ;
```

- **Identity:** `<owner>-<name>@N`, as ` ```acme-chart@2 ` or `:::acme-quiz@1 Title`. The owner is a name the third party holds, such as its domain's or package's, and MUST NOT be `kioku`. `@N` is required, so an identity never reads as a code language such as `objective-c`.
- **Envelope:** by the rule of section 10.1. A container's body is Markdown, and a fenced block's body is YAML, whose schema the owner holds.
- **Attributes:** the registry's keys, and keys starting with the owner and `-` for a block's own settings: `:::acme-quiz@1 Capitals {acme-shuffle=true}`.
- **Inline blocks** are spans whose first class is the identity (section 8.2).
- A reader without the block keeps and shows it as section 10.7 says.

## Appendix A. A whole page

<a id="ex-page"></a>

````md
---
title: Lisbon trip
icon: 🧳
Status: Planning
Owner:
  - "[[ana]]"
---
## Packing {background=gray}

A short trip, booked for @2026-12-09. {color=blue}

- Clothes
  - Rain jacket
  - [ ] Walking shoes
- Documents {color=red}

> [!tip] Budget {background=green}
> 600 € for both.

:::::columns
::::column {ratio=2}
:::toggle Before we leave

- [ ] Pay the deposit

:::
::::

::::column

Two nights in [[lisbon]], then [[coast|the coast]].

::::
:::::

::::toggle Notes
:::toggle How to add a toggle

```md
:::toggle Title

Text.

:::
```

:::
::::

```kioku-view@1
database: lisbon-trip/packing
view: Not packed
```
````
