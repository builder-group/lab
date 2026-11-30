# Behaviour

Kioku behaves like Notion where it can, and like VS Code for changes and review. This is the checklist a change must keep, per surface: one line per behaviour, with the e2e test that holds it. The editor's lines come first. The ids are the acceptance spec's, `[K2]` and the like in the names of `e2e/editor-feel.e2e.ts`. Lines marked **untested** have no e2e test and are checked by hand.

Run the editor's checklist:

```sh
pnpm e2e keyboard editor-feel blocks page-content content tables
```

`e2e/keyboard.e2e.ts` is the keyboard spec as data: one case per block, key and caret position, by the spec's row id (`TX3`, `Q1`, `TI5`), each with the page's text before, the keys, and the text after with `X` typed where the caret ended. A row marked `I?` is Notion's behaviour as inferred, not yet checked in Notion by hand. Add a key's behaviour there as a case, not as a test of its own.

Notion has no form in Markdown for a block nested under text or a heading, so Tab and drops never nest there. That is the file format's limit, and the tests hold it.

## Text and keys

- **K1** Enter at the end of a block starts a text line below with the caret in it: **untested**, covered in passing by most editor-feel tests
- **K2** Enter in a heading or at the end of a quote starts a text line below, after the whole quote also from the end of its last paragraph; in a list or to-do another item of that kind, unchecked; mid-line it splits the line: [keyboard › should match Notion: Enter at the end of a quote of paragraphs leaves it [Q1]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Enter at the end of a quote's last paragraph leaves it [Q1]](../e2e/keyboard.e2e.ts), [editor-feel › should start a text line after a heading on Enter [K2]](../e2e/editor-feel.e2e.ts), [editor-feel › should start a text line below a quote on Enter, and break the line on Shift+Enter [K2]](../e2e/editor-feel.e2e.ts)
- **K3** Enter on an empty list item, to-do, toggle or quote turns it into text; a nested empty item first lifts one level, and an empty last line in a toggle, callout or quote leaves it, so Enter twice gets out of any of them: [keyboard › should match Notion: Enter on an empty last line inside a toggle leaves it [TG16]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Enter on an empty last line inside a callout leaves it [CO8]](../e2e/keyboard.e2e.ts), [editor-feel › should turn an empty list item into text on Enter [K3]](../e2e/editor-feel.e2e.ts)
- **K4** Shift+Enter breaks the line inside the block, written as `\` and a new line: [editor-feel › should break the line inside the block on Shift+Enter [K4]](../e2e/editor-feel.e2e.ts)
- **K5** Backspace at the start of a heading, list item, to-do, toggle, quote or callout turns it into text, keeping its text and nested blocks: [editor-feel › should turn a toggle into text on Backspace at its start, keeping its blocks [K5]](../e2e/editor-feel.e2e.ts)
- **K10** Enter at the start of a line with text pushes the block down unchanged, with its kind, level, check, colour and nested blocks, below an empty block like it: another item for list items and to-dos, a toggle for toggles, text otherwise: [keyboard › should match Notion: Enter at the start pushes the line down with its colour [TX3]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Enter at the start pushes the to-do down, checked [TD14]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Enter at the start pushes the toggle down with its blocks [TG3]](../e2e/keyboard.e2e.ts) and the other rows of F2
- **K6** Backspace at the start of a text line joins it to the end of the block above: [editor-feel › should merge a text line into the one above on Backspace at its start [K6]](../e2e/editor-feel.e2e.ts)
- **K7** Delete at the end of a block pulls the text of the block below on screen up, an open toggle's first nested line included: [keyboard › should match Notion: Delete at the end pulls the next line up [TX9]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Delete at the end of an open toggle pulls its first line up [TG9 I?]](../e2e/keyboard.e2e.ts)
- **K11** Backspace below code, an equation, Mermaid or a table puts the caret at its end without joining, and on an empty line deletes the line, so they are never deleted by two Backspaces; below a divider, image or view it selects that block: [keyboard › should match Notion: Backspace below code goes to its end without joining [TX6]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Backspace below a table goes to its last cell [TX6]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Backspace on an empty line below code deletes the line [TX7]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Backspace below a divider selects it [TX6]](../e2e/keyboard.e2e.ts)
- **K12** ↑ and ↓ onto a divider, image or database view select it in blue, and the next arrow goes on to the line past it; Delete at the end of the line above selects it too; Enter keeps it selected, Space and ⌘Enter open an image full screen, Backspace deletes it: [keyboard › should match Notion: Delete at the end of the line above an image selects it [IM7]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↓ onto a divider selects it [TX14]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↓ past a selected divider goes on to the next line [TX14]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Space on a selected image opens it full screen [IM3]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Backspace on a selected image deletes it [IM5]](../e2e/keyboard.e2e.ts)
- **K13** ⌘Enter on a page link's line, and Enter on it selected, open the page: [keyboard › should match Notion: ⌘Enter on a page link line opens the page [PL3]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Enter on a selected page link opens the page [PL2]](../e2e/keyboard.e2e.ts)
- **K14** Kioku's own: ↓ from the page's last line, or → at its end, adds a text line below when the last block is code, an equation, a table, a divider, an image or a view, or the caret is in a block nested in the last block. Notion relies on a click below the page for this: [keyboard › should match Notion: ↓ from the last line of the page's last code block adds a line below [CD12]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↓ from the last line of the page's last callout adds a line below [CO12]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↓ from the last row of the page's last table adds a line below [TB9]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↓ from a selected divider at the page's end adds a line below [F5]](../e2e/keyboard.e2e.ts)
- **K8** Shift+Tab on a list item, to-do, toggle, callout or quote in the middle of its parent's blocks takes the blocks after it as its own, so nothing moves on screen; text and headings can't hold them, so they stay: [keyboard › should match Notion: Shift+Tab on a middle bullet keeps the order [BL10]](../e2e/keyboard.e2e.ts)
- **K8** Tab nests a list item under the one above and Shift+Tab lifts it after its parent: [editor-feel › should nest a list item with Tab and lift it with Shift+Tab [K8]](../e2e/editor-feel.e2e.ts)
- **K8** Tab nests a text line under the list item above: [editor-feel › should nest a text line under the list item above with Tab [K8]](../e2e/editor-feel.e2e.ts)
- **K8** Tab nests a block in the toggle above: [editor-feel › should nest a block in the toggle above with Tab [K8]](../e2e/editor-feel.e2e.ts)
- **K8** Tab on a text line under a text line does nothing and types no spaces: [editor-feel › should leave a text line under a text line as it is on Tab, without typing spaces [K8]](../e2e/editor-feel.e2e.ts)
- **K9** Tab in a code block indents the line, and Shift+Tab takes a tab or up to four spaces from its start; Enter and Shift+Enter type a new line; Backspace at its start and Delete at its end do nothing, so code never joins another block: [keyboard › should match Notion: Shift+Tab in code outdents the line [CD7]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Shift+Enter in code types a new line [CD3]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Backspace at the start of code does nothing [CD5]](../e2e/keyboard.e2e.ts)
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
- **M9** `**b**`, `*i*` and `` `c` `` format inline: **untested**; `~~s~~` and `~s~` strike through: [keyboard › should match Notion: ~text~ strikes through [TX20]](../e2e/keyboard.e2e.ts)

## The / menu and Turn into

- **S1** `/` opens the menu at the caret with "Type to search"; typing filters, Enter runs the first match, Esc closes: [blocks › should filter the / menu as you type and run the first match on Enter](../e2e/blocks.e2e.ts)
- **S1** The menu opens below the caret's line, and above it near the bottom, inside the content area: [blocks › should open the / menu below the caret, and above it near the bottom inside the content area](../e2e/blocks.e2e.ts)
- The menu is at most 320px high with 32px rows, inside the content area and below the top bar; Suggested holds the blocks used last on this device, then common ones, so Quote and Callout show without scrolling: **untested**
- **S2** On an empty line the block replaces the line; on a line with text it goes below, and "· Turn into" rows turn the line; Suggested holds the blocks used last: [blocks › should suggest the blocks used last and offer Turn into on a line with text](../e2e/blocks.e2e.ts)
- **S3** Turn into keeps the text, the colour and the nested blocks; into text or a heading, nested blocks follow as siblings: [editor-feel › should keep a toggle's blocks when it turns into a bulleted list [S3]](../e2e/editor-feel.e2e.ts), [page-content › should colour a block from the block menu and keep its colour on Turn into](../e2e/page-content.e2e.ts)
- **S4** ⌘⌥4 to ⌘⌥8 turn the line into a to-do, bulleted list, numbered list, toggle and code: [editor-feel › should turn a line into a to-do with ⌘⌥4 [S4]](../e2e/editor-feel.e2e.ts) and the four after it; ⌘⌥0 to ⌘⌥3 for text and headings are **untested**
- **S5** ⌘/ and a click on the handle open the block menu beside the handle, never over its blocks or the title: [blocks › should open the block menu beside the handle without covering its block or the title](../e2e/blocks.e2e.ts)
- **S5** The block menu holds Turn into, Color, Copy as Markdown, Duplicate, Move to, Move up and down and Delete, with its search focused and no action highlighted until an arrow key or typing. There is no Copy link, since blocks have no ids in the file. Its foot says who edited the block last and when, or "not in a version yet": [blocks › should say who last edited a block, naming the agent that wrote it](../e2e/blocks.e2e.ts) holds the foot, the rest is **untested**
- **S5** Turn into from the block menu: [blocks › should turn a block into another from the block menu](../e2e/blocks.e2e.ts)
- The block menu's search finds its own rows, "turn" Turn into and "col" Color, whose submenus open beside them, and below the blocks it opens above them when it wouldn't fit whole, so Delete shows: **untested**
- No menu scrolls the page to fit: the block menu, the / menu, Turn into, Color, the @ menu and the date picker open where there is room, beside, below or above, and scroll inside themselves when that is short: [blocks › should open every menu near the page’s bottom without scrolling the page](../e2e/blocks.e2e.ts)
- A destructive row, such as Delete, is red, its icon too: **untested**
- Turn into's and Color's submenus open beside their row and move up as far as they need to fit the window, scrolling only what is taller than the window: [blocks › should move a submenu up to fit the window rather than scroll it](../e2e/blocks.e2e.ts)
- Headings 1 to 3 and toggle headings 1 to 3 each show their own icon in the menus, H1, H2 and H3 with a triangle before the toggle headings': [blocks › should show each heading level with its own icon in Turn into](../e2e/blocks.e2e.ts)
- **S5** The + menu and the block menu close on a click elsewhere or Esc: [blocks › should close the + menu and the block menu on a click elsewhere or Escape](../e2e/blocks.e2e.ts)
- **S5** Move to sends the blocks to the end of another page, with Undo: [blocks › should move a block to another page, with Undo](../e2e/blocks.e2e.ts)
- **S5** The block menu's foot says who last edited the blocks, naming an agent: [blocks › should say who last edited a block, naming the agent that wrote it](../e2e/blocks.e2e.ts)
- **S6** ⌘D duplicates and ⌘⇧↑ and ⌘⇧↓ move the block with its nested blocks: see B5
- Selected text keeps its colour, with Notion's light blue behind it: **untested**, checked by screenshot
- Selecting text shows the toolbar: format, link and colour: [page-content › should format and colour selected text from the selection toolbar](../e2e/page-content.e2e.ts)

## Hover handle

- **H1** Hovering a block shows `+` and ⋮⋮ left of it, centred on its first line, without moving the text: [blocks › should add a block below with + and open the / menu on it](../e2e/blocks.e2e.ts)
- **H2** Nested blocks get their own handle at their indent: **untested**
- **H3** `+` adds a line below, Option+click above, with the / menu open: [blocks › should add a block below with + and open the / menu on it](../e2e/blocks.e2e.ts)
- **H4** A click on ⋮⋮ opens the block menu, a drag moves the block; typing hides the handle until the mouse moves: [blocks › should move a block by dragging its handle, as one undo step](../e2e/blocks.e2e.ts)
- **H5** The handle's tooltips have two lines with bold verbs: **untested**

## Drag and drop

- **D1** A light blue drop line shows where the block lands, at its depth; the dragged block is selected after the drop and the move is one undo step: [blocks › should move a block by dragging its handle, as one undo step](../e2e/blocks.e2e.ts)
- **D1** The dragged lines follow the pointer as they read, with their dates and page links: [editor-feel › should show a dragged line with its date and page link, as it reads [D1]](../e2e/editor-feel.e2e.ts)
- **D2** Dropped right of an open toggle's line, a block goes in as its first block: [editor-feel › should drop a block right of an open toggle's line as its first block [D2]](../e2e/editor-feel.e2e.ts)
- **D2** Dropped right of a callout's line, a block nests in the callout: [blocks › should nest a block dropped right of a callout's line in the callout](../e2e/blocks.e2e.ts)
- **D3** An open empty toggle takes drops: [editor-feel › should drop a block into an open empty toggle [D3]](../e2e/editor-feel.e2e.ts)
- **D4** Dropped right of a closed toggle's line, a block goes in as its last block: [editor-feel › should drop a block right of a closed toggle's line into the toggle, as its last block [D4]](../e2e/editor-feel.e2e.ts)
- **D5** A block moves with its nested blocks: [editor-feel › should move a block with its nested blocks by dragging [D5]](../e2e/editor-feel.e2e.ts)
- **D6** Dropped below a toggle's last block but left of its indent, a block lands after the toggle: [editor-feel › should drop a block after a toggle, not into it, when the pointer is left of the toggle's blocks [D6]](../e2e/editor-feel.e2e.ts)
- **D7** Selected blocks drag together; Esc cancels; the page scrolls near its edges: **untested**
- **D8** Option held at the drop duplicates the dragged blocks there: [editor-feel › should duplicate a block dragged with Option held [D8]](../e2e/editor-feel.e2e.ts)

## Block selection

- **B1** Esc selects the caret's block in light blue, Esc again clears it: [editor-feel › should select the block with Esc and clear it with Esc again [B1]](../e2e/editor-feel.e2e.ts)
- **B2** Arrows move the selection and Shift+arrows extend it: [editor-feel › should extend the selection with Shift+arrows [B2]](../e2e/editor-feel.e2e.ts)
- **B2** At a nested group's edge the selection grows to the parent's level: [editor-feel › should extend the selection out of a nested block to its parent's level [B2]](../e2e/editor-feel.e2e.ts)
- **B3** ⌘A selects the block's text, a second ⌘A every block: [editor-feel › should select the block's text with ⌘A, then every block with ⌘A again [B3]](../e2e/editor-feel.e2e.ts)
- **B4** A rectangle dragged from the page's margin selects the blocks it touches, at the level where they are siblings, and Shift+click on a block extends a block selection to it; Backspace, ⌘C and ⌘X, ⌘D, a drag, Turn into, Color and Tab act on all of them: [editor-feel › should select blocks with a rectangle dragged from the margin, and delete them together [B4]](../e2e/editor-feel.e2e.ts), [editor-feel › should extend the selection with Shift+click and turn every block into a list [B4]](../e2e/editor-feel.e2e.ts)
- **B4** ⌘⇧click adds a block to the selection, or takes one out, so the selection can be several runs of blocks; Backspace, copy, ⌘D, Turn into, Color, Tab, ⌘Enter and a drag act on all of them, and arrows go on from the last: [editor-feel › should take a block out of the selection with ⌘⇧click, and delete the rest together [B4]](../e2e/editor-feel.e2e.ts)
- **B5** With blocks selected, Backspace deletes: [blocks › should select a block with Esc and delete it with Backspace](../e2e/blocks.e2e.ts)
- **B5** ⌘C and ⌘X copy the blocks' Markdown as the file has it, ⌘V pastes Markdown as blocks: [blocks › should copy and cut selected blocks as Markdown and paste them as blocks](../e2e/blocks.e2e.ts)
- **B5** ⌘⇧↓ moves the selected block with its nested blocks: [editor-feel › should move the selected block with its nested blocks with ⌘⇧↓ [B5]](../e2e/editor-feel.e2e.ts)
- **B6** Tab and Shift+Tab nest and lift the selected blocks with their nested blocks; ⌘Enter acts on them, opening toggles and checking to-dos: [keyboard › should match Notion: Tab nests the selected blocks [SEL8]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Shift+Tab lifts the selected blocks [SEL8]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ⌘Enter checks the selected to-do [SEL14]](../e2e/keyboard.e2e.ts)
- **B2** Plain ↑ and ↓ at a nested group's edge select its parent above, or the block after it below: [keyboard › should match Notion: ↑ out of a nested group selects its parent [SEL2]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↓ out of a nested group selects the block after it [SEL2]](../e2e/keyboard.e2e.ts)
- **B5** ⌘D duplicates the selected block: [editor-feel › should duplicate the selected block with ⌘D [B5]](../e2e/editor-feel.e2e.ts)

## Toggles

- **T1** A toggle never opened on this device shows closed when a page opens, empty ones too: [editor-feel › should show every toggle closed when a page opens, empty ones too [T1]](../e2e/editor-feel.e2e.ts)
- **T2** Open or closed is view state, kept per device while the page changes, across pages and reloads, never written: [editor-feel › should keep a toggle open while the page changes and across pages, without writing it [T2]](../e2e/editor-feel.e2e.ts), [editor-feel › should open the toggles opened on this device again after a link, going back and a reload [T2]](../e2e/editor-feel.e2e.ts)
- **T3** A toggle made from the / menu opens with the caret in its title, and Enter goes inside: [editor-feel › should start a toggle made from the / menu open, with Enter going inside [T3]](../e2e/editor-feel.e2e.ts)
- **T4** An open empty toggle says it is empty, and a click starts its first block: [editor-feel › should say an open empty toggle is empty and add its first block on a click [T4]](../e2e/editor-feel.e2e.ts)
- **T5** Enter at the end of an open toggle's title starts its first block: [editor-feel › should add the first block inside an open toggle on Enter at its end [T5]](../e2e/editor-feel.e2e.ts)
- **T5** Enter at the end of a closed toggle's title starts a new toggle below: [editor-feel › should start a new toggle below a closed one on Enter at its end [T5]](../e2e/editor-feel.e2e.ts)
- **T6** An empty toggle's triangle is muted: [editor-feel › should show an empty toggle's triangle muted [T6]](../e2e/editor-feel.e2e.ts)
- **T7** ⌘Enter opens or closes the toggle at the caret: [editor-feel › should open and close the toggle at the caret with ⌘Enter [T7]](../e2e/editor-feel.e2e.ts)
- **T7** ⌘Enter checks the to-do at the caret: [editor-feel › should check the to-do at the caret with ⌘Enter [T7]](../e2e/editor-feel.e2e.ts)
- **T7** ⌘⌥T opens every toggle, or closes them all when every one is open: **untested**
- **T10** Enter at the end of a closed toggle heading starts a text line below, as a heading does: [keyboard › should match Notion: Enter at the end of a closed toggle heading starts text [TH1 I?]](../e2e/keyboard.e2e.ts)
- **T8** Toggle headings 1 to 3, closed on load: **untested**
- **T9** A click on the triangle doesn't move the caret or select: **untested**
- Callouts and toggles insert from the / menu and read back from the file: [blocks › should insert callouts and toggles and read them back](../e2e/blocks.e2e.ts)

## Other blocks

- **C1** A callout's emoji sits in a 24px box left of its first line, a click on it opens the emoji picker, and Enter stays inside: [page-content › should change a callout's emoji from the emoji picker](../e2e/page-content.e2e.ts)
- **L1** Bullets change by depth: a disc, a ring, then a square: **untested**
- A numbered list counts from the number its first item is written with, so `1.` and `2.` show as 1. and 2., and a list starting at `3.` as 3. and 4.: [blocks › should number a list from the number it is written with](../e2e/blocks.e2e.ts)
- **Q1** A quote has a bar left of its text: **untested**
- **V1** A divider is a hairline; a click selects it and Backspace deletes it: **untested**
- **TC1** A table of contents lists the page's headings and toggle headings, indented by level and following the typing; a click scrolls to one, and "Table of contents" in the `/` menu adds one: [blocks › should list the page's headings in a table of contents as they change](../e2e/blocks.e2e.ts)
- **CD2** Wrap lines in a code block's toolbar wraps every code block's long lines on this device, and scrolls them again when off: [content › should wrap a code block's long lines with Wrap lines, and scroll them without](../e2e/content.e2e.ts)
- **CD1** A code block has a language picker, wrap and copy, and keeps its text and language: [content › should keep a code block's text and language, copy it and change its language](../e2e/content.e2e.ts)
- **CD3** A code block shows only its code at rest; its language, wrap, copy and ⋯ show in a toolbar at its top-right corner on hover, and its block menu adds Copy code and Wrap code: [block-controls › should show the code block's tools only while it is hovered](../e2e/block-controls.e2e.ts)
- **EQ1** An equation opens its TeX in a popover under it, on a click or on Enter once ↓ or ↑ has selected it; the rendered equation stays and follows the typing, Enter is Done and leaves it selected, Shift+Enter types a new line: [block-controls › should edit an equation in a popover under it, Enter being Done](../e2e/block-controls.e2e.ts)
- **EQ2** An empty equation is the "Add a TeX equation" bar, which opens the popover: [block-controls › should show an empty equation as the bar that opens its popover](../e2e/block-controls.e2e.ts)
- Code colours are the same in light and dark mode's first block: [content › should colour the first code block in light mode as in dark](../e2e/content.e2e.ts)
- Inline and block equations render, and prices stay text: [content › should render inline and block math while prices stay text](../e2e/content.e2e.ts)
- A Mermaid fence renders as a diagram in its card, and as its source when it can't: [content › should render a Mermaid diagram in its card, and its source when it can't](../e2e/content.e2e.ts)
- A code block turns into a Mermaid diagram from its language picker: [content › should turn a code block into a Mermaid diagram from its language picker](../e2e/content.e2e.ts)
- A page with code, math and diagrams opens without being rewritten: [content › should open a page with code, math and diagrams without rewriting it](../e2e/content.e2e.ts)
- Images linked by a relative path show from beside the page: [blocks › should show images copied next to a page](../e2e/blocks.e2e.ts)
- **IM10** An image has Notion's dark pills on both side edges on hover, and a centred one resizes on both sides; the toolbar's Align writes `align`: [block-controls › should resize a centred image from both sides and align it](../e2e/block-controls.e2e.ts)
- **IM11** Caption in the toolbar or the block menu, or ⌘⌥M on the selected image, edits the caption under it in place, "Write a caption…" while empty; it is kept as the link's title, and an emptied caption goes when the caret leaves it: [block-controls › should add, edit and remove a caption in place, kept as the image's title](../e2e/block-controls.e2e.ts)
- **IM12** The toolbar's ⋯ opens the block menu with the image's own rows, Replace, Copy image, Reveal in Finder, Caption and Full screen, and no Turn into or Color: [block-controls › should offer the image's own rows in its block menu from the toolbar](../e2e/block-controls.e2e.ts)
- **ME1** An empty image is Notion's "Add an image" bar; its popover uploads a file beside the page or embeds a link, and a new image from the `/` menu opens it at once: [block-controls › should upload an image beside the page from the empty bar](../e2e/block-controls.e2e.ts), [block-controls › should embed an image from a link](../e2e/block-controls.e2e.ts)
- **FI1** A relative link to a file alone on a line shows as Notion's file row, and the empty file block uploads any file beside the page; a link to the web stays text: [block-controls › should show a linked file as a row and upload one from the empty bar](../e2e/block-controls.e2e.ts)
- **FI2** A file pasted or dropped into the page is saved beside it and goes in below the block it fell on: an image as an image, a video as a video, anything else, such as a PDF, as a file row: [block-controls › should make a file block for a dropped PDF and an image block for a dropped image](../e2e/block-controls.e2e.ts)
- **CL3** 2, 3 or 4 columns from the `/` menu make a row of empty columns, and a column written without blocks offers a line: [block-controls › should add two columns from the / menu](../e2e/block-controls.e2e.ts)
- **CL1** Columns show side by side and keep their Markdown; the bar between two resizes them as `{width=…}` shares: [block-controls › should show columns side by side and keep their Markdown](../e2e/block-controls.e2e.ts), [block-controls › should resize two columns by the bar between them](../e2e/block-controls.e2e.ts)
- **CL2** A block dropped on another's right edge makes two columns; dragged out again, the columns go: [block-controls › should make columns by dropping a block on another's right edge](../e2e/block-controls.e2e.ts)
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
- An embed with tabs shows its own tabs in place of the database's views, switches them without writing the file, and writes a change into the shown tab only: [blocks › should switch an embed's own tabs and write a change into the shown tab only](../e2e/blocks.e2e.ts)
- A board embedded in a page moves cards between columns, and its layout switches from its tab into its block: [board › should move cards in a board embedded in a page](../e2e/board.e2e.ts)
- A page stays scrolled down while the views above it load: [blocks › should keep a page scrolled down while the views above load](../e2e/blocks.e2e.ts)
- An embedded view shows its first 10 rows, then "Load more" adds as many again, and the menu beside it sets the block's `limit`, Notion's "Show on first load": [blocks › should show a view’s first 10 rows in a page, load as many more and keep its load limit in the block](../e2e/blocks.e2e.ts)
- An embedded view's toolbar stays in its column: as it narrows, Layout, Filter, Sort, Group and Properties fold into View settings, then New becomes "+", like Notion's: [blocks › should keep a view’s toolbar in a narrow column, its settings in one menu and New as +](../e2e/blocks.e2e.ts)
- In a narrow column the database's name keeps its room: the count goes as the controls fold, and so does the tab of a database with one view, as in Notion's linked views, which show neither: [blocks › should give a view’s name its room in a narrow column, the count and a lone tab going first](../e2e/blocks.e2e.ts)
- An embedded view's filter and sort chips stay hidden until its Filter or Sort is clicked, like Notion's linked views; the database's page shows them: [blocks › should keep a view’s filter and sort chips hidden in a page until its Filter or Sort is clicked](../e2e/blocks.e2e.ts)
- A board wider than its place, also in a page's column, scrolls sideways with a scroll bar that shows: [board › should scroll a board in a narrow column sideways, with a scroll bar that shows](../e2e/board.e2e.ts)
- A card's values keep to the card, a long text ending in an ellipsis, as in Notion's cards without Wrap all properties: [board › should keep a card's long text inside the card](../e2e/board.e2e.ts)
- An embedded table's header sticks to the top of the page while its rows scroll past and leaves with its last row, never staying over Load more or what follows: [blocks › should keep a view’s sticky header within its table, leaving with its last row](../e2e/blocks.e2e.ts)
- In a column too narrow for the view's tabs, the shown view keeps its tab and its menu lists the others, rather than a clipped "+1": **untested**

## Links and mentions

- **P1** A line holding only a page link shows the page's icon centred on its title, and the row opens the page with one click without selecting it: [editor-feel › should centre a page link's icon on its text, in a link row and in text [P1]](../e2e/editor-feel.e2e.ts), [page-content › should open a link row from anywhere on it with one click, without selecting it](../e2e/page-content.e2e.ts)
- **P2** `[[` searches pages and links one, and links open their page: [blocks › should follow wikilinks and link pages from a [[ search](../e2e/blocks.e2e.ts); `@` mentions are in `e2e/dates.e2e.ts`
- The `[[` and `@` menus show each page with its icon and where it is, "in Daily", in a menu wide enough for long titles: **untested**
- A page link takes the colour of coloured text or a coloured block around it, such as a toggle's title, and a checked to-do greys and strikes its whole line, links too: **untested**, checked by screenshot
- An image icon that doesn't load, such as a `.ico` the window can't decode or a file that is gone, shows the page glyph, never its path: **untested**
- A link to a database, by its folder or the page that introduces it, shows the database's icon, and none when it has no icon, as Notion's do, never the page glyph; a link whose text starts with the page's emoji shows it once: [blocks › should show a link to a database with its icon, or with none, never the page glyph](../e2e/blocks.e2e.ts)
- A page's Copy link, a `file://` URL, pasted on its own into a page becomes a link to that page: [page menu › should copy a page's link, which pastes into another page as a link to it](../e2e/page-menu.e2e.ts)

## Placeholders

- **PH1** The focused empty text line says "Press / to insert blocks", and only that one: [editor-feel › should show "Press / to insert blocks" on the focused empty line only [PH1]](../e2e/editor-feel.e2e.ts)
- **PH2** Empty blocks name themselves: "Heading 1", "List", "To-do", "Toggle": [editor-feel › should name the block on a heading that is empty [PH2]](../e2e/editor-feel.e2e.ts) and the three after it. Like text, an empty to-do says "To-do" only while it has the caret, as in Notion's dailies, while a heading or a bullet says its name on every empty line: **untested**

## Saving real pages

The editor's dry run (`src/modules/editor/testing/dry-run.test.ts`) holds the save path to these over a folder of real pages: an untouched page saves byte for byte, an edit at the deepest line changes that line, a block moved and a list moved out of its item read back as moved, and a to-do checked or a block turned into another changes that block's lines only.

## Page look

Page text follows Capy's rendered Markdown with Notion's type scale, set once as `--content-*` variables in `src/styles.css` and read by the editor, the read-only parts of review and history, and a row page's properties.

- A 16px body at 1.5, headings 30, 24 and 20px, code and tables 14px, inline code at 0.9em, properties 14px and muted meta 12px: **untested**
- Notion's rhythm: a line of text is a 40px block (6px above and below it, 2px around the line), media and cards take 8px, headings 30, 26 and 22px above them, a divider is 13px, table cells pad 7px 9px: **untested**
- Quiet inline code, hairline table and code cards, and links in Capy's link colour: **untested**
- `[[Page]]` links in text read like Notion's page mentions, with the page's emoji: see P1
- Callouts are Notion's default, a hairline card without fill and 12px padding, filled only when coloured, with the emoji in a 24px box: see C1
- Code blocks are Capy's card with their tools on hover and Shiki's colours from a worker, as CSS variables in Capy's two themes, so switching the theme never highlights again; text shows plain first and colours arrive without moving it: see CD1
- Equations render with KaTeX and Mermaid fences as diagrams, drawn once near the screen; an equation edits its TeX in a popover (EQ1) and a diagram shows its source while the caret is in it; diagrams scale to the column and at most 360px high, with Expand for full size: [content › should render a Mermaid diagram in its card, and its source when it can't](../e2e/content.e2e.ts)
- A heading's background is a band around its line, 4px taller than its text, as in Notion's; the room above the heading stays outside it: **untested**, checked against Notion's DOM (35px for a heading 2)
- A row of columns too narrow to give each column 110px stacks them, so text in a narrow column never breaks inside its words: **untested**
- A page's icon is 56px above its title, over a cover's bottom edge and drawn on top of it, and a database's 32px beside it, with "Add icon" and "Add cover" on hover beside the icon, so the title never moves: [pages › should give a page an icon and a cover in its frontmatter](../e2e/pages.e2e.ts)

## New pages and titles

- A new page, from ⌘N, the sidebar's +, a database's New or a template, has an empty title with "Untitled" as its placeholder and the caret in it. Its file is `Untitled.md`, or `Untitled 2.md` beside another, and an emptied title names it so again: [pages › should start a new page with its title empty and focused, and Enter going on in its text](../e2e/pages.e2e.ts), [templates › should open a new row with its title empty and focused, and Enter going on in its text](../e2e/templates.e2e.ts)
- Enter in the title goes on in a text line at the top of the page: its first block when that is an empty line, else a new one above it. The title's rename keeps the caret and what is typed meanwhile: see the line above
- Enter in the middle of the title splits it, the rest going into the new first line, caret at its start; at the title's start it only starts the line, since the title is the file's name: [keyboard › should match Notion: Enter in the middle of the title splits it [TI2 I?]](../e2e/keyboard.e2e.ts)
- The title and the text are one by keyboard: ↓, and → at the title's end, go to the first block's start; ↑ on the first line, ← at its start and Backspace at its start go to the title's end, Backspace deleting an empty first line: [keyboard › should match Notion: ↓ in the title goes to the first block [TI5]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: ↑ on the first line goes to the title [TX15]](../e2e/keyboard.e2e.ts), [keyboard › should match Notion: Backspace on an empty first line goes back to the title [TI7 I?]](../e2e/keyboard.e2e.ts)
- Esc in the title leaves it and keeps what was typed: [keyboard › should match Notion: Esc in the title keeps what was typed [TI8 I?]](../e2e/keyboard.e2e.ts)
- `@` in the title opens the mention menu. Since the title is the file's name, a date goes in as `2026-11-29`, which the title shows as Today, Tomorrow or Yesterday while it is one, and as written otherwise; a page goes in as its title. The sidebar, tabs and links show the file's name: [pages › should mention a date in the title, naming the file by it and showing Today](../e2e/pages.e2e.ts)
- Leaving the title for the text by a click renames the page and keeps the caret where the click put it: [pages › should keep the caret in the text when a click there renames the page](../e2e/pages.e2e.ts)

## Tabs and the top bar

- Tabs sit in the window's top band as Capy's floating chips: the current one a card with a hairline and shadow, the others on the panel surface until hovered, the title fading out at its end and the close button on hover: **untested**
- Tabs share the width from 180px down to 100px, then scroll, and grow in and shrink away as they open and close: **untested**
- ⌘-click opens a page in a tab behind the current one, ⌘⇧-click in front: [tabs › should open a ⌘-clicked page in a tab behind the current one](../e2e/tabs.e2e.ts)
- Tabs switch by click, ⌘1 to ⌘9, ⌃Tab and ⌘⇧[ and ⌘⇧]: [tabs › should switch tabs by clicking and by shortcut](../e2e/tabs.e2e.ts)
- ⌘W closes a tab and ⌘⇧T reopens the last tab closed; ⇧⌘W closes the window: [tabs › should close a tab with ⌘W and reopen it with ⌘⇧T](../e2e/tabs.e2e.ts)
- ⌘T opens an empty tab with New page, Today's page when a template repeats daily, Search and the pages opened last, creating no file: [tabs › should open a new tab with ⌘T without creating a file](../e2e/tabs.e2e.ts)
- Each tab has its own back and forward, ⌘[ and ⌘]: [tabs › should go back and forward within a tab](../e2e/tabs.e2e.ts)
- From a review, opening a page another tab shows, such as from ⌘K, selects that tab rather than opening it twice, like VS Code's editors: [search › should open a page from a review in the tab that shows it, not a second one](../e2e/search.e2e.ts)
- Tabs are kept per workspace across a reload, without pages that are gone, follow a rename and close on a delete: [tabs › should keep tabs across a reload, without pages that are gone](../e2e/tabs.e2e.ts), [tabs › should follow a renamed page and close a deleted one](../e2e/tabs.e2e.ts)
- The top bar shows the page's parents with their icons, each opening its page or database: [shell › should open a parent from the breadcrumb](../e2e/shell.e2e.ts)
- A path that doesn't fit folds its parents after the first into "…", as in Notion, whose menu lists and opens them; then the first goes too, and the page's own title truncates last. The crumbs never run under the header's controls, the review's Page or Markdown and its buttons or the page's star and ⋯, and in a narrow panel "Edited …" gives way first: [sidebar › should fold the breadcrumb into "…" and keep it clear of the controls](../e2e/sidebar.e2e.ts)
- Then "Edited 2 min ago by you", or by the agent that wrote the last version or the change not in a version yet, which opens the page's panel on its History, the newest row selected, and leaves the sidebar as it is: [shell › should name the agent that made the last edit](../e2e/shell.e2e.ts), [page panel › should open from Edited on the page's history, the newest selected, and open an older version](../e2e/page-panel.e2e.ts). A database has no panel, so its "Edited …" opens its newest edit in the review tab: **untested**
- Nothing says unsaved: an edit not in a version yet says so in the tooltip, and in the line once edits have waited 10 minutes: **untested**
- A star adds the page to Favorites, kept in `kioku.yaml`: [shell › should star a page into Favorites and kioku.yaml](../e2e/shell.e2e.ts)
- A page's panel button (⇧⌘I) sits between the star and ⋯: [page panel › should open and close with ⇧⌘I, follow the tab, stay out of reviews and come back after a reload](../e2e/page-panel.e2e.ts)
- The page's menu holds Version history, as in Notion, opening the page's history like the top bar's "Edited …": [history › should open the page's history from Version history in its menu](../e2e/history.e2e.ts)
- The page's menu holds, as Notion's does, Copy link, Duplicate, Move to…, Version history and Open in new tab; then Full width and Lock page as switches; Find in page and Edit as Markdown; Delete; and at its foot who edited the page last and when. A page's Copy path and Reveal in Finder are in its panel's Info, and a database, which has no panel, keeps them in its menu: [page panel › should tell when the page was made and changed, its words and path, and copy the path](../e2e/page-panel.e2e.ts), [page menu › should copy a page's link, which pastes into another page as a link to it](../e2e/page-menu.e2e.ts)
- Copy link copies the page's `file://` URL, which Finder and other apps open and which pastes into a Kioku page as a link to it, see [the decision](decisions/copy-link-is-a-file-url.md): see the line above
- Full width widens the page's header and text to the panel, kept as `width: full` in its frontmatter, and turning it off takes the line out again: [page menu › should widen a page to the panel with Full width, kept in its frontmatter](../e2e/page-menu.e2e.ts)
- Lock page, `locked: true`, keeps the page's title, properties and text from edits, and Delete in its menu off, with "Locked" after the crumbs, which unlocks it, as in Notion: [page menu › should keep a locked page from edits until it is unlocked](../e2e/page-menu.e2e.ts)
- ⌘F or Find in page finds text in the page, ignoring case and leaving out closed toggles: every match marked, Enter and ⇧Enter step through them with "2/5", Escape closes it and gives the caret back. Markdown mode has its text's own ⌘F: [page menu › should find text in the page and step through its matches](../e2e/page-menu.e2e.ts)

## Page panel

The right side of a page tab holds one thing at a time: the page panel, the side peek, or nothing. The panel has two views, Info and Contents, switched by the tabs in its header, each an icon and its name.

- ⇧⌘I or the top bar's button opens and closes the panel on the view it showed last, inside the page's card behind a hairline, easing open; the page reflows beside it. It follows the tab to each page, isn't there in a review tab or on a database, folder or new tab, and its open state, view and width are kept per device: [page panel › should open and close with ⇧⌘I, follow the tab, stay out of reviews and come back after a reload](../e2e/page-panel.e2e.ts)
- Its left edge resizes it from 280 to 440px, 320 at first: **untested**
- When the page's card can't keep 420px beside it, it opens over the page's right edge as a popover, closing on Escape or a click outside: [page panel › should open over the page in a narrow window and close on Escape](../e2e/page-panel.e2e.ts)
- Opening the side peek folds the panel away and closing it brings it back; ⇧⌘I with the peek open closes the peek and opens the panel: [page panel › should fold away for the side peek and come back when it closes](../e2e/page-panel.e2e.ts)
- ⌘K has Show page info, Show contents, Hide panel, Copy path and Reveal in Finder for the open page, found by typing: **untested**
- Info is one scroll of Properties, Info, Linked from and History, each under a muted header, split by hairlines
- **Properties**, for a page outside a database only, every frontmatter key but `icon` and `cover`, typed by its YAML value: `true`/`false` a checkbox, a number, `YYYY-MM-DD` a date with the date picker, a web address, `[[Page]]` links that open as page links do, a list as chips, else text. A change writes only its own line. "Add a property" asks for a name, then a value. A row keeps its properties under its title, as in Notion: [page panel › should show a plain page's properties and change one line of its file](../e2e/page-panel.e2e.ts), [page panel › should leave a row's properties under its title](../e2e/page-panel.e2e.ts)
- **Info**: Modified and Created, each with when and who, "· not in a version yet" while it isn't; Created comes from the version that added the page, followed through renames, so a clone keeps it, or from the page's `created:`, which an import from Notion writes; words, live as you type; the path with Reveal in Finder (in the app) and Copy path: [page panel › should tell when the page was made and changed, its words and path, and copy the path](../e2e/page-panel.e2e.ts)
- **Linked from**: each page whose links name this one, once, most recently changed first, "via Pillar" for a link in a property, with its folder on the right; a click opens it, ⌘-click in a tab, ⌥-click in the side peek. A link that names another page with the same title doesn't count, and a row leaves out pages its own reverse relation already shows. The first 8, then "Show all 23"; none says "No pages link here". Links written meanwhile show once their page is saved: [page panel › should list the pages linking here, without links that name another page](../e2e/page-panel.e2e.ts)
- **History**: the page's versions followed through renames, never into the template or page it was copied from, newest first, on a thin line with a dot per version in the colour of who saved it or the agent's avatar, the message and its age; an edit not in a version yet first, as a hollow dot. A row opens its review in the review tab, against the version before, with Compare with now and Restore, and stays selected while that review is open. The newest 10, then "Show all": [page panel › should open from Edited on the page's history, the newest selected, and open an older version](../e2e/page-panel.e2e.ts), [page panel › should start a page's history where it was made from a template, and date an import by Notion's time](../e2e/page-panel.e2e.ts)
- **Contents** lists the page's headings and toggle headings as typed, indented by level from the page's smallest, the heading the reader is in selected as the page scrolls. A click or Enter scrolls the page to the heading, opening the toggles it is in, and keeps the caret and focus where they were; ↑ ↓ move through the list. A page without headings says "No headings yet": [page contents › should list headings by level, follow typing and say when there are none](../e2e/page-panel.e2e.ts), [page contents › should scroll to a heading, open its toggle, keep the caret and follow the scroll](../e2e/page-panel.e2e.ts)

## Markdown mode

Notion has no such mode; Kioku's files are the truth, so a page can show its file as text, as Tolaria's raw editor does.

- ⇧⌘\ or the page's menu › Edit as Markdown shows the whole file below the title, frontmatter included, under a bar with Done; ⇧⌘\, Done or Edit as page goes back. ⌘\ still toggles the sidebar. The mode holds for every page tab, not the side peek, and is kept on this device: [markdown mode › should switch from the page menu and ⇧⌘\, stay on across a reload and leave ⌘\ to the sidebar](../e2e/markdown-mode.e2e.ts)
- Edits to the frontmatter and the text are on disk 300 ms after typing stops, the panel's properties follow them as typed, and the page shows them on leaving. The title is the file's name, so it isn't in the text and can't be renamed there: [markdown mode › should edit the whole file as text, frontmatter included, and show the edit in the page](../e2e/markdown-mode.e2e.ts)
- Going in and out without typing leaves the file byte for byte, line endings and spacing included; Markdown the page has no form for, typed as text, stays as typed after edits in the page: [markdown mode › should leave the file byte for byte as it was, and keep Markdown the page has no form for](../e2e/markdown-mode.e2e.ts)
- The caret goes to the line the page's caret was in, at the same place in its text where the line writes it as is, else at the start of the body: [markdown mode › should put the caret in the line the page's caret was in](../e2e/markdown-mode.e2e.ts)
- An agent's write while the text shows merges with the typing and shows in place, the caret staying: [markdown mode › should merge an agent's write into the text, keeping the caret](../e2e/markdown-mode.e2e.ts)
- An outside change waiting for review shows read-only, with the page's review bar: [markdown mode › should show the text read-only while an outside change waits for review](../e2e/markdown-mode.e2e.ts)
- Markdown and YAML highlighting in the code blocks' colours, the frontmatter on a tint, line numbers and soft wrap: **untested**
- ⌘F searches the text, and ⌘Z undoes typing in it, not after leaving: **untested**

## Sidebar and search

- The sidebar has one layout in both its tabs, like Notion's: Search with ⌘K on top, the tabs Home and Versions under it, then Favorites and Pages in Home or Changes or History in Versions, and the workspace at the bottom with the sync line above it. Everything else, such as a weekly review database, is a favourite to pin: [sidebar › should keep search, the tabs and the workspace in place in both tabs](../e2e/sidebar.e2e.ts)
- As in Notion, the current tab shows its icon and name and the other its icon alone, a clock for Versions, named with its shortcut on hover: [sidebar › should keep search, the tabs and the workspace in place in both tabs](../e2e/sidebar.e2e.ts)
- ⌥-click on a page in the sidebar, a `[[link]]`, a mention or a link row, and ⌥ with a page in ⌘K, open it in the side peek, as ⌥-click does in Notion; a page's row menu has Open in side peek: [peek › should peek a page from a link and the sidebar with ⌥-click](../e2e/peek.e2e.ts)
- Opening a page from a tab, a link or ⌘J expands its parents in the tree and scrolls its row into view: **untested**
- Pages keep the order they were put in. Dragging a row between two others shows a line where it goes and puts it there; dropping it on a page lights the page up and puts it inside, last; dragging it next to a row of the top level takes it out of its parent. The parent page keeps the order in its `order:`, the top level in `kioku.yaml`: [sidebar drag › should reorder, nest and unnest pages, keeping the order in the parent](../e2e/sidebar-drag.e2e.ts)
- A dragged row never goes into itself or a page inside it, and Escape puts it back: [sidebar drag › should reorder, nest and unnest pages, keeping the order in the parent](../e2e/sidebar-drag.e2e.ts)
- A collapsed row opens while a dragged row rests on it a moment, as in Notion: **untested**
- Notion's sidebar shows a database's views under it, not its rows, so a row is never dragged out of its database there. Kioku's shows neither, and a page can't be dropped into a database, whose rows come from its New: **untested**
- A page dropped among Favorites becomes one in that place and stays where it is under Pages; favourites reorder among themselves: [sidebar drag › should favourite a page dropped among Favorites, in that place](../e2e/sidebar-drag.e2e.ts)
- Expanded pages stay open across a reload, kept on this device: [sidebar drag › should keep expanded pages open after a reload](../e2e/sidebar-drag.e2e.ts)
- A plain folder opens as a list of its pages: [shell › should list the pages of a plain folder](../e2e/shell.e2e.ts)
- `Templates/` isn't in the tree or ⌘K, and a link to a template still opens it: [templates › should keep templates out of the sidebar and search, and open them from links](../e2e/templates.e2e.ts)
- The line above the workspace at the sidebar's foot speaks in the words the top bar and the rows' dots use: "1 to review", "Needs you" when a sync waits for the person, "Not in a version yet" once your edits have waited 10 minutes while versions are made only when you save, "Only on this Mac · Back up", or how syncing stands: "Backed up" with "2 min ago" at its end, "Syncing…" or "Offline, will retry". Sync now shows in place of the time on hover, so the line never cuts its words. A line about changes opens Versions: [sync › should say it is offline, keep the version, and back it up once it can](../e2e/sync.e2e.ts)
- Backing up feels like nothing: a saved version goes up in the background, another device's versions come in on open, focus and every few minutes, and changes to different pages merge without asking: [sync › should back up a saved version in the background](../e2e/sync.e2e.ts), [sync › should merge changes to different pages without asking](../e2e/sync.e2e.ts)
- A page both devices changed shows "This Mac" and "Other device" side by side, to keep one, keep both or edit both into one: [sync › should show a page changed on both devices side by side and keep both](../e2e/sync.e2e.ts)
- Once every file is chosen, the screen says "All chosen · Saved" and where Keep both put the other device's copy, with Open, and the copy is titled like its page: a daily's reads "Monday, 30 November 2026 (other device)" among its rows: [sync › should say where Keep both put the other device’s copy of a daily, titled like the daily](../e2e/sync.e2e.ts)
- Connecting a backup says how a long first upload goes, "Uploading 3.1 GB… 40%", with Stop. A connect that fails or is stopped keeps no address and says what happened in words: [sync › should connect a backup, refusing an address it can’t reach](../e2e/sync.e2e.ts), the upload of 10,000 files, failing and stopping by `sync::tests`
- The states that need the person have one colour, the same as the dot on a page's row: a calm dark grey to review and a lighter grey not in a version yet: **untested**
- The workspace at the sidebar's foot names the branch only off the main one: [watcher › should show versions and branches made outside the app](../e2e/watcher.e2e.ts)
- The first open of a big workspace says how many pages it reads into the index and how far it got; only when nothing moves for 8 seconds does it say something may be waiting, with a way to choose another folder: [startup › should say when opening a workspace takes long and offer another folder](../e2e/startup.e2e.ts), the progress **untested**, measured under [performance](testing.md#opening-a-big-workspace)
- ⌘K lists the pages opened lately before typing, the latest first, and finds pages by title and by text inside them: [search › should find a page by its title and by text inside it](../e2e/search.e2e.ts)
- ⌘K ranks titles that start with the query first, then a word that does, then those whose words start with each of the query's words in any order, then the query anywhere: [search › should rank a title prefix above a word prefix and a substring](../e2e/search.e2e.ts)
- Among titles that match alike, a title that is the query comes first, then the pages opened lately, as Notion ranks by visits, then the pages edited last, a database by its latest row, as Notion shows "Edited" on its results, then the shorter title: [search › should list pages opened lately first, then the ones edited last, among titles that match alike](../e2e/search.e2e.ts)
- A query of three letters or more that starts a command's name, another word it is found by, or a word of either, such as "dark", "versions" or "chang", lists the commands above the pages; a command found only inside such a word stays below them: [search › should list commands above pages when the query names one](../e2e/search.e2e.ts)
- Letters scattered inside words never match: the query in parts counts only where each part starts a word, one word after another, after every other kind, so "wrr" finds Weekly Review & Retro, "pil" doesn't find Progressive overload and "lifeos" doesn't find The Life Podcast: [search › should rank Pillars first for "pil" and leave out scattered letters](../e2e/search.e2e.ts), [search › should mark the word starts a title matched, never letters scattered through it](../e2e/search.e2e.ts)
- Pages put away rank after all others, in titles and in page text: below a folder whose name says archived or deprecated, such as "Archive" or "_deprecated", or with a ticked checkbox named so or a value such as `Status: Deprecated`: [search › should rank pages put away as archived or deprecated after all others](../e2e/search.e2e.ts)
- Each page shows once, a database before the page of the same name, and the Notion import's report is left out: [search › should list a page once and leave out pages only their parent matches](../e2e/search.e2e.ts)
- Pages of the same title in one list show as many of their parents as tell them apart: [search › should tell pages of the same title apart by their parents](../e2e/search.e2e.ts)
- The app's commands come from one list and mix in below the pages, as in Notion and Capy, each with the shortcut the app menu gives it, and run as that shortcut does: New page, Open today's page, Save version, Versions, Toggle sidebar, the page's panel and Edit as Markdown, Copy path, the appearance and more: [search › should run the app’s commands from ⌘K, each with its shortcut](../e2e/search.e2e.ts)
- Commands are found by name and by what they show, so "chang" lists Versions first: [search › should find Versions by what it shows, such as "chang"](../e2e/search.e2e.ts)
- The matched letters are bold, a run at the start of a word or the title, never single letters scattered through it, with the last two of each page's parents, and for a match in a page's text the text around it with its blocks joined by " · ": [shell › should bold the letters search matched](../e2e/shell.e2e.ts), [search › should mark the word starts a title matched, never letters scattered through it](../e2e/search.e2e.ts)
- Icons can be images: the icon picker's Upload tab and the cover's Upload… copy one beside the page: [shell › should upload an image as a page icon](../e2e/shell.e2e.ts)
- ⌘J opens today's page, written on its first edit when its repeat hasn't made it yet: [shell › should write today's page on its first edit when ⌘J opens it before its repeat](../e2e/shell.e2e.ts)

## Databases

- A folder with `database.yaml` shows as a table, board, list or gallery, grouped in any of them: [views › should show lists and galleries in groups](../e2e/views.e2e.ts)
- "+" beside the views asks for the layout first and names the view after it: [board › should add a board and move a card to another column](../e2e/board.e2e.ts)
- A board shows a column per group with its option's colour and count, "No Status" first also while empty; dragging a card to another column sets the property: [board › should add a board and move a card to another column](../e2e/board.e2e.ts)
- A multi-select card shows in each of its options' columns, and dragging it out of one swaps that option; the Group menu sorts the columns by name and turns their colours off: [board › should show a multi-select card in each of its columns, sort groups and turn colours off](../e2e/board.e2e.ts)
- Dragging a card within a column, while the view has no sort, saves the order; "New" at a column's foot adds a card with the column's value; a hidden group moves to the drawer at the board's end and shows again from there: [board › should reorder a column, add a card and hide a group](../e2e/board.e2e.ts)
- A press on a card that moves less than 4px opens it, and Escape puts a carried card back: **untested**
- Cells edit like Notion's: text in place, options, dates and relations in pickers, arrow keys between cells: [views › should add and rename properties and edit cells with the keyboard](../e2e/views.e2e.ts)
- Closing a cell's editor or picker, by Enter, Esc or a click outside, leaves the cell selected with the keys in the table, also after the save redraws its rows: [views › should keep the keyboard in the table after a cell edit closes](../e2e/views.e2e.ts)
- A select or status picker opens on the chosen option, so Enter keeps it; Backspace or the chip's × clears it. A row whose new value the view's filter no longer matches leaves the view at once, as in Notion: [views › should keep a select cell’s value on Enter, and drop a row its new value filters out at once](../e2e/views.e2e.ts)
- Space on a selected cell ticks a checkbox and types into a title or text cell, does nothing on other cells, and never scrolls the page, as in Notion: [views › should tick a checkbox and type into a title on Space, never scrolling the page](../e2e/views.e2e.ts)
- Properties are added, renamed, retyped and removed from the column header; renaming a property or an option renames it in every row: [database › should rename a property and an option in every row, changing only those lines](../e2e/database.e2e.ts)
- An option's rename changes the rows and database.yaml together, or neither while database.yaml waits for review: [schema › should rename an option in the rows and the schema together, or in neither](../e2e/schema.e2e.ts)
- A cell edit keeps the frontmatter's comments, order, quotes and lists byte for byte: [database › should keep comments and order byte for byte when a cell or a page property changes](../e2e/database.e2e.ts)
- Options have Notion's tag colours, and the options of one property take different colours: [database › should give two options of a property different colours](../e2e/database.e2e.ts)
- Typing a new option into a multi-select creates it: [views › should create a multi-select option by typing it](../e2e/views.e2e.ts)
- Status options show their group in their dot: an empty ring for to-do, half filled in progress, full when complete: **untested**
- Related pages, also a rollup showing `Name`, are chips with the page's icon that open the page: [lifeos › should show related pages as chips that open the page](../e2e/lifeos.e2e.ts)
- Relations link from both sides: [views › should link relations from both sides](../e2e/views.e2e.ts)
- A view's sort comes from the column header, and an advanced filter of Or groups and status groups from the property picker's foot; a new row gets the values its view filters for: [database › should show rows, filter by view and sort from a column header](../e2e/database.e2e.ts), [views › should filter by status group with Or and add rows that match](../e2e/views.e2e.ts)
- Filter and Sort ask for the property first and add a chip under the tabs, each opening its own editor with Notion's operators per type and ticked options; "+ Filter" adds another, a chip's menu deletes it, the toolbar's icons hide and show the chips while they keep filtering, and a filter waiting for its value hides nothing: [filters › should add filters as chips from the property picker and clear them by chip](../e2e/filters.e2e.ts)
- Sorts show as one chip whose rules take Notion's direction words, drag by their handle to reorder and go with Delete sort: [filters › should sort by chips, change the direction and reorder by dragging](../e2e/filters.e2e.ts)
- An embedded view's chips write its block: [filters › should filter an embedded view by its chips and write the block](../e2e/filters.e2e.ts)
- A date filter's "Is between" picks its two days as a range in the same date picker: **untested**, checked by screenshot
- A column's menu is Notion's: the name, Edit property, Change type, Filter, Sort, Group, Hide, Wrap content, Insert left and right, Duplicate and Delete: [properties › should wrap, insert, duplicate, hide and delete from a column header](../e2e/properties.e2e.ts)
- Edit property lists the options to open, recolour from Notion's ten colours, rename, delete and drag into order: [properties › should colour and reorder options in Edit property, like Notion's](../e2e/properties.e2e.ts)
- Add a property takes a name and a type from a grid with icons, and Enter takes the type typed: [properties › should add a property from the type grid, Enter taking the type typed](../e2e/properties.e2e.ts)
- A row opens in a side peek beside its view, editable, marked in the table; ↑ and ↓ move through the view's rows and Escape closes it: [peek › should open a row in a side peek, edit it, move with the arrows and close with Escape](../e2e/peek.e2e.ts)
- The side peek is a panel of its own beside the page's, as rounded and shadowed, with the window's background between them. Dragging the gap sets its width, kept per device, never narrower than 360px nor leaving the page under 420px; another row's name swaps what it shows, and closing it gives the page the whole width again: [peek › should show the peek as a panel of its own that resizes, swaps and closes](../e2e/peek.e2e.ts)
- The peek's switch saves a center peek or the full page as the view's way to open rows, and ⌘-click opens the full page in a tab: [peek › should switch to a center peek for the view and open a full page with ⌘](../e2e/peek.e2e.ts)
- A row's formulas and rollups show with it as the peek moves, from the values its view fetched, until the row's own read answers; the row the pointer rests on loses its hover and Open once the peek moves on, until the pointer moves: **untested**
- A row named by a date, such as `2026-11-29`, shows as the date in tables, lists, boards, galleries and the peek alike: **untested**
- Changes in the table reach `database.yaml` 400 ms later, rewriting only `views:`: **untested**
- A database's page uses the panel's whole width with even padding, its title and table starting at the same edge; an embedded view stays in the page's column: **untested**
- Columns take a width by type, checkboxes and numbers narrow, options, dates and links medium, text and relations wider, and Name fits the longest title first fetched, between 160 and 320px, then keeps that width while rows scroll in or sort: [database › should fit the Projects columns at a 1280px window without scrolling](../e2e/database.e2e.ts)
- The header row sticks to the top of the page while a table's rows scroll under it: [big-database › should keep the header in view and the columns as wide while the rows scroll](../e2e/big-database.e2e.ts)
- A table wider than its space scrolls sideways with the Name column pinned, a soft shadow at its edge while scrolled and the right edge fading while there is more: [database › should scroll a wide table sideways with the Name column pinned](../e2e/database.e2e.ts)
- An embedded table wider than the page's column scrolls sideways inside it with all its columns, its scroll bar showing, like Notion's inline tables: [blocks › should scroll a wide imported database sideways in an embed and say why a view fails](../e2e/blocks.e2e.ts)
- Links show their site, the whole address on hover, and long values fade out at the cell's edge: **untested**
- A big table renders only the rows and columns near the visible part and scrolls like a short one: [big-database › should open, scroll to the end, edit, sort and filter 1,500 rows](../e2e/big-database.e2e.ts)
- A view that doesn't fit, such as one naming a property the database doesn't have, shows without that part and a notice saying why: [schema › should show a bad view's problem in the view and refuse an agent with the same reason](../e2e/schema.e2e.ts)
- A row page lists its properties in Notion's 34px rows with Add a property, then a hairline rule 16px above the page's text: see the rule under "Other blocks"
- The properties keep one order, the database's own then the reverse sides of relations by the linking database, and every empty one says Empty, rollups too: the order is held by `schema::tests::reverse_sides_keep_one_order_across_loads` in Rust, the rest is **untested**
- A row changed outside Kioku locks its cells until the change is reviewed: [safety › should lock the cells of a row that changed outside Kioku](../e2e/safety.e2e.ts)

## Dates

- A range shows in the calendar as one light band from its start to its end, rounded only there, with the two ends filled: **untested**, checked by screenshot
- One date picker everywhere, in cells, a row page's properties, filters and date mentions: a field that reads typed dates (`today`, `next fri`, `in 3 days`, `dec 2`, `2026-12-02`, `2.12.2026`), a calendar of six weeks from Monday with Today and ‹ ›, End date for a range, Include time, and Clear: [dates › should pick a day, read a typed one, include a time and clear it](../e2e/dates.e2e.ts)
- While End date is on, after the start is picked the range to the hovered day shows tinted: [dates › should set a weekly review's week as a range](../e2e/dates.e2e.ts)
- Arrow keys move between days, Page Up and Down between months, Enter picks and Esc closes: **untested**
- `@` opens the mention menu: Today, Tomorrow and Yesterday, the day typed text means (`@next fri`, `@dec 2`), then pages; a date mention is a muted chip that opens the picker: [dates › should mention today and pages with @, and change a mention in the picker](../e2e/dates.e2e.ts)
- A date mention's picker opens at its chip, below it or above when there is no room, and Esc, Enter or a click outside closes it with the caret right after the chip: [dates › should open a mention’s picker at the chip and put the caret right after it on close](../e2e/dates.e2e.ts)
- A picked mention or link is followed by a space, which a space typed next takes the place of, so the text has one: [dates › should keep one space after a mention when the next word starts with one](../e2e/dates.e2e.ts)
- In a page under `Templates/`, Today writes `@{{date:iso}}`: **untested**

## Templates

- The menu next to New lists `Templates/<database name>/` with the default marked, "Empty page" and "New template", and each template's ⋯ sets it as the default, edits, duplicates, deletes or repeats it: [templates › should list templates next to New and set the default](../e2e/templates.e2e.ts), [templates › should set how a template repeats](../e2e/templates.e2e.ts)
- A template opens as a page with a banner, "You're editing a template in Daily", and the database's stored properties as presets: [templates › should show a banner and the presets while editing a template](../e2e/templates.e2e.ts)
- A row page with no text offers the templates under its properties: [templates › should start an empty row from a template](../e2e/templates.e2e.ts)
- Repeating templates make today's or this period's page once, when the workspace opens, at the next due moment and when the window gets focus: [templates › should make today's and this week's pages once when the workspace opens](../e2e/templates.e2e.ts)
- As in Notion, New from a template titled @Today names the page by its day and dates it, and an imported daily database's @Today template repeats, so ⌘J opens the day's page: [templates › should start the day from an imported @Today template, with ⌘J and New](../e2e/templates.e2e.ts)
- Each day's page links to its week's page, which is made when it's missing and named like the person's other weeks, such as "23.11 - 29.11". Notion's own template leaves the link empty for an automation or the person to fill, checked in Notion on 30 November 2026: [templates › should link the day to its week, making the week's page named like the others](../e2e/templates.e2e.ts)

## Trash

- Trash is a row at the sidebar's foot, above the sync line, opening a popover beside it like Notion's, also from ⌘K: a search field, the deleted pages newest first, and a note that versions keep every page saved before it was deleted: [trash › should list a deleted page, find it, restore it and delete another forever](../e2e/trash.e2e.ts)
- A page is listed at once when it is deleted, by the person, an agent or another app, and stays listed after its version: [trash › should list a deleted page, find it, restore it and delete another forever](../e2e/trash.e2e.ts), the agent and the other app by `trash::commands` tests
- Each row is the page's title over where it was and when, "Trips · 2 days ago", with who deleted it when an agent did and how many pages went with it; a page deleted with its parent is part of the parent's row: [trash › should restore a page whose folder is gone at the top level](../e2e/trash.e2e.ts), the grouping by `trash::list` tests
- Search narrows the list by title or where it was, keeping the newest first: [trash › should list a deleted page, find it, restore it and delete another forever](../e2e/trash.e2e.ts)
- Restore brings the page back with what went with it, as it was deleted, and opens it, as in Notion: [trash › should list a deleted page, find it, restore it and delete another forever](../e2e/trash.e2e.ts)
- A page whose folder is gone comes back at the top level and the toast says so, as Notion adds a page whose parent is deleted to the private pages: [trash › should restore a page whose folder is gone at the top level](../e2e/trash.e2e.ts)
- Delete forever asks first in the row, then takes the page off Trash on this Mac; history keeps its versions: [trash › should list a deleted page, find it, restore it and delete another forever](../e2e/trash.e2e.ts)
- A row opens its deletion in the review tab, where the page reads as it was, as a click in Notion's Trash opens the page read-only: **untested**

## Settings

- Settings is one large dialog like Notion's, its sections listed on the left: Preferences, Workspace, Sync and About. ⌘,, the app menu's Settings…, the workspace menu and ⌘K open it, and Escape closes it. Its words need no git: "Saved in the workspace", "Your name on versions": [settings › should open with ⌘, and ⌘K, and keep the theme on this device](../e2e/settings.e2e.ts)
- Shortcuts read as macOS menus write them, "⌘," for Settings, in ⌘K too: [settings › should show ⌘, as Settings’ shortcut in ⌘K](../e2e/settings.e2e.ts)
- Preferences, like Notion's, groups the person's settings on this device: the theme and wrapping code; Start week on Monday, on by default, which the date picker's calendar and a new weekly repeat's day follow; and Open on start, the last workspace or the open screen to choose one: [settings › should open with ⌘, and ⌘K, and keep the theme on this device](../e2e/settings.e2e.ts), [settings › should start the calendar’s week on Sunday once Start week on Monday is off](../e2e/settings.e2e.ts), Open on start **untested**
- A workspace remembered from before that was moved or deleted opens the open screen without an error, and leaves the recent ones; a command-line word, such as `serve`, is never taken for a folder: [startup › should show the open screen, without an error, when the last workspace is gone](../e2e/startup.e2e.ts), the arguments by `workspace::commands` tests
- The workspace's name is saved in `kioku.yaml` on Return or when the field loses focus, keeping the file's other lines, and the sidebar shows it: [settings › should name the workspace in kioku.yaml](../e2e/settings.e2e.ts)
- The folder has Reveal in Finder. The name versions are saved under is kept on this device for this workspace: **untested**

## Changes and versions

- The sidebar's Versions tab, or ⇧⌘G, or a changes line in its foot, shows source control like VS Code's; the tab stays until the person switches back, and a page's row in Home has a dot while it has a change not in a version: [pages › should save typing to disk and into a version](../e2e/pages.e2e.ts)
- The Versions tab is always the whole workspace, showing Changes or History at the tab's whole height under a title like Home's, "Changes 4" or "History". The title's end holds one quiet link to the other part, "History" or "Changes 4", so waiting files show from History too, and its ⋯ on hover: [versions › should list every change with who made it, and count them in its title](../e2e/versions.e2e.ts)
- The tab opens on Changes while there are changes, else on the part chosen last, kept per device; ⇧⌘G always lands on Changes: [versions tab › should open on Changes while there are changes, else on the part last chosen](../e2e/history.e2e.ts)
- Changes lists every file not in a version yet as VS Code's tree, folders first and compacted, each with its icon, title, who changed it and what happened to it in words, New, Edited, Deleted or Renamed, as Notion's page history says it: [versions › should list every change with who made it, and count them in its title](../e2e/versions.e2e.ts)
- Only agents and outside changes show an avatar, never your own: [versions › should show status in words, no avatar for your own change, and Save version without hovering](../e2e/versions.e2e.ts)
- A version's name uses the same words as Changes, new pages first: "New Shopping list, edited Garden plan": [versions › should name a version with the words Changes uses for its pages](../e2e/versions.e2e.ts)
- A database's change is named by the database, "Daily Tracking properties and views" in Changes, "Changes: Daily Tracking" on its tab and the database in its breadcrumb, never its `database.yaml`. A change's tab closes once the change is in a version or discarded elsewhere, rather than staying empty. Discarding a new page asks first, since it deletes the page, so a double click on the next row's Discard can't take it: [versions › should name a database's change by the database, close a saved change's tab and ask before discarding a new page](../e2e/versions.e2e.ts)
- A renamed or moved page is one change, old name → new name, its review showing the old title struck through and only what its text changed; Discard renames it back, links too, with Undo, and its version reads "Renamed Garden plan to Garden notes": [versions › should show a rename as one change from the old name to the new, and discard it back](../e2e/versions.e2e.ts)
- A deleted page comes back from Changes' Discard as it was deleted, after the delete's toast is gone. One made today that was never in a version isn't a change to the last version, so Changes leaves it out and it comes back from Trash: [safety › should bring deleted pages back as they were deleted, once the toast is gone](../e2e/safety.e2e.ts)
- On hover a file offers Open page and Discard, with Undo in the toast. Above the files, the next version's name and Save version (⌘S) show while you have changes, and the title's ⋯ holds Discard all behind a confirm and Version settings: [versions › should make a named version with ⌘S](../e2e/versions.e2e.ts)
- With nothing to save, Changes says "All saved" and when the last version was made, and the title's History link leads to it: [history › should say all is saved after ⌘S and lead to the new version in History](../e2e/history.e2e.ts)
- History lists the workspace's versions newest first under a header per day, "Today · 3 versions", "Yesterday" or "17 Oct", the year only for another year. Each version is its message over who made it, "you", the person, or the agent with its avatar, the time and how many pages it holds, "2 pages", counting pages and databases and not the images beside them, so every version counts in one unit. There is no graph line or branch lane; the branch shows on the newest version when it isn't the main one: [history › should show versions under their day, with who made them and their file counts](../e2e/history.e2e.ts), [watcher › should show versions and branches made outside the app](../e2e/watcher.e2e.ts)
- A version opens in place, by click or →, into its files as Changes draws them, each opening its change against the version before, with Compare with now and Restore; ↑ ↓ move, ← folds and goes to the parent, as in VS Code's trees: [history › should show versions under their day, with who made them and their file counts](../e2e/history.e2e.ts)
- Runs of three or more versions by one person within a day fold into one row, "4 versions by you", that opens in place; a day shows 20 rows, then "Show 14 more": the folding is held by `history-days.test.ts`, the rest is **untested**
- History loads 50 versions, then 50 more as the list nears its end, with no limit on how far back: [history › should load older versions as History scrolls, past the first 200](../e2e/history.e2e.ts)
- A version counts all its pages, also a big import's, and opens with the first 100 files and Show N more: [history › should count every file of a big import and list them all](../e2e/history.e2e.ts)
- A day starts with its header on a light band, which sticks while the day scrolls, and ends with a gap before the next, with no rules between. With no versions History says "No versions yet. Save one with ⌘S.", and a first load that takes longer than 150 ms shows skeleton rows: **untested**
- There are no captions: parts say what they hold by their names, and buttons by their tooltips: **untested**

## Review

- A file opens its change in the review tab, like VS Code's diff editor: one tab after the page it was opened from, reused for the next file; ⌘-click opens another: [agents › should open an agent edit as the page, with who made it in the header](../e2e/agents.e2e.ts)
- The top bar shows Folder › Page › Changes, and on its right Page or Markdown (kept per device), who changed it as avatars with when and their reasons on hover, the actions, and Close: [agents › should open an agent edit as the page, with who made it in the header](../e2e/agents.e2e.ts)
- Page mode reads as the page, with new words highlighted, removed words small and struck through, a block whose formatting or kind changed tagged "Changed", removed blocks as a slim marker, and a bar in the margin in the colour of who made the change: [review in the page › should show a change through the editor, read-only, with its marks and Discard per part](../e2e/review.e2e.ts)
- A nested item removed from a list item that stays shows as its own struck line, indented under its parent with its bullet, not joined onto the parent's words: [review in the page › should show a removed nested item as its own struck line under its parent](../e2e/review.e2e.ts)
- With more than one change, each has Discard on hover: [agents › should discard one of several changes in the review](../e2e/agents.e2e.ts)
- Markdown is a unified or side-by-side line diff with old and new line numbers: [agents › should show the line diff in Markdown with old and new line numbers](../e2e/agents.e2e.ts)
- A changed ` ```kioku-view ` block or `database.yaml` reads in words, one change a line, such as "Property “Mood” added", or "View “All books”" with "Filter added: Status is Reading", with the YAML behind Show YAML: [agents › should say what changed views do, with their YAML one click away](../e2e/agents.e2e.ts), [versions › should say a database’s change in words, a filter or a property at a time](../e2e/versions.e2e.ts)
- The workspace's settings are "Workspace settings", never `kioku.yaml`, and their change reads "Favorites changed" with the pages added or removed, "Sidebar order changed" or the new name. A page's `order:` reads "Sidebar order changed" too: [versions › should say a change to favorites or the sidebar’s order in words, never as kioku.yaml](../e2e/versions.e2e.ts)
- A page's properties show as the page shows them, as in Notion's page history: "Status: Done → Reading", a link by its page's title and a date as "30 Nov 2026", its icon as Icon, never its frontmatter. Empty blocks aren't marked and show no placeholder: [history › should show a version’s properties as the page shows them, not its frontmatter](../e2e/history.e2e.ts)
- A version of a page shows the page as it was against the version before, or with Compare with now against the page today, with Restore, which writes the version's text as your edit, with Undo in its toast: [history › should show the page at a version, against the one before or against now](../e2e/history.e2e.ts), [history › should restore a version as an edit of yours to save](../e2e/history.e2e.ts), [history › should undo a restore from its toast](../e2e/history.e2e.ts)
- A page's changes show between its unchanged blocks as the page has them, each part as tall as its text, without gaps: [history › should show a one-line change between its unchanged blocks without gaps](../e2e/history.e2e.ts)
- A change made outside Kioku shows on its page in place, read-only, and is kept or discarded as a whole there and in the review: [review › should show an outside edit for review and keep it](../e2e/review.e2e.ts)
- Close, ⌘W, Discard and Keep close the review tab and go back to the tab that opened it, leaving the sidebar's tab as it was: [history › should close the review tab with Close and ⌘W, keeping the Versions tab](../e2e/history.e2e.ts)
