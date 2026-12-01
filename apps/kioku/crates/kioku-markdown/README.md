# kioku-markdown

Kioku's one Markdown engine. The index, MCP, link rewriting and the editor read and write pages through it, so they agree on what a page holds. It parses a page into a tree of generic blocks and inline nodes, each with its byte span in the page, and writes the editor's tree back so that a save changes only what the person changed. It does no I/O and keeps no state.

```rust
let text = "- [ ] Pack for [[Lisbon]] @2026-12-02\n";
let document = kioku_markdown::parse(text);
let facts = kioku_markdown::extract(&document);

assert_eq!(facts.links[0].target, "Lisbon");
let span = facts.dates[0].span;
assert_eq!(&text[span.0..span.1], "@2026-12-02");
```

It's built on [comrak](https://github.com/kivikakk/comrak), unpatched.

## Grammar

The grammar is fixed. Blocks extend it by name, never by syntax, and the crate gives no meaning to any name.

- CommonMark and GFM: paragraphs, headings, lists, to-dos, quotes, code, tables, rules, strikethrough, autolinks and raw HTML, which is kept as written. Footnotes and other extensions stay text.
- YAML frontmatter between `---` lines at the start of the page, returned as raw YAML.
- Callouts, GitHub's and Obsidian's: `> [!note] Title {icon=🌱 background=red}`. Any kind is read, along with `|metadata` and a `+` or `-` fold.
- Directives: `:::name Title {attrs}`, Markdown, then `:::`. The title is inline Markdown and may hold colons. `:::name{attrs}` works without a title. A toggle is `:::toggle Title`, and a toggle heading `:::toggle Title {level=2}`.
- Fences: ` ```kioku-name ` with YAML inside, for blocks configured by settings only. Any other fence is code, ` ```mermaid ` included.
- Math: `$…$` and `$$…$$` inline, by Pandoc's rules, so `$5 and $10` stays text; `$$` lines around a block.
- Inline forms: `[text]{attrs}`, `==highlight==`, `<u>underline</u>`, `[[Page]]`, `[[Folder/Page#Heading|label]]`, `![[embed]]`, and date mentions `@2026-12-02`, `@2026-12-02T09:30`, `@2026-11-23/2026-11-29` and a template's `@{{date:iso}}`.
- `{attrs}` after a space at the end of a paragraph's, heading's, callout's or directive's first line, with list items and quotes taking theirs from their first paragraph. Attributes are Pandoc's `key=value key="quoted" .class #id`; braces holding anything else, such as `{5}`, stay text.

Kioku's syntax only counts where it's written as itself: `\[x]{color=red}` and `\@2026-12-02` stay text, and nothing in code, math or HTML is read.

### Nesting directives

Directives nest like code fences: each outer fence is longer than the ones inside it.

```md
::::toggle Outer
:::toggle Inner
Deep
:::
::::
```

A closing fence closes the outermost open directive whose opening fence is no longer than it, with everything inside. So fences of the same length don't nest: in `:::toggle A`, `:::toggle B`, `:::`, `:::`, the first `:::` closes A and B, and the second is text. A fence without a name is always text, so a stray `:::` never swallows the rest of the page. A directive that is never closed runs to the end of its container, with `closed: false`.

Directives work inside list items and quotes, with those containers' prefixes on every line.

## API

- `parse(text) -> Document`: the frontmatter and the blocks.
- `extract(&Document) -> Extract`: page links, date mentions, headings, and the directives and fences used, each with its span.
- `outline(&Document) -> Vec<Heading>`: the headings in page order at every depth, Markdown's and directives with a `level` attribute from 1 to 6, as a toggle heading is, by their titles.
- `search_text(&Document) -> String`: the page as plain text for full-text search, one block per line: text without syntax, code and math as written, HTML without its tags, and no frontmatter or ` ```kioku-name ` fences.
- `parse_inline(text) -> Vec<Inline>`: one line of inline Markdown, as titles are read.
- `plain_text(&[Inline]) -> String`: inline nodes as the text a reader sees.
- `serialize(&EditDocument, original) -> Result<Output, SerializeError>`: the editor's tree written over the page as it was read, see [Writing](#writing).
- `check(original, output, changes) -> Result<(), GuardError>`: the write guard, see [The write guard](#the-write-guard).
- `EditDocument::untouched(&Document)`, `EditBlock::keep`, `EditBlock::written`, `EditNode::from_block` and `EditInline::keep` / `written`: edit trees from a parsed page.

All types are serde types. In JSON a node is an object with a `type`, its `span` as `[start, end]`, and its fields.

### Spans

Spans are byte offsets `[start, end)` into the text as given, with a BOM, CRLF line endings and tabs left in place. A block's span starts at its first byte, such as a list item's marker or a callout's `>`, and ends with its last line, without the line ending. Lines after the first hold their containers' prefixes, `> ` or a list item's indent.

- Inline text holds the meaning, escapes and entities read; its span holds the source.
- Code, fences and math have `source`, the lines between the fences, and `text`, without fences and prefixes.
- A list item has `indent`, the columns from its marker to its blocks (2 for `- [ ] task`, 4 for `10. `), and `lead`, the spaces before its marker beyond its container's prefix, as for a list written four spaces in under `- `.
- Bytes between sibling nodes belong to no node: blank lines, link reference definitions, the spaces before `{attrs}`, the trailing spaces of a hard break, a line's prefix after a soft break. The serializer reads them from the original page, so the tree doesn't carry them.

### Blocks

`paragraph`, `heading`, `item`, `quote`, `callout`, `directive`, `code`, `fence`, `math`, `table`, `rule` and `html`.

Lists exist only through their items: consecutive items with the same `list.span` form one list, so two adjacent lists that differ only by marker stay two. An item's first line is its first child block; a to-do has a `task`.

## Writing

`serialize` takes the editor's tree and the page as the editor read it, and returns the new text:

```rust
let original = "# Plans\n\n- Tent\n- Stove\n";
let document = kioku_markdown::parse(original);
let mut edit = kioku_markdown::EditDocument::untouched(&document);
// The person added a to-do after the list
edit.blocks.push(serde_json::from_str(
    r#"{"type": "item", "list": "bullet", "task": false,
        "children": [{"type": "paragraph", "content": [{"type": "text", "text": "Matches"}]}]}"#,
)?);
let output = kioku_markdown::serialize(&edit, original)?;
kioku_markdown::check(original, &output.text, &output.changes)?;
assert_eq!(output.text, "# Plans\n\n- Tent\n- Stove\n- [ ] Matches\n");
```

### Guarantees

- **Untouched pages come back byte for byte**, however much of the tree is sent: kept spans, containers written with kept leaves, or every node written out in full with its origin.
- **A kept node's bytes are copied.** When it moved into another container, only its line prefixes change: `> ` added or removed, an item's indent shifted. Blocks that stood together keep their indents relative to each other, so items moved out of a list Notion indented four spaces line up in their new list.
- **The bytes between two nodes that stood next to each other are copied**: blank lines, link reference definitions, the spaces before `{attrs}`, a line's prefix after a soft break, a quote's trailing `>`.
- **A written node keeps its origin's formatting where it still fits**: its list marker and checkbox spacing, a heading's `#`s and closing sequence, a fence's length and info string, a callout's `[!NOTE]`, an emphasis's `_` or `*`, a link's destination, and the original bytes of every inline node whose value didn't change.
- **New nodes match their neighbors**: a new list item takes the marker, numbering, lead and tightness of the items around it.
- **A written node is meant to read back as itself.** Text is escaped where it would read as syntax, and a node known not to fit, such as a page link whose target holds `]]`, is refused with `SerializeError::Unwritable` instead of being written wrong. Nothing reads written nodes back at save time, so a case the escaping rules miss, such as emphasis whose text starts with a space, is written as it comes. The write guard protects everything around it.
- **Every kept span is checked**: a span that isn't a node of the original page is refused with `SerializeError::UnknownSpan`.
- `Output.blocks` holds every block's new span in the shape of the edit tree, kept blocks' children included, so the editor can update its references without parsing again. They equal what `parse` reads from the output.
- `Output.changes` lists the ranges of the original replaced by ranges of the output, in order; every other byte is unchanged. A written block without children counts as changed even where its bytes were copied.

### The payload

An `EditDocument` is the whole page. Nodes the person didn't touch are `{"span": [start, end]}`, a block or inline node of the original page by its span, and nothing else. Changed and new nodes are written out with a `type`, and may name the node they were read as in `span`, their origin:

```json
{
  "frontmatter": { "span": [0, 24] },
  "blocks": [
    { "span": [26, 33] },
    {
      "type": "item",
      "span": [35, 52],
      "list": "bullet",
      "task": true,
      "children": [
        {
          "type": "paragraph",
          "span": [41, 52],
          "content": [{ "span": [41, 45] }, { "type": "text", "span": [45, 52], "text": " stove!" }]
        },
        { "span": [55, 70] }
      ]
    },
    { "type": "paragraph", "content": [{ "type": "text", "text": "A new paragraph" }] }
  ]
}
```

- `frontmatter` is `{"span"}` to keep it, `{"yaml": "…"}` to write new YAML, or absent for none.
- Blocks: `paragraph {content, attrs?}`, `heading {level, setext?, content, attrs?}`, `item {list: "bullet" | "ordered", number?, task?: bool, children}`, `quote {children}`, `callout {kind, metadata?, fold?, title?, attrs?, children}`, `directive {name, title?, attrs?, closed?, children}`, `code {info?, text, closed?}`, `fence {name, info?, text, closed?}`, `math {text, closed?}`, `table {align, rows}` with rows `{"span"}` or `{span?, cells: [{span?, content}]}`, the header first, `rule`, `html {text}`.
- Inline nodes: as `parse` returns them, without required spans: `text`, `soft_break`, `line_break`, `code`, `emph`, `strong`, `strike`, `underline`, `highlight`, `link {url, title?, autolink?, children}`, `image`, `wiki_link {target, heading?, embed?, children}`, `date {value}`, `span {attrs, children}`, `math {text, display?}`, `html`.
- Attributes are `{span?, entries}`, entries as `parse` returns them. With a `span` naming unchanged attributes they're kept as written.
- A list has no node: consecutive items of the same kind form one list. An ordered item without a `number` gets the one before it plus one.
- Spans are always into the original page, also for nodes that moved. An empty `paragraph` writes nothing, since Markdown can't hold an empty paragraph; its `Output` span is empty.

`Output` is `{text, frontmatter?, blocks, changes}`: `blocks` is a tree of `{span, children?}` matching the edit tree, a table's children its rows, and `changes` a list of `{original, output}` spans.

### Kioku's form

What a written node looks like where its origin doesn't decide:

- Paragraphs and headings: `#` headings, `{attrs}` after a space at the end of the first line, `\` hard breaks. A setext heading stays setext.
- Links: `[text](url "title")`. A new autolink, whose text is its address, is the bare address where GFM reads it back as the same link: an `http` or `https` address with a domain, apart from the text around it, without `*`, `_`, `~`, brackets, quotes or a closing `.` or `)`; else `<url>`.
- Lists: `-` bullets, `1.` numbers, `- [ ] ` and `- [x] ` to-dos, one space after the marker, blocks indented under the marker's text. Items of a tight list are written without blank lines between them; a list after an item's first paragraph starts on the next line.
- Quotes and callouts: `> ` on every line, `>` on blank ones; a callout's first line is `> [!kind|metadata]fold Title {attrs}`.
- Directives: `:::name Title {attrs}` or `:::name{attrs}`, the blocks, then the closing fence. Each outer fence is longer than every closing fence inside it, so moving a toggle into another lengthens the outer one's fences; an unclosed directive inside doesn't count. A directive with `closed: false` stays unclosed only as the last block of its container.
- Code, fences and math: ` ``` ` fences, longer when a line inside is a fence; `~~~` when the info string holds a backtick. Indented code stays indented while its text is unchanged.
- Tables: `| a | b |` rows with a `| --- | :-: |` delimiter row. A new table is padded so its columns line up; an edited one keeps its rows' spacing.
- Blocks are separated by a blank line, with the container's prefix on it.
- A divider that becomes the page's first block is `***`, since a `---` line there would open frontmatter once another one follows. A page of only empty paragraphs, as an editor's empty page is, is written empty.
- Attributes: `color` and `background` first, then other keys, ids and classes, values with spaces or quotes in `"…"`.
- New lines get the page's line ending, `\r\n` in a page whose first line ends so.

### Escaping

Text is escaped with a backslash only where it would read as syntax, so ordinary prose such as `snake_case`, `5 * 3`, `$5 and $10`, `[note] here` or `a ~ b` is written as typed.

- At the start of a paragraph's line: `#` before a space, `>`, `-` `+` `*` before a space, a line of only `-`, `*`, `_` or `=`, `1.` and `1)` before a space, ` ``` ` and `~~~`, `:::`, `$$`, a table's delimiter row, and `[ ]` at the start of a list item. Spaces at the start of a line, and at its end before a line break, can't be kept and are dropped; at the end of a paragraph they're kept as typed.
- Anywhere: `\` before punctuation or at the end, every `` ` ``, `*` unless spaces stand on both sides, `_` unless letters or digits do, `~` when the text holds two, `==` when it holds two, `[` that opens a link, span, page link or definition, `]` before `(`, `[`, `{` or `:`, `!` before `[`, `<` before a letter, `/`, `!` or `?`, `&` that would read as an entity, `$` when the text holds a `$…$` that would read as math, `@` that would start a date mention, and `{attrs}` after a space at the end of a text.
- In table cells `|`, in code spans too; inside `[…]` every bracket; in an ATX heading a closing sequence of `#`s.
- Typed URLs and email addresses aren't escaped, so they read back as autolinks.
- Not writable, so refused: a page link whose target holds `]]`, `|`, `#` or a line ending, a date mention right after a letter or digit, inline math with spaces at its ends or a `$`, a math block with a `$$` line, attribute values with braces or line endings, and a table row with more cells than the header.

## The write guard

`check(original, output, changes)` refuses a save that would change any block the person didn't change. The save path calls it on every write, between `serialize` and writing the file, and writes nothing when it fails:

1. Every byte outside `changes` must be the same byte, in the same order, or the save is refused.
2. Both texts are parsed. Every block of the original, at any depth, that no change touches must read as the same block at the same bytes in the output: the same kind, fields and children, ignoring spans, a list's span, start and tightness, and an item's spaces before its marker. A block a change touches isn't compared, but its child blocks are. A change starting right at a container's end touches it, since it may have added a block to it.
3. Untouched frontmatter must still read as frontmatter.

It trusts nothing from the serializer but `changes`, and checks those against the bytes, also a change whose range falls inside a character, which is refused like any other. So a serializer bug that joins a kept paragraph to a new line, breaks a link reference definition, turns a kept line into a heading or closes a toggle early is refused with the line and the block it would have changed. It costs two parses: over a real workspace of 7,000 pages a median of 0.16 ms, under 4 ms at p95, and up to 17 ms for the longest pages on a loaded machine.

## Tests

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt --check
```

- `tests/corpus/*.md` parse to their `*.ast.json`, the tree and the extract. After a deliberate change, `KIOKU_UPDATE_CORPUS=1 cargo test --test corpus` rewrites them; review the diff.
- Every node in the corpus passes the span check in `tests/common`: its bytes parse on their own to the same node.
- `tests/serialize.rs` saves every corpus page unchanged in three ways, top-level blocks kept, containers written with kept leaves, every node written out, and checks it comes back byte for byte with spans that match its parse. It then adds one character to the deepest line, with the line's other nodes kept and with the whole line written, and checks one line changes, the page reads as the edit, and the guard passes. Last, it moves the nested blocks of the first item holding a list out, right after it, and checks the page reads as moved.
- `tests/serialize_rules.rs` states the writing rules one by one: escaping, Kioku's forms, moves between containers, the payload in JSON, and the guard refusing broken output.
- `tests/lifeos.rs` and `tests/lifeos_serialize.rs` run the parse with the span check, and the corpus's save checks, over a folder of real pages and print failures and timings. The pages stay outside the repository:

  ```sh
  KIOKU_PAGES=/path/to/workspace cargo test --release --test lifeos -- --ignored --nocapture
  KIOKU_PAGES=/path/to/workspace cargo test --release --test lifeos_serialize -- --ignored --nocapture
  ```

- `cargo run --example tree -- page.md` prints a page's tree and extract.
