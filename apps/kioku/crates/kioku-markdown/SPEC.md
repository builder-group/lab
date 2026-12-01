# Kioku page format

This is the normative spec of a Kioku page: a Markdown file in a Kioku workspace. It is for everyone who reads or writes pages, whether Kioku, another app, an agent or a person. The rest of a workspace, such as databases, settings and how the app behaves, is in the [workspace format](../../docs/workspace-format.md).

A page is built in layers, and a construct takes the lowest layer that can hold it:

1. CommonMark and GFM (section 3, 4)
2. Forms GitHub and Obsidian both render: callouts, math and diagrams (5)
3. Obsidian's forms: page links and highlights (6)
4. Kioku's inline forms and attributes (7, 8)
5. Kioku's blocks, in two envelopes: containers and fenced blocks (9, 10)

## 1. Conformance

- MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.
- A **writer** is anything that writes a page: Kioku, an importer, an agent or a person. Every construct has one **canonical form**, and a writer MUST write that form for everything it writes.
- A **reader** is anything that reads a page by this spec, Kioku among them. A reader accepts every canonical form and the other inputs this spec names under each construct. It reads anything else as CommonMark does.
- **Unknown things are kept.** A reader keeps what it doesn't know, such as a block, an attribute key, a frontmatter key or a key in a block's YAML, as written. A writer that changes the page MUST NOT drop it.
- **Unedited blocks keep their bytes.** A writer that changes a page, as Kioku does, MUST keep the bytes of every block it didn't change, at any depth. Only a block that changed is written in canonical form, so a page written in another valid form keeps that form until someone edits the block.
- **Examples.** Each example is a fenced `md` block after an anchor, so a test can extract it:
  - `ex-…` marks canonical text. A reader reads it as the text around it says, and a writer writing the same blocks writes it byte for byte.
  - `read-…` marks input that only a reader accepts, or that reads differently from how it may look.
- **Grammars** are in ISO EBNF. `letter` and `digit` are ASCII. `" "` is one space in what a writer writes, and one or more spaces or tabs in what a reader accepts.
- **Fallbacks.** Each construct says what GitHub and Obsidian show for it. GitHub's were checked on its renderer. Obsidian's come from its documentation and weren't run.

## 2. A page

### 2.1 File and title

- A page is a UTF-8 file whose name ends in `.md`, in any letter case. A reader accepts a byte order mark and `\r\n` line endings. A writer writes `\n`, except in a page whose first line ends in `\r\n`, where new lines get `\r\n` too.
- A file or folder whose name starts with `.` isn't part of the workspace.
- A page's **title** is its file name without `.md`, in NFC, with `꞉` (U+A789) read as `:` and `∕` (U+2215) read as `/`.
- A writer makes a page's file name from its title in these steps:
  1. Apply NFC.
  2. Write `:` as `꞉` and `/` as `∕`. They look the same, and every file system accepts them.
  3. Turn `\ * ? " < > | # ^ [ ]` and control characters into spaces, then runs of spaces into one.
  4. Drop leading dots and spaces and trailing spaces, and cut the name to 200 bytes at a character boundary. A name left empty is `Untitled`.
  5. When another file or folder in the same folder has the name, compared without case or accents, add ` 2`, or ` 3` and so on.

| Title           | File name                                          |
| --------------- | -------------------------------------------------- |
| `Q1: plan`      | `Q1꞉ plan.md`                                      |
| `12V / 230V`    | `12V ∕ 230V.md`                                    |
| `Tea \| Coffee` | `Tea Coffee.md`                                    |
| `Garden plan`   | `Garden plan 2.md`, when `Garden plan.md` is taken |

**Elsewhere.** Obsidian and GitHub show the file name, so `꞉` and `∕` show as they look, like `:` and `/`.

### 2.2 Frontmatter

- A page MAY start with frontmatter: a first line `---`, YAML, and the next line that is `---`. A page without keys has none.
- The YAML MUST be a mapping. A reader reads it as YAML 1.2 with the core schema, so `2026-11-27` is text and `yes` is a word. Frontmatter that isn't a mapping is kept, and none of its keys are read.
- **The page's own keys** say how the page looks or sorts. They aren't properties.

| Key              | Value                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------- |
| `icon`           | an emoji, or an image's path relative to the page                                     |
| `cover`          | a built-in cover's name, an image's path relative to the page, or an `https:` address |
| `cover_position` | where an image cover is cut, from `0`, its top, to `1`, its bottom                    |
| `order`          | the names of the page's subpages, in the order the sidebar shows them                 |
| `created`        | when the page was made: a day `2026-11-27` or a local time `2026-11-27T10:00`         |
| `width`          | `full` for the full width; left out otherwise                                         |
| `locked`         | `true` while the page is locked; left out otherwise                                   |
| `aliases`        | a list of other names for the page, which page links match as they match its title    |

- In a database's row, a property of the database with one of these names takes the key instead. The [workspace format](../../docs/workspace-format.md#pages) says more about each.
- **Properties** are every other key. A property's type comes from its database or from the workspace's `properties:`, not from YAML.
- `$kioku` is reserved and a page has none, since pages carry no version (section 14). A reader keeps a `$kioku` key in a page and reads nothing from it.

**Writing values.** These rules hold for frontmatter and for the YAML of fenced blocks:

- A writer writes a string plain, without quotes, unless YAML 1.1 or 1.2 would read it as something else. Then it writes it in double quotes. That includes:
  - a page link, `"[[Ana]]"`, which would otherwise read as a list
  - a value starting with `@`, `` ` ``, `!`, `&`, `*`, `|`, `>`, `%`, `{`, `[`, `'`, `"`, `#`, or `-`, `?` or `:` before a space
  - a value holding `: ` or ` #`, or ending in `:`
  - a value YAML reads as another type: `yes`, `no`, `on`, `off`, `true`, `false`, `null` and `~` in any case, numbers, and times such as `10:30`
  - the empty string, `""`
- Days, days with a time such as `2026-12-04T09:30`, numbers and `true` or `false` are written plain: `Due: 2026-12-04`, `Rating: 4`, `Done: true`.
- A list of page links is written one item per line. Any other list is written `[a, b]`.
- A property without a value is written `Due:`.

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

### 2.3 The body

- After the frontmatter comes the body, a sequence of blocks. The frontmatter isn't a block: a page's first block is the first one after it.
- A writer starts the first block on the line after the frontmatter's closing `---`, separates blocks with one blank line, and ends the page with one line ending.

## 3. The base: CommonMark and GFM

- The base is [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) with GFM's tables, task list items, strikethrough and extended autolinks. Where this spec says nothing, CommonMark decides.
- GFM's other extensions aren't part of the format. A footnote such as `[^1]` is text.

The canonical forms:

| Construct        | Canonical form                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| Heading          | `#` to `######`, a space, then the text, with no closing `#`s                                                |
| Emphasis, strong | `*text*`, `**text**`                                                                                         |
| Strikethrough    | `~~text~~`                                                                                                   |
| Hard line break  | `\` at the end of the line                                                                                   |
| Bullet item      | `- ` and the text                                                                                            |
| Numbered item    | `1. ` and the text; each item one more than the one before                                                   |
| To-do            | `- [ ] ` and `- [x] `                                                                                        |
| An item's blocks | indented past the marker, 2 spaces under `- ` and `- [ ] `, 3 under `1. `                                    |
| List spacing     | no blank lines between items of a tight list; a new list is tight                                            |
| Quote            | `> ` before every line, `>` alone on a blank one                                                             |
| Divider          | `---`, or `***` when it is the page's first block (section 13)                                               |
| Link             | `[text](url "title")`; a web address that GFM reads back as the same link is written as itself, else `<url>` |
| Table            | GFM's rows, `\| a \| b \|`, with a delimiter row `\| --- \| :-: \|`; a new table's columns padded to line up |

A reader also accepts CommonMark's other forms, such as `*` and `+` bullets, `)` after numbers, setext headings, `[X]`, `~~~` fences and indented code.

<a id="ex-base"></a>

```md
## Shopping

- [x] Bread
- [ ] Tomatoes

| Item  | Qty |
| ----- | --- |
| Hooks | 4   |
```

**Elsewhere.** GitHub and Obsidian render all of it, and render footnotes too.

## 4. Media and files

An **image block** is a paragraph holding only an image, optionally followed by a space and attributes:

```ebnf
media-line = "![" , alt , "](" , path , [ " " , '"' , caption , '"' ] , ")" , [ " " , attributes ] ;
```

- The path is relative to the page, with each segment written as a URL path segment, so a space is `%20` and `%` is `%25`. An image MAY instead be an `https:` address.
- The file's extension, in any letter case, says which block it is:

| Block | Extensions                                               | Attributes       |
| ----- | -------------------------------------------------------- | ---------------- |
| Video | `mp4`, `m4v`, `mov`, `webm`, `ogv`                       | `align`, `width` |
| Audio | `mp3`, `m4a`, `aac`, `wav`, `ogg`, `oga`, `opus`, `flac` | none             |
| PDF   | `pdf`                                                    | `height`         |
| Image | any other                                                | `align`, `width` |

- The link's title is the caption. A block without a caption has no title. The alt text is kept as written.
- An empty image block is `![]()`.
- A **file block** is a paragraph holding only a link to a relative path whose extension isn't `.md`: `[name](path "caption")`. The link text is the name it shows, and the title is the caption. An empty one is `[]()`.
- A link to a page, a folder or a web address is a link in text, not a file block.

<a id="ex-media"></a>

```md
![Beach at dawn](Trip/beach%20day.png "The first morning") {align=left width=420}

![report.pdf](Trip/report.pdf) {height=600}

[Tickets.zip](Trip/Tickets.zip "Both ways")
```

**Elsewhere.** GitHub and Obsidian show images, with the attributes after them as text, and file blocks as links. What they show for video, audio and PDFs wasn't checked.

## 5. Forms GitHub and Obsidian both render

### 5.1 Callouts

```ebnf
callout-line = "> [!" , kind , "]" , [ " " , title ] , [ " " , attributes ] ;
kind         = letter , { letter | digit | "-" } ;
title        = inline Markdown up to the attributes ;
```

- The callout's blocks follow on lines starting with `> `, and `>` alone on blank lines.
- A writer writes one of the kinds `note`, `tip`, `important`, `warning` and `caution`, in lowercase. The kind sets the callout's emoji.
- The title is optional. A callout without a title but with attributes is `> [!note] {background=red}`. The title and attributes are split as a toggle's are (section 9.3).
- A callout takes `color`, `background` and `icon`.
- A reader reads the kind without case, and shows a kind it doesn't know as `note`, keeping it as written. Obsidian's `|metadata` before the `]` and a `+` or `-` fold after it are kept and mean nothing. Section 13 says when a quote is a callout.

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

**Elsewhere.** GitHub shows a callout of one of the five kinds as an alert only when `[!kind]` is alone on its line. With a title or attributes, it shows a plain quote starting with "[!tip] Budget". Obsidian shows callouts of every kind with their titles, and attributes as text in the title.

### 5.2 Math

- **Inline math** is `$…$`, in LaTeX. A `$` opens math only when no whitespace follows it, and closes it only when no whitespace comes before it and no digit after it. `$$…$$` inside a line is display math.
- **A block equation** is a line `$$`, the LaTeX, and a line `$$`.
- So `$5 and $10` is text. A writer escapes a `$` as `\$` only where the text would otherwise read as math.

<a id="ex-math"></a>

```md
The area grows with $r^2$, and it costs $5 and $10.

$$
A = \pi r^2
$$
```

**Elsewhere.** GitHub and Obsidian render both.

### 5.3 Code and diagrams

````ebnf
code-open = fence , [ language , [ " " , attributes ] ] ;
fence     = "```" , { "`" } ;
language  = the first word of the info string ;
````

- The language is a [GitHub Linguist](https://github.com/github-linguist/linguist/blob/main/lib/linguist/languages.yml) name or alias, so `js` and `javascript` both work. A writer writes the language the person chose. Without a language, the code is plain text.
- A code block's opening line has a place for attributes after the language, though no key is registered for code yet. A code block with attributes MUST have a language, `text` if nothing else, since braces in first place break the language on GitHub.
- A writer makes the fence longer than any run of backticks starting a line inside, and uses `~~~` when the info string holds a backtick.
- A ` ```mermaid ` block is a Mermaid diagram.
- A fence whose first word is a block's identity, such as `kioku-view@1`, is a block, not code (section 9.7).

<a id="ex-code"></a>

````md
```bash
rsync -a ~/Notes /Volumes/Backup/Notes
```
````

**Elsewhere.** GitHub and Obsidian highlight by the first word and don't show attributes after it. Both render Mermaid.

## 6. Obsidian's forms

### 6.1 Page links

```ebnf
page-link = "[[" , target , [ "#" , heading ] , [ "|" , label ] , "]]" ;
target    = a page's title, or its path from the workspace's root without ".md" ;
heading   = a heading's text in that page ;
label     = inline Markdown ;
```

- **Writing.** A writer writes a page's title as people type it, with `:` and `/`, never `꞉` or `∕`: `[[Q1: plan]]`. It adds folders, `[[Van/Wiring]]`, only where the title alone would name more than one page.
- **Matching.** A reader compares names in NFC, without case or accents, and with `꞉` read as `:` and `∕` as `/`. A target matches a page when it equals the page's path, or the end of the path after one of its folder separators. A name in the page's `aliases` matches as its title does, in the place of the path's last part. So `[[12V / 230V]]` matches `12V ∕ 230V.md`, and `[[Wiring]]` matches `Van/Wiring.md` but not `Van∕Wiring.md`.
- **Which page.** A reader looks in this order and takes the first that matches:
  1. the page at that path
  2. in a database's row, the database's row with that title
  3. any page that matches, where a template counts only when no other page does
- More than one page in the same step makes the link **ambiguous**. A reader says so and doesn't pick one. A target that matches no page but a database's folder links the database.
- A link without a label shows its page's title, with `:` and `/`, or its target as written when it matches nothing.
- A target MUST NOT hold `]]`, `|`, `#` or a line ending. Titles can't hold any of them, since file names turn them into spaces.
- A reader reads Obsidian's embed `![[Page]]` as a link to the page. A writer writes `[[Page]]`.
- In frontmatter, a link is a quoted value, `"[[Ana]]"`.

<a id="ex-page-links"></a>

```md
Ask [[Ana]] about the [[Van/Wiring#Fuses|fuse list]], and see [[Q1: plan]].
```

<a id="read-page-link-lookalike"></a>

```md
[[Q1꞉ plan]] and [[Q1: plan]] link the same page.
```

**Elsewhere.** GitHub shows the brackets as text. Obsidian shows links, with headings and labels. A link written with `:` or `/` to a file whose name holds `꞉` or `∕` doesn't resolve in Obsidian.

### 6.2 Highlights

`==text==` highlights its text, which may hold other formatting. Its delimiters follow the rules of `~~` for strikethrough.

<a id="ex-highlight"></a>

```md
Bring ==the receipt== to the shop.
```

**Elsewhere.** GitHub shows the `==` as text. Obsidian highlights.

## 7. Kioku's inline forms

### 7.1 Date mentions

```ebnf
mention = "@" , moment , [ "/" , moment ] ;
moment  = day , [ "T" , hour , ":" , minute ] ;
day     = digit , digit , digit , digit , "-" , digit , digit , "-" , digit , digit ;
```

- A mention is a day, `@2026-12-02`, a day and time, `@2026-12-02T09:30`, or a range, `@2026-11-23/2026-11-29`, whose ends MAY have times. The hour is 00 to 23 and the minute 00 to 59, and a day that doesn't exist, such as `@2026-02-30`, is text. Times are in the reader's time zone.
- The `@` starts a word: after a letter, digit, `_`, `@`, `.`, `/`, `-` or `\` it is text. The mention ends a word: followed by a letter, digit, `_`, `/`, `:`, `-`, or a `.` and a letter or digit, it is text. So `me@2026-12-02.com` is an email address.
- A reader shows a mention as a date in its own words, such as "Today" or "2 Dec 2026", so the file stays the same while the words follow the calendar. A mention has no label, and the words it was made from, such as Notion's "@December 2, 2026", aren't kept.
- In a database's template, `@{{date:iso}}` is a mention of the day a page is made for.

<a id="ex-date-mentions"></a>

```md
Booked for @2026-12-09, from @2026-12-09T09:30 to @2026-12-11.
```

<a id="read-date-mention-text"></a>

```md
Write to me@2026-12-02.com. @2026-02-30 and @2026 are text.
```

**Elsewhere.** GitHub and Obsidian show the text as written.

### 7.2 Colored text

A span is `[text]{attributes}`, with the attributes right after the `]`. The text is inline Markdown. A span takes `color` or `background`.

<a id="ex-span"></a>

```md
Mostly plain, with a [red word]{color=red} and a [marked one]{background=yellow}.
```

**Elsewhere.** GitHub and Obsidian show the brackets and braces as text.

### 7.3 Underline

`<u>text</u>` underlines its text, which may hold other formatting. A `<u>` and the next `</u>` in the same run of text pair up. A tag without its pair, or a pair crossing other formatting such as `<u>**a</u>b**`, is HTML (section 11).

<a id="ex-underline"></a>

```md
Read the <u>small print</u> first.
```

**Elsewhere.** GitHub drops the tags and keeps the text. Obsidian underlines in its reading view.

## 8. Attributes

Attributes are a block's or a span's presentation. **The test:** another tool could drop them and lose no content. What a block shows is content and goes in its body.

### 8.1 Syntax

```ebnf
attributes = "{" , entry , { " " , entry } , "}" ;
entry      = key , "=" , value | "." , identifier | "#" , identifier ;
key        = identifier ;
identifier = ( letter | "_" ) , { letter | digit | "_" | "-" } ;   (* ASCII *)
value      = bare | quoted ;
bare       = one or more characters but whitespace, '"', "'", "{" and "}" ;
quoted     = '"' , { any character but '"' and "\" | '\"' | "\\" } , '"' ;
```

- A value MUST NOT hold `{`, `}` or a line ending.
- A writer writes a value bare when it can, else in double quotes, with one space between entries and none inside the braces: `{icon="🌱" color=red}` is written `{color=red icon=🌱}`.
- A reader also accepts several spaces or tabs between entries and around them, and single-quoted values.
- Braces that don't read as attributes are text: `Costs {5}`, `{a b}`.

### 8.2 Placement

- **On a block:** after a space at the end of the line that starts it. That line is:
  - a paragraph's or heading's first line
  - a list item's first line, and the attributes are the item's
  - a quote's first line, and the attributes are the quote's
  - a callout's first line
  - an image block's or file block's line
  - a container's opening line, or a fence's opening line after its identity or language
- **On a span:** right after the `]`, as in section 7.2.
- Tables, dividers, block equations and frontmatter take none. Braces after a link, `[link](url){.wide}`, are text.

### 8.3 The registry

These keys are the whole vocabulary, each with the blocks that take it. A writer writes them in this order, then other keys as they were written, then ids, then classes. A key is added here once the app uses it, which doesn't change the version (section 14).

| Key                   | Value                                                                         | Default          | Blocks                                                             |
| --------------------- | ----------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------ |
| `color`, `background` | `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red` | none             | span, paragraph, heading, list item, to-do, quote, callout, toggle |
| `icon`                | an emoji                                                                      | the kind's       | callout                                                            |
| `level`               | 1 to 6                                                                        | none             | toggle, which makes it a toggle heading                            |
| `ratio`               | a number above 0                                                              | 1                | column                                                             |
| `align`               | `left`, `right`                                                               | centered         | image, video, embed                                                |
| `width`               | pixels                                                                        | the page's width | image, video, embed                                                |
| `height`              | pixels                                                                        | the block's own  | PDF, embed                                                         |

- A block has a `color` or a `background`, never both.
- A writer leaves out a key at its default, such as `ratio=1` or a width as wide as the page. A reader reads `color=default` and `background=default` as no color.
- A key on a block that doesn't take it, an unknown key, an id and a class are kept as written and mean nothing.

<a id="ex-attributes"></a>

```md
## Plans {background=gray}

A calm paragraph. {color=blue}

- Done soon {color=green}
- Plain
```

**Elsewhere.** GitHub and Obsidian show attributes as text. On GitHub they also change a heading's anchor, `#plans-backgroundgray`.

## 9. Kioku's blocks

### 9.1 Two envelopes

A Kioku block takes one of two envelopes, chosen by one question: does it hold Markdown a person writes?

- **Yes: a container,** opened and closed by lines of colons. Its body is Markdown.
- **No: a fenced block,** a code fence whose body is YAML, or empty. It holds data, settings, or nothing when what it shows is worked out.

### 9.2 Identity and version

A block's **identity** names it, on its opening line. A container's identity is a bare name. A fenced block's identity is `kioku-`, its family and `@` with the family's version.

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
- A container has no version of its own. The workspace's version covers it, as it covers the rest of the page (section 14).

### 9.3 Containers

```ebnf
container-open  = colons , identity , [ " " , title ] , [ " " , attributes ] ;
container-close = colons ;
colons          = ":::" , { ":" } ;
identity        = name , [ "@" , version ] ;
name            = letter , { letter | digit | "-" } ;
title           = inline Markdown on the rest of the line, up to the attributes ;
```

- Kioku's containers have no `@N`. A third party's do (section 16).
- An opening line starts with three or more colons and the identity right after them. A closing line is colons alone. A reader accepts up to three spaces before either, spaces after either, and attributes right after the name, `:::column{ratio=2}`.
- Inside a list item or a quote, every line of the container carries the item's indent or the quote's `> `, as any block there does.
- **Title and attributes.** When the line ends in a space and `{…}` that reads as attributes, those are the attributes. The title is the text between the identity's space and the attributes, or the line's end. So:
  - A title is never quoted. A `"` in it is a quote mark.
  - A title that would end in a space and braces that read as attributes writes its `{` as `\{`.
  - A title may hold colons, bold, links and page links.
- A writer MUST close every container. A container that is never closed runs to the end of its parent. A reader keeps it so, and Kioku writes it closed once it is edited.

<a id="ex-toggle-title"></a>

```md
:::toggle The "good" knives {color=purple}

- Sharpen monthly

:::
```

<a id="read-toggle-title-braces"></a>

```md
:::toggle Costs {5}

The title is "Costs {5}", since `{5}` isn't attributes.

:::
```

### 9.4 Nesting

- **The plain reading:** a closing line closes the open container with the same number of colons.
- **The colon count.** Count from the inside out. A container with no container inside it gets three colons. A container with others inside it gets one colon more than the most colons any of them has. The columns of one columns container all get the same count: the most that any one of them needs.
- **Adding a level.** When a container goes inside one that has as many colons, raise the outer one's opening and closing lines by one colon, and every container around it that needs it, so each outer line stays longer than every line inside.
- **The general rule,** which also reads counts no writer wrote: a closing line closes the outermost open container in the same parent whose opening line has no more colons than it, with everything inside that. A closing line that closes nothing is text.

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

Containers with the same count don't nest. Here B opens inside A, the first `:::` closes A with B still open inside it, and the second `:::` is text:

<a id="read-nesting-same-count"></a>

```md
:::toggle A
:::toggle B
:::
:::
```

### 9.5 Blank lines in containers

- A writer puts a blank line between a container's line and Markdown content next to it: after an opening line, and before a closing line.
- An opening line followed by the opening line of its first block, and a closing line followed by the closing line around it, have no blank line between them. An opening line followed by its own closing line, an empty container, has none either.
- Sibling blocks are separated by one blank line, also when one or both are containers.
- A reader accepts containers with or without these blank lines, and blank lines between any two container lines.
- **Why.** Without them, GitHub runs the lines into one paragraph, and Prettier moves a closing line after a list item or callout into it.

<a id="read-container-tight"></a>

```md
:::toggle Before we leave
- [ ] Pay the deposit
:::
```

This reads as the toggle in `ex-toggle-blank`, which a writer writes:

<a id="ex-toggle-blank"></a>

```md
:::toggle Before we leave

- [ ] Pay the deposit

:::
```

### 9.6 Fenced blocks

```ebnf
kioku-open  = fence , identity , [ " " , attributes ] ;
identity    = "kioku-" , family , [ "@" , version ] ;
family      = letter , { letter | digit | "-" } ;
version     = non-zero digit , { digit } ;
```

- The body is a YAML mapping, read and written as frontmatter is (section 2.2), or empty.
- A block with an empty body is written with its closing fence on the next line, with no blank line inside.
- Key order is free. Kioku writes keys in the order each block lists them, and keeps unknown keys, comments and the form of values it doesn't change.
- A body that doesn't read as a YAML mapping is kept and shown as its source.

### 9.7 Blocks a reader doesn't know

A fence whose first word has the form of an identity, `kioku-…` or a third party's `<owner>-<name>@N` (section 16), is a block, whether a reader knows it or not. Any other first word is a language, and the fence is code. A container or fence whose identity a reader doesn't know is kept byte for byte and shown as its source.

**Elsewhere,** for every Kioku block:

- **Containers.** GitHub and Obsidian show the opening and closing lines as text, and the body as Markdown, given the blank lines of section 9.5. A toggle doesn't fold, columns stack, and a toggle heading isn't a heading.
- **Fenced blocks.** GitHub and Obsidian show a plain code block holding the YAML. GitHub doesn't show the attributes. A table of contents is an empty code block.

## 10. The blocks

### 10.1 Toggle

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

### 10.2 Toggle heading

A toggle with `level` is a toggle heading: its title shows as a heading of that level, which counts in the page's outline, and it folds what is inside.

<a id="ex-toggle-heading"></a>

```md
:::toggle Week 49 {level=2}

Nothing planned yet.

:::
```

### 10.3 Columns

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

### 10.4 View

Rows of a database shown in a page, as Notion's linked view. It takes no attributes. Its body, in the order Kioku writes it:

- `database`, required: the database's folder path, or its folder name when only one database has it.
- `view`: the name of one of the database's saved views. Without it, the block shows all rows, laid out as the database's first view that filters none out.
- The keys of a saved view but `name`, as in the [workspace format](../../docs/workspace-format.md#views), for this block only: `filter` adds to the saved view's filter, and `type`, `sort`, `group_by`, `columns` and the others replace the saved view's. `group_by: none` turns grouping off, and `columns: []` hides every property.
- `limit`: how many rows show before "Load more". 10 without it.
- `tabs`: several views shown as tabs. Each tab is a mapping of `name`, its label, and the keys above. A tab without `database` shows the block's. With `tabs`, the block's other top-level keys apply to no tab, and a writer writes none.

In a filter, the value `this` is the page holding the block. A relation to this page is `contains: this`.

<a id="ex-view"></a>

````md
```kioku-view@1
database: Projects
view: Active
filter:
  - property: Owner
    contains: this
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

### 10.5 Embed

A web page, video or map shown in a frame. Its attributes are `align`, `width` and `height`. Its body:

- `url`, required: the link as pasted. A reader works out the frame from it.
- `title`: what the linked page called itself.
- `image`: a poster, a file beside the page, its path relative to the page and not URL-escaped.
- `caption`.

<a id="ex-embed"></a>

````md
```kioku-embed@1 {align=left width=560 height=315}
url: https://www.youtube.com/watch?v=aqz-KE-bpKQ
caption: The opening scene
```
````

### 10.6 Bookmark

A link shown as a card. It takes no attributes. Its body:

- `url`, required: the link as pasted.
- `title`, `description`, `image` and `icon`: what the linked page said, filled in by Kioku once, when the block is made or its link changes. `image` and `icon` are files beside the page, their paths relative to the page and not URL-escaped.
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

### 10.7 Table of contents

The page's headings and toggle headings, at any depth, in page order and kept up to date. Its body is empty, and it takes no attributes.

<a id="ex-contents"></a>

````md
```kioku-contents@1
```
````

## 11. HTML

- A writer writes no HTML, except `<u>…</u>` for underline (section 7.3).
- A reader keeps any other HTML, block or inline, byte for byte, and shows it as its source. Nothing inside HTML is read as Kioku's syntax.

<a id="read-html"></a>

```md
<span style="color: red">kept and shown as written</span>
```

**Elsewhere.** GitHub renders a safe subset of HTML and Obsidian renders HTML, so a page holding HTML looks different there.

## 12. Escaping

A writer escapes a character with `\` only where the text would otherwise read as syntax. Prose such as `snake_case`, `5 * 3`, `$5 and $10`, `[note] here` and `a ~ b` is written as typed. Beyond CommonMark's own cases, a writer escapes:

| Text                                                           | Written         |
| -------------------------------------------------------------- | --------------- |
| a line of text starting with three colons                      | `\:::`          |
| a `$` that would open math                                     | `\$`            |
| an `@` that would start a date mention                         | `\@`            |
| `==` that would highlight                                      | `\==`           |
| `[` that would open a page link or a span                      | `\[`            |
| a space and braces ending a line that would read as attributes | ` \{…}`         |
| `<u>` or `</u>` typed as text                                  | `\<u>`, `\</u>` |

These can't be written, so a writer refuses them or says them another way:

- a page link whose target holds `]]`, `|`, `#` or a line ending
- a date mention right after a letter or digit
- inline math with whitespace at either end or holding a `$`, and a block equation holding a `$$` line
- an attribute value holding braces or a line ending
- a toggle title over more than one line

## 13. Precedence

Where one input could read as two constructs, these rules decide.

1. **Code, math and HTML first.** Nothing in code, a block equation or HTML is read as Kioku's syntax: no links, mentions, attributes or container lines.
2. **Frontmatter against a divider.** A page whose first line is `---` and that has another `---` line later starts with frontmatter. So a writer writes a divider that is the page's first block as `***`.
3. **Callout against quote.** A quote is a callout when its first line, after `>` and one optional space, is `[!`, a kind, optionally `|` and metadata, `]`, optionally `+` or `-`, then a space or the line's end. Anything else is a quote: `> [!note]text`, `> [!]`, `> \[!note]`, or `[!note]` on a later line.
4. **Container against a stray `:::`.** A line of colons with a name right after them opens a container. A line of colons alone closes a container only when one is open in the same parent with no more colons, and is text otherwise. A line of colons followed by anything else, such as `::: toggle`, is text.
5. **Block fence against code.** A fence whose first word starts with `kioku-`, or has the form `<owner>-<name>@N`, is a block, known or not. Any other first word is a language. No language holds `@`.
6. **Attributes against braces in text.** Braces are attributes only in the places of section 8.2 and only when they read as attributes. Everything else is text.
7. **Toggle title against attributes.** The last ` {…}` on the line is the attributes when it reads as attributes (section 9.3).
8. **`$` against currency.** Section 5.2's rule: `$5 and $10` is text, `$x$` is math.
9. **`@` mentions against `@N` versions.** A version is part of an identity, which is never read as text: on an opening line, only a container's title is. A mention needs a whole day after the `@` and a word boundary before it, so `@1` is never a mention, and `me@2026-12-02.com` is text.
10. **Span against link.** `[text](url)` is a link, and `[text]{…}` a span when the braces read as attributes. `[[` opens a page link before any of these.
11. **Media against inline.** A paragraph holding only an image, or only a relative link to a file that isn't a page, is a media or file block. Anywhere else an image or a link is inline.

<a id="read-quote-not-callout"></a>

```md
> [!note]text stays a quote.
```

<a id="read-stray-closer"></a>

```md
A paragraph.

:::
```

<a id="ex-divider-first"></a>

```md
***

The page starts with a divider.
```

## 14. Versions

- **Pages carry no version.** The workspace's `kioku.yaml` holds `$kioku: workspace@N` as its first key, and that version covers every page: its frontmatter, its Markdown and its containers. This spec is `workspace@1`.
- **Kioku's own YAML files carry their own,** `$kioku: database@N` in a `database.yaml` and `$kioku: workspace@N` in `kioku.yaml`.
- **Fenced blocks carry their own,** `@N` on their opening line, since their bodies change on their own.
- **Untagged is current.** A workspace without `kioku.yaml` or without the key, and a Kioku fence without `@N`, read as the current version.
- **A version changes only** when a reader of the older version would misread or lose something. A new optional key, block or attribute doesn't change it, since readers keep what they don't know.
- **Old names keep their meaning.** A key or form never gets a new meaning. A change that needs one removes or renames it, so an old form in an untagged file is unknown to a newer reader, kept and shown, never misread.
- **Updating is one step.** After an app update, Kioku updates a workspace's files only when the person asks, in one explicit step recorded as one version. Until then:
  - A workspace whose version is older than the reader's is read, and its pages are read-only.
  - A fenced block whose version is older is read, and is read-only, while the rest of its page can be edited.
  - A workspace or fenced block whose version is newer than the reader knows is read as well as it can be, and is read-only.

## 15. Reserved names

| Where              | Reserved                                                                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontmatter        | `$kioku`, which pages don't hold; the page's own keys `icon`, `cover`, `cover_position`, `order`, `created`, `width`, `locked` and `aliases` |
| Kioku's YAML files | `$kioku`, with the families `workspace` and `database`                                                                                       |
| Container names    | every name without a `-`, in use: `toggle`, `columns`, `column`; every name starting with `kioku-`                                           |
| Fence words        | `kioku`, and every word starting with `kioku-`, in use: `kioku-view`, `kioku-embed`, `kioku-bookmark`, `kioku-contents`                      |
| Block families     | `view`, `embed`, `bookmark`, `contents`, with versions `@1`                                                                                  |
| Attribute keys     | every key; the registry of section 8.3 owns the vocabulary                                                                                   |
| Callout kinds      | `note`, `tip`, `important`, `warning`, `caution`                                                                                             |
| Span classes       | every class on a span, for inline blocks in a later version                                                                                  |

## 16. Blocks from third parties

Kioku has no third-party blocks yet. When it does, they follow this pattern, so no name they take can clash with Kioku's or with each other's:

- **Identity:** `<owner>-<name>@N`, as ` ```acme-chart@2 ` or `:::acme-quiz@1 Title`. `<owner>` is one word without `-`, naming the third party, and MUST NOT be `kioku`. `<name>` is the block's name. `@N` is the block's version and is required, so an identity never reads as a code language such as `objective-c`.
- **Envelope:** by the rule of section 9.1. A container's body is Markdown, and a fenced block's body is YAML, whose schema the third party owns.
- **Attributes:** the registry's keys only. A third party asks for a new key in the registry rather than inventing its own, and puts a block's own settings in its body.
- A reader without the block keeps it byte for byte and shows its source (section 9.7).
