# Blocks

How blocks are declared for the editor, `src/modules/editor`, and how to add one. The editor itself is described under [editor](architecture/editor.md); the Markdown each block is written as is in the [body spec](../crates/kioku-markdown/SPEC.md). Every block, built in or custom, follows the contract of [custom blocks](decisions/custom-blocks.md).

## A block is a folder

Each built-in block is a folder under `src/modules/editor/blocks/`, such as `toggle/` or `code/`, holding its spec and, when it has any, the React parts of its view. `blocks/index.ts` lists them in `BUILT_IN_BLOCKS`, in the order the menus show them, and `built-in.ts` makes them the `BlockRegistry` an editor reads unless its `registry` prop names another. Everything the kernel and the chrome know of blocks, the `/` menu, Turn into, Settings › Shortcuts and the outline included, they ask the registry an editor was given.

```txt
src/modules/editor/blocks/
├── index.ts            BUILT_IN_BLOCKS
├── text/text.ts        a spec without a view of its own
├── code/               a spec (`code.tsx`) and its hover toolbar, `CodeToolbar`, the language picker with copy
│                       and ⋯
├── math/               a spec and its preview, `MathView`, the equation rendered by KaTeX, which loads when a page first
│                       shows math
├── image/              the image and video specs and their part: side handles, toolbar, caption and full screen
├── audio/              audio in a player under its name and size
├── pdf/                a PDF in the window's viewer, its height dragged
├── file/               a file beside the page, Notion's row with an icon by kind, its name, size and caption
├── bookmark/           a web bookmark, Notion's card, from a link with `{show=card}`
├── embed/              another site's frame from a link with `{show=embed}`, loaded as it comes into view or on
│                       a click, saying why while it waits, and `providers.ts`, the sites it knows
├── table/              a spec only: a table's cells, handles and source preview are the kernel's
├── synced/             Notion's synced block, the original `:::synced ^id` with its label "Editing original", and
│                       `embedded`, a copy or any other `![[page#^id]]`, drawn by the host's references
├── columns/            `columns` and `column`, Notion's columns as directives
├── media/              parts media blocks share, not a block: `BlockToolbar`, Notion's hover toolbar,
│                       `MediaPlaceholder`, the empty bar with its Upload and Link popover, `FrameWaiting`, a frame that
│                       waits or that its site refuses, `MediaCaption`, a file's
│                       kind and size, the width and height handles, and a link's preview
└── …
```

A block's views are React components of its folder, such as `CodeToolbar`, `MathView` or `CalloutIcon`; the spec hands each to the block view through a thin adapter that takes `TBlockPartProps`. Blocks reach the rest of the app through `TBlockHost` (`spec/host.ts`), see [the host](#the-host).

A block's look is CSS in its folder, named after it, such as `code/code.css`. `kernel.css` imports every look in one fixed order, and `src/styles.css` imports it after declaring the cascade layers and the tokens the looks read. The editor's base, type, links, inline code and Notion's colors come first, in `view/content.css`, then the block row with its leads, code text and previews in `view/block-view.css`, then each block, then the inline nodes in `inline/inline.css` and the selection and `/` menu pill in `chrome/chrome.css`. Of two rules with the same specificity the later file's wins, as the file block's padding wins over media's. The looks are imported by CSS rather than by each block's TypeScript, so their order never depends on the order modules load in.

## What a block may import

A block builds only on the block core, `spec/index.ts`: `defineBlock` and the spec's types, `TBlockPartProps` and the host's capabilities, `useBlockAction`, `optionValue`, `BlockIcon` for an icon its spec names, and `useCodeWrap`, the kernel's wrap preference that code blocks show. Besides the core, a file in a block's folder imports only:

- its own folder
- `blocks/media`, the parts media blocks share
- `@/components`, `@/lib` and `@/hooks`, the app's UI components, their helpers and its shared hooks
- `react`, and from `lucide-react` only `createLucideIcon` and its node type, for drawing an icon Lucide lacks; Lucide's own icons come from `@/components` as `…Icon`
- its own render library, listed by folder in `BLOCK_LIBRARIES`: KaTeX for math and Mermaid for diagrams

The rest is the kernel's or the app's: `model/`, `markdown/`, `view/`, `ops/`, `chrome/`, `state/`, ProseMirror, the other modules and `@/environment`. What a block needs from them comes through its part props and the host. So the kernel can change its schema, views and calls to the crate without touching a block, and a block could later come from outside the app, where it gets nothing else. A block that needs something new gets it added to the core, as a part prop or a host capability, rather than an import.

Some of what built-ins show is the kernel's, so no block folder holds kernel code. Code blocks' colors are a ProseMirror plugin, `view/highlight.ts`, with Shiki in a worker, for the block claiming every code language. A table's cells, handles and source preview are in `view/`. The wrap preference, on by default, is device state in `state/code-wrap.ts`, which the editor shows as `data-code-wrap`.

`kioku/block-imports` in `eslint.module-boundaries.js` checks this in `pnpm lint`. `blocks/index.ts` may import every block folder, and tests are exempt, since they drive the kernel.

## A block is data

A block is a `TBlockDefinition` (`src/modules/editor/spec/types.ts`), made with `defineBlock`. It says how the block is written in Markdown, what it holds, its attributes, how it shows, how menus and keys make it, and its traits, the behavior the kernel gives it. The kernel reads and writes the Markdown through `kioku-markdown`, and derives the reading, writing, input rules, keys, placeholders and nesting rules from the specs, so a spec never sees ProseMirror.

```ts
import { defineBlock } from '../../spec';

// `:::toggle Title {heading=2}` … `:::`; `heading` 1 to 3 makes a toggle heading
export const toggle = defineBlock({
  id: 'toggle',
  label: 'Toggle list',
  description: 'A toggle that opens and closes, holding blocks under its title.',
  examples: [':::toggle Questions\n\nNone yet.\n\n:::\n'],
  icon: 'list-collapse',
  markdown: { directive: 'toggle' },
  content: { line: 'richText', holds: 'blocks' },
  attrs: { heading: { type: 'number' } },
  colors: true,
  slash: [
    { id: 'toggle', label: 'Toggle list', hint: '>', keywords: ['details', 'collapse'] },
    { id: 'toggle-h1', label: 'Toggle heading 1', attrs: { heading: 1 } }
  ],
  shortcuts: [{ typed: ['> '], keys: 'Mod-Alt-7' }],
  placeholder: 'Toggle',
  placeholderWhen: { heading: 'Toggle heading {heading}' },
  emptyHint: 'Empty toggle. Click or drop blocks inside.',
  traits: { open: { whenNew: true }, exitsWhenEmpty: true, heading: 'heading' },
  view: { lead: 'triangle', className: 'kioku-toggle' }
});
```

Everything but `view` and `fromUrl` is plain data: icons by name from the set in `spec/icons.ts`, labels and placeholders as text. `registry-data.test.ts` holds that, so a reader without the window, such as `kioku mcp`, and a later Blocks page or a custom block's manifest, can take a block as JSON.

### The fields

- **`description`** and **`examples`**: what the block is for, in a sentence, and Markdown pages holding it as Kioku writes it. `blocks.test.ts` reads each example as the block and writes it back byte for byte. `spec/data.ts` turns the registry into plain data, each block's name, form, identity, description, examples and options, which `blocks/registry-data.test.ts` writes to `src-tauri/src/modules/agents/blocks.gen.json` as `export_bindings` writes the bindings: it writes the file again when it is stale and fails once, so commit it. `kioku mcp`'s guide teaches agents every block from that file.
- **`markdown`**, which node of the Markdown tree the block is:
  - `{ native: 'paragraph' | 'heading' | 'quote' | 'callout' | 'rule' | 'math' | 'table' }` or `{ native: 'item', list: 'bullet' | 'ordered' | 'todo' }` for CommonMark and GFM forms and `$$` math
  - `{ native: 'file' }` for a paragraph holding only a relative link to a file that isn't a page, `[name](src)`
  - `{ native: 'embed' }` for a paragraph holding only an embed, `![[page]]` or `![[page#^id]]`, whose `target` and `block` are its attributes, as the crate's `embed_of` reads one
  - `{ native: 'image' }` for a paragraph holding only an image, `![alt](src "title")`, claimed before text; with `extensions`, only images whose file ends so, as a video claims `mp4`
  - `{ directive: name }` for `:::name Title {attrs}` … `:::`, a block holding Markdown
  - `{ native: 'link', show }` for a paragraph holding only a web address with `{show=card}` or `{show=embed}`, as the crate's `shown_link` reads one; the link's address, text and title are its `src`, `name` and `title`
  - `{ fence: name, version: N }` for ` ```kioku.name@N `, a block of data, so the database view is `{ fence: 'view', version: 1 }`
  - with `owner` and `version`, another owner's directive, `:::owner.name@N`, such as `{ directive: 'quiz', owner: 'acme', version: 2 }`, 1 without one; Kioku's own directives leave both out, since the workspace's version covers them
  - `{ code: lang }` for a code fence in one language, such as `mermaid`, `*` for every language no other block claims
  - with `owner` and `version`, another owner's fence, ` ```owner.name@N `, such as an app's block, `{ code: 'heatmap', owner: 'example.habits', version: 1 }`; `owner: '*'` claims every such fence no other block does, which is how a block of an app the workspace lacks says so
- **`content`**, what the block holds: `'none'` (an atom, such as a divider, an image or a database view, whose settings are its atom's text), `{ line: 'richText' }` (text, headings), `{ line: 'richText', holds: 'blocks' }` (list items, toggles, callouts, quotes), `{ code: true }`, plain text such as code or an equation's TeX, where `initial` is the source a new one starts with, or `{ table: { columns, rows } }`, cells of rich text, a new one that many columns and rows, the header included. Only forms Markdown can nest under may hold blocks, so Tab and drops into text and headings are refused, as the file couldn't hold them. Each form takes one `content`, see below.
- **`attrs`**, the block's attributes with their types and defaults. A native form's own fields are attributes too: a heading's `level`, a to-do's `checked`, an item's `number`, a callout's `kind`, a code block's `info`, an image's `src`, `alt` and `title`. Every other attribute is read from and written to `{key=value}` at the end of the block's first line, or after an image or a file's link. Keys no spec reads, ids and classes are kept as written.
- **`colors`**: the block takes Notion's `color` and `background`, which Color in the block menu sets and Turn into keeps.
- **`slash`**: its rows in the `/` menu and Turn into, each with the attributes it presets, such as `h2` for a heading of level 2. `about` says what it makes in one short sentence, shown beside the row once the pointer or the keys rest on it, for a block whose name doesn't say it. `suggested` places a row among the `/` menu's Suggested, after the blocks used last on the device, as Quote is first. **`group`** is the `/` menu's group they show in, `Basic blocks` by default; a group no built-in names follows the built-ins' groups.
- **`shortcuts`**: each `typed` and `keys` with the attributes it presets.
  - `typed` is text that ends with a space, such as `# `, typed at the start of a line of text, a heading or an item, which turns the line into the block. Text without a space at its end, such as the divider's `---` or code's three backticks, works as it is typed and only as a whole line of text. A block without a line, such as a divider, takes the line's place with an empty line below.
  - `keys` turns the caret's block, or the selected blocks, into it, such as ⌘⌥1 for Heading 1.
- **`icon`**: the name of its icon in `spec/icons.ts`, such as `list-collapse`; a `/` row, an action, an option and a choice name theirs the same way. A block from outside the app picks from that set and never brings an icon.
- **`placeholder`**: what an empty line of the block says, `{key}` standing for an attribute's value, as `Heading {level}`, and **`placeholderWhen`** what it says instead while an attribute is set, as a toggle with a level says `Toggle heading {level}`. **`isPlaceholderAtCaret`** says it only where the caret is, as text and to-dos do, like Notion's; a heading or a bullet says it on every empty line.
- **`emptyHint`**: muted text in an open block that holds no blocks yet; a click adds its first block and a drop lands in it.
- **`traits`**: the behavior the kernel's keys, menus and drops give the block. The kernel reads them rather than block ids, so a new block gets this behavior by declaring it. Its one default is the block claiming a paragraph, text, which Enter, Backspace and new lines make (`registry.defaultBlock`).
  - `open`: it opens and closes like a toggle, as view state the editor keeps outside the file (`state/view-state.ts`). ⌘Enter and a `triangle` lead open and close it, ⌘⌥T opens or closes every one on the page, Tab into a closed one opens it, and arrows and Delete pass by its nested blocks while it is closed. `whenNew` opens a new one.
  - `check`: a boolean attribute that ⌘Enter and a `checkbox` lead flip, the to-do's `checked`; `data-checked` shows it. `defineBlock` throws when it names no boolean attribute.
  - `exitsWhenEmpty`: Enter on an empty one turns it into text, and one nested in an item lifts a level first, as lists, to-dos, toggles and quotes do.
  - `heading`: the number attribute, a heading's `level` or a toggle's `heading`, that makes the block a heading of the page's outline at that level, which Contents, a table of contents and `[[Page#Heading]]` list: a heading always, by its default, and a toggle once it has one.
  - `layout`, `columns` or `column`, for a block whose line never shows and that lays out its blocks. Turn into skips it, blocks dropped beside a column join its row, a column's `width` is its share of the row, and the `/` menu makes a row of `count` columns.
  - `synced`, an original other pages show through embeds of its anchor, as Notion's synced block. Its line never shows and it holds blocks, an empty line when it holds nothing yet: the `/` menu makes one around an empty line, Turn into wraps the selected run in one through the host's references, which write its anchor, and Delete goes to its parts as their `delete` action, so they ask first while other pages show it.
- **`actions`**: the block's own rows, first in its block menu under its name, as Notion's image has Replace, Caption and Full screen. `keys` runs one on the selected block and shows beside it in the menu, such as ⌥⌘M for Caption, `CAPTION_ACTION`, which every block with a caption shares, and Space and ⌘Enter run the `primary` one, the image's Full screen. The chrome sends a picked action to the block's element as an event, and its parts carry it out through `useBlockAction` (`spec/actions.ts`), so neither holds the other.
- **`options`**: the settings a person changes, as data: a `choice` of values, each with its label and icon, or a `boolean` switch, with the `default` that is written as nothing, each one of the block's `attrs`. Each shows in one place, its `place`: `menu`, the default, where the block menu draws it for every block alike, after the block's own rows, a choice as a submenu of its values and a switch with a check (`BlockMenu`, through `BlockActions.setOption`), or `toolbar`, where the block's part draws it in its hover toolbar with `ToolbarOption` from `blocks/media`, a choice as a button opening its values, as Notion's image has Align there and not in its menu. `defineBlock` throws for an option its block can't store.
- **`files`**: the files a paste or a drop makes this block for. `accept` is an `<input>`'s, such as `image/*` or `.mp4,.mov`, or `*` for any file, the saved file's path is its `src`, and `nameAs` names the attribute its file name goes in, as a file block's `name` or a PDF's `alt`. The file is saved beside the page and the first block in `BUILT_IN_BLOCKS` accepting it takes it, so an image is an image, a video a video, a PDF a PDF and audio audio, and the file block accepts the rest. A file the host refuses, such as one too large for the backup, makes no block.
- **`fromUrl`**: a row of the menu a pasted web address opens, between Mention and URL: `label` for the address, `null` when the block can't show it, and a block made from it starts with the address as its `src`. The bookmark offers every address, the embed the sites it knows.
- **`view`**: how the block shows.
  - `lead`, what stands left of its first line (`bullet`, `number`, `checkbox` or `triangle`), or `resize`, a column's bar on its left edge that shares the row with the column before it, and `leadPart`, a React part drawn there in place of a lead, such as the callout's emoji with its picker. Blocks with a `number` lead next to each other count as one run, from the first one's `number`.
  - `className` and `dataType`, which its CSS reads, such as `kioku-code`, or `kioku-source` with `data-type="math_block"`, which blocks with a preview share
  - `header`, a React part above its code, such as the code block's language picker
  - `preview`, a React part showing its content: for a block with code, in place of the source until the caret is in it, such as rendered math or a diagram; for an atom, all of it, such as a database view or an image
  - `source: 'popover'`, for a block with code and a preview: its source opens in a popover under the preview, which stays and follows the typing, as an equation's TeX; Enter there is Done and selects the block, and arrows select the block on their way past rather than going into its source

Each Markdown form holds one kind of `content`, the one the reader makes and the writer saves, and only some forms have `{attrs}`:

| `markdown`                              | `content`                               | `{attrs}`             |
| --------------------------------------- | --------------------------------------- | --------------------- |
| `paragraph`, `heading`                  | `{ line: 'richText' }`                  | yes                   |
| `item`, `quote`, `callout`, `directive` | `{ line: 'richText', holds: 'blocks' }` | yes                   |
| `image`, `file`, `link`                 | `'none'`                                | yes                   |
| `embed`                                 | `'none'`                                | none                  |
| `code`                                  | `{ code: true }`                        | yes, after its `info` |
| `math`                                  | `{ code: true }`                        | none                  |
| `table`                                 | `{ table }`                             | none                  |
| `fence`                                 | `'none'`                                | yes                   |
| `rule`                                  | `'none'`                                | none                  |

`defineBlock` throws for any other pair, and for `attrs` or `colors` on a form without `{attrs}`, since the writer would drop them. `BlockRegistry` throws for two blocks with one id, one `/` id or one Markdown form, such as two `:::chart` directives or two images claiming `mp4`.

### Parts

A part is a React component taking `TBlockPartProps`: the block's attributes and source, whether it is selected, whether it was made in this editor rather than read (`isNew`, so an empty media block opens its popover), and the changes it may make, `setAttrs`, `setSource` (an atom's settings or a block's code), `remove`, `edit` (the caret into its source), `select` (the block in blue, as a click on an image) and `openMenu` (the block menu, as a toolbar's ⋯), with `imageUrl` for images linked by path, `outline`, the page's headings as the editor holds them, with `watch`, called only when a heading changes, and `reveal`, which the table of contents lists, `anchor`, the id of the block's anchor as read, and `place`, its place in the page's text once every change is saved, which the host's references take, and the portal context, `host`, `pagePath` and `readOnly`. Through `host` it reaches the app, see [the host](#the-host). `setAttrs` takes `{ isUndone: false }` for what completes the change that made the block, such as a fetched preview, so Undo takes both back together. The block view renders parts through `BlockPortals` and gives them new props as the block changes; a block whose kind changes to one with other parts gets a new view. Clicks inside parts never reach ProseMirror, so the caret stays where it was.

### The host

`TBlockHost` (`spec/host.ts`) is the app as blocks see it, in capabilities named for what they do for any block, never for the block that asks. A place that can't give one leaves it out, as a review's read-only part has no files, and a block shows what it can without it.

- `links`: `openPage` opens the page a `[[link]]` names, `openUrl` a web link in the browser, and `watchIcon` follows a link's page icon and title
- `files`: `add` saves an uploaded file beside the page, `reveal` shows a linked one in Finder, `open` opens it in its app and `info` reads its size and whether it can go to the backup, each left out where the place can't
- `web`: `preview` fetches once what a link's page says, keeping the images a card or a poster needs beside the page, and `frames` says when frames of other sites load, the device's Load embeds, where the app serves the page YouTube plays through, whether a site refuses frames, and where the app serves a refused PDF for the window's viewer
- `database`: `View`, the database module's view a ` ```kioku.view ` block shows
- `references`: what refers to a block by its anchor, written by Rust: `anchor`, `sync`, `unsync` and `deleteOriginal` of blocks by their places, each change beyond an anchor one step of the editor's history, `copyLink` of a link to a block or a copy of it, `shownIn`, the pages showing a block, and two parts of the page module, `Embed`, what an embed shows, read from its original as it is now, and `ShownIn`, the label over a synced block listing the pages showing it

A block that needs something new gets a capability, or a member of one, named for what it does, rather than a member for itself. A custom block will be granted the capabilities it declares.

A block's kind follows its data as a reload would read it: `setAttrs` with a code block's `info` or an image's `src` makes it the block claiming that language or file, so picking Mermaid in the code header turns it into a diagram, and linking an image to `clip.mp4` makes it a video. `setAttrs` leaves the focus where the part has it. A lead part gets new props as the block changes, like the header and preview.

Parts change only their own block. A block's nested blocks are the kernel's, drawn and edited as any others, so a custom block can't own its children yet, as a Kanban board would.

### Inline

What the `/` menu inserts into text is a `TInlineDefinition` in `src/modules/editor/inline/inline.ts`: Page makes a page inside this one and links it on a line of its own, through the page's `createSubPage`, Link to page types `[[`, which opens the page search, Date types `@` for the mention menu, and Inline equation makes an empty equation that opens its source. Their nodes are in `model/schema.ts`, with the views of `view/inline-views.ts` and their parts in `inline/`:

- `wiki_link`, `[[target#heading|label]]`, with the page's icon; a click opens the page, and a text line holding only a link is Notion's link to page, a row that opens from anywhere on it
- `date`, `@2026-12-02`, the chip that opens the shared date picker
- `math_inline`, `$…$`; typing `$$x$$` makes one
- the `color` mark, `[text]{color=red}` or `{background=…}`, and `highlight`, `==text==`, which the selection toolbar sets

An inline node is written as read while its fields are the same, so `[[Page|label]]` and `$$x$$` keep their form.

## Adding a block

A built-in block takes these, and nothing in `kioku-markdown`, the kernel, the chrome or `kioku mcp`:

1. **Its form.** Prefer a CommonMark or GFM form. A block with Markdown inside is a container, `:::name`; a block drawn from data is a fence, ` ```kioku.name `. The grammar is fixed: a block extends it by name, never by syntax, and never claims a code language, a callout kind or a pattern of text, see [why pages are written this way](../crates/kioku-markdown/DESIGN.md).
2. **Its folder,** `src/modules/editor/blocks/<name>/`: the spec, written with `defineBlock`, with its description, examples, icon by name, options and the `traits` of the behavior it shares with a built-in, such as `open` for a block that folds, and its parts, importing the editor only from `../../spec` (see [what a block may import](#what-a-block-may-import)). An icon the set lacks is added to `spec/icons.ts`.
3. **The list,** `BUILT_IN_BLOCKS` in `blocks/index.ts`, in the order the menus show it.
4. **Its look,** a CSS file in its folder, by its `data-kind` or its `view.className`, imported in `kernel.css` among the blocks. The block view sets `data-kind`, `data-type`, `data-level`, `data-color`, `data-background`, `data-checked`, `data-empty` (no nested blocks) and `data-open`, and `data-editing` while the caret is in a block with a preview.
5. **Its data for agents,** `src-tauri/src/modules/agents/blocks.gen.json`, which `pnpm test` writes again from the spec; commit it.
6. **Its format,** a section of the [body spec](../crates/kioku-markdown/SPEC.md#10-the-blocks), with a container's or a fence's name among its identities and reserved names.
7. **Its behavior,** a line in [behavior](behavior.md) with the e2e test that holds it.

`blocks.test.ts` reads each example as the block and writes it back byte for byte, so the examples are the block's first test. Add a unit test there of an edit when the block writes something of its own; the tests ask the crate itself, so nothing is recorded, see [testing](testing.md#unit-tests). Keys the traits don't cover are the kernel's, by the Markdown form: Enter goes on inside a callout, below a quote and after a heading (`ops/keys.ts`).

### What a custom block will get

A custom block, `owner.name`, follows the same contract and gets the same derivation: its spec as data, with its owner and version on its form, its description, examples, options and icons by name, read, written, keyed, menued and nested by the kernel as a built-in is, a frame or a code block where a device lacks it, and the host's capabilities it declares. It doesn't get what only a built-in has: a native Markdown form, a place in `kernel.css`'s order or a React part in the window's process; an app's block runs as a page in a sandboxed frame, see [apps](apps.md).

`blocks/frame.test.ts` declares a directive and a fence that aren't built in and checks the same round trip for them, so the kernel's derivation is tested apart from any built-in.

A container directive nobody has declared, such as another app's `:::acme.quiz`, is a frame: the `frame` spec claims every directive no other spec does, with `directive: '*'`, so its title and blocks stay editable under a label with its name, and it is written back with its name and attributes as they were (see [blocks a reader doesn't know](../crates/kioku-markdown/SPEC.md#97-blocks-a-reader-doesnt-know)). A fence is a block only when its word is Kioku's, so another app's ` ```acme.chart ` is a code block, and one of Kioku's nobody has declared, such as a newer version's, stays a source block under "This block needs a newer Kioku": it keeps its bytes and moves like any block, so a page never loses one, and the rest of the page and workspace stays editable.

A block in a newer version than its spec knows is never claimed by that spec, so an older Kioku never rewrites it: a container falls to the frame and a fenced block stays a source block, each written back byte for byte. `spec/identity.ts` reads every directive's and fence's identity one way, its owner, name and version, and a spec claims its identity up to the `version` its form declares: Kioku's fences and another owner's directives alike. Kioku's containers are bare names, versioned with the workspace. A block read in an older version it knows is written back in that version.

## The menus

The `/` menu, Turn into, the block menu and the selection toolbar are the popups of `src/modules/editor/chrome`. They list the specs: `MenuCatalog` (`chrome/catalog.ts`) turns each spec's `slash` entries and each inline definition into a `TMenuEntry`, by id, and the chrome runs a picked entry through the spec it came from. Turn into offers the blocks with a line or code, but not tables, and Synced block wraps the run rather than turning each block. Every block's menu has Copy link to block after Color, in Notion's order, which the chrome carries out through the host's references: the block gets an anchor and `[[page#^id]]` is copied. A table's has Turn into database, which the chrome asks of its host, `turnIntoDatabase`, and Rust's `TableToDatabase` writes. The popups place themselves through `chrome/placement.ts`, inside the content area, so they never cover the blocks they act on, the page's title, the sidebar or the top bar. They never scroll the page to fit: a popup's field focuses through `focusOnMount` and its highlighted row scrolls into view through `scrollIntoList` (`src/components/lib/popup-scroll.ts`), since `autoFocus` and `scrollIntoView` scroll every ancestor.

## Media and their controls

Images, videos, files and equations share Notion's controls from `blocks/media/`. Empty, they are `MediaPlaceholder`: a tinted bar with the block's icon and what to add, whose click opens a popover with Upload and Link tabs, or the block's own editor, as an equation's. Notion's Unsplash and GIPHY tabs need their services' keys and aren't offered. Shown, a media block has `BlockToolbar` in its top-right corner on hover (Align, Caption, Full screen, Reveal in Finder and ⋯ for an image; the language, copy and ⋯ for code; the language, Code, Preview or Split, Expand, copy and ⋯ for a Mermaid diagram), dark resize pills on both side edges, a centered image growing on both sides, and `MediaCaption` under it, edited in place. A click on the media selects the block, which takes every selected block's one tint over the whole block, picture and caption included, as Notion's does.

Columns are blocks like any other, `columns` holding `column`s, laid out side by side by `columns/columns.css`. Dropping blocks on another block's left or right edge puts them in a column beside it (`ops/columns.ts`); a column left empty goes and a row of one column unwraps, after any drop.

## Tables

A table's spec is plain data like every other's; its cells, keys and handles are the editor's own, see [tables](architecture/editor.md#tables). A table the cell editor can't hold, one whose rows hold more cells than its header, is read with its source in a `code_text` and shows the kernel's preview of it with a note (`view/TableSource.tsx`), so it keeps the source block's path. The table's spec declares no view.
