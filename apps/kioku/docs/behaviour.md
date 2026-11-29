# Editor behaviour

The page editor behaves like Notion's. This is the checklist a change to the editor must keep: one line per behaviour, with the e2e test that holds it. The ids are the acceptance spec's, `[K2]` and the like in the names of `e2e/editor-feel.e2e.ts`. Lines marked **untested** have no e2e test yet and are checked by hand.

Run the checklist on the editor kernel:

```sh
VITE_KIOKU_EDITOR=kernel KIOKU_E2E_TARGETS=1 pnpm e2e editor-feel blocks page-content content tables
```

`KIOKU_E2E_TARGETS=1` runs the tests declared with `target(…)`, which Milkdown doesn't meet and skips as fixme.

Notion has no form in Markdown for a block nested under text or a heading, so Tab and drops never nest there. That is the file format's limit, and the tests hold it.

## Text and keys

- **K1** Enter at the end of a block starts a text line below with the caret in it: **untested**, covered in passing by most editor-feel tests
- **K2** Enter in a heading starts a text line; in a list or to-do another item of that kind, unchecked; mid-line it splits the line: [editor-feel › should start a text line after a heading on Enter [K2]](../e2e/editor-feel.e2e.ts)
- **K3** Enter on an empty list item, to-do or toggle turns it into text; a nested empty item first lifts one level: [editor-feel › should turn an empty list item into text on Enter [K3]](../e2e/editor-feel.e2e.ts)
- **K4** Shift+Enter breaks the line inside the block, written as `\` and a new line: [editor-feel › should break the line inside the block on Shift+Enter [K4]](../e2e/editor-feel.e2e.ts)
- **K5** Backspace at the start of a heading, list item, to-do, toggle, quote or callout turns it into text, keeping its text and nested blocks: [editor-feel › should turn a toggle into text on Backspace at its start, keeping its blocks [K5]](../e2e/editor-feel.e2e.ts)
- **K6** Backspace at the start of a text line joins it to the end of the block above: [editor-feel › should merge a text line into the one above on Backspace at its start [K6]](../e2e/editor-feel.e2e.ts)
- **K7** Delete at the end of a block pulls the next block's text up: **untested**
- **K8** Tab nests a list item under the one above and Shift+Tab lifts it after its parent: [editor-feel › should nest a list item with Tab and lift it with Shift+Tab [K8]](../e2e/editor-feel.e2e.ts)
- **K8** Tab nests a text line under the list item above: [editor-feel › should nest a text line under the list item above with Tab [K8]](../e2e/editor-feel.e2e.ts)
- **K8** Tab nests a block in the toggle above: [editor-feel › should nest a block in the toggle above with Tab [K8]](../e2e/editor-feel.e2e.ts)
- **K8** Tab on a text line under a text line does nothing and types no spaces: [editor-feel › should leave a text line under a text line as it is on Tab, without typing spaces [K8]](../e2e/editor-feel.e2e.ts)
- **K9** Tab in a code block indents the line: **untested**
- An edit inside a list item rewrites that item only, and every other block stays byte for byte: [blocks › should keep every other block byte-identical when one paragraph changes](../e2e/blocks.e2e.ts)
- Typing into a list item keeps the caret where it is: [blocks › should keep the caret in a list item typed into at once](../e2e/blocks.e2e.ts)

## Markdown shortcuts

At the start of a line, then a space.

- **M1** `-`, `*` and `+` make a bulleted list: [editor-feel › should make a bulleted list from "- " [M]](../e2e/editor-feel.e2e.ts), and from `* `
- **M2** `1.` makes a numbered list: [editor-feel › should make a numbered list from "1. " [M]](../e2e/editor-feel.e2e.ts); `a.` and `i.` are **untested**
- **M3** `[]` makes a to-do: [editor-feel › should make a to-do from "[] " [M]](../e2e/editor-feel.e2e.ts)
- **M4** `#`, `##` and `###` make headings 1 to 3: [editor-feel › should make a heading from "# " [M]](../e2e/editor-feel.e2e.ts)
- **M5** `>` makes a toggle: [editor-feel › should make a toggle from "> " [M]](../e2e/editor-feel.e2e.ts)
- **M6** `"` makes a quote: [editor-feel › should make a quote from '" ' [M]](../e2e/editor-feel.e2e.ts)
- **M7** `---` makes a divider and typing goes on below it: [editor-feel › should make a divider from "---" and keep typing below it [M7]](../e2e/editor-feel.e2e.ts)
- **M8** Three backticks make a code block at the third: [editor-feel › should make a code block from three backticks [M8]](../e2e/editor-feel.e2e.ts)
- **M9** `**b**`, `*i*` and `` `c` `` format inline: **untested**

## The / menu and Turn into

- **S1** `/` opens the menu at the caret with "Type to search"; typing filters, Enter runs the first match, Esc closes: [blocks › should filter the / menu as you type and run the first match on Enter](../e2e/blocks.e2e.ts)
- **S1** The menu opens below the caret's line, and above it near the bottom, inside the content area: [blocks › should open the / menu below the caret, and above it near the bottom inside the content area](../e2e/blocks.e2e.ts)
- **S2** On an empty line the block replaces the line; on a line with text it goes below, and "· Turn into" rows turn the line; Suggested holds the blocks used last: [blocks › should suggest the blocks used last and offer Turn into on a line with text](../e2e/blocks.e2e.ts)
- **S3** Turn into keeps the text, the colour and the nested blocks; into text or a heading, nested blocks follow as siblings: [editor-feel › should keep a toggle's blocks when it turns into a bulleted list [S3]](../e2e/editor-feel.e2e.ts), [page-content › should colour a block from the block menu and keep its colour on Turn into](../e2e/page-content.e2e.ts)
- **S4** ⌘⌥4 to ⌘⌥8 turn the line into a to-do, bulleted list, numbered list, toggle and code: [editor-feel › should turn a line into a to-do with ⌘⌥4 [S4]](../e2e/editor-feel.e2e.ts) and the four after it; ⌘⌥0 to ⌘⌥3 for text and headings are **untested**
- **S5** ⌘/ and a click on the handle open the block menu beside the handle, never over its blocks or the title: [blocks › should open the block menu beside the handle without covering its block or the title](../e2e/blocks.e2e.ts)
- **S5** Turn into from the block menu: [blocks › should turn a block into another from the block menu](../e2e/blocks.e2e.ts)
- **S5** The + menu and the block menu close on a click elsewhere or Esc: [blocks › should close the + menu and the block menu on a click elsewhere or Escape](../e2e/blocks.e2e.ts)
- **S5** Move to sends the blocks to the end of another page, with Undo: [blocks › should move a block to another page, with Undo](../e2e/blocks.e2e.ts)
- **S5** The block menu's foot says who last edited the blocks, naming an agent: [blocks › should say who last edited a block, naming the agent that wrote it](../e2e/blocks.e2e.ts)
- **S6** ⌘D duplicates and ⌘⇧↑ and ⌘⇧↓ move the block with its nested blocks: see B5
- Selecting text shows the toolbar: format, link and colour: [page-content › should format and colour selected text from the selection toolbar](../e2e/page-content.e2e.ts)

## Hover handle

- **H1** Hovering a block shows `+` and ⋮⋮ left of it, centred on its first line, without moving the text: [blocks › should add a block below with + and open the / menu on it](../e2e/blocks.e2e.ts)
- **H2** Nested blocks get their own handle at their indent: **untested**
- **H3** `+` adds a line below, Option+click above, with the / menu open: [blocks › should add a block below with + and open the / menu on it](../e2e/blocks.e2e.ts)
- **H4** A click on ⋮⋮ opens the block menu, a drag moves the block; typing hides the handle until the mouse moves: [blocks › should move a block by dragging its handle, as one undo step](../e2e/blocks.e2e.ts)
- **H5** The handle's tooltips have two lines with bold verbs: **untested**

## Drag and drop

- **D1** A light blue drop line shows where the block lands, at its depth; the dragged block is selected after the drop and the move is one undo step: [blocks › should move a block by dragging its handle, as one undo step](../e2e/blocks.e2e.ts)
- **D2** Dropped right of an open toggle's line, a block goes in as its first block: [editor-feel › should drop a block right of an open toggle's line as its first block [D2]](../e2e/editor-feel.e2e.ts)
- **D2** Dropped right of a callout's line, a block nests in the callout: [blocks › should nest a block dropped right of a callout's line in the callout](../e2e/blocks.e2e.ts)
- **D3** An open empty toggle takes drops: [editor-feel › should drop a block into an open empty toggle [D3]](../e2e/editor-feel.e2e.ts)
- **D4** Dropped right of a closed toggle's line, a block goes in as its last block: [editor-feel › should drop a block right of a closed toggle's line into the toggle, as its last block [D4]](../e2e/editor-feel.e2e.ts)
- **D5** A block moves with its nested blocks: [editor-feel › should move a block with its nested blocks by dragging [D5]](../e2e/editor-feel.e2e.ts)
- **D6** Dropped below a toggle's last block but left of its indent, a block lands after the toggle: [editor-feel › should drop a block after a toggle, not into it, when the pointer is left of the toggle's blocks [D6]](../e2e/editor-feel.e2e.ts)
- **D7** Selected blocks drag together; Esc cancels; the page scrolls near its edges: **untested**
- **D8** Option+drag duplicates: **untested**, not built

## Block selection

- **B1** Esc selects the caret's block in light blue, Esc again clears it: [editor-feel › should select the block with Esc and clear it with Esc again [B1]](../e2e/editor-feel.e2e.ts)
- **B2** Arrows move the selection and Shift+arrows extend it: [editor-feel › should extend the selection with Shift+arrows [B2]](../e2e/editor-feel.e2e.ts)
- **B2** At a nested group's edge the selection grows to the parent's level: [editor-feel › should extend the selection out of a nested block to its parent's level [B2]](../e2e/editor-feel.e2e.ts)
- **B3** ⌘A selects the block's text, a second ⌘A every block: [editor-feel › should select the block's text with ⌘A, then every block with ⌘A again [B3]](../e2e/editor-feel.e2e.ts)
- **B4** Shift+click extends to a block, a drag in the margin selects by rectangle, ⌘⇧click toggles one: **untested**, not built
- **B5** With blocks selected, Backspace deletes: [blocks › should select a block with Esc and delete it with Backspace](../e2e/blocks.e2e.ts)
- **B5** ⌘C and ⌘X copy the blocks' Markdown as the file has it, ⌘V pastes Markdown as blocks: [blocks › should copy and cut selected blocks as Markdown and paste them as blocks](../e2e/blocks.e2e.ts)
- **B5** ⌘⇧↓ moves the selected block with its nested blocks: [editor-feel › should move the selected block with its nested blocks with ⌘⇧↓ [B5]](../e2e/editor-feel.e2e.ts)
- **B5** ⌘D duplicates the selected block: [editor-feel › should duplicate the selected block with ⌘D [B5]](../e2e/editor-feel.e2e.ts)

## Toggles

- **T1** Every toggle shows closed when a page opens, empty ones too: [editor-feel › should show every toggle closed when a page opens, empty ones too [T1]](../e2e/editor-feel.e2e.ts)
- **T2** Open or closed is view state, kept for the session while the page changes and across pages, never written: [editor-feel › should keep a toggle open while the page changes and across pages, without writing it [T2]](../e2e/editor-feel.e2e.ts)
- **T3** A toggle made from the / menu opens with the caret in its title, and Enter goes inside: [editor-feel › should start a toggle made from the / menu open, with Enter going inside [T3]](../e2e/editor-feel.e2e.ts)
- **T4** An open empty toggle says it is empty, and a click starts its first block: [editor-feel › should say an open empty toggle is empty and add its first block on a click [T4]](../e2e/editor-feel.e2e.ts)
- **T5** Enter at the end of an open toggle's title starts its first block: [editor-feel › should add the first block inside an open toggle on Enter at its end [T5]](../e2e/editor-feel.e2e.ts)
- **T5** Enter at the end of a closed toggle's title starts a new toggle below: [editor-feel › should start a new toggle below a closed one on Enter at its end [T5]](../e2e/editor-feel.e2e.ts)
- **T6** An empty toggle's triangle is muted: [editor-feel › should show an empty toggle's triangle muted [T6]](../e2e/editor-feel.e2e.ts)
- **T7** ⌘Enter opens or closes the toggle at the caret: [editor-feel › should open and close the toggle at the caret with ⌘Enter [T7]](../e2e/editor-feel.e2e.ts)
- **T7** ⌘Enter checks the to-do at the caret: [editor-feel › should check the to-do at the caret with ⌘Enter [T7]](../e2e/editor-feel.e2e.ts)
- **T7** ⌘⌥T opens or closes every toggle: **untested**
- **T8** Toggle headings 1 to 3, closed on load: **untested**
- **T9** A click on the triangle doesn't move the caret or select: **untested**
- Callouts and toggles insert from the / menu and read back from the file: [blocks › should insert callouts and toggles and read them back](../e2e/blocks.e2e.ts)

## Other blocks

- **C1** A callout's emoji sits in a 24px box left of its first line, a click on it opens the emoji picker, and Enter stays inside: [page-content › should change a callout's emoji from the emoji picker](../e2e/page-content.e2e.ts)
- **L1** Bullets change by depth: a disc, a ring, then a square: **untested**
- **Q1** A quote has a bar left of its text: **untested**
- **V1** A divider is a hairline; a click selects it and Backspace deletes it: **untested**
- **CD1** A code block has a language picker, wrap and copy, and keeps its text and language: [content › should keep a code block's text and language, copy it and change its language](../e2e/content.e2e.ts)
- Code colours are the same in light and dark mode's first block: [content › should colour the first code block in light mode as in dark](../e2e/content.e2e.ts)
- Inline and block equations render, and prices stay text: [content › should render inline and block math while prices stay text](../e2e/content.e2e.ts)
- A Mermaid fence renders as a diagram in its card, and as its source when it can't: [content › should render a Mermaid diagram in its card, and its source when it can't](../e2e/content.e2e.ts)
- A code block turns into a Mermaid diagram from its language picker: [content › should turn a code block into a Mermaid diagram from its language picker](../e2e/content.e2e.ts)
- A page with code, math and diagrams opens without being rewritten: [content › should open a page with code, math and diagrams without rewriting it](../e2e/content.e2e.ts)
- Images linked by a relative path show from beside the page: [blocks › should show images copied next to a page](../e2e/blocks.e2e.ts)
- A row page's properties are separated from its text by a rule: [page-content › should separate a row page's properties from its text with a rule](../e2e/page-content.e2e.ts)

## Tables

- Typing in cells, Tab across them, and a save rewrites only the edited row: [tables › should type in cells, Tab across them and save only the edited row](../e2e/tables.e2e.ts)
- Enter in the last row and the + below the table add a row: [tables › should add a row with Enter in the last row and with the + below the table](../e2e/tables.e2e.ts)
- The hover handles add and remove columns and rows: [tables › should add and remove columns and rows from the hover handles](../e2e/tables.e2e.ts)
- Formatting in a cell keeps the other rows' bytes: [tables › should format text in a cell and keep the other rows' bytes](../e2e/tables.e2e.ts)
- A table with a row holding more cells than its header is edited as its source: [tables › should edit a table as its source when a row holds more cells than the header](../e2e/tables.e2e.ts)
- A table inserted from the / menu takes typing in its header: [tables › should insert a table from the / menu and type into its header](../e2e/tables.e2e.ts)

## Database views

- An embedded view shows the database page's toolbar and switches its view: [blocks › should show an embed with the database page's toolbar and switch its view](../e2e/blocks.e2e.ts)
- An embed's view and filter are written back into its block: [blocks › should write an embed's view and filter back into its block](../e2e/blocks.e2e.ts)
- An embed groups and chooses its columns from its own toolbar: [blocks › should group an embed and choose its columns from its own toolbar](../e2e/blocks.e2e.ts)
- A page stays scrolled down while the views above it load: [blocks › should keep a page scrolled down while the views above load](../e2e/blocks.e2e.ts)

## Links and mentions

- **P1** A line holding only a page link shows the page's icon centred on its title, and the row opens the page with one click without selecting it: [editor-feel › should centre a page link's icon on its text, in a link row and in text [P1]](../e2e/editor-feel.e2e.ts), [page-content › should open a link row from anywhere on it with one click, without selecting it](../e2e/page-content.e2e.ts)
- **P2** `[[` searches pages and links one, and links open their page: [blocks › should follow wikilinks and link pages from a [[ search](../e2e/blocks.e2e.ts); `@` mentions are in `e2e/dates.e2e.ts`

## Placeholders

- **PH1** The focused empty text line says "Press / to insert blocks", and only that one: [editor-feel › should show "Press / to insert blocks" on the focused empty line only [PH1]](../e2e/editor-feel.e2e.ts)
- **PH2** Empty blocks name themselves: "Heading 1", "List", "To-do", "Toggle": [editor-feel › should name the block on a heading that is empty [PH2]](../e2e/editor-feel.e2e.ts) and the three after it

## Saving real pages

The kernel's dry run (`src/modules/editor/testing/dry-run.test.ts`) holds the save path to these over a folder of real pages: an untouched page saves byte for byte, an edit at the deepest line changes that line, a block moved and a list moved out of its item read back as moved, and a to-do checked or a block turned into another changes that block's lines only.
