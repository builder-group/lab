# Kioku's Own Editor Kernel on ProseMirror

Date: 2026-11-28
Last reviewed: 2026-11-29
Status: accepted

## Context

Pages are edited like Notion's: any block that Markdown can nest under holds blocks, blocks drag in and out of toggles and lists, a selection of blocks moves as one, and the keys behave as in Notion. Saves must change only what the person changed, at any depth (see [one Markdown engine](one-markdown-engine.md)), and pages of 5,000 blocks must open and type smoothly.

The editor needs to:

- give every block the same shape for moving, nesting, selecting and dragging
- keep each node's byte span, so untouched blocks are copied when the page is saved
- define blocks as data, so new and later custom blocks don't touch the engine
- keep the browser's text editing: IME, spellcheck, undo

## Options Considered

### Milkdown on ProseMirror

A Markdown editor with presets and a ready UI (Crepe). Not chosen because its parser and serializer carry no source positions, so it can only keep top-level blocks as written. On real imported pages, which are mostly long lists, a one-character edit rewrote a median of 137 other lines. Its preset keymaps also fight Notion's keys, and a 5,000-block page took 1.6 s to open.

### Tiptap or BlockNote

Tiptap replaces Milkdown's presets with its own and has the same missing spans. BlockNote has the right block model but lossy Markdown and its own UI. Neither was chosen; Kioku takes BlockNote's model, not the library.

### Lexical

Fast, with nested element nodes. Not chosen because its Markdown is transformers without positions, so a layer of Kioku's own is needed anyway, it has no block selection, and every block, the chrome and review would be written again on an engine new to the project.

### An editor written from scratch

Full control. Not chosen because it means months of work before parity: block-editor frameworks of this kind run to tens of thousands of lines before their blocks.

### Kioku's own layer on ProseMirror

One `block` node for every kind, with its first line, code, atom or table, then an optional group of nested blocks. ProseMirror keeps IME, spellcheck, undo, decorations and transactions; Kioku owns the schema, the keys, the chrome and the save path.

This is the current fit.

## Decision

The editor kernel is `src/modules/editor`, Kioku's own layer straight on ProseMirror:

- Every block is one `block` node whose kind is an attribute, so list items, toggles, callouts and quotes share one code path. Lists exist only in the file: consecutive items are sibling blocks.
- Blocks are declared as data with `defineBlock`, and the kernel derives the schema, input rules, keys, placeholders, menus and nesting rules from the specs, see [blocks](../blocks.md).
- Reading and writing go through `kioku-markdown`. Every node keeps its span and the revision of the text it refers to, and an untouched node is sent back as its span.
- Outside changes, such as an agent's write, are applied block by block outside the undo history, so ⌘Z undoes only the person's own steps.
- The behaviour Kioku keeps is the checklist in [behaviour](../behaviour.md), each line held by an e2e test.

## Consequences

- In measurements over real pages, a one-character edit at the deepest line changed only that line on 311 of 313 pages, against 11 of 313 with Milkdown. The [dry run](../testing.md#the-dry-run) keeps checking this over a folder of real pages.
- Kioku maintains its keys, chrome, tables and block operations itself; the behaviour checklist and its tests are the spec.
- ProseMirror is the pages' editor, in its separate packages. A page's file as text is CodeMirror's, see [CodeMirror for Markdown mode](codemirror-for-markdown-mode.md).
- A block's parts change only their own block. A custom block can't own its children, such as a Kanban board would; that is revisited with the first custom block.
- Long pages are a budget the kernel keeps, see [performance](../testing.md#performance).
