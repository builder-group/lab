# The editor

How pages are edited: the editor kernel on ProseMirror, how it reads and saves through the Markdown engine, takes outside changes, shows a page as text, and the chrome around its blocks. How blocks are declared is [blocks](../blocks.md); the behaviors it keeps are [behavior](../behavior.md). Part of [architecture](../architecture.md).

Pages are edited by the editor kernel, `src/modules/editor`, Kioku's own layer straight on ProseMirror, see [the decision](../decisions/editor-kernel.md). Its folders are its concepts:

- `spec/`: the block core, the block specs, the registry that looks them up, and all a block may import; `blocks/` the built-in blocks, one folder each
- `model/`: the schema, reading the engine's tree, writing the edit tree, applying a save's answer and outside changes
- `view/`, `inline/` and `state/`: how blocks and inline nodes draw, and view state outside the file, such as open toggles
- `ops/`: block operations, keys and web links
- `chrome/`: the block chrome, the `/` menu, the selection toolbar, link cards and page search
- `clipboard/`: what a copy writes and how a paste reads other apps' HTML
- `markdown/` and `file-text/`: the engine's shapes and calls, and a page's or database's file as text for text mode
- `line/`: one line of text on the kernel's inline nodes, such as a page's title

## The document

One `block` node serves every kind of block, holding its first line (`line`, rich text), its code, an atom or a table, then optionally a `group` of nested blocks. The kind is an attribute, so moving, nesting, selecting and dragging are one code path for list items, toggles, callouts and quotes alike. Which kinds may hold blocks comes from their specs, limited to the forms Markdown can nest under. Lists exist only in the file: consecutive items are sibling blocks. A table is a node of rows of cells, each cell a line of rich text.

A block the kernel has no spec for, such as raw HTML, is a `source` block: it shows its bytes, moves like any block and is written back as it was. Page links, date mentions and inline equations are inline nodes, Notion's colors and highlights are marks, and inline forms the kernel doesn't edit are atoms kept as written. A page link holds its target, heading and label, and a date mention its first and last day, as the engine read them, and the engine writes them back, so the window never splits or joins their text; `[[…]]` typed by hand becomes a link once the engine has read it. Blocks with React parts render them through `BlockPortals` once they come within a screen of the visible part of the page, see [parts](../blocks.md#parts).

## A line

A page's or database's title is the same kernel on a schema of one line, `lineSchema`: text, date mentions and page links, the nodes the workspace format's [titles](../../crates/kioku-format/SPEC.md#4-titles) hold, with the text's node views, `@` and `[[` menu and typed links, and no marks. A [text property's value](../../crates/kioku-format/SPEC.md#5-frontmatter) is such a line too. `line/LineEditor` is its one editor, wherever a line is typed: a page's or database's title, its name in a table's Name cell, on a card or a list's row, for a new card, in the sidebar's rename and under the page's crumb, and a text property. The modules use it through `links`: `LineField` gives it the workspace's pages to link, `TitleField` is it as a title, which renames what it names once left, `TypedLine` is one typed in place, which ends once, by a key or by leaving it, and `LineText` draws one that isn't typed, from the same pieces (`line/line-pieces`). It reads the line's inline nodes as Rust parsed them (`read_page_file`'s `title`, and `page_titles`' `written` for a database and a page that isn't open), and a rename sends them back as the edit tree's, which Rust writes into `title:` and names the file by (`retitle_page`). A text property's line is read and written by `read_property_texts` and `write_property_text`, through the workspace's `PropertyTexts`, which asks Rust for every value on screen at once and only for those with an `@` or `[[`. Where a title shows as text, in the sidebar, tabs, search and links, the window shows its words as Rust gives them (`page_titles`), so it never reads a title's syntax.

## Reading and saving

The kernel never parses or writes Markdown; `kioku-markdown` does both, through the `parse_page` and `serialize_page` commands, and the page saves through `save_page`, so every write keeps the merge and trust rules of [writing files](writing-files.md). Blocks the kernel makes, typed or pasted, are new nodes the engine writes. A change Rust writes in the page, such as Move to's or a synced block's, comes back as the page's new text, which the kernel takes as one step of its history (`receiveStep`).

- **Reading** builds the document from the engine's tree. Every block and line keeps its byte span and the revision of the text it refers to, and every inline piece of a line an `origin` mark: where it stood and the form it was read as.
- **Saving** builds the engine's edit tree once typing pauses. A block that is still the node read or saved last is sent as its span, at any depth, so its bytes are copied: ProseMirror keeps an untouched node the same object through every edit around it. A changed block is written out naming its origin, with its untouched children kept; a changed table sends its untouched rows as spans, so an edited cell rewrites only its row. The engine runs its write guard before it answers, so a bug can't change a block the person didn't touch.
- **The answer** gives every block's new span, which the kernel takes into the document in one step outside the undo history, mapped past typing done meanwhile, without parsing the new text. Lines, rows and cells have views of their own, so a save changing their bookkeeping redraws nothing.
- **Bytes and revisions.** The engine's spans count UTF-8 bytes and JavaScript strings UTF-16 units, so every slice by a span goes through one helper. Spans count only for the text they were read from, so a node undo brings back from before a save is written out rather than copied from where it used to be.
- **A refused save** means the document's spans no longer fit the text, whichever bug broke them. The engine refuses an edit tree naming one origin at two depths, and an answer whose places its output doesn't read as, at the save that would make them. The kernel then recovers once, inside the same save: it reads the page again (`PageCx.bodyOnDisk`, which writes the page's last typing first), matches its blocks to the document by what they show rather than by their spans, ties the blocks the person didn't change to the new spans without moving anything, writes the person's edits out new, and saves again. Where the page on disk changed the same blocks, the person's text stays and the save merges it as any typing's, see [writing files](writing-files.md). A save refused again is told once, and the edits stay for the next change to save.

## Outside changes

An agent's write, another app's or git's reaches the open page as a `FilesChanged` naming it. The page's `PageCx` writes what the editor reported, so `save_page` merges the person's typing with the change on disk, reads the file and hands its body to the editor's `receive`. Its other reasons to read again, such as an undo or a refused write, take the same path, one read at a time.

`receive` works out per top-level block what changed, between the blocks of the text the editor last read or saved, the blocks of the new text, and the editor's blocks with whether the person changed each since:

- A block the new text keeps stays the same node, with its spans moved, also when the person typed in it.
- A block the new text changed, removed or added is replaced in one step outside the undo history, unless the person changed blocks in the same place.
- Where both changed the same blocks, the person's text stays and the next save merges with the change, the typing taking those lines, which the page tells in a warning.
- An empty line the file doesn't hold, one at the end of the page or of a block ([empty lines](../../crates/kioku-markdown/SPEC.md#22-the-block-tree)), is the editor's alone, a block the person made since, so it stays where it is.
- Where the new text only gave a block the person is typing in an anchor, the block keeps the typing and takes the new reading's origin, so the next save writes both. Rust gives anchors with the page's saves held (`holdSaves`) from when it takes the block's place until the editor took what it wrote, since a save in between would merge the typing over the anchor's line.

While an IME composes, the text waits, for up to a minute. ⌘Z undoes only the person's typing, never an agent's or another app's, whose change is taken back through review's Discard. A change from outside the app, applied to an open page, tints the blocks it brought for a moment, unless it brought many, as a rewrite or a pull does. A rename of the person's own that rewrites links here tints nothing.

## Text mode

A page's tab can show its whole file as text instead of its editor, and a database's its `database.yaml` instead of its views, in CodeMirror 6, see [CodeMirror for text mode](../decisions/codemirror-for-text-mode.md). The mode belongs to what shows in the tab, kept while the window is open; the side peek has none.

- Entering writes the editor's typing, reads the file and shows the text as it is; leaving writes the text's typing and hands the file to `receive`, so blocks whose bytes didn't change keep their nodes. The editor stays mounted, hidden, meanwhile.
- Nothing is parsed or written on the way in or out, so the bytes stay as they are, `\r` included. Typing saves through `save_page` as the editor's does, and outside changes arrive as a line diff outside CodeMirror's undo history, so the selection stays unless its own lines changed. The text stays editable while they arrive.
- A database's text is a `PageCx` of its `database.yaml`, so it saves and merges as a page's does. YAML that doesn't read, which the write refuses, stays typed and waits as any typing a write couldn't land, told by a bar in the mode (`$problem`) instead of a toast, and kept past the mode (`OpenPages.keepTyping`). A new `title:` renames the folder once the mode is left (`name_by_title`), since each save of the typing may hold half a title.

## Tables

Tables are edited cell by cell, as Notion's simple tables, with a grip over the hovered column and row for their menus and `+` bars to add one. Shift+Enter breaks a cell's line, which the file writes as `<br>`. Cells selected whole are a ProseMirror selection of their own, `CellSelection`, which takes the place of any text selection across cells, so copying, clearing and formatting them go through the same keys as text. A column's alignment shows through a style rule for its table, since styles on the cells would read back as an edit. A table whose rows hold more than their cells, which writing its cells back would drop, is read as its source instead and edited as Markdown.

## Review

The review renders each part of a change through the page's editor, read-only. A changed part's editor gets the part's text before the change and marks what changed: new words highlighted, removed ones struck through, "Changed" for formatting, removed blocks behind a marker. The parts and Keep and Discard per part are the review's own, see [source control](source-control.md#in-the-window).

## Files and the clipboard

- **Files** pasted, dropped, from Finder too, or uploaded are saved beside the page through `add_file_bytes`, after Rust says how their size stands with the backup, and go in as the first block whose spec accepts them: an image, a video, audio, a PDF, or a file row. The window turns Tauri's drag and drop handler off so Finder's drops reach the page.
- **A paste** is read first match first: files become blocks; in code, plain text; in a table cell, copied cells, else plain text; a page's copied link a page link; a web address alone a link; text copied in this window with everything it had; Markdown from Kioku's copied blocks or Notion; a web page's HTML; and plain text with more than one line as Markdown. Markdown is read by the engine as a file would be, so pasted blocks are new to the page.
- **Other apps' HTML** becomes the editor's blocks from its structure and text only: the HTML is parsed with `DOMParser`, which runs no script and loads nothing, and its text with ProseMirror's parser into the editor's schema, so styles, attributes, scripts, forms, embeds and links other than `http`, `https` and `mailto` never reach the page. The blocks are new, so the engine writes them as it writes typing, escaping what would read as syntax.
- **A copy** writes plain text and HTML, as Notion's does. Selected blocks write their Markdown as the file has it, which a paste in Kioku reads instead of the HTML.
- **Web links** typed or pasted take a link mark that the engine writes as the bare address where it reads back as one. A click opens a link through Rust, which takes only web, email and phone links.

## View state

Which toggles are open is kept by key, per page, by workspace and path, on the device, never in the file: a toggle's key is its kind, its first line's text and how many like it come before it in the same place, so a toggle an outside change replaced is found again. A new toggle opens, and the others show as they were last left on this device.

## Chrome

The chrome is the editor's own UI around blocks, each part a ProseMirror plugin with state its React popup reads:

- **The `/` menu** and **the selection toolbar** list the block specs through one catalog, one entry per menu id, and run a picked entry through the spec it came from.
- **Page search** is what `[[` and `@` open, listing pages and dates; **the link card** shows under a web link the pointer rests on; **the page preview** says which page link the pointer rests on, for the page module's card, which Rust's glimpse of the page fills; and **Paste as** offers a mention, the address, or a block whose spec reads a URL, such as a bookmark or an embed.
- The popups place themselves inside the content area, so they never cover the blocks they act on, the title, the sidebar or the top bar. What they need from the page module, such as its page search and link picker, comes through `TBlockChromeHost`, so the editor imports no module.

**The block chrome** in `chrome/block/` is put together by `BlockChromeCx`, which wires its parts, each with one job. Each takes the context they share, `TBlockContext`, with the editor and its frame, the blocks' specs, the selection, the history and the page around the editor, and besides it only the parts it hands work to:

- `BlockSelection`: the blue selection of runs of blocks
- `BlockHistory`: the blocks to select again on undo and redo, and, for a block's Move to and Turn into Page, the change on the other page that the editor's step takes back and does again
- `BlockGutterCx`, `BlockDragCx` and `PagePressCx`: the hover gutter, dragging blocks by the handle and files from Finder, and presses around the text with the selection rectangle
- `BlockMenuCx`, `BlockActions` and `BlockKeys`: whether the block menu shows, what the menu, keys and toolbar do to blocks, and the keys

Where the gutter sits, where a drop lands and what a rectangle selects are rules over the blocks' boxes, `TBlockLayout`: the view measures them in the window, and unit tests lay a page out by hand.

## Performance and tests

The editor's performance budgets, its unit tests against the engine's answers and the dry run over real pages are in [testing](../testing.md).
