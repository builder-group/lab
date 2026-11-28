# Blocks

How blocks are declared for the editor kernel, `src/modules/editor`, and how to add one. The kernel itself is described under "Editor" in `docs/architecture.md`; the Markdown each block is written as is in `docs/workspace-format.md`.

## A block is data

A block is a `TBlockDefinition` (`src/modules/editor/spec/types.ts`), made with `defineBlock`. It says how the block is written in Markdown, what it holds, its attributes, how it shows and how menus and keys make it. It never sees ProseMirror and brings no parser code: the kernel reads and writes the Markdown through `kioku-markdown`, and derives the reading, writing, input rules, keys, placeholders and nesting rules from the specs.

```ts
// `:::toggle Title {level=2}` … `:::`; `level` 1 to 3 makes a toggle heading
export const toggle = defineBlock({
	id: 'toggle',
	label: 'Toggle list',
	icon: ListCollapse,
	markdown: { directive: 'toggle' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { level: { type: 'number' } },
	colors: true,
	slash: [
		{ id: 'toggle', label: 'Toggle list', hint: '>', keywords: ['details', 'collapse'] },
		{ id: 'toggle-h1', label: 'Toggle heading 1', attrs: { level: 1 } }
	],
	shortcuts: [{ typed: ['> '], keys: 'Mod-Alt-7' }],
	placeholder: (attrs) => (attrs['level'] != null ? `Toggle heading ${String(attrs['level'])}` : 'Toggle'),
	emptyHint: 'Empty toggle. Click or drop blocks inside.',
	viewState: { open: { whenNew: true } },
	view: { lead: 'triangle', className: 'kioku-toggle' }
});
```

### The fields

- **`markdown`**, which node of the Markdown tree the block is:
  - `{ native: 'paragraph' | 'heading' | 'quote' | 'callout' | 'rule' }` or `{ native: 'item', list: 'bullet' | 'ordered' | 'todo' }` for CommonMark and GFM forms
  - `{ directive: name }` for `:::name Title {attrs}` … `:::`, a block holding Markdown
  - `{ fence: name }` for ```` ```kioku-name ```` with settings inside
  - `{ code: lang }` for a code fence in one language, `*` for every language no other block claims
- **`content`**, what the block holds: `'none'` (an atom, such as a divider), `{ line: 'richText' }` (text, headings), `{ line: 'richText', holds: 'blocks' }` (list items, toggles, callouts, quotes) or `{ code: true }`. Only forms Markdown can nest under may hold blocks, so Tab and drops into text and headings are refused, as the file couldn't hold them.
- **`attrs`**, the block's attributes with their types and defaults. A native form's own fields are attributes too: a heading's `level`, a to-do's `checked`, an item's `number`, a callout's `kind`, a code block's `info`. Every other attribute is read from and written to `{key=value}` at the end of the block's first line. Keys no spec reads, ids and classes are kept as written.
- **`colors`**: the block takes Notion's `color` and `background`, which Turn into keeps.
- **`slash`**: its rows in the `/` menu and Turn into, each with the attributes it presets, such as `h2` for a heading of level 2. The ids are the ones the `/` menu knows, see "The menus" below.
- **`shortcuts`**: text typed at a line's start, then a space, that turns the line into the block, and a key that turns the caret's or the selected blocks into it.
- **`placeholder`**: what an empty line of the block says. Text says it only where the caret is.
- **`emptyHint`**: muted text in an open block that holds no blocks yet; a click adds its first block and a drop lands in it.
- **`viewState`**: view state the kernel keeps outside the file. `open` makes the block open and close like a toggle, and `whenNew` opens a new one.
- **`view`**: how the block shows: `lead`, what stands left of its first line (`bullet`, `number`, `checkbox`, `triangle` or `icon`), and `className`, for its look in `src/modules/editor/kernel.css`.

## Adding a block

1. Pick its Markdown form. Prefer a CommonMark or GFM form. A block with Markdown inside is a directive, `:::name`; a block configured only by settings is a fence, ```` ```kioku-name ````. The grammar is fixed: a block extends it by name, never by syntax, so nothing in `kioku-markdown` changes.
2. Write the spec with `defineBlock`, next to the others in `src/modules/editor/blocks/`, and list it in `BASIC_BLOCKS`. The order is the menus' order. A block whose form another spec claims too, such as a code language, comes before the general one.
3. Give it a look in `kernel.css`, by its `data-kind` or its `view.className`. The block view sets `data-kind`, `data-level`, `data-color`, `data-background`, `data-checked`, `data-empty` (no nested blocks) and `data-open`.
4. Add its Markdown form to `docs/workspace-format.md`, and a unit test in `src/modules/editor/ops/blocks.test.ts` or `model/page-source.test.ts` that reads a page with it and saves an edit, so its bytes are shown to survive.

A block nobody has declared stays a source block: it keeps its bytes and moves like any block, so a page never loses one.

## The menus

Until the kernel replaces Milkdown, the `/` menu and the block menu are the popups of `src/modules/blocks/kit/chrome`, which list the blocks of `src/modules/blocks/registry.ts`. The kernel finds a picked row's block by its id among its specs' `slash` entries, so a new kernel block needs a row there too, or isn't offered yet. A row the kernel has no block for says so when picked.

## Not yet on the kernel

Blocks with views of their own come with the block port: code's header, math, Mermaid, images, tables, the database view, and the inline atoms (page links, date mentions, colours, inline math). Their spec will add a view the host renders through React portals, as `src/modules/blocks/kit/BlockPortals.tsx` does for Milkdown today.
