# A Fixed Grammar, Extended by Name

Date: 2026-11-28
Last reviewed: 2026-12-04
Status: accepted

## Context

Notion has blocks plain Markdown doesn't: toggles and toggle headings, callouts, colored text and blocks, columns, embedded database views and date mentions. Kioku needs a form for each in the file, and more blocks will come, including custom ones later.

The form needs to:

- read well as text, and render as much as possible in GitHub and Obsidian
- let a new block be added without changing the parser
- keep a block Kioku doesn't know, so a page never loses one
- never put HTML or code that runs into a file, beyond two tags Markdown has no other form for

## Options Considered

### HTML for what Markdown lacks

`<details><summary>` for toggles, `<span style>` for colors. GitHub renders toggles this way. Not chosen because HTML is hard to read and edit as text, diffs badly, opens the door to markup that renders differently everywhere, and would be unsafe as the form of custom blocks.

### MDX or JSX components

`<Toggle title="…">` with Markdown inside. Not chosen because reading a page then needs a JavaScript toolchain, and other Markdown tools show broken markup.

### New syntax for each block

Each block brings its own markers. Not chosen because every block changes the parser, and blocks from different sources can collide.

### A fixed grammar with envelopes

The grammar is CommonMark and GFM plus a small set of forms that other tools already know, and two envelopes that any number of blocks share by name: directives for blocks holding Markdown, and fences for blocks configured by settings.

This is the current fit.

## Decision

The grammar is fixed, see the crate's [grammar](../../crates/kioku-markdown/README.md#grammar):

- CommonMark and GFM, `$` and `$$` math, YAML frontmatter
- callouts as GitHub's and Obsidian's alerts, `> [!note] Title`
- directives, `:::name Title {attrs}` … `:::`, for blocks holding Markdown: a toggle is `:::toggle Title`, a toggle heading `:::toggle Title {level=2}`, columns `::::columns` holding `:::column`
- fences, ` ```kioku-name ` with YAML inside, for blocks configured only by settings, such as ` ```kioku-view `
- inline: `[[Page#Heading|label]]`, date mentions `@2026-12-02`, `[text]{attrs}` and `==highlight==`
- Pandoc's attributes, `{key=value .class #id}`, at the end of a block's first line, for Notion's colors and a block's settings

Blocks extend the grammar by name, never by syntax. A block's spec declares which form it is, see [blocks](../blocks.md). Kioku writes HTML in two places only, each where Markdown has no form and other tools read the tag: [`<u>`](../../crates/kioku-markdown/SPEC.md#73-underline) for underlined text, which Notion has and Markdown lacks, and [`<br>`](../../crates/kioku-markdown/SPEC.md#74-line-breaks-in-table-cells) for a line break in a table cell, since a GFM cell is one line. Other HTML read from a file is kept as written and shows as its source. Keys and classes no block reads are kept. A block nobody declares stays a source block that keeps its bytes.

Inline blocks are reserved as [spans](../../crates/kioku-markdown/SPEC.md#72-spans) whose first class is an identity, `.kioku-<name>` or `.<owner>-<name>@N`, such as `[3 days]{.acme-due@1 date=2026-12-09}`. Any other class stays a class, since a class never gets a new meaning. What custom blocks may claim is [custom blocks](custom-blocks.md).

## Consequences

- A new block needs a spec and a view, and no change in `kioku-markdown`.
- Files stay readable everywhere. GitHub renders callouts, tables, to-dos and math; directives and `kioku-` fences show as text or code, so a toggle is readable but doesn't fold there.
- Directives nest like code fences: each outer fence is longer than the ones inside it. Kioku writes them so; hand-written fences of the same length don't nest.
- Colors read the same in Pandoc and Quarto. Attributes after a link stay text.
- Toggles written as `<details>` by other tools show as HTML source until converted.
- Custom blocks later use the same envelopes, so a page with an uninstalled block still opens and saves byte for byte.
