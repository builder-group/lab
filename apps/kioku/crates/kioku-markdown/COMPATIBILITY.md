# Kioku page body: compatibility

This is what a reader also accepts in a page's body beyond the canonical forms of the [body spec](SPEC.md), and what each becomes there, by where it comes from: plain Markdown, GitHub, Obsidian, Notion's export and pages written by hand. It also lists the reserved forms, which other tools give a meaning and a later version may read. Files, names, titles and links from other tools are in the workspace format's [compatibility](../kioku-format/COMPATIBILITY.md). Terms, examples and grammars are as the body spec's section 1 defines them.

## 1. Reading

- **Read forms** are read as the core construct each section names. A block holding one keeps its bytes while it is unchanged, and a changed block is written by the body spec's section 14.1, which keeps the forms its siblings and parent use. A writer never writes a read form where nothing around it does.
- **Reserved forms** are kept, not yet read. A reader knows where each ends, keeps it byte for byte and shows it as its source. A writer writes none, keeps them in their form, and escapes text that would read as one (body spec, section 11). A later version may read them without giving an old form a new meaning.
- **Leaves a writer only keeps:** an HTML block, a link reference definition, a footnote definition, a block comment and an anchor line. Like code, nothing in them is Kioku's syntax, but a line closing a container around them closes it, as for code (body spec, section 9.3).
- **Depth.** A reader opens no container, list or item more than 100 blocks deep, counting every block around it; deeper, its line is text. A quote, callout or inline node more than 100 levels deep is kept as its source.

## 2. Plain Markdown

- A byte order mark, `\r\n` line endings and a lone `\r`, which ends a line as in CommonMark. A writer keeps them (body spec, section 2.1).
- CommonMark's other forms: `*` and `+` bullets, `)` after numbers, `[X]`, setext headings, closing `#`s on a heading, `~~~` fences and indented code. Each reads as the item, heading or code block it is.
- **CommonMark and GFM.** Without Kioku's own syntax a page reads as CommonMark 0.31.2 and GFM 0.29 read it, block for block, with these differences on purpose: a page whose first line is `---` and that has a later `---` line starts with frontmatter (body spec, section 2.2), not a rule or a setext heading, and a link reference definition is a block of its own.
- Blank lines in a row between two blocks are empty lines, beyond the first (body spec, section 2.2), whatever the page's author meant by them.
- A link reference definition is a leaf a writer never changes.
- **HTML.** An HTML block is kept byte for byte and shown as its source, and nothing in it is read. In text, only the tags are HTML: they are kept and shown as their source, and the text between them is Markdown, as in CommonMark. A writer writes no HTML but `<u>…</u>`, and `<br>` in a table cell (body spec, sections 7.3 and 7.4).
- **Line breaks in table cells.** `<br/>` and `<br />`, and each of the three forms in any case, such as `<BR>`, read in a table cell as the line break `<br>` is. A writer keeps each as written while the edit doesn't touch it (body spec, section 14.1).

<a id="read-html"></a>

```md
<span style="color: red">Due @2026-12-02</span>
```

Tree: `paragraph [html, text, mention, html]`

A cell's other forms of `<br>`:

<a id="read-cell-break-forms"></a>

```md
| Plan |
| --- |
| Pack<BR/>Leave<br />Drive |
```

Tree: `table`. A writer writes it as:

<a id="ex-cell-break-forms"></a>

```md
| Plan |
| --- |
| Pack<br>Leave<br>Drive |
```

A commented-out toggle stays a comment inside a toggle with more colons than its lines:

<a id="read-container-comment"></a>

```md
::::toggle Plan

<!--
:::toggle Old idea
Dropped.
:::
-->

Current plan.

::::
```

Tree: `toggle "Plan" [html, paragraph]`

**Elsewhere.** GitHub renders a safe subset of HTML and Obsidian renders HTML, so a page holding HTML looks different there.

## 3. GitHub

- **Alerts** such as `> [!NOTE]`: a reader reads a callout's kind without case and keeps it as written. An alert written with a blank line after `[!NOTE]`, which GitHub shows as the alert without it, reads as a callout whose own line is empty (body spec, section 5.1).
- **Footnotes,** reserved: a reference, `[^1]`, and a definition, a line starting `[^1]: ` with the lines after it indented four spaces, as GFM reads them.
- **`<details>` and `<summary>`,** reserved: the tags are HTML, and the Markdown between them is read (section 2).

## 4. Obsidian

- **Embedded files.** `![[photo.png|300]]`, whose target has an extension other than `.md`, reads as the media block of that file (body spec, section 4), with `|300` as `width=300`.
- **Callouts.** A kind a reader doesn't know shows as `note`, kept as written. Metadata, `[!note|red]`, and a fold, `[!note]-`, are kept and mean nothing.
- **Embedded headings and embeds in a line of text,** reserved: `![[Page#Heading]]` on a line of its own, and `see ![[Page]] here`. An embed of a page or a block on a line of its own is canonical (body spec, section 6.3).
- **Comments,** reserved, as Obsidian reads them: in a line, from `%%` to the next `%%` on it, and an unpaired `%%` is text. As a block, from a line starting with `%%` and holding no other `%`, to the next `%%` on a later line, wherever on it that stands; the rest of that line is read as usual. A block comment that is never closed runs to the end of its container or the page.
- **Anchor lines,** reserved: a line holding only `^` and an anchor id after a blank line, which names the list, quote or table before it. A writer wraps such a block in a synced block to anchor it (body spec, sections 8.4 and 10.6).
- **Tags,** reserved: `#` directly followed by a word of letters, digits, `_`, `-` and `/`, at least one of them not a digit, as Obsidian reads a tag. A `#` after a letter or digit, as in `C#`, isn't one, and neither is `#` before a space, which starts a heading at a line's start. A writer keeps a tag exactly as typed and never escapes it, so a later version can read it as a tag.

An Obsidian comment holding a colon line stays a comment inside a toggle with more colons:

<a id="read-container-percent-comment"></a>

```md
::::toggle Plan

%%
:::
%%

Current plan.

::::
```

Tree: `toggle "Plan" [comment, paragraph]`

A block comment ends at the next `%%`, even inside a line:

<a id="read-comment-next-marker"></a>

```md
%%
draft %% note %% more
%%
```

Tree: `comment, paragraph [text], comment`. The second comment is never closed, so it runs to the end of the page.

<a id="read-tags"></a>

```md
#lisbon Packed for #trip-2026, not C# or #1.
```

Tree: `paragraph [text]`. A writer writes it as:

<a id="ex-tags"></a>

```md
#lisbon Packed for #trip-2026, not C# or #1.
```

## 5. Notion's export

Notion's export is plain Markdown with HTML, read by section 2: an `<aside>` callout and a `<details>` toggle stay HTML, and a date such as `@December 2, 2026` is text. A list whose blocks Notion indented four spaces under `- ` reads as CommonMark reads it, and its items keep their bytes. The Notion importer writes all of these in the spec's forms.

## 6. Written by hand

Kioku's own forms as people, agents and other Markdown tools write them loosely.

- **Container lines.** Spaces between the colons and the identity, `::: toggle`, attributes right after the identity, up to three spaces before either line, and spaces after it.
- **Blank lines in containers.** A reader accepts containers with or without the blank lines of the body spec's section 9.5, and blank lines between any two container lines.
- **Unclosed blocks.** A container that is never closed runs to the end of its parent. A code block, HTML block, block comment or block equation inside a container ends at the first line that closes a container around it, as the body spec's section 9.3 says.
- **Attributes.** Single-quoted values and any spacing inside the braces.
- **Ids,** reserved: Pandoc's `{#id}` in attributes is kept, not shown, and means nothing yet. It isn't an anchor.
- **Time zones,** reserved: `Z`, or `+` or `-` and `HH:MM`, right after a mention's time, as in `@2026-12-02T09:30-05:00`. The mention ends at its time, which reads as local, and the zone is text after it; a zone after a range's first end makes the range text. A writer puts a space between a mention and text after it starting with `+`, `-` or a letter. A later version may read the zone as the time's.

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

An unclosed code block ends at the toggle's closing line:

<a id="read-container-ends-code"></a>

````md
:::toggle Setup

```js
let x = 1

:::

After.
````

Tree: `toggle "Setup" [code], paragraph`

<a id="read-attributes-spacing"></a>

```md
A calm paragraph. { icon='🌱'  color=red }
```

Tree: `paragraph {icon=🌱 color=red}`. A writer writes it as:

<a id="ex-attributes-spacing"></a>

```md
A calm paragraph. {color=red icon=🌱}
```

<a id="read-heading-id"></a>

```md
## Intro {color=red #intro}
```

Tree: `heading "Intro" {color=red #intro}`, red.
