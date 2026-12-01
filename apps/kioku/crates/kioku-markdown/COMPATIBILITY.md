# Kioku page body: compatibility

This is what a reader also accepts in a page's body beyond the canonical forms of the [body spec](SPEC.md), and what each becomes there, by where it comes from: plain Markdown, GitHub, Obsidian, Notion's export and pages written by hand. It also lists the reserved forms, which other tools give a meaning and a later version may read. Files, names, titles and links from other tools are in the workspace format's [compatibility](../kioku-format/COMPATIBILITY.md). Terms, examples and grammars are as the body spec's section 1 defines them.

## 1. Reading

- **Read forms** are read as the core construct each section names. A block holding one keeps its bytes while it is unchanged, and a changed block is written by the body spec's section 2.3, which keeps the forms its siblings and parent use. A writer never writes a read form where nothing around it does.
- **Reserved forms** are kept, not yet read. A reader knows where each ends, keeps it byte for byte and shows it as its source. A writer writes none, keeps them in their form, and escapes text that would read as one (body spec, section 11). A later version may read them without giving an old form a new meaning.
- **Leaves a writer only keeps:** an HTML block, a link reference definition, a footnote definition, a block comment and an anchor line. Like code, nothing in them is Kioku's syntax, and inside a container each ends at its own closing line.

## 2. Plain Markdown

- A byte order mark and `\r\n` line endings, which a writer keeps (body spec, section 2.1).
- CommonMark's other forms: `*` and `+` bullets, `)` after numbers, `[X]`, setext headings, closing `#`s on a heading, `~~~` fences and indented code. Each reads as the item, heading or code block it is.
- A link reference definition is a leaf a writer never changes.
- **HTML.** An HTML block is kept byte for byte and shown as its source, and nothing in it is read. In text, only the tags are HTML: they are kept and shown as their source, and the text between them is Markdown, as in CommonMark. A writer writes no HTML but `<u>…</u>`.

<a id="read-html"></a>

```md
<span style="color: red">Due @2026-12-02</span>
```

Tree: `paragraph [html, text, mention, html]`

A commented-out toggle stays a comment inside the toggle around it:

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

**Elsewhere.** GitHub renders a safe subset of HTML and Obsidian renders HTML, so a page holding HTML looks different there.

## 3. GitHub

- **Alerts** such as `> [!NOTE]`: a reader reads a callout's kind without case and keeps it as written.
- **Footnotes,** reserved: a reference, `[^1]`, and a definition, a line starting `[^1]: ` with the lines after it indented four spaces, as GFM reads them.
- **`<details>` and `<summary>`,** reserved: the tags are HTML, and the Markdown between them is read (section 2).

## 4. Obsidian

- **Embedded files.** `![[photo.png|300]]`, whose target has an extension other than `.md`, reads as the media block of that file (body spec, section 4), with `|300` as `width=300`.
- **Callouts.** A kind a reader doesn't know shows as `note`, kept as written. Metadata, `[!note|red]`, and a fold, `[!note]-`, are kept and mean nothing.
- **Embedded pages,** reserved: `![[Page]]`.
- **Comments,** reserved: in a line, from `%%` to the next `%%` on it; as a block, from a line starting with `%%` to the next line ending with `%%`. An unpaired `%%` is text.
- **Anchor lines,** reserved: a line holding only `^` and an anchor id after a blank line, which names the list, quote or table before it.
- **Tags,** reserved: `#` directly followed by a word of letters, digits, `_`, `-` and `/`, at least one of them not a digit, as Obsidian reads a tag. A `#` after a letter or digit, as in `C#`, isn't one, and neither is `#` before a space, which starts a heading at a line's start. A writer keeps a tag exactly as typed and never escapes it, so a later version can read it as a tag.

An Obsidian comment holding a colon line stays a comment:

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

Notion's export is plain Markdown with HTML, read by section 2: an `<aside>` callout and a `<details>` toggle stay HTML, and a date such as `@December 2, 2026` is text. A list whose blocks Notion indented four spaces under `- ` reads as CommonMark reads it, and its items keep their bytes. The Notion importer writes all of these in core forms, see [moving from Notion](../../docs/moving-from-notion.md).

## 6. Written by hand

Kioku's own forms as people, agents and other Markdown tools write them loosely.

- **Container lines.** One space between the colons and the identity, `::: toggle`, attributes right after the identity, up to three spaces before either line, and spaces after it.
- **Blank lines in containers.** A reader accepts containers with or without the blank lines of the body spec's section 9.5, and blank lines between any two container lines.
- **Colon counts.** Any counts that close as the body spec's section 9.4 reads them, such as equal counts for nested containers.
- **Unclosed blocks.** A container that is never closed runs to the end of its parent. A code block, HTML block, block comment or block equation inside a container that no closing line of its own follows before the end of the nearest list item, quote or callout around it, or of the page, ends at the first line that closes a container around it.
- **Fences without a version.** A Kioku fence without `@N`, ` ```kioku-view `, reads as the current version.
- **Attributes.** Single-quoted values and any spacing inside the braces.
- **Ids,** reserved: Pandoc's `{#id}` in attributes is kept, not shown, and means nothing yet. It isn't an anchor.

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
