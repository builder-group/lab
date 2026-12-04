# Custom Blocks Take the Envelopes, and Every Block Follows One Contract

Date: 2026-12-04
Last reviewed: 2026-12-04
Status: accepted

## Context

People will ask for blocks Kioku doesn't have, a habit tracker, a chart, a quiz, and later prompt an agent to make them. Kioku offers the shell: the file format, the editor, the menus and the review, and a block brings what it shows. Running a block from outside the app comes later. What has to be settled first is what such a block may claim in a page's file and what it declares, so a page with a block a device doesn't have still opens and saves byte for byte, and so the built-in blocks already follow the contract a custom one will.

The grammar is fixed and extended by name, see [a fixed grammar](fixed-grammar.md). The body spec already gives a third party an identity, `<owner>-<name>@N`, in both envelopes, keeps a block a reader doesn't know, and reserves inline blocks as spans (see [blocks from third parties](../../crates/kioku-markdown/SPEC.md#14-blocks-from-third-parties)).

The contract needs to:

- keep every page readable as Markdown and portable without the block
- give one meaning to each form in a file, whatever is installed on the device reading it
- never let an older reader rewrite a block a newer one wrote
- be data a reader without a window can use, such as `kioku mcp`, so agents and the window see one page
- make adding a block, built in or not, one thing to reason about

## Options Considered

### A contract for custom blocks only

Built-ins keep their privileges and code, and custom blocks get a manifest of their own later. Cheapest now, but the kernel then has two models of a block, and the first custom block finds what built-ins never had to declare. Not chosen.

### Blocks that claim standard Markdown forms

A block owning a code language, as ` ```chart `, a callout kind, as `> [!acme-tip]`, or a text pattern, as `BEN-12`. It reads well in other tools, but a paragraph's meaning would depend on what is installed: one block owning `chart` locks out every other and a later built-in, a code language and a callout kind carry no version, and agents would see another page than the window. Not chosen, except for a viewer of a standard format, below.

### New syntax per block

Generic inline directives, `:acme-due[3 days]`, Markdoc's `{% tag %}`, or MDX. Each adds syntax a reader has to know, `[3 days]{…}` already reads as a span, and MDX makes content code. Not chosen, by [a fixed grammar](fixed-grammar.md).

### Custom containers that draw their blocks

A Kanban board owning the blocks inside it. The kernel draws and edits every nested block, so a block's code would have to wrap the editor's nodes. Not chosen until the kernel has a way for a block to own its children.

### The envelopes by name, one contract for every block

A custom block takes a fenced block or a container with its identity, and declares the same data a built-in does.

This is the current fit.

## Decision

**The forms, in the order they come.**

1. **A fenced block,** ` ```owner-name@N `. Its body is YAML whose schema the block declares. A block may declare a raw-text body instead, as a diagram's source is. It is an atom whose whole view is the block's, so it is the first form a custom block takes.
2. **A container,** `:::owner-name@N Title {attrs}` … `:::`. The kernel owns its title and blocks, which stay Markdown anyone can edit; the block adds chrome only, such as a label, an icon, colors and its own `owner-` attributes.
3. **An inline block,** a span whose first class is its identity, `[3 days]{.acme-due@1 date=2026-12-09}`, later. Until then a span stays a colored span.

**What no block may claim.** A code language, a callout kind or a pattern of text has one meaning for every reader. The one exception is a viewer of a standard format, such as ` ```csv ` drawn as a table, which shows the format as it is and owns nothing of it.

**Decorations** show text differently without claiming it, such as `BEN-12` as a chip. They come with an extension beside its blocks, claim no form, are never written to a file, and change nothing copy, search or agents see.

**Themes** come later as values for the window's public tokens, never as CSS.

**The contract every block follows,** built-in or custom:

- **Identity:** an owner, a name and a version. A built-in's owner is Kioku: its fenced block is ` ```kioku-name@N `, whose version `kioku-format` owns, and its container has a bare name, versioned with the workspace. A third party's is `owner-name@N` in either envelope.
- **Versions:** a block in a newer version than the reader's spec knows is never claimed by that spec. It shows read-only, a container as a frame of its Markdown, a fenced block as its source, and is written back byte for byte. Only the block's owner moves its versions on, with a migration.
- **Options:** the settings a person can change, each with a key, a label, a type, its choices and default, and where it is stored, an attribute or a key of the fence's body. The block menu shows them, the same for every block.
- **Body:** what the block holds: nothing but its settings, a raw text, a line of text, or a line and blocks the kernel owns.
- **Inline:** a line holds the kernel's rich text, a fixed set of inline forms. A block picks from that set and never adds to it.
- **Description and examples:** what the block is for in a sentence, and Markdown examples that round-trip byte for byte, which tests, `kioku mcp`'s guide and a later Blocks page read.
- **Data, not code:** icons by name and labels as text, so the registry's data is plain JSON a reader without the window can learn blocks from.

How a custom block's view runs, and who may install one, is decided with the first custom block. [Blocks](../blocks.md) describes how the built-ins follow this contract today, and [extending](../extending.md) what adding one takes.

## Consequences

- A page with a block a device doesn't have opens and saves byte for byte, and an older Kioku never rewrites a newer block.
- Built-ins and custom blocks are one model in the registry; built-ins keep only the native Markdown forms, which make pages portable and which no custom block can claim.
- A block has no way to own its children, so a board of cards is a fenced block whose cards are data, or waits for that.
- A third party's raw-text body is added to the body spec's [blocks from third parties](../../crates/kioku-markdown/SPEC.md#14-blocks-from-third-parties) with the first block that has one; readers keep any body as written meanwhile.
- Decorations and themes share an extension's package with blocks, but neither ever changes a file.
