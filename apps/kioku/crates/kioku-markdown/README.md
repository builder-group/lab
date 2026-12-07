# kioku-markdown

The grammar of a Kioku page's body. It parses a page into a tree of blocks and inline nodes, each with its byte span in the page, and writes an edited tree back so that only what the person changed changes, behind a write guard that refuses anything else. The index, `kioku mcp`, link rewriting and the editor all read and write pages through it, so they agree on what a page holds. It does no I/O and keeps no state.

```rust
use kioku_markdown::{extract, parse, serialize, EditDocument};

let page = "# Plans\n\n- [ ] Pack for [[Lisbon]] @2026-12-02\n";
let document = parse(page);
let facts = extract(&document);
assert_eq!(facts.links[0].target, "Lisbon");
assert_eq!(facts.dates[0].span.of(page), "@2026-12-02");

// Saving: untouched blocks are kept by their spans, a new one is written out
let mut edit = EditDocument::untouched(&document);
edit.blocks.push(serde_json::from_str(
    r#"{"type": "paragraph", "content": [{"type": "text", "text": "Book the train"}]}"#,
)?);
let output = serialize(&edit, page)?;
assert_eq!(output.text, "# Plans\n\n- [ ] Pack for [[Lisbon]] @2026-12-02\n\nBook the train\n");
# Ok::<(), Box<dyn std::error::Error>>(())
```

## Install

The crate lives in Kioku's repository and isn't published. Depend on it by path:

```toml
[dependencies]
kioku-markdown = { path = "../kioku-markdown" }
```

The `specta` feature derives `specta::Type` on the trees `parse` returns and `serialize` takes and answers, for a TypeScript editor; export them with `specta_serde::PhasesFormat`, since they read differently from how they are written. It is off by default.

A Cargo workspace other than Kioku's also copies the `[patch.crates-io]` entry for comrak from Kioku's `Cargo.toml`, since a patch applies only in the workspace that declares it; see [how it reads a page](#how-it-reads-a-page).

## How it reads a page

It's built on [comrak](https://github.com/kivikakk/comrak), in two layers:

- **comrak decides the block structure.** One parse, with the extensions the grammar uses, decides where every block starts and ends, containers included, which are comrak's block directives.
- **The crate interprets what comrak made:** a container's opening line, a fence's info string, attributes and anchors ending a lead text, the inline forms comrak doesn't know and the reserved forms. None of it moves a block's boundary.

The crate turns on comrak's opt-in option `block_directive_require_name`, so a container's title may hold colons and a stray `:::` stays text. No comrak release has it yet: Kioku builds comrak from a fork, pinned in its `Cargo.toml`, until upstream takes comrak issue #967; see [one Markdown engine](../../docs/decisions/one-markdown-engine.md).

## Writing

`serialize` takes the editor's tree, an `EditDocument`, and the page as the editor read it:

- **Untouched pages come back byte for byte,** however much of the tree is sent: kept spans, or every node written out with its origin.
- **A kept node's bytes are copied,** and so are the bytes between nodes that stood next to each other. When a node moved into another container, only its line prefixes change.
- **A written node keeps its origin's formatting** where it still fits, such as its list marker or a fence's length, and is otherwise written in the spec's canonical form. A node that can't read back as itself, such as a page link whose target holds `]]`, is refused rather than written wrong.
- **The write guard runs on every save:** every byte outside the changed ranges must stay the same, and every block no change touched must read as the same block at the same bytes. `serialize_unchecked` leaves it out, for a caller that runs `check` itself.
- **The answer's spans hold:** every block, row and cell it places is one the output reads as, at that span, in the edit tree's shape, and a tree in which a block names the same origin as a block it is in is refused before anything is written. So an editor that keeps the answer's spans never names a node its next save is refused for. `serialize_unchecked` checks the origins but not the places.

Beside it, the edits of blocks that refer to blocks write through `serialize` too, so every other block keeps its bytes: `with_anchor` adds an anchor where the block's attributes go, `wrapped_in` and `unwrapped` put sibling blocks into a container such as a synced block and take them out, `blocks_markdown` gives blocks as Markdown of their own without their prefixes, `without_anchors` and `with_anchors_renamed` change their anchors, and `replaced_by` puts such Markdown in place of a block at any depth. `anchored`, `embeds` and `anchor_words` read what they need.

Errors are typed, `SerializeError` with an `Unwritable` and `GuardError` with a `GuardErrorKind`, with a neutral `Display`; the words a person reads belong to the caller.

## What it isn't

- **A file layer.** File names, titles, frontmatter's keys, which page a link names and versions belong to the `kioku-format` crate, which builds on this one.
- **A YAML reader.** Frontmatter and fenced blocks' bodies come back as raw text.
- **A block registry.** `:::toggle` and ` ```kioku-view@1 ` read as a container and a fenced block with a name; the crate gives no meaning to a name beyond the spec's vocabulary.
- **A renderer.** It returns a tree with spans; the window draws it.

## Grammar

Two documents beside the crate are its normative spec, and `tests/spec.rs` runs every example in them by its anchor:

- [SPEC.md](SPEC.md): the body a writer writes, each construct's grammar and its one canonical form
- [COMPATIBILITY.md](COMPATIBILITY.md): what a reader also accepts from other tools, and the forms reserved for later

Where the crate doesn't follow them yet:

- **Obsidian's embeds (COMPATIBILITY 4):** `![[photo.png|300]]` reads as a page link with `embed`, not as the media block of that file with `width=300`. An embed block (SPEC 6.3) is a paragraph holding one such link, which `embed_of` tells apart, rather than a block of its own kind.
- **Versions (SPEC 9.2):** a fenced block of a newer version than Kioku knows reads like the current one; making it read-only belongs to the update step.
- **Inline blocks (SPEC 7.2):** a span whose first class is an identity reads as a span.
- **Anchor lines (COMPATIBILITY 4):** only a `^id` line after a blank line in the same container is one; at the start of a container it is text.

## Tests

From the app's folder:

```sh
cargo test -p kioku-markdown                                                # with a few hundred random pages
cargo test --release -p kioku-markdown --test fuzz -- --ignored             # thousands, as check:release runs them
cargo test --release -p kioku-markdown --test budgets -- --ignored --nocapture
cargo clippy -p kioku-markdown --all-targets -- -D warnings
```

- `tests/spec.rs`: every example of both specs, read, kept, written with origins and written new.
- `tests/corpus/*.md` parse to their `*.ast.json`, and every node passes a span check: its bytes parse on their own to the same node. `KIOKU_UPDATE_CORPUS=1 cargo test --test corpus` rewrites them after a deliberate change; review the diff.
- `tests/serialize.rs` saves every corpus page unchanged, with one character added and with a list moved; `tests/serialize_rules.rs` states the writing rules one by one.
- `tests/fuzz.rs` makes random pages from the spec's constructs and arbitrary text with lone `\r`s and nestings thousands deep. `KIOKU_FUZZ_CASES` and `KIOKU_FUZZ_SEED` choose the pages, and a failure prints its seed.
- `tests/real_pages.rs` and `tests/real_pages_serialize.rs` run the same checks over a folder of real pages outside the repository, named by `KIOKU_PAGES`.

## Rust version and license

Rust 1.89 or newer, as comrak needs. AGPL-3.0-only, as Kioku.
