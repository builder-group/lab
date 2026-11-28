# kioku-markdown

Kioku's one Markdown engine. The index, MCP, link rewriting and the editor read pages through it, so they agree on what a page holds. It parses a page into a tree of generic blocks and inline nodes, each with its byte span in the page. It does no I/O and keeps no state, so it builds natively and for `wasm32-unknown-unknown`.

```rust
let text = "- [ ] Pack for [[Lisbon]] @2026-12-02\n";
let document = kioku_markdown::parse(text);
let facts = kioku_markdown::extract(&document);

assert_eq!(facts.links[0].target, "Lisbon");
let span = facts.dates[0].span;
assert_eq!(&text[span.0..span.1], "@2026-12-02");
```

It's built on [comrak](https://github.com/kivikakk/comrak), unpatched. `serialize`, which writes a tree back with the original bytes of every untouched node, isn't built yet.

## Grammar

The grammar is fixed. Blocks extend it by name, never by syntax, and the crate gives no meaning to any name.

- CommonMark and GFM: paragraphs, headings, lists, to-dos, quotes, code, tables, rules, strikethrough, autolinks and raw HTML, which is kept as written. Footnotes and other extensions stay text.
- YAML frontmatter between `---` lines at the start of the page, returned as raw YAML.
- Callouts, GitHub's and Obsidian's: `> [!note] Title {icon=🌱 background=red}`. Any kind is read, along with `|metadata` and a `+` or `-` fold.
- Directives: `:::name Title {attrs}`, Markdown, then `:::`. The title is inline Markdown and may hold colons. `:::name{attrs}` works without a title. A toggle is `:::toggle Title`, and a toggle heading `:::toggle Title {level=2}`.
- Fences: ```` ```kioku-name ```` with YAML inside, for blocks configured by settings only. Any other fence is code, ```` ```mermaid ```` included.
- Math: `$…$` and `$$…$$` inline, by Pandoc's rules, so `$5 and $10` stays text; `$$` lines around a block.
- Inline forms: `[text]{attrs}`, `==highlight==`, `[[Page]]`, `[[Folder/Page#Heading|label]]`, `![[embed]]`, and date mentions `@2026-12-02`, `@2026-12-02T09:30`, `@2026-11-23/2026-11-29` and a template's `@{{date:iso}}`.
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
- `parse_inline(text) -> Vec<Inline>`: one line of inline Markdown, as titles are read.
- `plain_text(&[Inline]) -> String`: inline nodes as the text a reader sees.

All types are serde types. In JSON a node is an object with a `type`, its `span` as `[start, end]`, and its fields.

### Spans

Spans are byte offsets `[start, end)` into the text as given, with a BOM, CRLF line endings and tabs left in place. A block's span starts at its first byte, such as a list item's marker or a callout's `>`, and ends with its last line, without the line ending. Lines after the first hold their containers' prefixes, `> ` or a list item's indent.

- Inline text holds the meaning, escapes and entities read; its span holds the source.
- Code, fences and math have `source`, the lines between the fences, and `text`, without fences and prefixes.
- Bytes between sibling nodes, such as blank lines, link reference definitions or the spaces before `{attrs}`, belong to no node.

### Blocks

`paragraph`, `heading`, `item`, `quote`, `callout`, `directive`, `code`, `fence`, `math`, `table`, `rule` and `html`.

Lists exist only through their items: consecutive items with the same `list.span` form one list, so two adjacent lists that differ only by marker stay two. An item's first line is its first child block; a to-do has a `task`.

## Tests

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cargo build --target wasm32-unknown-unknown
```

- `tests/corpus/*.md` parse to their `*.ast.json`, the tree and the extract. After a deliberate change, `KIOKU_UPDATE_CORPUS=1 cargo test --test corpus` rewrites them; review the diff.
- Every node in the corpus passes the span check in `tests/common`: its bytes parse on their own to the same node.
- `tests/lifeos.rs` runs the parse and the span check over a folder of real pages and prints timings. The pages stay outside the repository:

  ```sh
  KIOKU_PAGES=/path/to/workspace cargo test --release --test lifeos -- --ignored --nocapture
  ```

- `cargo run --example tree -- page.md` prints a page's tree and extract.
