# Every Block Follows One Contract

Date: 2026-12-04
Last reviewed: 2026-12-11
Status: accepted

## Context

People will ask for blocks Kioku doesn't have, a habit tracker, a chart, a quiz, and later prompt an agent to make them. Kioku offers the shell: the file format, the editor, the menus and the review, and a block brings what it shows. Running a block from outside the app comes later. What has to be settled first is what a block declares, so the built-in blocks already follow the contract a custom one will.

What a block may write in a file is the body spec's, with [its reasons](../../crates/kioku-markdown/DESIGN.md#blocks-from-others-carry-their-owner): a fence or a container named `owner.block`. A reader without the block reads the fence as code in a language of that name and the container as a frame, and keeps both byte for byte.

The contract needs to:

- never let an older reader rewrite a block a newer one wrote
- be data a reader without a window can use, such as `kioku mcp`, so agents and the window see one page
- make adding a block, built in or not, one thing to reason about

## Options Considered

### A contract for custom blocks only

Built-ins keep their privileges and code, and custom blocks get a manifest of their own later. Cheapest now, but the kernel then has two models of a block, and the first custom block finds what built-ins never had to declare. Not chosen.

### Custom containers that draw their blocks

A Kanban board owning the blocks inside it. The kernel draws and edits every nested block, so a block's code would have to wrap the editor's nodes. Not chosen until the kernel has a way for a block to own its children.

### One contract for every block

A custom block declares the same data a built-in does.

This is the current fit.

## Decision

**The contract every block follows,** built-in or custom:

- **Identity:** an owner, a name and the version of its own format, which its definition carries, ` ```kioku.view@1 ` as `:::acme.quiz@1`. A built-in's owner is Kioku. Its fenced blocks carry their version as anyone's do, so a change to one block never locks a workspace for an older Kioku and the rules custom blocks will live by are tested on ours. Its containers are bare names, versioned with the pages' Markdown.
- **Versions:** a block in a newer version than the reader's spec knows is never claimed by that spec. It shows as an unknown block does, a container as a frame of its Markdown, another owner's fence as code and Kioku's own as its source, and is written back byte for byte. Only the block's owner moves its versions on, with a migration.
- **Options:** the settings a person can change, each an attribute with a key, a label, a type, its choices and default. The block menu shows them, the same for every block.
- **Body:** what the block holds: nothing but its settings, a raw text, a line of text, or a line and blocks the kernel owns. A fenced block is an atom whose whole view is the block's, so it is the first form a custom block takes. Until a person installs the block, its fence is editable code, as everywhere else: a dotted word is a block only when it is Kioku's or names an installed block, so ` ```go.mod ` stays code. The kernel owns a container's title and blocks, which stay Markdown anyone can edit; the block adds only what is around them, such as a label, an icon and colors.
- **Inline:** a line holds the kernel's rich text, a fixed set of inline forms. A block picks from that set and never adds to it.
- **Description and examples:** what the block is for in a sentence, and Markdown examples that round-trip byte for byte, which tests, `kioku mcp`'s guide and a later Blocks page read.
- **Data, not code:** icons by name and labels as text, so the registry's data is plain JSON a reader without the window can learn blocks from.

**Decorations** show text differently without claiming it, such as `BEN-12` as a chip. They come with an extension beside its blocks, are never written to a file, and change nothing copy, search or agents see. **A viewer** shows a standard format as it is, such as ` ```csv ` drawn as a table, and owns nothing of it. **Themes** come later as values for the window's public tokens, never as CSS.

How a custom block's view runs, and who may install one, is decided with the first custom block. [Blocks](../blocks.md) describes how the built-ins follow this contract today, and [extending](../extending.md) what adding one takes.

## Consequences

- A page with a block a device doesn't have opens and saves byte for byte, and an older Kioku never rewrites a newer block.
- Built-ins and custom blocks are one model in the registry; built-ins keep only the native Markdown forms, which make pages portable and which no custom block can claim.
- A block has no way to own its children, so a board of cards is a fenced block whose cards are data, or waits for that.
- Decorations and themes share an extension's package with blocks, but neither ever changes a file.
