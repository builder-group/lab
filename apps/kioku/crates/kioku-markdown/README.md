# kioku-markdown

Kioku's one Markdown engine, the grammar of a page's body. The index, MCP, link rewriting and the editor read and write pages through it, so they agree on what a page holds. It parses a page into a tree of generic blocks and inline nodes, each with its byte span in the page, and writes the editor's tree back so that a save changes only what the person changed. It does no I/O and keeps no state.

```rust
let text = "- [ ] Pack for [[Lisbon]] @2026-12-02\n";
let document = kioku_markdown::parse(text);
let facts = kioku_markdown::extract(&document);

assert_eq!(facts.links[0].target, "Lisbon");
let span = facts.dates[0].span;
assert_eq!(&text[span.0..span.1], "@2026-12-02");
```

It's built on [comrak](https://github.com/kivikakk/comrak), in two layers:

- **comrak decides the structure.** One parse, with the extensions Kioku's grammar uses, decides where every block starts and ends, containers included, which are comrak's block directives. Kioku carries one opt-in comrak option, `block_directive_require_name`, so a container's title may hold colons and a stray `:::` stays text. It's vendored in `vendor/comrak` until it lands upstream, see its `KIOKU-PATCH.md`.
- **Kioku interprets the nodes comrak made:** a container's opening line, a fence's info string, attributes and anchors ending a lead text, the inline forms comrak doesn't know, the reserved forms and the leading title heading. None of it moves a block's boundary. Link reference definitions are the one scan of their own, since comrak keeps no node for them: the lines between blocks are read for them.

## Grammar

Two documents are its normative spec:

- [SPEC.md](SPEC.md): the body a writer writes, each construct's grammar and its one canonical form, and what other tools show for it
- [COMPATIBILITY.md](COMPATIBILITY.md): what a reader also accepts in a body, by where it comes from, and the forms reserved for later

Files, names, titles, frontmatter's keys, which page a link names and versions are the workspace format's, in the `kioku-format` crate's [SPEC.md](../kioku-format/SPEC.md). That crate builds on this one, never the reverse.

It owns these rules, and everything else asks it:

- where frontmatter ends, so the body starts (`frontmatter`); `kioku-format` reads the YAML inside it
- the body's grammar: CommonMark and GFM, callouts, math, page links, highlights, date mentions, spans, underline, attributes, block anchors, the reserved forms, and the two envelopes of Kioku's blocks, containers and fenced blocks
- what a reader also accepts, in `parse::compat` where it is a rule of its own: footnote references and the leading level-1 heading, which titles a page without `title:`
- the options comrak reads a page with, and so how containers nest and close, and which input is which construct where two could match
- the spec's vocabulary: the attribute registry and its order (`ATTRIBUTE_KEYS`, `canonical_entries`) and the versions of Kioku's fenced blocks (`FENCES`, `fence_version`)
- the canonical form a written node takes, and the escaping that keeps text from reading as syntax
- the write guard, which refuses a save that changes a block nobody edited

It isn't:

- **A file layer.** It does no I/O and keeps no state. File names, titles, link resolution and versions belong to the `kioku-format` crate.
- **A YAML reader.** Frontmatter and fenced blocks' bodies come back as raw text. `kioku-format` reads frontmatter, and each block reads its own body.
- **A block registry.** It reads `:::toggle` and ` ```kioku-view@1 ` as a container and a fenced block with an identity, and gives no meaning to any name beyond the spec's vocabulary. The editor's blocks do.
- **A YAML writer.** Fenced blocks' bodies come from their callers as text, so the YAML value rules of section 3 belong to them.
- **A renderer.** It returns a tree with spans; the window draws it.

`tests/spec.rs` checks every example of both documents by its anchor. Where the crate doesn't follow them yet:

- **Obsidian's embeds (COMPATIBILITY 4):** `![[photo.png|300]]` reads as a page link with `embed`, not as the media block of that file with `width=300`, and an embed of a page, `![[Page]]`, is kept as that page link rather than as a reserved form.
- **Versions (SPEC 9.2):** a fenced block of a newer version than Kioku knows reads like the current one; making it read-only belongs to the update step.
- **Inline blocks (SPEC 7.2):** a span whose first class is an identity reads as a span.
- **Anchor lines (COMPATIBILITY 4):** only a `^id` line after a blank line in the same container is one; at the start of a container it is text.
- **Writing new trees:** an anchor line that is the first block after frontmatter can read back as text once written new, see `tests/fuzz.rs`'s `written_new`. Kept and edited pages keep their bytes.

## API

- `parse(text) -> Document`: the frontmatter and the blocks.
- `frontmatter(text) -> Option<Frontmatter>`: where the frontmatter is and where the body starts, without parsing the body.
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

Spans are byte offsets `[start, end)` into the text as given, with a BOM, `\r\n` line endings and tabs left in place. A lone `\r` ends a line, as in CommonMark. A block's span starts at its first byte, such as a list item's marker or a callout's `>`, and ends with its last line, without the line ending. Lines after the first hold their containers' prefixes, `> ` or a list item's indent.

- Inline text holds the meaning, escapes and entities read; its span holds the source.
- Code, fences and math have `source`, the lines between the fences, and `text`, without fences and prefixes.
- A list item has `indent`, the columns from its marker to its blocks (2 for `- [ ] task`, 4 for `10. `), and `lead`, the spaces before its marker beyond its container's prefix, as for a list written four spaces in under `- `.
- Bytes between sibling nodes belong to no node: blank lines, link reference definitions, the spaces before `{attrs}`, the trailing spaces of a hard break, a line's prefix after a soft break. The serializer reads them from the original page, so the tree doesn't carry them.

### Blocks

`paragraph`, `heading`, `item`, `quote`, `callout`, `directive` (a container), `code`, `fence` (a fenced block), `math`, `table`, `rule` and `html`, and the reserved blocks kept as written: `comment` (`%%` … `%%`), `footnote` (`[^1]: …`), `definition` (a link reference definition) and `anchor_line`.

Lists exist only through their items: consecutive items with the same `list.span` form one list, so two adjacent lists that differ only by marker stay two. An item's first line is its first child block; a to-do has a `task`.

- **Attributes and anchors** end a block's lead text, its last line: `attrs` and `anchor` on the block they belong to. A list item's or quote's first paragraph carries the item's or quote's, and when nested lead texts end at the same place they belong to the outermost, so `> - Sharpen {color=green}` gives the quote `attrs`. A fenced block's and a code block's are read from the opening line after the identity or language.
- **Containers** have `name`, the identity as written (`toggle`, `acme-quiz@1`), `fence`, the colons, and `closed`. A closing line closes the outermost open container with as many colons or fewer, and everything open inside it, code and comments included; else it is text.
- **Depth:** a quote, callout or inline node more than 100 levels deep is kept as its source, an `html` block or a text node; comrak opens no list or container that deep.
- **Fenced blocks** have `name`, the family after `kioku-` or a third party's whole identity, and `version`, the `@N` as written; without one it reads as the current version. A `~~~` fence is always code.
- **Frontmatter** is a first line `---`, after a byte order mark, and the next line that is `---`, with any line ending, also when nothing is between them.
- **The title:** `Document.title` is the body's leading level-1 heading. It titles the page when the frontmatter has no `title:`, which `kioku-format` decides. The heading stays `blocks[0]`, so a caller that shows the title doesn't show it as a block.
- **Inline:** comments in a line, `%%…%%`, and footnote references, `[^1]`, are `comment` and `footnote` nodes kept as written. Inline math follows section 5.2: a `$` pairs with the next `$`.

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
- Blocks: `paragraph {content, attrs?, anchor?}`, `heading {level, setext?, content, attrs?, anchor?}`, `item {list: "bullet" | "ordered", number?, task?: bool, attrs?, anchor?, children}`, `quote {attrs?, anchor?, children}`, `callout {kind, metadata?, fold?, title?, attrs?, anchor?, children}`, `directive {name, title?, attrs?, anchor?, closed?, children}`, `code {info?, text, closed?}`, `fence {name, version?, attrs?, anchor?, text, closed?}`, `math {text, closed?}`, `table {align, rows}` with rows `{"span"}` or `{span?, cells: [{span?, content}]}`, the header first, `rule`, and `html`, `comment`, `footnote`, `definition` and `anchor_line` as `{text}`, written as their lines.
- An `anchor` is the id; without one a written node keeps its origin's anchor, since a writer adds none. An item's or quote's `attrs` are written at the end of its first paragraph, which may carry them instead. A `fence` without `version` gets its family's current one.
- Inline nodes: as `parse` returns them, without required spans: `text`, `soft_break`, `line_break`, `code`, `emph`, `strong`, `strike`, `underline`, `highlight`, `link {url, title?, autolink?, children}`, `image`, `wiki_link {target, heading?, embed?, children}`, `date {value}`, `span {attrs, children}`, `math {text, display?}`, `html`.
- Attributes are `{span?, entries}`, entries as `parse` returns them. With a `span` naming unchanged attributes they're kept as written.
- A list has no node: consecutive items of the same kind form one list. An ordered item without a `number` gets the one before it plus one.
- Spans are always into the original page, also for nodes that moved. An empty `paragraph` writes nothing, since Markdown can't hold an empty paragraph; its `Output` span is empty.

`Output` is `{text, frontmatter?, blocks, changes}`: `blocks` is a tree of `{span, children?}` matching the edit tree, a table's children its rows, and `changes` a list of `{original, output}` spans.

### Kioku's form

What a written node looks like where its origin doesn't decide:

- Paragraphs and headings: `#` headings, `{attrs}` and then ` ^anchor` after a space at the end of the last line, `\` hard breaks. A setext heading stays setext.
- Links: `[text](url "title")`. A new autolink, whose text is its address, is the bare address where GFM reads it back as the same link: an `http` or `https` address with a domain, apart from the text around it, without `*`, `_`, `~`, brackets, quotes or a closing `.` or `)`; else `<url>`.
- Lists: `-` bullets, `1.` numbers, `- [ ] ` and `- [x] ` to-dos, one space after the marker, blocks indented under the marker's text. Items of a tight list are written without blank lines between them; a list after an item's first paragraph starts on the next line.
- Quotes and callouts: `> ` on every line, `>` on blank ones; a callout's first line is `> [!kind|metadata]fold Title {attrs}`.
- Containers: `:::name Title {attrs}`, a blank line, the blocks, a blank line, then the closing line, with no blank line between two container lines and none inside an empty container. A new container gets three colons, or one more than the most of any container inside it and any line inside it of colons alone, such as one in a code block, not counting those inside a quote or callout in it; the columns of a new row get the most any of them needs, and a new column the most of those beside it. A container read before keeps its count and its lines, unless something that wasn't in it, or that changed or grew, has as many colons: then it grows by one, and so do those around it that then need more. A container with `closed: false` stays unclosed only as the last block of its parent.
- Code, fenced blocks and math: ` ``` ` fences, longer when a line inside is a fence; `~~~` when the info string holds a backtick or code's language has a block's form. A fenced block is ` ```kioku-name@1 {attrs} `. Indented code stays indented while its text is unchanged; a new code block or equation inside a container is always closed.
- Tables: `| a | b |` rows with a `| --- | :-: |` delimiter row, without padding; an edited one keeps its rows' spacing.
- Blocks are separated by a blank line, with the container's prefix on it; the body starts on the line after the frontmatter.
- A divider that becomes the page's first block is `***`, since a `---` line there would open frontmatter once another one follows. A page of only empty paragraphs, as an editor's empty page is, is written empty.
- Attributes: the registry's keys in its order, `color`, `background`, `icon`, `level`, `ratio`, `align`, `width`, `height`, then other keys as given, ids and classes; a key at its default, `ratio=1`, is left out, and a value is bare unless it holds whitespace or quotes.
- New lines get the page's first line ending, `\r\n` or a lone `\r` in a page whose first line ends so.

### Escaping

Text is escaped with a backslash only where it would read as syntax, so ordinary prose such as `snake_case`, `5 * 3`, `$5 and $10`, `[note] here` or `a ~ b` is written as typed.

- At the start of a paragraph's line: `#` before a space, `>`, `-` `+` `*` before a space, a line of only `-`, `*`, `_` or `=`, `1.` and `1)` before a space, ` ``` ` and `~~~`, `:::`, `$$`, a table's delimiter row, and `[ ]` at the start of a list item. Spaces at the start of a line, and at its end before a line break, can't be kept and are dropped; at the end of a paragraph they're kept as typed.
- Anywhere: `\` before punctuation or at the end, every `` ` ``, `*` unless spaces stand on both sides, `_` unless letters or digits do, `~` when the text holds two, `==` when it holds two, `[` that opens a link, span, page link, definition or footnote reference, `]` before `(`, `[`, `{` or `:`, `!` before `[`, `<` before a letter, `/`, `!` or `?`, `&` that would read as an entity, a `$` that would open math, also with a closer after the text, `@` that would start a date mention, `%%`, `{attrs}` after a space at the end of a lead text or as all of it, and ` ^id` ending it. Kept text starting with `:::` is written again escaped when its changed line would open a container.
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

The crate's tests run on their own, from the app's folder:

```sh
pnpm --filter @repo/kioku test:markdown              # cargo test -p kioku-markdown
cargo test -p kioku-markdown --test spec              # the specs' examples alone
cargo test --release -p kioku-markdown --test fuzz -- --ignored keep_their_bytes   # random pages, as check:release runs them
cargo clippy -p kioku-markdown --all-targets -- -D warnings
cargo fmt -p kioku-markdown --check
```

- `tests/spec.rs` takes every example from `SPEC.md` and `COMPATIBILITY.md` by its anchor: an `ex-…` reads back byte for byte kept, written out with origins, and written from its tree alone as new blocks; a `read-…` reads as the tree its `Tree:` line states, and where the spec says "A writer writes it as" or "After the paragraph is edited", the next example is what writing gives.
- `tests/fuzz.rs` makes random pages from the spec's constructs, a seed each: kept and written with origins they come back byte for byte, one paragraph edited passes the guard and reads back, and, in `written_new`, the tree written new reads back as the same tree. It also makes arbitrary text from pieces of syntax, lone `\r`s and nestings thousands deep, which never panics, keeps its bytes and passes the guard, and checks the deepest nestings on a thread with 2 MiB of stack. `KIOKU_FUZZ_CASES` and `KIOKU_FUZZ_SEED` choose the pages; a failure prints its seed.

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
