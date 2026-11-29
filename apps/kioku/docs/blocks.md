# Blocks

How blocks are declared for the editor kernel, `src/modules/editor`, and how to add one. The kernel itself is described under [editor](architecture.md#editor); the Markdown each block is written as is in [workspace format](workspace-format.md#blocks-beyond-commonmark).

The Milkdown editor, the default, declares its blocks apart, in `src/modules/blocks/`: one `TBlockSpec` per block and inline atom in `registry.ts`, each folder in `blocks/` and `inline/` holding its remark plugins, its Milkdown node and node view, its menu entries and its Turn into. `kit/` holds what they share: inline sets, Markdown and node view helpers, `BlockPortals` for React parts of node views, fenced settings and source blocks, Notion's colours as Pandoc attributes (`kit/attributes.ts`), and the block chrome the kernel reuses, see "The menus". Blocks reach the rest of the app only through `TBlockHost`, such as `DatabaseView`, which the page fills with database's `EmbeddedView` for a ` ```kioku-view ` block.

## A block is a folder

Each built-in block is a folder under `src/modules/editor/blocks/`, such as `toggle/` or `code/`, holding its spec and, when it has any, the React parts of its view. `blocks/index.ts` lists them in `BUILT_IN_BLOCKS`, in the order the menus show them.

```txt
src/modules/editor/blocks/
├── index.ts            BUILT_IN_BLOCKS
├── text/text.ts        a spec without a view of its own
├── code/code.tsx       a spec and its header part, the language picker with wrap and copy
├── math/math.tsx       a spec and its preview, the rendered equation
└── …
```

The parts reuse the components of `src/modules/blocks` (the Milkdown editor's views, such as `CodeHeader`, `MathView` and `CalloutIcon`) through thin adapters that take `TBlockPartProps`.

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
  - `{ native: 'paragraph' | 'heading' | 'quote' | 'callout' | 'rule' | 'math' | 'table' }` or `{ native: 'item', list: 'bullet' | 'ordered' | 'todo' }` for CommonMark and GFM forms and `$$` math
  - `{ native: 'image' }` for a paragraph holding only an image, `![alt](src "title")`, claimed before text
  - `{ directive: name }` for `:::name Title {attrs}` … `:::`, a block holding Markdown
  - `{ fence: name }` for ```` ```kioku-name ```` with settings inside; the crate names it without `kioku-`, so the database view is `{ fence: 'view' }`
  - `{ code: lang }` for a code fence in one language, such as `mermaid`, `*` for every language no other block claims
- **`content`**, what the block holds: `'none'` (an atom, such as a divider, an image or a database view, whose settings are its atom's text), `{ line: 'richText' }` (text, headings), `{ line: 'richText', holds: 'blocks' }` (list items, toggles, callouts, quotes), `{ code: true }`, plain text such as code or an equation's TeX, where `initial` is the source a new one starts with, or `{ table: { columns, rows } }`, cells of rich text, a new one that many columns and rows, the header included. Only forms Markdown can nest under may hold blocks, so Tab and drops into text and headings are refused, as the file couldn't hold them.
- **`attrs`**, the block's attributes with their types and defaults. A native form's own fields are attributes too: a heading's `level`, a to-do's `checked`, an item's `number`, a callout's `kind`, a code block's `info`, an image's `src`, `alt` and `title`. Every other attribute is read from and written to `{key=value}` at the end of the block's first line. Keys no spec reads, ids and classes are kept as written.
- **`colors`**: the block takes Notion's `color` and `background`, which Color in the block menu sets and Turn into keeps.
- **`slash`**: its rows in the `/` menu and Turn into, each with the attributes it presets, such as `h2` for a heading of level 2. **`group`** is the `/` menu's group they show in, `Basic blocks` by default.
- **`shortcuts`**: text typed at a line's start, then a space, that turns the line into the block, and a key that turns the caret's or the selected blocks into it.
- **`placeholder`**: what an empty line of the block says. Text says it only where the caret is.
- **`emptyHint`**: muted text in an open block that holds no blocks yet; a click adds its first block and a drop lands in it.
- **`viewState`**: view state the kernel keeps outside the file. `open` makes the block open and close like a toggle, and `whenNew` opens a new one.
- **`view`**: how the block shows.
  - `lead`, what stands left of its first line (`bullet`, `number`, `checkbox`, `triangle` or `icon`), and `leadPart`, a React part drawn there instead, such as the callout's emoji picker
  - `className` and `dataType`, for its look in `src/modules/editor/kernel.css`, and in `src/styles.css` where it shares the Milkdown editor's, such as `kioku-code` or `kioku-source` with `data-type="math_block"`
  - `header`, a React part above its code, such as the code block's language picker
  - `preview`, a React part showing its content: for a block with code, in place of the source until the caret is in it, such as rendered math, a diagram or a table edited as its source; for an atom, all of it, such as a database view or an image

### Parts

A part is a React component taking `TBlockPartProps`: the block's attributes and source, whether it is selected, and the changes it may make, `setAttrs`, `setSource` (an atom's settings), `remove` and `edit` (the caret into its source), with `imageUrl` for images linked by path and the portal context, `host`, `pagePath` and `readOnly`. The block view renders parts through `BlockPortals` and gives them new props as the block changes; a block whose kind changes to one with other parts gets a new view. Clicks inside parts never reach ProseMirror, so the caret stays where it was.

A code block's language decides its kind: `setAttrs({ info })` on a block with code makes it the block claiming that language, so picking Mermaid in the code header turns it into a diagram.

### Inline

What the `/` menu inserts into text is a `TInlineDefinition` in `src/modules/editor/inline/inline.ts`: Link to page types `[[`, which opens the page search, Date types `@` for the mention menu, and Inline equation makes an empty equation that opens its source. Their nodes are the kernel's own, in `model/schema.ts`, with the views of `view/inline-views.ts`:

- `wiki_link`, `[[target#heading|label]]`, with the page's icon; a click opens the page, and a text line holding only a link is Notion's link to page, a row that opens from anywhere on it
- `date`, `@2026-12-02`, the chip that opens the shared date picker
- `math_inline`, `$…$`; typing `$$x$$` makes one
- the `color` mark, `[text]{color=red}` or `{background=…}`, and `highlight`, `==text==`, which the selection toolbar sets

An inline node is written as read while its fields are the same, so `[[Page|label]]` and `$$x$$` keep their form.

## Adding a block

1. Pick its Markdown form. Prefer a CommonMark or GFM form. A block with Markdown inside is a directive, `:::name`; a block configured only by settings is a fence, ```` ```kioku-name ````. The grammar is fixed: a block extends it by name, never by syntax, so nothing in `kioku-markdown` changes.
2. Make its folder under `src/modules/editor/blocks/` with the spec, written with `defineBlock`, and its parts, then list it in `BUILT_IN_BLOCKS`.
3. Give it a look in `kernel.css`, by its `data-kind` or its `view.className`. The block view sets `data-kind`, `data-type`, `data-level`, `data-color`, `data-background`, `data-checked`, `data-empty` (no nested blocks) and `data-open`, and `data-editing` while the caret is in a block with a preview.
4. Add its Markdown form to [workspace format](workspace-format.md#blocks-beyond-commonmark), and a unit test in `blocks/blocks.test.ts` that reads a page with it, saves it untouched and saves an edit, so its bytes are shown to survive.

A block nobody has declared stays a source block: it keeps its bytes and moves like any block, so a page never loses one.

## The menus

The `/` menu, Turn into, the block menu and the selection toolbar are the popups of `src/modules/blocks/kit/chrome`. On the kernel they list only its specs: `MenuCatalog` (`chrome/catalog.ts`) turns each spec's `slash` entries and each inline definition into the popups' entry shape, by id, and the kernel's chrome runs a picked entry through the spec it came from. Turn into offers the blocks with a line or code, but not tables. Blocks have no ids in the file, so the block menu has no Copy link. The popups place themselves through `kit/chrome/placement.ts`, inside the content area, so they never cover the blocks they act on, the page's title, the sidebar or the top bar.

## Tables

A table's spec is plain data like every other's; its cells, keys and handles are the kernel's, see [tables](architecture.md#tables). A table the cell editor can't hold, one whose rows hold more cells than its header, is read with its source in a `code_text` and shows the spec's `preview` with a note, so it keeps the source block's path.
