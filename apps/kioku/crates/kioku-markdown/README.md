# kioku-markdown

A Markdown for notes that outlive their app: plain CommonMark and GFM, plus the forms GitHub and Obsidian already have, plus three small marks for toggles, columns, colors and blocks drawn from data. It is the format of the pages of Kioku, a notes app, and this crate reads and writes it.

## The format on one page

<a id="ex-one-page"></a>

<!-- prettier-ignore -->
````md
## Packing {background=gray} ^packing

A short trip, booked for @2026-12-09. Read [[lisbon]] first, and mind ==the tickets==.

- [x] Passport
- [ ] Rain jacket {color=red}

> [!tip] Budget {icon=💶}
> 600 € for both, or $2 \times 300$.

:::toggle Before we leave {heading=3}

Ask [Ana]{color=blue} for the keys.

:::

::::columns
:::column {ratio=2}

![Beach](lisbon/beach.png "The first morning") {width=420}

:::

:::column

[Trains](https://www.cp.pt "Times and fares") {show=card}

:::
::::

```kioku.view@1
database: lisbon/packing
```

![[lisbon#^packing]]
````

Every line of it is one of these:

- **Base Markdown:** headings, lists, to-dos, tables, quotes, code, images, links.
- **Forms known from GitHub and Obsidian:** a callout `> [!tip] Title`, a page link `[[page]]`, another page shown in place `![[page]]`, a highlight `==text==`, a block's name `^packing`, math `$x^2$`, a diagram ` ```mermaid `.
- **Three marks:**
  - `:::name Title` … `:::` holds Markdown: `toggle`, whose `heading` makes its title a heading, and `columns`. One inside another has fewer colons than the one around it.
  - ` ```kioku.view@1 ` holds settings in YAML for a block the app draws, `@1` the version of that block's format.
  - `{key=value}` says how something looks, after the text it is about: a color, a width, a link shown as a card.
- **A date:** `@2026-12-09`.

A page opens in any Markdown app. GitHub and Obsidian show the base as it is and the forms they know; the colons and braces show as text, and a fence as a code block, so a toggle doesn't fold and the words are all there. [SPEC.md](SPEC.md) is the whole format, and [DESIGN.md](DESIGN.md) why it is written this way.

## Using the crate

It parses a page into a tree of blocks and inline nodes, each with its byte span, and writes an edited tree back so that only what was edited changes, behind a guard that refuses anything else. It does no I/O and keeps no state.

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

The parsed tree is `#[non_exhaustive]`, so a later version can add a kind or a field without breaking a caller: match with a `_` arm and `..`, walk blocks with `walk` and `Block::children`, and inline nodes with `Inline::children`. The edit tree is open to build, since a caller makes one.

## Install

The crate lives in Kioku's repository. It can't go on crates.io while it needs a fork of comrak ([how it reads a page](#how-it-reads-a-page)), so depend on it by path:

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

The crate turns on comrak's opt-in option `block_directive_require_name`, so a container's title may hold colons and a stray `:::` stays text. No comrak release has it yet: Kioku builds comrak from a fork, pinned in its `Cargo.toml`, until upstream takes comrak issue #967.

## Writing

`serialize` takes the editor's tree, an `EditDocument`, and the page as the editor read it:

- **Untouched pages come back byte for byte,** however much of the tree is sent: kept spans, or every node written out with its origin.
- **A kept node's bytes are copied,** and so are the bytes between nodes that stood next to each other. When a node moved into another container, only its line prefixes change.
- **A written node keeps its origin's formatting** where it still fits, such as its list marker or a fence's length, and is otherwise written in the spec's canonical form. A node that can't read back as itself, such as a page link whose target holds `]]`, is refused rather than written wrong.
- **The write guard runs on every save:** every byte outside the changed ranges must stay the same, and every block no change touched must read as the same block at the same bytes. `serialize_unchecked` leaves it out, for a caller that runs `check` itself.
- **What is refused is written plainly,** by `serialize_plainly`, so a page's words are saved whatever bug of the writer refuses them: the block that can't be written is written as plain text, or the fewest that let the page be, and every other block as ever. Such a block has no place in the answer, whose `is_plain` says so.
- **The answer's spans hold:** every block, row and cell it places is one the output reads as, at that span, in the edit tree's shape, and a tree in which a block names the same origin as a block it is in is refused before anything is written. So an editor that keeps the answer's spans never names a node its next save is refused for. `serialize_unchecked` checks the origins but not the places.

Beside it, the edits of blocks that refer to blocks write through `serialize` too, so every other block keeps its bytes: `with_anchor` adds an anchor where the block's attributes go, `wrapped_in` and `unwrapped` put sibling blocks into a container such as a synced block and take them out, `blocks_markdown` gives blocks as Markdown of their own without their prefixes, `without_anchors` and `with_anchors_renamed` change their anchors, and `replaced_by` puts such Markdown in place of a block at any depth. `anchored`, `embeds` and `anchor_words` read what they need.

`parse_plain` and `serialize_plain` read and write text whose only syntax is date mentions and page links, such as a property's value in frontmatter.

Errors are typed, `SerializeError` with an `Unwritable` and `GuardError` with a `GuardErrorKind`, with a neutral `Display`; the words a person reads belong to the caller.

## What it isn't

- **A file layer.** File names, titles, frontmatter's keys, which page a link names and versions belong to the `kioku-format` crate, which builds on this one.
- **A YAML reader.** Frontmatter and fenced blocks' bodies come back as raw text.
- **A block registry.** `:::toggle` and ` ```kioku.view ` read as a container and a fenced block with a name; what a block shows is the app's.
- **A renderer.** It returns a tree with spans; the window draws it.

## Grammar

Two documents beside the crate are its normative spec, and `tests/spec.rs` runs every example in them by its anchor:

- [SPEC.md](SPEC.md): the body a writer writes, each construct's grammar and its one canonical form
- [COMPATIBILITY.md](COMPATIBILITY.md): what a reader also accepts from other tools, and the forms reserved for later

[DESIGN.md](DESIGN.md) says why each form is what it is.

Where the crate doesn't follow them yet:

- **Obsidian's embeds (COMPATIBILITY 4):** `![[photo.png|300]]` reads as a page link with `embed`, not as the media block of that file with `width=300`. An embed block (SPEC 6.3) is a paragraph holding one such link, which `embed_of` tells apart, rather than a block of its own kind.
- **Anchor lines (COMPATIBILITY 4):** only a `^id` line after a blank line in the same container is one; at the start of a container it is text.

## Tests

From the app's folder:

```sh
cargo test -p kioku-markdown                                                # with a few hundred random pages
cargo test --release -p kioku-markdown --test fuzz -- --ignored             # thousands, as check:release runs them
cargo test --release -p kioku-markdown --test budgets -- --ignored --nocapture
cargo clippy -p kioku-markdown --all-targets -- -D warnings
```

- `tests/spec.rs`: every example of the specs and the page above, read, kept, written with origins and written new.
- `tests/corpus/*.md` parse to their `*.ast.json`, and every node passes a span check: its bytes parse on their own to the same node. `KIOKU_UPDATE_CORPUS=1 cargo test --test corpus` rewrites them after a deliberate change; review the diff.
- `tests/serialize.rs` saves every corpus page unchanged, with one character added and with a list moved; `tests/serialize_rules.rs` states the writing rules one by one.
- `tests/fuzz.rs` makes random pages from the spec's constructs and arbitrary text with lone `\r`s and nestings thousands deep. `KIOKU_FUZZ_CASES` and `KIOKU_FUZZ_SEED` choose the pages, and a failure prints its seed.
- `fuzz/` holds three [cargo-fuzz](https://github.com/rust-fuzz/cargo-fuzz) targets on a nightly toolchain: `parse` (no panic, every span inside the page), `roundtrip` (kept output is the page, and written output passes the guard) and `serialize_edit` (random edits with random spans save or are refused, never panic). `fuzz/seed.sh` seeds them from the corpus, the specs and the playground and writes the dictionary from `tests/fuzz.rs`; then `cargo +nightly fuzz run -s none parse fuzz/corpus/parse -- -dict=fuzz/markdown.dict -max_total_time=180 -timeout=2`. Add what one finds to `tests/fuzz.rs`.
- `src/parse/conformance.rs` reads every example of the CommonMark and GFM specs, vendored in `tests/conformance/` under their license: none panics, each is kept byte for byte, and one without Kioku's own syntax has comrak's blocks at comrak's spans, but for the differences COMPATIBILITY lists.
- `tests/real_pages.rs` and `tests/real_pages_serialize.rs` run the same checks over every page of the playground workspace, `tests/playground/workspace`, or over a folder of real pages outside the repository named by `KIOKU_PAGES`.

## Rust version and license

Rust 1.89 or newer, as comrak needs. AGPL-3.0-only, as Kioku.
