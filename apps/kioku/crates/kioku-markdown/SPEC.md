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
- **Unedited blocks keep their bytes,** by the rules of section 2.3.
- **Examples.** Each example is a fenced `md` block after an anchor, so a test can extract it:
  - `ex-…` marks canonical text. A reader reads it as the text around it says, and a writer writing the same blocks writes it byte for byte.
  - `read-…` marks input that only a reader accepts, or that reads differently from how it may look. The sentence before it says what it reads as.
- **Grammars** are in ISO EBNF. `? … ?` is a rule said in words. `letter` and `digit` are ASCII. `" "` is one space in what a writer writes, and one or more spaces or tabs in what a reader accepts.
- **Fallbacks.** Each construct says what GitHub and Obsidian show for it. GitHub's were checked on its renderer. Obsidian's come from its documentation and weren't run.

## 2. A page

### 2.1 File and title

- A page is a UTF-8 file whose name ends in `.md`, in any letter case. A reader accepts a byte order mark and `\r\n` line endings. A writer writes `\n`, except in a page whose first line ends in `\r\n`, where new lines get `\r\n` too.
- A file or folder whose name starts with `.` isn't part of the workspace.
- A writer makes a page's file name from its title in these steps:
  1. Apply NFC.
  2. Write `:` as `꞉` (U+A789) and `/` as `∕` (U+2215). They look the same, and every file system accepts them.
  3. Turn `\ * ? " < > | # ^ [ ]` and control characters into spaces, then runs of spaces into one.
  4. Drop leading dots and spaces and trailing dots and spaces, and cut the name to 200 bytes at a character boundary. A name left empty is `Untitled`.
  5. When another file or folder in the same folder has the name, compared without case or accents, or Windows reserves it, such as `CON`, `NUL`, `COM1` or `LPT1`, add ` 2`, or ` 3` and so on, to the title and the name.
- **The title** is the file name without `.md`, in NFC, with `꞉` read as `:` and `∕` as `/`. When steps 3 and 4 change a title, a writer also writes it as `title:` in the frontmatter, so it loses nothing. A reader takes the title from `title:` only when steps 1 to 4 turn it into the file name, and from the file name otherwise, as after a rename outside Kioku. A writer writes no `title:` that the file name already says.

| Title                     | File name          | Frontmatter       |
| ------------------------- | ------------------ | ----------------- |
| `Q1: plan`                | `Q1꞉ plan.md`      |                   |
| `12V / 230V`              | `12V ∕ 230V.md`    |                   |
| `C# notes`                | `C notes.md`       | `title: C# notes` |
| `Why?`                    | `Why.md`           | `title: Why?`     |
| `Garden plan`, when taken | `Garden plan 2.md` |                   |

**Elsewhere.** Obsidian and GitHub show the file name, so `꞉` and `∕` show as they look, like `:` and `/`, and a title kept in `title:` shows as its file name.

### 2.2 Frontmatter

- A page MAY start with frontmatter: a first line `---`, YAML, and the next line that is `---`. A page without keys has none.
- The YAML MUST be a mapping, written by section 3. A reader reads it as YAML 1.2 with the core schema. Frontmatter that isn't a mapping is kept, and none of its keys are read.
- **The page's own keys** say how the page looks or sorts. They aren't properties.

| Key              | Value                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| `title`          | the page's title, only when its file name can't hold it (section 2.1)                              |
| `icon`           | an emoji, or an image's path relative to the page                                                  |
| `cover`          | a built-in cover's name, an image's path relative to the page, or an `https:` address              |
| `cover_position` | where an image cover is cut, from `0`, its top, to `1`, its bottom                                 |
| `order`          | the names of the page's subpages, in the order the sidebar shows them                              |
| `created`        | when the page was made: a day `2026-11-27` or a local time `2026-11-27T10:00`                      |
| `width`          | `full` for the full width; left out otherwise                                                      |
| `locked`         | `true` while the page is locked; left out otherwise                                                |
| `aliases`        | other names for the page, which page links match as they match its title; each a valid link target |

- In a database's row, a property of the database with one of these names takes the key instead. The [workspace format](../../docs/workspace-format.md#pages) says more about each.
- **Properties** are every other key. A property's type comes from its database or from the workspace's `properties:`, else from its value.
- `$kioku` is reserved and a page has none, since pages carry no version (section 15). A reader keeps a `$kioku` key in a page and reads nothing from it.
- **Order.** A writer writing frontmatter whole writes the page's own keys in the table's order, then properties in their database's order, then other keys. A key added to existing frontmatter goes at its end.
- **Editing.** Changing a key rewrites only that key's lines. Comments, key order, other keys and the form of unchanged values stay as written.

<a id="ex-frontmatter"></a>

```md
---
icon: 🌱
Status: Planning
Due: 2026-12-04
Tags: [garden, spring]
Owner:
  - "[[Ana]]"
  - "[[Ben]]"
Note: "Plan: Q4"
---
Beds go in after the last frost.
```

**Elsewhere.** GitHub shows frontmatter as a table above the page. Obsidian shows it as the page's properties.

### 2.3 Blocks

- After the frontmatter comes the body, a sequence of blocks. A writer starts the first block on the line after the frontmatter's closing `---`, separates blocks with one blank line, and ends the page with one line ending.
- **The block tree.** A block is a leaf or holds blocks:
  - Leaves: a paragraph, heading, divider, code block, fenced block, block equation, table, HTML block, media block or file block.
  - Holders: a list holds items. An item, a quote, a callout and a container hold blocks.
  - Frontmatter isn't a block, so a page's first block is the first one after it. Blank lines and link reference definitions between blocks are separators.
- **A changed block** is one whose own text changed: a leaf's text, or a holder's own lines, such as an item's marker, a callout's first line or a container's opening and closing lines. A holder whose blocks changed hasn't changed itself.
- A writer that changes a page:
  1. keeps every unchanged block's bytes, and the separators between two unchanged blocks that stay next to each other. A block that moves keeps its bytes, and only its line prefixes change, such as `> ` or an item's indent.
  2. writes a changed or new block in the forms its siblings and parent already use, such as their bullet character, number delimiter and indent, and in canonical form where they don't decide. So an edited item of a `*` list stays `*`, and an edited callout of an unknown kind keeps the kind.
  3. rewrites a holder's own lines only when they changed, or when a container needs more colons (section 10.4).

## 3. YAML values

These rules hold for frontmatter and for the YAML of fenced blocks.

- **Types.** A value of a key whose type is a number, a date or a checkbox, by its property or by the block's schema, is written plain: `Due: 2026-12-04`, `Rating: 4`, `Done: true`. Every other value is a string. A reader goes by the key's type, so `Done: "true"` on a checkbox property is checked.
- **Strings** are written plain unless YAML 1.1 or 1.2 would read them as something else, or not at all. Then they are written in double quotes. Such strings include:
  - a page link, `"[[Ana]]"`, which would otherwise read as a list
  - a string starting with `@`, `` ` ``, `!`, `&`, `*`, `|`, `>`, `%`, `{`, `[`, `'`, `"`, `#`, or `-`, `?` or `:` before a space
  - a string holding `: ` or ` #`, or ending in `:`
  - a string YAML reads as another type, such as `yes`, `n`, `off`, `null`, `~`, `4`, `010`, `0x1F`, `1_000`, `.inf`, `2026-12-04` or `10:30`
  - the empty string, `""`
  - in a list written `[a, b]`, also a string holding `,`, `[`, `]`, `{` or `}`
- **Keys** follow the same rules: `"Due date: final": 2026-12-04`.
- **In double quotes,** only `"`, `\` and control characters are escaped, as `\"`, `\\` and `\n`. Everything else, emoji and other scripts included, is written as itself.
- **Text with line endings** is a block scalar, `|-`, or `|` when it ends in a line ending.
- **Lists.** A list of page links is written one item per line. Any other list, `aliases` and `order` included, is written `[a, b]`.
- A key without a value is written `Due:`.
- **Paths** in YAML, such as `icon`, `cover` or a block's `image`, are written as they are, never URL-escaped.

## 4. The base: CommonMark and GFM

- The base is [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) with GFM's tables, task list items, strikethrough and extended autolinks. Where this spec says nothing, CommonMark decides.
- GFM's other extensions aren't part of the format: a footnote such as `[^1]` is text. A link reference definition, `[^1]: https://example.com` included, is CommonMark's and is kept as written, and so is a reference link, `[text][ref]`, also when it is edited.

The canonical forms:

| Construct        | Canonical form                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heading          | `#` to `######`, a space, then the text, with no closing `#`s                                                                                                             |
| Emphasis, strong | `*text*`, `**text**`                                                                                                                                                      |
| Strikethrough    | `~~text~~`                                                                                                                                                                |
| Hard line break  | `\` at the end of the line                                                                                                                                                |
| Bullet item      | `- ` and the text                                                                                                                                                         |
| Numbered item    | `1. ` and the text, each item one more than the one before; a list that starts at another number keeps its first number                                                   |
| To-do            | `- [ ] ` and `- [x] `                                                                                                                                                     |
| An item's blocks | indented to the item's content: 2 spaces under `- ` and `- [ ] `, 3 under `1. `, 4 under `10. `                                                                           |
| List spacing     | Looseness means nothing in Kioku and is kept as written. A new list is tight, unless an item holds a container: then it is loose, with a blank line between all its items |
| Quote            | `> ` before every line, `>` alone on a blank one                                                                                                                          |
| Divider          | `---`, or `***` when it is the page's first block, since `---` there would start frontmatter                                                                              |
| Link             | `[text](url "title")`; a web address that GFM reads back as the same link is written as itself, else `<url>`                                                              |
| Table            | GFM's rows with one space around each cell, `\| a \| b \|`, and a delimiter row `\| --- \| :-: \|`, without padding                                                       |

A reader also accepts CommonMark's other forms, such as `*` and `+` bullets, `)` after numbers, setext headings, `[X]`, `~~~` fences and indented code.

<a id="ex-base"></a>

```md
## Shopping

- [x] Bread
- [ ] Tomatoes

| Item | Qty |
| --- | --- |
| Hooks | 4 |
```

**Elsewhere.** GitHub and Obsidian render all of it, and render footnotes too.

## 5. Media and files

An **image block** is a paragraph holding only an image, optionally followed by a space and attributes:

```ebnf
media-line = "![" , alt , "](" , path , [ " " , '"' , caption , '"' ] , ")" , [ " " , attributes ] ;
```

- **Paths** are relative to the page. In each segment, a space, `%`, `(`, `)`, `<`, `>`, `#`, `?` and control characters are percent-encoded, so a space is `%20`. Everything else, other scripts included, is written as itself. An image MAY instead be an `https:` address.
- The file's extension, in any letter case, says which block it is:

| Block | Extensions                                               | Attributes       |
| ----- | -------------------------------------------------------- | ---------------- |
| Video | `mp4`, `m4v`, `mov`, `webm`, `ogv`                       | `align`, `width` |
| Audio | `mp3`, `m4a`, `aac`, `wav`, `ogg`, `oga`, `opus`, `flac` | none             |
| PDF   | `pdf`                                                    | `height`         |
| Image | any other                                                | `align`, `width` |

- The link's title is the caption. A block without a caption has no title. The alt text is kept as written, and a new block's alt is its file's name.
- An empty image block is `![]()`.
- A **file block** is a paragraph holding only a link to a relative path whose last segment has an extension other than `.md`: `[name](path "caption")`. The link text is the name it shows, and the title is the caption. An empty one is `[]()`. A link to a path without an extension, ending in `/`, ending in `.md`, or to a web address is a link in text.
- A reader reads Obsidian's `![[photo.png|300]]`, whose target has an extension other than `.md`, as the media block of that file, with `|300` as `width=300`. A writer writes the forms above.

<a id="ex-media"></a>

```md
![Beach at dawn](Trip/beach%20day.png "The first morning") {align=left width=420}

![report.pdf](Trip/report.pdf) {height=600}

[Tickets.zip](Trip/Tickets.zip "Both ways")
```

**Elsewhere.** GitHub and Obsidian show images, with the attributes after them as text, and file blocks as links. What they show for video, audio and PDFs wasn't checked.

## 6. Forms GitHub and Obsidian both render

### 6.1 Callouts

```ebnf
callout-line = "> [!" , kind , [ "|" , metadata ] , "]" , [ "+" | "-" ] , [ " " , title ] , [ " " , attributes ] ;
kind         = letter , { letter | digit | "-" } ;
metadata     = ? any text without "]" ? ;
title        = ? inline Markdown up to the attributes ? ;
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

This reads as a quote, not a callout:

<a id="read-quote-not-callout"></a>

```md
> [!note]text stays a quote.
```

**Elsewhere.** GitHub shows a callout of one of the five kinds as an alert only when `[!kind]` is alone on its line. With a title or attributes, it shows a plain quote starting with "[!tip] Budget". Obsidian shows callouts of every kind with their titles, and attributes as text in the title.

### 6.2 Math

- **Inline math** is `$…$`, in LaTeX. A `$` opens math when no whitespace follows it. A reader then takes the first `$` on the same line that has no whitespace before it and no digit after it as the closer. A `$` without a closer is text. `$$…$$` inside a line is display math. Inline math binds like a code span: nothing inside it is read as other syntax.
- **A block equation** is a line `$$`, the LaTeX, and a line `$$`. A paragraph holding only `$$…$$` on one line is a paragraph with display math.
- A writer escapes a `$` as `\$` only where the text would otherwise read as math, so `$5 and $10` is written as typed.

<a id="ex-math"></a>

```md
The area grows with $r^2$, and it costs $5 and $10.

$$
A = \pi r^2
$$
```

Here, `$5, and the area is $r^2$` reads as one span of math from the first `$` to the last, and `$SRC/$` as math too:

<a id="read-math-currency"></a>

```md
It costs $5, and the area is $r^2$. Copy $SRC/$DST.
```

A writer writes that text as:

<a id="ex-math-escaped"></a>

```md
It costs \$5, and the area is $r^2$. Copy \$SRC/$DST.
```

**Elsewhere.** GitHub and Obsidian render both.

### 6.3 Code and diagrams

````ebnf
code-open = fence , [ language , [ " " , info-rest ] ] ;
fence     = "```" , { "`" } ;
language  = ? the first word of the info string ? ;
info-rest = attributes | ? any other text, kept as written ? ;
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
page-link = "[[" , target , [ "#" , heading ] , [ "|" , label ] , "]]" ;
target    = ? a page's title, or its path from the workspace's root without ".md" ? ;
heading   = ? a heading's text in that page ? ;
label     = ? inline Markdown ? ;
```

- **Writing.** A writer writes a page's title as people type it, with `:` and `/`, never `꞉` or `∕`: `[[Q1: plan]]`. It adds folders, `[[Van/Wiring]]`, only where the title alone would name more than one page. A page whose title holds `#`, `|`, `[` or `]` is linked by its file name, `[[C notes]]`. In a table cell, the `|` before a label is written `\|`.
- **Matching.** A reader compares names in NFC, without case or accents, and with `꞉` read as `:` and `∕` as `/`.
  - A target matches a page by its path: the whole path, or its end after a folder separator.
  - In place of the path's last part, the page's title and each of its `aliases` match too.
  - A `/` in a target is a folder separator first.
  - So `[[12V / 230V]]` matches `12V ∕ 230V.md`, and `[[Wiring]]` matches `Van/Wiring.md` but not `Van∕Wiring.md`.
- **Which page.** A reader looks in this order and takes the first that matches:
  1. the page at that path, reading `/` as folders
  2. in a database's row, the database's row with that title
  3. any page that matches, where a template counts only when no other page does
- More than one page in the same step makes the link **ambiguous**. A reader says so and doesn't pick one. A target that matches no page but a database's folder links the database.
- A link without a label shows its page's title, or its target as written when it matches nothing.
- A target MUST NOT hold `]]`, `|`, `#` or a line ending.
- A relative Markdown link to a `.md` file, `[Wiring](Van/Wiring.md)`, is a page link to that path, kept in its form.
- A reader reads Obsidian's `![[Page]]` as a link to the page, and a writer writes `[[Page]]`. Section 5 covers `![[photo.png]]`.
- In frontmatter, a link is a quoted value, `"[[Ana]]"`.

<a id="ex-page-links"></a>

```md
Ask [[Ana]] about the [[Van/Wiring#Fuses|fuse list]], and see [[Q1: plan]].
```

These two links name the same page:

<a id="read-page-link-lookalike"></a>

```md
[[Q1꞉ plan]] and [[Q1: plan]]
```

**Elsewhere.** GitHub shows the brackets as text. Obsidian shows links, with headings and labels. A link written with `:` or `/` to a file whose name holds `꞉` or `∕` doesn't resolve in Obsidian, nor does one to a `title:` or an alias Obsidian doesn't read.

### 7.2 Highlights

`==text==` is a yellow background on its text, which may hold other formatting: the same as `[text]{background=yellow}`, which a writer writes as `==text==`. Its delimiters follow the rules of `~~` for strikethrough.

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

None of these are mentions:

<a id="read-date-mention-text"></a>

```md
Write to me@2026-12-02.com. @2026-02-30 and @2026 are text.
```

**Elsewhere.** GitHub and Obsidian show the text as written.

### 8.2 Spans

A span is `[text]{attributes}`, with the attributes right after the `]`. The text is inline Markdown. A span takes `color` or `background`, and a yellow background is written as a highlight (section 7.2). A `[` right before `[[` opens a span, so a page link can be colored.

- **Inline blocks,** reserved for a later version: a span whose first class is an identity, `.kioku-<name>` or `.<owner>-<name>@N` (section 17), is an inline block. A reader keeps one it doesn't know as written and shows its text.

<a id="ex-span"></a>

```md
Mostly plain, with a [red word]{color=red}, a [blue one]{background=blue} and [[[Ana]]]{color=purple}.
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
bare       = ? one or more characters, but whitespace, quotes and braces ? ;
double     = '"' , { ? any character but '"', "\", braces and line endings ? | '\"' | "\\" } , '"' ;
single     = "'" , { ? any character but "'", braces and line endings ? } , "'" ;
ws         = ? spaces or tabs ? ;
```

- A writer writes a value bare when it can, else in double quotes, with one space between entries and no `ws` inside the braces: `{ icon="🌱"  color=red }` is written `{color=red icon=🌱}`. A reader accepts single quotes too.
- A value can't hold braces or a line ending.
- Keys are case-sensitive. When a key is repeated, the last one counts. When a block has both `color` and `background`, `background` counts.
- Braces that don't read as attributes are text: `Costs {5}`, `{a b}`.

### 9.2 Placement

- **On a block:** after a space at the end of its lead text, on that text's last line:
  - a paragraph's or heading's text
  - a list item's first paragraph, and the attributes are the item's
  - a quote's first paragraph, and the attributes are the quote's
  - a callout's first line
  - an image block's or file block's line
  - a container's opening line, or a fence's opening line after its identity or language
- When nested blocks' lead texts end at the same place, the attributes belong to the outermost: in `> - Sharpen {color=green}` they color the quote.
- Attributes alone make the text empty: `- {color=red}` is an empty red item.
- **On a span:** right after the `]`, as in section 8.2.
- Tables, dividers, block equations and frontmatter take none. Braces after a link, `[link](url){.wide}`, are text.

<a id="read-attributes-nested"></a>

```md
> - Sharpen {color=green}
```

That is a green quote holding a plain item.

### 9.3 The registry

These keys are the whole vocabulary, each with the blocks that take it. A writer writes them in this order, then other keys as they were written, then ids, then classes. A key is added here once the app uses it, which doesn't change the version (section 15).

| Key                   | Value                                                                         | Default          | Blocks                                                             |
| --------------------- | ----------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------ |
| `color`, `background` | `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red` | none             | span, paragraph, heading, list item, to-do, quote, callout, toggle |
| `icon`                | an emoji                                                                      | the kind's       | callout                                                            |
| `level`               | 1 to 6                                                                        | none             | toggle, which makes it a toggle heading                            |
| `ratio`               | a number above 0, without a trailing `.0`, such as `2` or `1.5`               | 1                | column                                                             |
| `align`               | `left`, `right`                                                               | centered         | image, video, embed                                                |
| `width`               | pixels                                                                        | the page's width | image, video, embed                                                |
| `height`              | pixels                                                                        | the block's own  | PDF, embed                                                         |

- A writer leaves out a key at its default, such as `ratio=1`.
- A value a key doesn't take, such as `align=center`, reads as the default and is kept.
- A key on a block that doesn't take it, an unknown key, an id and a class are kept as written and mean nothing.
- The registry's keys have no `-`. Keys with one are third parties' (section 17).

<a id="ex-attributes"></a>

```md
## Plans {background=gray}

A calm paragraph. {color=blue}

- Done soon {color=green}
- Plain
- {color=red}
```

**Elsewhere.** GitHub and Obsidian show attributes as text. On GitHub they also change a heading's anchor, `#plans-backgroundgray`.

## 10. Kioku's blocks

### 10.1 Two envelopes

A Kioku block takes one of two envelopes, chosen by one question: does it hold Markdown a person writes?

- **Yes: a container,** opened and closed by lines of colons. Its body is Markdown.
- **No: a fenced block,** a code fence whose body is YAML, or empty. It holds data, settings, or nothing when what it shows is worked out.

### 10.2 Identity and version

A block's **identity** names it, on its opening line. A Kioku container's identity is a bare name. A Kioku fenced block's identity is `kioku-`, its family and `@` with the family's version. Third parties' identities are in section 17.

| Block             | Envelope     | Identity           |
| ----------------- | ------------ | ------------------ |
| Toggle            | container    | `toggle`           |
| Columns           | container    | `columns`          |
| Column            | container    | `column`           |
| View              | fenced block | `kioku-view@1`     |
| Embed             | fenced block | `kioku-embed@1`    |
| Bookmark          | fenced block | `kioku-bookmark@1` |
| Table of contents | fenced block | `kioku-contents@1` |

- `@1` is the version of the block's format, not a count or an id. A writer writes the current version listed here and never changes it by hand. A reader reads a Kioku fence without `@N`, ` ```kioku-view `, as the current version.
- A Kioku container has no version of its own. The workspace's version covers it, as it covers the rest of the page (section 15). With one, as `:::toggle@1`, it is an unknown block.

### 10.3 Containers

```ebnf
container-open     = colons , container-identity , [ " " , title ] , [ " " , attributes ] ;
container-close    = colons ;
colons             = ":::" , { ":" } ;
container-identity = name | party-identity ;
name               = letter , { letter | digit | "-" } ;
title              = ? inline Markdown up to the attributes ? ;
```

- An opening line is three or more colons with the identity right after them. A closing line is colons alone. A reader also accepts one space between the colons and the identity, `::: toggle`, attributes right after the identity, up to three spaces before either line, and spaces after it.
- An opening or closing line interrupts a paragraph and is never a lazy continuation line.
- Inside a list item or a quote, every line of the container carries the item's indent or the quote's `> `, as any block there does.
- A container holds blocks as a list item does. A line that closes it, or a container around it, also ends an unclosed code block, HTML block or block equation inside it. So a writer gives a container more colons than any line of only colons in code, HTML or math inside it.
- **Title and attributes.** When the line ends in a space and `{…}` that reads as attributes, those are the attributes. The title is the text between the identity's space and the attributes, or the line's end. So:
  - A title is never quoted. A `"` in it is a quote mark.
  - A title that would end in a space and braces that read as attributes writes its `{` as `\{`.
  - A title may hold colons, bold, links and page links.
- A writer MUST close every container, and closes an unclosed one before it adds a block after it. A container that is never closed runs to the end of its parent.

<a id="ex-toggle-title"></a>

```md
:::toggle The "good" knives {color=purple}

- Sharpen monthly

:::
```

This toggle's title is "Costs {5}", since `{5}` isn't attributes:

<a id="read-toggle-title-braces"></a>

```md
:::toggle Costs {5}

Nothing yet.

:::
```

Here the `:::` closes the toggle and ends the unclosed code block, and "After." is outside the toggle:

<a id="read-container-ends-code"></a>

````md
:::toggle Setup

```js
let x = 1

:::

After.
````

### 10.4 Nesting

- **Reading.** A closing line closes the innermost open container with exactly as many colons, with everything open inside it. When none has as many, it closes the outermost open container with fewer. When none has fewer, it is text. Only containers open around the line count, up to the nearest list item or quote.
- **Writing.** Count from the inside out. A container with no container inside it gets three colons. A container with others inside it gets one colon more than the most colons any of them has. Containers inside a list item or quote within it don't count.
- **Columns.** A writer writing a columns container whole gives all its columns the count of the one that needs the most. A column added later gets the most colons of the columns beside it, or more when it needs more.
- **Adding a level.** When a container goes inside one that has as many colons, the writer raises that one's opening and closing lines by one colon, and every container around it that then needs more. Every other container keeps its bytes, sibling columns too.

<a id="ex-nesting"></a>

```md
::::toggle Packing
:::toggle Documents

- Passports

:::
::::
```

Adding a toggle inside a toggle that has three colons, before and after:

<a id="ex-nesting-before"></a>

```md
:::toggle Tools

- Chisels

:::
```

<a id="ex-nesting-after"></a>

```md
::::toggle Tools

- Chisels

:::toggle Sharpening

Whetstone, 1000 then 6000 grit.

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

Equal counts read as the nesting they look like. This is toggle A holding toggle B:

<a id="read-nesting-same-count"></a>

```md
:::toggle A
:::toggle B
:::
:::
```

A writer writes it as:

<a id="ex-nesting-same-count"></a>

```md
::::toggle A
:::toggle B
:::
::::
```

A line of colons that closes nothing is text, as here:

<a id="read-stray-closer"></a>

```md
A paragraph.

:::
```

### 10.5 Blank lines in containers

- A writer puts a blank line between a container's line and Markdown content next to it: after an opening line, and before a closing line.
- An opening line followed by the opening line of its first block, and a closing line followed by the closing line around it, have no blank line between them. An opening line followed by its own closing line, an empty container, has none either.
- Sibling blocks are separated by one blank line, also when one or both are containers.
- A reader accepts containers with or without these blank lines, and blank lines between any two container lines.
- **Why.** Without them, GitHub runs the lines into one paragraph, and Prettier moves a closing line after a list item or callout into it.

This reads as the toggle in `ex-toggle-blank`:

<a id="read-container-tight"></a>

```md
:::toggle Before we leave
- [ ] Pay the deposit
:::
```

<a id="ex-toggle-blank"></a>

```md
:::toggle Before we leave

- [ ] Pay the deposit

:::
```

### 10.6 Fenced blocks

```ebnf
fence-open     = fence , fence-identity , [ " " , attributes ] ;
fence-identity = "kioku-" , name , [ "@" , version ] | party-identity ;
version        = ? a digit from 1 to 9 ? , { digit } ;
```

- The body is a YAML mapping, written by section 3, or empty.
- A block with an empty body is written with its closing fence on the next line, with no blank line inside.
- A writer writing a body whole writes its keys in the order the block lists them (section 11), then other keys. Editing a body follows frontmatter's rule (section 2.2).
- A body that doesn't read as a YAML mapping is kept and shown as its source.

### 10.7 Blocks a reader doesn't know

- A fence whose first word has the form of an identity, `kioku`, `kioku-…` or `<owner>-<name>@N`, is a block, whether a reader knows it or not. Any other first word is a language, and the fence is code.
- A reader keeps a block it doesn't know byte for byte. It shows an unknown container as a frame labelled with its identity and title, its body rendered as Markdown, and an unknown fenced block as its source.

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

- `database`, required: the database's folder path from the workspace's root. A reader also accepts the folder's name alone while only one database has it. When more have it, the block says the name is ambiguous and shows no rows.
- `view`: the name of one of the database's saved views. Without it, the block shows all rows, laid out as the database's first view that filters none out.
- The keys of a saved view but `name`, as in the [workspace format](../../docs/workspace-format.md#views), for this block only: `filter` adds to the saved view's filter, and the others replace the saved view's. `group_by: none` turns grouping off, and `columns: []` hides every property.
- `limit`: how many rows show before "Load more". 10 without it.
- `tabs`: several views shown as tabs. Each tab is a mapping of `name`, its label, and the keys above. A tab without `database` shows the block's. With `tabs`, the block's top-level keys other than `database` and `tabs` apply to no tab, and a writer writes none.
- **Order:** `database`, `view`, `type`, `filter`, `sort`, `group_by`, `columns`, `wrap`, `open`, `widths`, `calculate`, `order`, `preview`, `card_size`, `limit`, `tabs`. In a tab, `name` comes first.
- In a filter, the value `$this` is the page holding the block. A relation to this page is `contains: $this`. The word `this` is only a word.

<a id="ex-view"></a>

````md
```kioku-view@1
database: Projects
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

- A writer writes no new HTML, except `<u>…</u>` for underline (section 8.3). HTML already in a page is kept as written, also in a block that is edited.
- An HTML block is kept byte for byte and shown as its source. Nothing in it is read.
- In text, only the tags are HTML: they are kept and shown as their source, and the text between them is Markdown, as in CommonMark.

Here the tags show as source, and the date between them is a mention:

<a id="read-html"></a>

```md
<span style="color: red">Due @2026-12-02</span>
```

**Elsewhere.** GitHub renders a safe subset of HTML and Obsidian renders HTML, so a page holding HTML looks different there.

## 13. Escaping

A writer escapes a character with `\` only where the text would otherwise read as syntax. Prose such as `snake_case`, `5 * 3`, `$5 and $10`, `[note] here` and `a ~ b` is written as typed. Beyond CommonMark's own cases, a writer escapes:

| Text                                                                                              | Written         |
| ------------------------------------------------------------------------------------------------- | --------------- |
| a line of text starting with three colons                                                         | `\:::`          |
| a `$` that would open math                                                                        | `\$`            |
| an `@` that would start a date mention                                                            | `\@`            |
| `==` that would highlight                                                                         | `\==`           |
| `[` that would open a page link or a span                                                         | `\[`            |
| a space and braces ending a lead text that would read as attributes, or braces that are all of it | ` \{…}`, `\{…}` |
| `<u>` or `</u>` typed as text                                                                     | `\<u>`, `\</u>` |
| `\|` before a page link's label, in a table cell                                                  | a `\` before it |

These can't be written, so a writer refuses them or says them another way:

- a page link whose target holds `]]`, `|`, `#` or a line ending
- a date mention right after a letter or digit
- inline math with whitespace at either end or holding a `$`, and a block equation holding a `$$` line
- an attribute value holding braces or a line ending
- a container's title over more than one line, and an empty paragraph with attributes

## 14. Precedence

Where one input could read as two constructs:

1. **Code, math and HTML blocks** come first: nothing in them is Kioku's syntax, except that the closing line of a container around them ends them (10.3).
2. **Frontmatter against a divider:** a first line `---` with another `---` line later starts frontmatter (4, divider).
3. **Callout against quote:** 6.1.
4. **Container lines against text,** stray colons included: 10.3, 10.4.
5. **Block fence against code:** 10.7.
6. **Attributes against braces in text,** and which block they belong to: 9.1, 9.2.
7. **Title against attributes:** 10.3.
8. **`$` against currency:** 6.2.
9. **`@` mentions against `@N` versions:** an identity is never read as text, and a mention needs a whole day after a word boundary (8.1).
10. **Span, link and page link:** `[[` opens a page link, but a `[` right before it opens a span (7.1, 8.2).
11. **Media against inline:** 5.

<a id="ex-divider-first"></a>

```md
***

The page starts with a divider.
```

## 15. Versions

- **Pages carry no version.** The workspace's `kioku.yaml` holds `$kioku: workspace@N` as its first key, and that version covers every page: its frontmatter, its Markdown and its containers. This spec is `workspace@1`.
- **Kioku's own YAML files carry their own,** `$kioku: database@N` in a `database.yaml` and `$kioku: workspace@N` in `kioku.yaml`.
- **Fenced blocks carry their own,** `@N` on their opening line, since their bodies change on their own.
- **Untagged is current.** A workspace without `kioku.yaml` or without the key, and a Kioku fence without `@N`, read as the current version.
- **Adding never changes a version.** A new key, attribute, block or form is read by newer readers and kept by older ones.
- **Removing or renaming does.** A version changes only when a key or form is removed or renamed, and the update step rewrites the old one. If a view's `limit` were renamed `page_size`, views would become `view@2`, and the update step would rewrite `limit` in every `view@1` block.
- **Old names keep their meaning.** A key or form never gets a new meaning. So a page out of its workspace or an untagged fence is never misread: at worst a removed form shows as unknown, kept as written.
- **Updating is one step.** After an app update, Kioku updates a workspace's files only when the person asks, in one explicit step recorded as one version. Until then:
  - A workspace whose version is older than the reader's is read, and its pages are read-only.
  - A fenced block whose version is older is read, and is read-only, while the rest of its page can be edited.
  - A workspace or fenced block whose version is newer than the reader knows is read as well as it can be, and is read-only.

## 16. Reserved names

| Where              | Reserved                                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontmatter        | `$kioku`, which pages don't hold; the page's own keys `title`, `icon`, `cover`, `cover_position`, `order`, `created`, `width`, `locked` and `aliases` |
| Kioku's YAML files | `$kioku`, with the families `workspace` and `database`                                                                                                |
| Container names    | every name without a `-`, in use: `toggle`, `columns`, `column`; every name starting with `kioku-`                                                    |
| Fence words        | `kioku`, and every word starting with `kioku-`, in use: `kioku-view`, `kioku-embed`, `kioku-bookmark`, `kioku-contents`                               |
| Attribute keys     | every key without a `-`; the registry of section 9.3 owns them                                                                                        |
| Callout kinds      | `note`, `tip`, `important`, `warning`, `caution`                                                                                                      |
| Span classes       | a first class `.kioku-…` or `.<owner>-<name>@N`, for inline blocks                                                                                    |
| Filter values      | `$this`                                                                                                                                               |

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
icon: 🧳
Status: Planning
Owner: "[[Ana]]"
---
## Packing

> [!tip] Budget {background=green}
> 600 € for both.

:::::columns
::::column {ratio=2}
:::toggle Before we leave

- [ ] Pay the deposit by @2026-12-09

:::
::::

::::column

Two nights in [[Lisbon]], then the coast.

::::
:::::

```kioku-view@1
database: Trip/Packing
view: Not packed
```
````
