# One Markdown Engine, in Rust

Date: 2026-11-28
Last reviewed: 2026-12-02
Status: accepted

## Context

Many parts of Kioku read Markdown: the index (links, headings, date mentions, search text), link rewriting on rename, `kioku mcp`'s checks, the importers and the editor. Two parsers that disagree make the index, agents and the editor see different pages.

Saving matters as much as reading. Pages imported from Notion are often one long list, and a save that rewrites the whole list for a one-character edit makes every version noisy and every review useless.

The engine needs to:

- be the only reader and writer of Markdown, used by Rust code and the editor alike
- run without the window, for `kioku mcp` and the importers
- give every block and inline node its byte span, so untouched bytes can be copied
- know Kioku's grammar, including containers inside list items and quotes, see [why pages are written this way](../../crates/kioku-markdown/DESIGN.md)
- parse a 5,000-block page and answer the editor well within its open and save budgets

## Options Considered

### A TypeScript parser in the window, with Rust receiving parsed data

remark or similar in the window. Not chosen because the index, agents and importers run without a window, so Rust would need its own parser anyway.

### A JavaScript engine inside Rust

Running remark in Rust through an embedded engine, such as rquickjs or deno_core. Not chosen because it puts milliseconds per page into the index's cold start over thousands of pages, and a JavaScript runtime into the MCP binary.

### A Rust crate on pulldown-cmark

Small, fast and with byte ranges per event. Not chosen because its events carry no container context, so a `:::toggle` inside a list item or quote can't be found without writing half a block parser around it.

### A Rust crate on markdown-rs

Not chosen: it has no extension points for Kioku's inline forms, and measured about ten times slower than the others.

### Kioku's own block parser

Full control. Not chosen because CommonMark's list and emphasis rules are deep, and comrak already gets them right.

### A Rust crate on comrak

comrak parses directives inside list items and quotes, and reads GitHub alerts, wikilinks, math and frontmatter. Its source positions are lines and columns, which a line table turns into byte spans.

This is the current fit.

## Decision

`crates/kioku-markdown` is Kioku's one Markdown engine, on comrak:

- `parse` reads a page into generic blocks and inline nodes, each with its byte span. comrak decides all block structure in one parse, containers included as its block directives, and Kioku only interprets the nodes it made. `extract`, `outline` and `search_text` give the index and agents what they need from it.
- `serialize` writes the editor's tree over the page it was read from. Nodes the person didn't touch are sent as their span and copied byte for byte, at any depth. Changed nodes keep their origin's formatting where it still fits, and new ones match their neighbors.
- `check`, the write guard, refuses a save that would change a block the person didn't change. Every save runs it before the file is written.
- The editor calls it over Tauri IPC, `read_page` when a page opens, which reads the file and parses its body in one call, `parse_page` for other text and `serialize_page` on a save, and never parses Markdown itself.
- The crate does no I/O and keeps no state. Frontmatter has its own reader and writer in the `kioku-format` crate.

The crate's [spec](../../crates/kioku-markdown/SPEC.md) holds the grammar, and its [README](../../crates/kioku-markdown/README.md) and API docs the payload and the guarantees.

## Consequences

- The app, the index and agents agree on what a page holds, since they run the same code.
- An edit changes only its own lines, also deep inside a long imported list, so versions and reviews show what the person did.
- Over IPC, parsing a 5,000-block page and moving its tree took about 5 to 6 ms in measurements, and a save with one changed block a few ms. A build for WebAssembly measured slower, so the crate is used natively only.
- The page body's spec follows comrak's rules: a closing line closes the outermost container it fits, also inside code and comments, so a writer gives a container more colons than any colon line inside it; `%%` comments and `$` math pair as Obsidian and comrak pair them.
- comrak's opening rule doesn't fit Kioku's grammar in two cases, and no reading of the tree afterwards can fix them: a title holding a colon, `:::toggle Day 1: arrival`, opens no container, so its closing line opens one instead; and a stray `:::` opens an unnamed container that swallows the rest of its parent. An opt-in option, `block_directive_require_name`, opens a container only on colons followed by a name and lets the rest of the line hold colons. Upstream's own tests rely on a bare `:::` opening, so it is an option rather than a change of comrak's rule.
- The option is offered upstream as comrak issue #967. Until a comrak release has it, the app's `Cargo.toml` patches comrak to the owner's fork, `https://github.com/bennobuilder/comrak`, pinned by commit on its branch for #967, which sits on upstream's `main`. Kioku then builds the exact change it offers upstream, as a re2c rule beside comrak's own, with upstream's fixes since its last release, and holds no copy of comrak's source. `Cargo.lock` records that commit, so builds are reproducible and, once cargo has fetched it, work offline.
- When a comrak release has the option, Kioku moves back to crates.io: remove the `[patch.crates-io]` entry, raise `kioku-markdown`'s comrak requirement to that release, run `cargo update -p comrak` and `pnpm notices`, and run the crate's spec, corpus and fuzz tests. If upstream names or shapes the option differently, `parse::options` follows it.
- A bug in the serializer can't damage an untouched block, since the guard refuses the save. It costs two parses per save, a fraction of a millisecond on most pages.
