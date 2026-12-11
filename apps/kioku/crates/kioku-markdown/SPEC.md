# Kioku page body

The Markdown of a Kioku page: what may stand in a page's body, what each form means, and the one way to write it. It is for anyone who reads or writes pages, by hand or by program, with Kioku or without.

## The idea

A page is Markdown. A block that is more than plain text reads the same way, whatever it is:

> **marker**, **text**, **`{how it looks}`**, **`^its-name`**

| Line | Marker | Text | Looks | Name |
| --- | --- | --- | --- | --- |
| `## Packing {color=blue} ^packing` | `##` | Packing | blue | `packing` |
| `- [ ] Rain jacket {color=red}` | `- [ ]` | Rain jacket | red | |
| `> [!tip] Budget {icon=💶} ^budget` | `> [!tip]` | Budget | its emoji | `budget` |
| `:::toggle Before we leave ^todo` | `:::toggle` | Before we leave | | `todo` |
| `A short trip. {background=gray}` | | A short trip. | gray | |

The text of a longer paragraph may run over several lines; the braces and the name then end the last. Dropping the braces loses nothing a reader needs. A name is there only where something points at the block.

**Where a form comes from.** Whatever a page has to say takes the first of these that can say it:

1. **Base Markdown:** headings, lists, to-dos, tables, quotes, code, images and links, as CommonMark and GitHub write them.
2. **A form known from GitHub or Obsidian,** as they write it: a callout `> [!tip] Title`, a link to a page `[[page]]`, a page shown in place `![[page]]`, a highlight `==text==`, a block's name `^name`, math `$x^2$`, a diagram ` ```mermaid `.
3. **One of three marks:**
   - `:::name Title` … `:::` holds Markdown, such as a toggle or columns. One inside another has fewer colons than the one around it, as code fences have fewer backticks.
   - ` ```kioku.name@1 ` holds settings in YAML, for a block that is drawn from data
   - `{key=value}` says how something looks

One form stands outside: a date, `@2026-12-09`.

**What other apps show.** The base as it is, and the forms of step 2 where they know them. The three marks show as text: GitHub and Obsidian print the colons and braces, and a fence as a block of code. So a toggle is open and doesn't fold, columns stand below each other, and the words are all there. Frontmatter shows as a table. Each section says what they show under "Elsewhere".

**Levels.** An app needn't support it all. Each level stands on the ones before it:

- **Core text:** sections 2 to 8, but for what the next level names
- **Blocks:** toggles, columns, the table of contents and synced blocks (9, 10), embedded pages and blocks (6.3), and links shown as a card or a frame (4.1)
- **Views:** 10.4, rows of a database shown as a table or a list, filtered and sorted
- **Computed:** views whose columns are worked out, by rollups and formulas

What is above an app's level it keeps as written and shows as text or code, as it does anything it doesn't know. Databases, their views and what is computed are described by the [workspace format](../kioku-format/SPEC.md), as are files, their names, titles and frontmatter. [COMPATIBILITY](COMPATIBILITY.md) lists what a reader also accepts from other Markdown and what is reserved, [DESIGN](DESIGN.md) says why the forms are what they are, and [Appendix A](#appendix-a-a-whole-page) shows a whole page.

## 1. Conformance

- MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.
- A **writer** is anything that writes a page. Every construct has one **canonical form**. A tool that writes pages, such as Kioku, an importer or an agent, MUST write it, and a person SHOULD.
- A **reader** is anything that reads a page by this spec, Kioku among them. A reader accepts every canonical form and the forms [COMPATIBILITY](COMPATIBILITY.md) names. It reads anything else as CommonMark does.
- **Unknown things are kept.** A reader keeps what it doesn't know, such as a block, an attribute key or a key in a block's YAML, as written. A writer that changes the page MUST NOT drop it.
- **Reserved forms** are forms other tools give a meaning that a later version may read, listed in [COMPATIBILITY](COMPATIBILITY.md#1-reading). A reader keeps them byte for byte, and a writer writes none.
- **Unedited blocks keep their bytes,** by the rules of section 14.1.
- **Examples.** Each example is a fenced `md` block after an anchor, here and in COMPATIBILITY, so a test can extract it:
  - `ex-…` marks canonical text. A reader reads it as the text around it says, and a writer writing the same blocks writes it byte for byte.
  - `read-…` marks input that only a reader accepts, or that reads differently from how it may look. The `Tree:` line after it says what it reads as: each block by kind, a title in quotes, attributes in braces, and what a block holds in brackets.
- **Grammars** are in ISO EBNF. `? … ?` is a rule said in words. `letter` and `digit` are ASCII. `" "` is one space in what a writer writes, and one or more spaces or tabs in what a reader accepts.
- **Fallbacks.** Each construct says what GitHub and Obsidian show for it. GitHub's were checked on its renderer. Obsidian's come from its documentation and weren't run.

## 2. A page

### 2.1 Text

- A page is UTF-8. A writer writes `\n`, except in a page whose first line ends in `\r\n`, where new lines get `\r\n` too. It keeps a byte order mark, and changes the page's final line ending only with its last block.
- A page MAY start with frontmatter: a first line `---`, YAML, and the next line that is `---`. Its YAML and keys belong to the [workspace format](../kioku-format/SPEC.md#5-frontmatter). The body starts on the line after its closing `---`.

### 2.2 The block tree

- A block is a leaf or holds blocks:
  - Leaves: a paragraph, heading, divider, code block, fenced block, block equation, media block, file block, embed block, and a table's row. COMPATIBILITY adds the leaves a writer only keeps, such as an HTML block.
  - Holders: a list holds items, and a table holds rows. An item, a quote, a callout and a container hold blocks.
  - Frontmatter isn't a block, so a page's first block is the first one after it.
- **Separators.** The page ends with one line ending. Between blocks:
  - of the body, a quote, a callout or a container: one blank line, `>` in a quote or callout
  - of a list, or of an item: none in a tight list, one blank line in a loose one (section 3)
  - of a table: none
  - Section 9.5 adds the rule for a container's own lines.
- **Empty lines.** A line left empty between two blocks, for room, is an empty paragraph. Of the blank lines between two blocks, the first is their separator and each more is an empty line. A line holding only spaces or tabs after its line prefixes is blank.
  - A page and a container may start with empty lines: the first blank line after the frontmatter, the page's start or the opening line means nothing, and each more is one.
  - Blank lines between a list's items, beyond one, end the list: the items after them are a list of their own, with its own start number.
  - Blank lines at the start of an item, a quote or a callout (section 5.1), and at the end of a page or any holder, mean nothing. A writer writes no empty line there.
  - An empty line takes no attributes and no anchor.

<a id="ex-empty-lines"></a>

```md
The first day is for arriving.


The second starts early:

- Tent
- Stove


- Passport

:::toggle If it rains


The museum.


The café.

:::
```

A list that starts over after an empty line, and one in a quote:

<a id="ex-empty-lines-lists"></a>

```md
1. Lisbon
2. Porto


1. Faro

> - Ferry
>
>
> Book it early.
```

Blank lines that aren't empty lines:

<a id="read-empty-lines-ends"></a>

```md
:::toggle Plan

Trains.


:::

>
>
> Book them early.
>
>
```

Tree: `toggle "Plan" [paragraph], quote [paragraph]`

**Elsewhere.** GitHub and Obsidian's reading view show the blocks without the room, and the items around an empty line as one loose list, counted on from its first number.

## 3. The base: CommonMark and GFM

- The base is [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) with GFM's tables, task list items, strikethrough and extended autolinks. Where this spec says nothing, CommonMark decides.
- GFM's other extensions aren't part of the format.

The canonical forms:

- **Headings:** `#` to `######`, a space, then the text, with no closing `#`s.
- **Inline:** `*emphasis*`, `**strong**`, `~~strikethrough~~`, and `\` at the end of a line for a hard line break.
- **Items:** `- ` for a bullet, `- [ ] ` and `- [x] ` for a to-do, and `1. ` for a number, each one more than the one before. An item's blocks are indented to its content: 2 spaces under `- ` and `- [ ] `, 3 under `1. `, 4 under `10. `.
- **Lists:** looseness means nothing in Kioku and is kept as written. A new list is tight, unless an item holds a container, which makes it loose.
- **Quotes:** `> ` before every line, `>` alone on a blank one.
- **Dividers:** `---`, or `***` when it is the first block of a page without frontmatter, since `---` there would start frontmatter.
- **Code:** a fence of backticks (section 4.3).
- **Links:** `[text](url "title")`. A web address that GFM reads back as the same link is written as itself, else `<url>`.
- **Tables:** GFM's rows with one space around each cell, `| a | b |`, and a delimiter row `| --- | :-: |`, without padding. A line break in a cell is `<br>` (section 7.4).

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

**Elsewhere.** GitHub and Obsidian render all of it.

## 4. Media and files

An **image block** is a paragraph holding only an image, optionally followed by a space and attributes:

```ebnf
media-line = "![" , alt , "](" , path , [ " " , '"' , caption , '"' ] , ")" , [ " " , attributes ] , [ anchor ] ;
```

- **Paths** are relative to the page, as the workspace format's [paths](../kioku-format/SPEC.md#8-links-and-paths) say. In each segment, a space, `%`, `(`, `)`, `<`, `>`, `#`, `?` and control characters are percent-encoded, so a space is `%20`. Everything else, other scripts included, is written as itself. A media block MAY instead link an `https:` address.
- A path's **extension** is the one to five letters or digits after the last `.` of its part before any `?` or `#`, at least one of them a letter, in any letter case. It says which block a media line is:
  - video: `mp4`, `m4v`, `mov`, `webm`, `ogv`, which takes `align` and `width`
  - audio: `mp3`, `m4a`, `aac`, `wav`, `ogg`, `oga`, `opus`, `flac`, which takes no attributes
  - PDF: `pdf`, which takes `height`
  - image: any other, which takes `align` and `width`
- The link's title is the caption. A block without a caption has no title. The alt text is kept as written, and a new block's alt is its file's name.
- An empty image block is `![]()`.
- A **file block** is a paragraph holding only a link to a relative path with an extension other than `.md`: `[name](path "caption")`. The link text is the name it shows, and the title is the caption. The empty file block is `[]()`. Otherwise a link to a path without an extension, ending in `/`, ending in `.md`, or to a web address is a link in text.

<a id="ex-media"></a>

```md
![Beach at dawn](garden-plan/beach-day.png "The first morning") {align=left width=420}

![report.pdf](garden-plan/report.pdf) {height=600}

[tickets.zip](garden-plan/tickets.zip "Both ways")
```

**Elsewhere.** GitHub and Obsidian show images, with the attributes after them as text, and file blocks as links. What they show for video, audio and PDFs wasn't checked.

### 4.1 Links shown as a card or a frame

A paragraph holding only a link to a web address, and attributes with `show=card`, is a **bookmark**: a card with the link's title, description and picture. With `show=embed` it is an **embed**: the linked page, video or map in a frame. Without `show` it is a link.

```ebnf
link-block = ( "[" , [ title ] , "](" , address , [ " " , '"' , description , '"' ] , ")" | bare-address ) , " " , attributes , [ anchor ] ;
```

- The link's text is the title, what the linked page calls itself, and the link's title is its description. One without either is the address itself, as any link without a text of its own is written (section 3).
- A bookmark takes `image`, the card's picture, `icon`, the site's, and `caption`. An embed takes `image`, a picture shown until the frame loads, `caption`, `align`, `width` and `height`. A picture is a file beside the page, its path relative to the page, as a frontmatter's `icon` is written. A web address there is kept and not shown.
- What the linked page says is written once, when a writer makes the block or changes its link, so a page reads the same offline.
- An empty bookmark is `[]() {show=card}`, and an empty embed `[]() {show=embed}`.

<a id="ex-bookmark"></a>

```md
[Council Tax](https://www.gov.uk/council-tax "Bands and how to pay") {show=card image="lisbon/gov.uk council-tax.png" caption="For the new flat"}

https://www.gov.uk/bank-holidays {show=card}
```

<a id="ex-embed"></a>

```md
[Big Buck Bunny](https://www.youtube.com/watch?v=aqz-KE-bpKQ) {show=embed caption="The opening scene" align=left width=560 height=315}
```

**Elsewhere.** GitHub and Obsidian show the link, with the attributes after it as text.

## 5. Forms GitHub and Obsidian both know

### 5.1 Callouts

```ebnf
callout-line = "> [!" , kind , [ "|" , metadata ] , "]" , [ "+" | "-" ] , [ " " , title ] , [ " " , attributes ] , [ anchor ] ;
kind         = letter , { letter | digit | "-" } ;
metadata     = ? any text without "]" ? ;
title        = ? inline Markdown up to the attributes or anchor ? ;
```

- A quote is a callout when its first line, after `>` and one optional space, is a `callout-line`. Anything else is a quote, such as `> [!note]text`, `> [!]`, `> \[!note]`, or `[!note]` on a later line.
- The callout's blocks follow on lines starting with `> `, and `>` alone on blank lines.
- A writer writes one of the kinds `note`, `tip`, `important`, `warning` and `caution`, in lowercase, and no metadata or fold. COMPATIBILITY says how a reader takes other kinds, metadata and folds.
- The title is optional. A callout without a title but with attributes is `> [!note] {background=red}`. The title and attributes are split as a container's are (section 9.3).
- A callout takes `color`, `background` and `icon`. Without a `background` it is gray, and `background=default` gives it none.
- The kind sets the callout's emoji unless `icon` names another, and `icon=none` gives it none: `> [!note] {icon=none}`.
- **Its own line.** A callout's own line, the text beside its emoji, is its title, or without a title its first paragraph. A callout whose own line is empty while it holds blocks is written with a blank line, `>` alone, between its first line and its first block, so that block isn't read as its line. A writer writes that blank line only then, and a reader reads a callout without a title whose first block follows a blank line as one whose own line is empty.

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

A callout whose own line is empty, holding a paragraph:

<a id="ex-callout-empty-line"></a>

```md
> [!note]
>
> Never in the dishwasher.
```

<a id="read-quote-not-callout"></a>

```md
> [!note]text stays a quote.
```

Tree: `quote [paragraph]`

**Elsewhere.** GitHub shows a callout of one of the five kinds as an alert only when `[!kind]` is alone on its line. With a title or attributes, it shows a plain quote starting with "[!tip] Budget". Obsidian shows callouts of every kind with their titles, and attributes as text in the title. Both show a callout whose own line is empty as the same callout without the blank line.

### 5.2 Math

- **Inline math** is `$…$`, in LaTeX. A `$` opens math when no whitespace follows it, and pairs with the next `$`: that one closes it when it has no whitespace before it and no digit after it, and otherwise the opening `$` is text. A `$` escaped as `\$` pairs with nothing.
- **Display math in a line** is `$$…$$`. A reader reads `$$` before `$`, and the next `$$` closes it, whitespace inside allowed.
- Inline math binds like a code span: nothing inside it is read as other syntax.
- **A block equation** is a line `$$`, the LaTeX, and a line `$$`. A paragraph holding only `$$…$$` on one line is a paragraph with display math.
- A line holding only `$$` opens a block equation wherever a block can start, also among a paragraph's lines, which ends the paragraph before it, as a code fence does. So math over a paragraph's lines can't have a line, its delimiters included, that would start a block where it stands: `$$` alone, or a line such as `# x`, since nothing in math is escaped (section 11). A to-do's text after its box, and the lines under it, start none.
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

Tree: `paragraph [text, math "r^2", text, math "SRC/", text]`. The `$` of `$5` pairs with the `$` before `r`, which has a space before it, so it is text. A writer writes the text the person typed as:

<a id="ex-math-escaped"></a>

```md
It costs \$5, and the area is $r^2$. Copy \$SRC/$DST.
```

**Elsewhere.** GitHub and Obsidian render both.

### 5.3 Code and diagrams

````ebnf
code-open = fence , [ language , [ " " , info-rest ] ] , [ anchor ] ;
fence     = "```" , { "`" } ;
language  = ? the first word of the info string ? ;
info-rest = attributes | ? any other text up to the anchor, kept as written ? ;
````

- The language is a [GitHub Linguist](https://github.com/github-linguist/linguist/blob/main/lib/linguist/languages.yml) name or alias, so `js` and `javascript` both work. A writer writes the language the person chose. Without a language, the code is plain text.
- The rest of the info string is kept as written. When it reads as attributes, they are the block's, written after the language and before an anchor. A code block with attributes MUST have a language, `text` if nothing else, since braces in first place break the language on GitHub.
- A writer makes the fence longer than any run of backticks starting a line inside, and uses `~~~` when the info string holds a backtick.
- A ` ```mermaid ` block is a Mermaid diagram. It shows its code with the diagram below, `{show=preview}` only the diagram, as GitHub and Obsidian draw it, and `{show=code}` only its code. Which it shows is how the page is arranged for every reader, so it is the block's.
- A backtick fence whose first word starts with `kioku.`, such as `kioku.view`, is a block, not code (section 9.6). Any other word is a language, also one with a dot: `go.mod`, or a file's name, `index.js`.

<a id="ex-code-dotted"></a>

````md
```go.mod
module example.com/garden
```
````

<a id="ex-code"></a>

````md
```bash
rsync -a ~/Notes /Volumes/Backup/Notes
```
````

A diagram showing only the diagram, as GitHub draws it:

<a id="ex-mermaid-show"></a>

````md
```mermaid {show=preview}
graph TD
  Seed --> Sprout
```
````

**Elsewhere.** GitHub and Obsidian highlight by the first word and don't show the rest. Both render Mermaid.

## 6. Obsidian's forms

### 6.1 Page links

```ebnf
page-link = "[[" , [ target ] , [ "#" , heading ] , [ "|" , label ] , "]]" ;
target    = ? a page's path, by the workspace format ? ;
heading   = ? a heading's plain text in that page ? | "^" , anchor-id ;
label     = ? inline Markdown ? ;
```

- A target MUST NOT hold `]]`, `|`, `#` or a line ending. A writer writes the page's path from the workspace's root without `.md`, `[[van/wiring]]`, by the workspace format's [links](../kioku-format/SPEC.md#8-links-and-paths), which also say which page a target names.
- A link without a target names its own page: `[[#Fuses]]`.
- A heading part names the first heading or toggle heading in the page whose plain text equals it, compared as the workspace format compares names. After `#`, a part starting with `^` names the block holding that anchor, never a heading: `[[van/wiring#^fuses]]` (section 8.4). A link naming a block no page holds names its page, and a reader says the block is missing.
- A writer writes a label only for text the person chose, since a link without one shows the page's title, or its target as written when it names no page. In a table cell, a page link's `|` is written `\|`.

<a id="ex-page-link"></a>

```md
See [[#Fuses]], then the [[van/wiring#^fuses|fuse list]].
```

**Elsewhere.** GitHub shows the brackets as text. Obsidian resolves links by path and shows the target as written unless the link has a label.

### 6.2 Highlights

```ebnf
highlight = "==" , ? inline Markdown, delimited by the rules of "~~" for strikethrough ? , "==" ;
```

A highlight is a yellow background on its text: the same as `[text]{background=yellow}`, which a writer writes as `==text==`.

<a id="ex-highlight"></a>

```md
Bring ==the receipt== to the shop.
```

**Elsewhere.** GitHub shows the `==` as text. Obsidian highlights.

### 6.3 Embedded pages and blocks

```ebnf
embed = "!" , page-link ;
```

- A paragraph holding only an embed, on one line, is an **embed block**. `![[target]]` shows that page's body, and `![[target#^id]]` the block holding that anchor (section 8.4), as they are now. It may stand wherever a paragraph may: in the body, a list item, a quote, a callout or a container.
- **The original and its copies.** The page holding an embed holds none of what it shows. What it shows stays in its own page, the original, and each embed of it is a copy. An edit made through a copy changes the original, and every copy shows it. A view block (section 10.4) a copy shows keeps its settings in the original's fence.
- A writer writes the target as a page link's (section 6.1), with no label. A reader keeps a label and gives it no meaning.
- An embed block takes no attributes or anchor. To refer to what it shows, refer to its original.
- A target with an extension other than `.md` is a media block (COMPATIBILITY). A heading part not starting with `^`, as in `![[van/wiring#Fuses]]`, and an embed inside a line of text are reserved.
- **What a reader shows.** An embed of a page shows its body, without its frontmatter. One that names no page or a block its page doesn't hold, one that would show a page or block already shown around it, and one more than four embeds deep each show as a line saying why. The line is kept as written.

<a id="ex-embeds"></a>

```md
![[van/wiring]]

![[van/wiring#^fuses]]
```

**Elsewhere.** Obsidian shows the page or the block, and of a synced block (section 10.6) only its opening line. GitHub shows the text.

## 7. Kioku's inline forms

### 7.1 Date mentions

```ebnf
mention = "@" , moment , [ "/" , moment ] ;
moment  = day , [ "T" , hour , ":" , minute ] ;
day     = digit , digit , digit , digit , "-" , digit , digit , "-" , digit , digit ;
```

- A mention is a day, `@2026-12-02`, a day and time, `@2026-12-02T09:30`, or a range, `@2026-11-23/2026-11-29`, whose ends MAY have times. The hour is 00 to 23 and the minute 00 to 59, and a day that doesn't exist, such as `@2026-02-30`, is text. A time has no time zone: it is what a clock shows where the page is read.
- The `@` starts a word: after a letter or digit of any script, `_`, `@`, `.`, `/`, `-` or `\` it is text. The mention ends a word: followed by a letter or digit, `_`, `/`, `-`, a `.` and a letter or digit, or a `:` after a time or before a digit, it is text. So `me@2026-12-02.com` is an email address, and `@2026-12-02: bring the plan` is a mention.
- A reader shows a mention as a date in its own words, such as "Today" or "Dec 2, 2026", so the file stays the same while the words follow the calendar. A mention has no label.
- In a database's template, `@{{date}}` is a mention of the day a page is made for.

<a id="ex-date-mentions"></a>

```md
Booked for @2026-12-09, from @2026-12-09T09:30 to @2026-12-11.

Kickoff @2026-12-02: bring the plan.
```

<a id="read-date-mention-text"></a>

```md
Write to me@2026-12-02.com. @2026-02-30 and @2026 are text.
```

Tree: `paragraph [text, link, text]`, the address an email link by GFM's autolinks (section 3)

**Elsewhere.** GitHub and Obsidian show the text as written.

### 7.2 Spans

```ebnf
span = "[" , ? inline Markdown ? , "]" , attributes ;
```

- A span takes `color` or `background`, and a yellow background is written as a highlight (section 6.2).
- A `[` right before `[[` opens a span, so a page link can be colored.

<a id="ex-span"></a>

```md
Mostly plain, with a [red word]{color=red}, a [blue one]{background=blue} and [[[ana]]]{color=purple}.
```

**Elsewhere.** GitHub and Obsidian show the brackets and braces as text.

### 7.3 Underline

`<u>text</u>` underlines its text, which may hold other formatting. A `<u>` and the next `</u>` in the same run of text pair up. A tag without its pair, or a pair crossing other formatting such as `<u>**a</u>b**`, is HTML, which COMPATIBILITY covers. It and `<br>` in a table cell (section 7.4) are the only HTML a writer writes.

<a id="ex-underline"></a>

```md
Read the <u>small print</u> first.
```

**Elsewhere.** GitHub drops the tags and keeps the text. Obsidian underlines in its reading view.

### 7.4 Line breaks in table cells

A GFM table's cell is one line, so a line break inside a cell is written `<br>`, which may stand anywhere in the cell's text and inside its formatting. A reader reads `<br>` in a cell as a line break, and COMPATIBILITY adds the other ways of writing the tag. A writer writes `<br>` in a table cell and nowhere else; outside a cell, `<br>` is HTML, kept as written.

<a id="ex-cell-break"></a>

```md
| Day | Plan |
| --- | --- |
| Monday | Pack the car<br>Leave at **9<br>sharp** |
```

<a id="read-break-outside-cell"></a>

```md
Pack the car<br>Leave at 9
```

Tree: `paragraph [text, html, text]`

**Elsewhere.** GitHub and Obsidian render it as a line break.

## 8. Attributes

Attributes are a block's or a span's presentation. **The test:** another tool could drop them and lose no content. A card's `caption` (4.1) is the one exception, since a link has no place for a third text. What a block shows is content and goes in its body.

### 8.1 Syntax

```ebnf
attributes = "{" , [ ws ] , entry , { ws , entry } , [ ws ] , "}" ;
entry      = key , "=" , value | "." , class | "#" , identifier ;
key        = identifier , { "." , identifier } ;
class      = identifier | identity ;
identifier = ( letter | "_" ) , { letter | digit | "_" | "-" } ;
value      = bare | double | single ;
bare       = ? one or more characters, except whitespace, quotes and braces ? ;
double     = '"' , { ? any character except '"', "\" and line endings ? | '\"' | "\\" } , '"' ;
single     = "'" , { ? any character except "'" and line endings ? } , "'" ;
ws         = ? spaces or tabs ? ;
```

- A writer writes a value bare when it can, else in double quotes, with one space between entries and no `ws` inside the braces: `{color=red icon=🌱}`. Single quotes and other spacing are read only, see COMPATIBILITY.
- A value is plain text: nothing in it is Markdown. It can't hold a line ending.
- Keys are case-sensitive. When a key is repeated, the last one counts. When a block or span has both `color` and `background`, `background` counts.
- Braces that don't read as attributes are text: `Costs {5}`, `{name}`, `{a b}`.

### 8.2 Placement

- **On a block:** after a space at the end of its lead text, on that text's last line, before an anchor if the block has one (section 8.4):
  - a paragraph's or heading's text
  - a list item's first paragraph, and the attributes are the item's
  - a quote's first paragraph, and the attributes are the quote's
  - a callout's first line
  - an image block's, file block's, bookmark's or embed's line
  - a container's opening line, or a fence's opening line after its identity or language
- A lead text that is only attributes is empty text with those attributes: `{color=red}` alone is an empty red paragraph, and `- {color=red}` an empty red item.
- When nested blocks' lead texts end at the same place, the attributes belong to the outermost: in `> - Sharpen {color=green}` they color the quote.
- **On a span:** right after the `]`, as in section 7.2.
- **On a link:** braces touching it, `[text](address){color=red}`, belong to the link. No key means anything on a link yet, so a reader keeps them and shows them as text. After a space, they are the block's.
- Tables, dividers, block equations and frontmatter take none.
- A mark that starts before the braces and ends inside them, as in `*a {icon=b}*`, makes them text.

<a id="read-attributes-link"></a>

```md
[A](https://a.example){color=red} and [B](https://b.example) {color=red}
```

Tree: `paragraph {color=red} [link, text, link]`

<a id="read-attributes-nested"></a>

```md
> - Sharpen {color=green}
```

Tree: `quote {color=green} [list [item [paragraph]]]`

### 8.3 The registry

These keys are the whole vocabulary. A writer writes them in this order, then other keys as they were written, then ids it keeps (COMPATIBILITY), then classes. A key is added here once the app uses it, which doesn't change the version.

- `color`, `background`: `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink` or `red`, none by default. On a span, paragraph, heading, list item, to-do, quote, callout or toggle. A callout's `background` also takes `default`, and is `gray` by default (5.1).
- `heading`: 1 to 6. On a toggle, which makes it a toggle heading (10.2).
- `ratio`: a number above 0, without a trailing `.0`, such as `2` or `1.5`, 1 by default. On a column.
- `show`: `card` or `embed` on a link (4.1), and `code`, `preview` or `split`, `split` by default, on a Mermaid diagram (5.3).
- `image`: a picture's path. On a bookmark or embed.
- `icon`: an emoji, the kind's by default, or `none` for no emoji, on a callout. A picture's path on a bookmark.
- `caption`: the text under it. On a bookmark or embed.
- `align`: `left` or `right`, centered by default. On an image, video or embed.
- `width`: pixels, the page's width by default. On an image, video or embed.
- `height`: pixels, the block's own by default. On a PDF or embed.

- A writer leaves out a key at its default, such as `ratio=1`.
- A value a key doesn't take, such as `align=center`, reads as the default and is kept.
- A key on a block that doesn't take it, an unknown key and a class are kept as written and mean nothing. The other entries apply.
- The registry's keys have no `.`. A key with one is another owner's, whose name comes before the last one: `acme.shuffle`.

<a id="ex-attributes"></a>

```md
## Plans {background=gray}

A calm paragraph. {color=blue}

{color=red}

- Done soon {color=green}
- Plain
- {color=red}
```

**Elsewhere.** GitHub and Obsidian show attributes as text. On GitHub they also change a heading's anchor, `#plans-backgroundgray`.

### 8.4 Block anchors

```ebnf
anchor    = " ^" , anchor-id ;
anchor-id = ( letter | digit ) , { letter | digit | "-" } ;
```

An anchor names one block, so a link or an embed can point at it by `#^id` (sections 6.1, 6.3). Someone writing a page picks any id; section 14.3 says how a program makes one.

- **Where.** It ends the line the block's attributes go on (section 8.2), after them: `text {color=red} ^fuses`. That is a paragraph's last line, as Obsidian and Foam write it, a heading's line, a list item's or quote's first paragraph's last line, a callout's first line, a media or file block's line, the line of a link shown as a card or a frame (4.1), a container's opening line, and the opening fence of a code block or fenced block. On a list item it names the item with its nested blocks, and on a quote, callout or container everything inside.
- **Blocks that take none:** a table, since text after its header row breaks GFM's table, a divider, a block equation, an embed block (6.3) and a whole list. A writer that points at one of them wraps it in a synced block (section 10.6) and anchors that.
- **Unique in its page,** compared without case. When two blocks share one anyway, the first in page order holds it.
- A reader keeps an anchor and doesn't show it, as Obsidian does. Titles and info strings end before it.
- `^id` is the one form. Other tools' forms, such as an id in attributes or an anchor on a line of its own, are in COMPATIBILITY.
- A `^` is an anchor only there: after a space, at the very end of the line, followed by letters, digits and `-`. Anywhere else, as in `2^10` or `x ^y z`, it is text.

<a id="ex-anchor"></a>

```md
The fuse list is behind the seat. ^fuses
```

Each block that takes an anchor, where it goes:

<a id="ex-anchors"></a>

````md
## Fuses {background=gray} ^fuses

- Test each fuse ^test-each-fuse
  - Then the others

> [!warning] Spare fuses inside ^spare-fuses-inside

![Fuse box](wiring/fuses.png) ^image

```bash ^code
ls /dev/tty*
```

```kioku.view@1 ^view
database: parts
```
````

<a id="read-toggle-anchor"></a>

```md
:::toggle Plan {color=red} ^plan

Book the van.

:::
```

Tree: `toggle "Plan" {color=red} ^plan [paragraph]`

**Elsewhere.** Obsidian links to the anchor of a paragraph or item and hides it. GitHub shows it as text.

## 9. Kioku's blocks

### 9.1 Two envelopes

A Kioku block takes one of two envelopes, chosen by one question: does it hold Markdown a person writes?

- **Yes: a container,** opened and closed by lines of colons. Its body is Markdown.
- **No: a fenced block,** a code fence whose body is YAML, or empty. It holds data, settings, or nothing when what it shows is worked out.

### 9.2 Identities

A block's **identity** names it, on its opening line.

```ebnf
identity = owner , "." , name , [ "@" , version ] ;
owner    = name , { "." , name } ;
name     = letter , { letter | digit | "-" } ;
version  = ? a digit from 1 to 9 ? , { digit } ;
```

| Block | Envelope | Identity |
| --- | --- | --- |
| Toggle | container | `toggle` |
| Columns | container | `columns` |
| Column | container | `column` |
| Synced block | container | `synced` |
| View | fenced block | `kioku.view@1` |
| Table of contents | fenced block | `kioku.contents@1` |

- A fenced block's identity always names its owner, since a word alone is a code language. Kioku's own start with `kioku.`, and only they are blocks to every reader (section 9.6).
- A container's name alone is Kioku's. Another owner's has the identity: `:::acme.quiz Capitals`.
- The last dot parts the owner from the name, so an owner may be a domain: `com.acme.habits`.
- `@N` is the version of the block's own format, whoever owns it. A writer writes it with every identity, `kioku.view@1`, and a reader reads an identity without one as version 1. A bare name carries none: Kioku's containers are Markdown around Markdown, which the workspace's version covers with the rest of the page.

### 9.3 Containers

```ebnf
container-open     = colons , container-identity , [ " " , title ] , [ " " , attributes ] , [ anchor ] ;
container-close    = colons ;
colons             = ":::" , { ":" } ;
container-identity = name | identity ;
title              = ? inline Markdown up to the attributes or anchor ? ;
```

- Names are case-sensitive, so `:::Toggle` is an unknown block. Kioku avoids names other tools give a meaning, such as `tip`, `note` and `details`, unless it means the same.
- An opening line is three or more colons with the identity right after them. A closing line is colons alone.
- A reader opens a container on any line of three or more colons with a letter after them, after any spaces, whatever follows. Its identity is its first word, up to a space or `{`, and a word that is neither a name nor an identity, such as `toggle_x`, names an unknown block (section 9.7).
- An opening line, and a closing line that closes something, interrupt a paragraph and are never a lazy continuation line. A line of colons that closes nothing is text, and continues a paragraph before it.
- Inside a list item or a quote, every line of the container carries the item's indent or the quote's `> `, as any block there does.
- A closing line closes a container wherever it stands inside it, also inside a code block, HTML block, block equation or comment, which then ends there unclosed. So a writer gives a container more colons than any line of colons alone inside it (section 9.4).
- **Title and attributes.** When the line ends in a space and `{…}` that reads as attributes, those are the attributes. The title is the text between the identity's space and the attributes, the anchor or the line's end. So:
  - A title is never quoted. A `"` in it is a quote mark.
  - A title that would end in a space and braces that read as attributes writes its `{` as `\{`.
  - A title may hold colons, bold, links and page links.
- A writer MUST close every container it writes, and closes an unclosed one before it adds a block after it.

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

A code sample holding colon lines takes a toggle with more colons than they have:

<a id="ex-container-code-colons"></a>

````md
::::toggle How to write a tip

```md
::: tip
Careful
:::
```

::::
````

With as many colons, the sample's closing line closes the toggle, and the code ends there unclosed. The fence after it opens code that runs to the end of the page:

<a id="read-container-code-colons"></a>

````md
:::toggle How to write a tip

```md
::: tip
Careful
:::
```

:::
````

Tree: `toggle "How to write a tip" [code], code`

An opening line inside code stays code, since only a closing line closes a container:

<a id="read-container-code-long-colons"></a>

````md
:::toggle Sample

```md
:::::columns
```

:::
````

Tree: `toggle "Sample" [code]`

### 9.4 Nesting

- **Reading.** A closing line closes the outermost open container with as many colons or fewer, with everything open inside it. When none has as few, it is text.
- **In lists and quotes.** A closing line in a list item, indented as the item's content up to three spaces past the container's own lines, closes a container around the list too. A line in a quote starts with `>`, so it closes no container around the quote.
- **Writing.** Count from the inside out. A container gets three colons, or one more than the most of any container inside it and of any line inside it of colons alone, such as one in a code block or comment. Those inside a list item within it count, and those inside a quote or callout within it don't.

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

Equal counts close together. The first closing line closes both toggles, so the text after it follows them, and the last line closes nothing:

<a id="read-nesting-same-count"></a>

```md
:::toggle A
:::toggle B
Deep
:::
More of A
:::
```

Tree: `toggle "A" [toggle "B" [paragraph]], paragraph`

A closing line in a list item closes a toggle around the list it fits. With equal counts, the item's `:::` closes both toggles, and the last line closes nothing:

<a id="read-nesting-list"></a>

```md
:::toggle A
- An item
  :::toggle B
  Text
  :::
:::
```

Tree: `toggle "A" [list [item [paragraph, toggle "B" [paragraph]]]], paragraph`

So the outer toggle needs more colons than the one in the item:

<a id="ex-nesting-list"></a>

```md
::::toggle A

- An item

  :::toggle B

  Text

  :::

::::
```

<a id="read-stray-closer"></a>

```md
A paragraph.
:::
```

Tree: `paragraph`

### 9.5 Blank lines in containers

- A writer puts a blank line between a container's line and Markdown content next to it: after an opening line, and before a closing line.
- An opening line followed by the opening line of its first block, and a closing line followed by the closing line around it, have no blank line between them. An opening line followed by its own closing line, an empty container, has none either.
- **Why.** Without them, GitHub runs the lines into one paragraph, and Prettier moves a closing line after a list item or callout into it.

### 9.6 Fenced blocks

```ebnf
fence-open = fence , "kioku." , name , [ "@" , version ] , [ " " , attributes ] , [ anchor ] ;
```

- A fenced block's fence is backticks, made longer than any run of backticks starting a line inside, as for code. A `~~~` fence is always code, so code whose language starts with `kioku.` goes in one.
- **Another owner's** is code whose language is its identity, ` ```acme.habits `, and an edit keeps it as it does any code. A reader that has the block MAY draw it in the code's place.
- The body is a YAML mapping, written by the workspace format's [YAML values](../kioku-format/SPEC.md#6-yaml-values), or empty.
- A block with an empty body is written with its closing fence on the next line, with no blank line inside.
- A writer writing a body whole writes its keys in the order the block lists them (section 10), then other keys. Editing a body changes only the lines of what changed, as for frontmatter.
- A body that doesn't read as a YAML mapping is kept and shown as its source.

### 9.7 Blocks a reader doesn't know

- A reader keeps a block it doesn't know byte for byte. It shows an unknown container as a frame labeled with its identity and title, its body rendered as Markdown, and an unknown fenced block, `kioku.` and a name it doesn't know, as its source, saying that a newer Kioku is needed.
- A block in a version newer than the reader knows is one it doesn't know. Nothing else is held back by it: the rest of the page and of the workspace stays editable. An edit elsewhere that rewrites what blocks name, such as a rename's paths, rewrites them in blocks of a version the writer knows only, and leaves the others as they are.
- An unknown container's title and body can be edited as any Markdown. A writer then keeps its identity, attributes and anchor as written, and every line the edit didn't touch.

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

A toggle with `heading` is a toggle heading: its title shows as a heading of that level, which counts in the page's outline, and it folds what is inside.

<a id="ex-toggle-heading"></a>

```md
:::toggle Week 49 {heading=2}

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

Rows of a database shown in a page. It takes no attributes. Its body:

- `database`, required: the database's folder path from the workspace's root, as the workspace format [names a database](../kioku-format/SPEC.md#7-databases-and-templates). When it is ambiguous, the block says so and shows no rows.
- `view`: the name of one of the database's saved views. Without it, the block shows all rows, laid out as the database's first view that filters none out.
- What the view shows, for this block only. The ones used most are `filter`, a list of conditions, each a `property` and one operator, such as `is`, `is_not`, `contains`, `above`, `before`, `is_empty: true` or `within: this_week`; `sort`, a list of `property` and `direction`, `ascending` or `descending`; `columns`, the properties shown; `type`, `table`, `list`, `board` or `gallery`; and `group_by`, a property. All of them are the keys of a saved view, except `name`, as in the workspace format's [views](../kioku-format/SPEC.md#75-views): `filter` adds to the saved view's filter, and the others replace the saved view's, `widths` column by column. A key turns off what the saved view sets with the value a view has without it: `sort: []`, `group_by: none`, which turns sub-groups off too, `sub_group_by: none`, `order: []`, `wrap: false`, `show_vertical_lines: true`, `show_page_icon: true`, `open: side_peek`, `frozen_columns: 1`, `calculate: {}` and `card_size: medium`. `columns: []` hides every property. A writer writes no key with the value the saved view has.
- `limit`: how many rows show before "Load more". 10 without it.
- `show_title`: `false` hides the database's name over the block, its tabs and toolbar staying. The block's own, also with `tabs`. A writer writes it only as `false`.
- `tabs`: several views shown as tabs. Each tab is a mapping of `name`, its label, and the keys above but `show_title`. A tab without `database` shows the block's. With `tabs`, the block's top-level keys other than `database`, `show_title` and `tabs` apply to no tab, and a writer writes none.
- **Order:** `database`, `view`, `type`, `filter`, `sort`, `group_by`, `sub_group_by`, `columns`, `order`, `wrap`, `show_vertical_lines`, `show_page_icon`, `open`, `widths`, `frozen_columns`, `calculate`, `preview`, `card_size`, `limit`, `show_title`, `tabs`. In a tab, `name` comes first.
- In a filter, the value `$this` is the page holding the block, also when an embed shows it in another page (section 6.3). A relation to this page is `contains: $this`. The word `this` is only a word.

<a id="ex-view"></a>

````md
```kioku.view@1
database: work/projects
view: Active
filter:
  - property: Owner
    contains: $this
sort:
  - property: Due
    direction: ascending
limit: 25
```
````

<a id="ex-view-tabs"></a>

````md
```kioku.view@1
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

### 10.5 Table of contents

The page's headings and toggle headings, at any depth, in page order and kept up to date. Its body is empty, and it takes no attributes.

<a id="ex-contents"></a>

````md
```kioku.contents@1
```
````

### 10.6 Synced block

Blocks shown in other pages: a `synced` container holding Markdown, with an anchor and no title or attributes. It is the original, and each embed of its anchor (section 6.3) is a copy, which shows the blocks inside it.

- A synced block without an anchor is a frame around its blocks that nothing shows elsewhere.

<a id="ex-synced"></a>

```md
:::synced ^read-my-commitment

> [!tip] Read my commitment

:::
```

Another page shows it:

<a id="ex-synced-copy"></a>

```md
## Morning

![[life/commitment#^read-my-commitment]]
```

**Elsewhere.** GitHub and Obsidian show the container's lines as text and its blocks as Markdown (section 9.7).

## 11. Escaping

A writer escapes a character with `\` only where the text would otherwise read as syntax. Prose such as `snake_case`, `5 * 3`, `$5 and $10`, `[note] here`, `a ~ b` and `#tags` is written as typed. Beyond CommonMark's own cases, a writer escapes:

| Text | Written |
| --- | --- |
| a line of text starting with three colons | `\:::` |
| a `$` that would open math | `\$` |
| an `@` that would start a date mention | `\@` |
| `==` that would highlight | `\==` |
| `[` that would open a page link or a span | `\[` |
| a space and braces ending a lead text, or braces that are all of it, that would read as attributes | ` \{…}`, `\{…}` |
| `<u>` or `</u>` typed as text | `\<u>`, `\</u>` |
| `<br>` typed as text in a table cell | `\<br>` |
| a `^` that would read as a block anchor | `\^` |
| text that would read as a reserved form of COMPATIBILITY, such as `%%` or `[^` | `\%%`, `\[^` |

These can't be written, so a writer refuses them or says them another way:

- a page link with a target section 6.1 forbids
- a date mention right beside a letter or digit: a writer writes a space between them
- a space at the edge of `*`, `**`, `~~` or `==`, or a line break at any mark's: a writer writes it beside the mark
- inline math with whitespace at either end or holding a `$`, and a block equation holding a `$$` line: a writer writes it as code
- math over a paragraph's lines with a line that would start a block, such as `$$` alone (section 5.2)
- an attribute value holding a line ending
- a container's title over more than one line
- attributes of their own on a quote's first paragraph, on a list's first item when the list opens a quote, or on the first item of a list that opens an item, as in `- - a`

## 12. Precedence

Where one input could read as two constructs:

1. **Code, math and the leaves COMPATIBILITY lists** come first: nothing in them is Kioku's syntax, but a line closing a container around them closes it (9.3).
2. **Frontmatter against a divider:** a first line `---` with another `---` line later starts frontmatter, so a divider that is the first block of a page without frontmatter is `***`.
3. **Attributes against Markdown:** braces ending a lead text are read first, so nothing in them is Markdown (8.1), unless a mark that starts before them ends inside them (8.2).
4. **Span, link and page link:** `[[` opens a page link, but a `[` right before it opens a span (6.1, 7.2).
5. The others are stated where their constructs are: media and inline in 4, callout and quote in 5.1, `$` and currency in 5.2, an embed and a media block in 6.3, attributes and braces in 8, `^` and anchors in 8.4, container lines and text in 9.3 and 9.4, title and attributes in 9.3, and block fences and code in 9.6.

In a page without frontmatter:

<a id="ex-divider-first"></a>

```md
***

The page starts with a divider.
```

## 13. Reserved names

The workspace format reserves the names of files, folders and frontmatter keys. In a body:

- **Container names:** every name without a `.`, in use `toggle`, `columns`, `column` and `synced`.
- **Owners:** `kioku`, in use `kioku.view` and `kioku.contents`.
- **Attribute keys:** every key without a `.`, owned by the registry of section 8.3.
- **Callout kinds:** `note`, `tip`, `important`, `warning` and `caution`.
- **Filter values:** `$this`.
- **Anchors:** `^id` at the end of a block's line, and `#^` in a link or embed (section 8.4).
- **Forms kept, not yet read:** the reserved forms of COMPATIBILITY.
- **Blocks of others:** names with an identity of their own (9.2), which nothing above will ever take: a fence, a container, a key starting with their owner and a `.`, or a span whose first class is their identity, `[3 days]{.acme.due}`.

## 14. Editing a page

For programs that change pages. Reading or writing a page takes none of it.

### 14.1 What an edit keeps

- **A changed block** is one whose own text changed: a leaf's text, or a holder's own lines, such as an item's marker, a callout's first line or a container's opening and closing lines. A holder whose blocks changed hasn't changed itself.
- A writer that changes a page:
  1. keeps the bytes of every unchanged block and of the separators next to it. A new block takes the separator its siblings use, and deleting a block keeps the separator before it, or after it when it is first. Deleting an empty line deletes exactly its line. Only a block that would read otherwise after the edit is written out: a first `---`, as `***`, once another `---` below would make frontmatter of what is between them, a block without its closing line once one comes after it, and indented code below a new list item.
  2. moves a block with its bytes, changing only its line prefixes, such as `> ` or an item's indent. An item that moves into another list takes that list's marker.
  3. writes a changed or new block in the forms its siblings and parent use, such as their bullet character, number delimiter and indent, and in canonical form where they don't decide. So an edited item of a `*` list stays `*`, and an edited callout of an unknown kind keeps its kind. In a changed leaf, the source of each inline construct the edit didn't touch is kept, and only new or edited ones take canonical form. An edited paragraph keeps its line breaks, and new text is one line per paragraph. A changed or new table row has no padding.
  4. keeps numbered items' numbers as written, except as follows. The first item's number is the list's start, and a reader counts from it. A new or moved item takes one more than the item before it, or the start when it goes first. Deleting or moving the first item gives the new first item the start. In a list whose items all have one number, a new item takes it too.
  5. rewrites a holder's own lines only when they changed, when rule 4 renumbers an item, or when something it puts inside a container needs more colons (14.2). It never corrects colon counts it finds.

### 14.2 Colons

- **Columns.** A writer writing a columns container whole gives all its columns the count of the one that needs the most. A column added later gets the most colons of the columns beside it, or more when it needs more. So an edited row of columns may hold columns of different counts, which is as valid as the even form.
- **Adding a level.** When a container, or a line of colons alone, goes inside one that has as many colons, the writer raises that one's opening and closing lines by one colon, and every container around it that then needs more. Every other container keeps its bytes, sibling columns too. This is the only time a writer changes a count.

Adding a toggle inside `ex-toggle` (section 10.1) makes it:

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

### 14.3 Naming a block

- **When.** A writer adds an anchor only when it makes a link, an embed or a synced block that refers to the block, and never to a block nothing refers to.
- **The id** is made from the block's words, its text or title, a view's the name of its first tab or else the saved view it names (section 10.4), or for a block without them the words of the first block inside it that has some, so a synced block or columns starting with a view take the view's name: decomposed (NFD) and lowercased, keeping ASCII letters and digits, with `-` for each run of anything else and none at the ends, cut after its third word and at 40 characters. When that leaves nothing, the id is the block's kind: `paragraph`, `heading`, `item`, `quote`, `callout`, `code`, `image`, `video`, `audio`, `pdf` or `file`, `bookmark` or `embed`, the name of a container or fenced block, such as `view`, or `block` for any other.
- **A name taken.** An id the page already has gets `-2`, or `-3` and so on.
- **Never changed.** A writer keeps an anchor with its block when the block is edited or moved within the page, moves it with the block to another page (workspace format, section 8), and gives a copy of a block, such as a duplicate or pasted text, none.

### 14.4 Synced blocks

- A writer wraps the blocks it turns into a synced block in one, even a single block, so a block added inside it is part of it. It writes one only with an anchor.
- A writer that stops syncing a copy writes the original's blocks in place of the embed, and one that stops syncing the original writes its blocks in place of the container, with every copy as its own blocks. A writer that deletes an original that copies show either keeps their embeds, which then say the block is missing, or writes its blocks in place of each.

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

:::::toggle Notes
::::toggle How to add a toggle

```md
:::toggle Title

Text.

:::
```

::::
:::::

```kioku.view@1
database: lisbon-trip/packing
view: Not packed
```
````
