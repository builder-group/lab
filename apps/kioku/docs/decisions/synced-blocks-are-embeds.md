# Block Ids Are Lazy Anchors, and a Synced Block's Copy Is an Embed

Date: 2026-12-04
Last reviewed: 2026-12-04
Status: accepted

## Context

People link to blocks, show one block in many pages, as Notion's synced blocks, and import workspaces that use them, such as a commitment callout every daily page shows. A workspace is plain Markdown that people and agents read and edit in other tools, review as diffs and merge with git, so an id on a block is text everyone sees and every merge touches. Whatever names a block must survive edits in other editors and moves of pages, which Kioku already rewrites links for.

## Options Considered

### An id on every block

SiYuan, Roam, Tana and Notion keep one on every block, as their database is the truth. In Markdown it is noise on every line in GitHub, diffs and other editors, pasting duplicates it, and merges conflict on lines nobody edited. Logseq tried UUIDs in Markdown and has since made its database canonical. Kioku keeps unedited blocks by their bytes and agents edit by find and replace, so it needs no id where nothing refers. Not chosen.

### UUIDs or hashes

Unique everywhere, but unreadable in a reviewed file. Links already name the page by its path, which moves rewrite, so uniqueness within a page is enough. Not chosen.

### A copy holding the original's content as a cache

Readable on GitHub. Every edit of the original would rewrite every page showing it, with as many diffs and merge risks, and another app or agent editing a copy would believe it changed the original. Not chosen.

### Original blocks in pages of their own

Each synced block a page, embedded everywhere. It fills the sidebar with pages nobody named and departs from Notion, where the original stays where it was made. `![[page]]` still allows it. Not chosen as the form.

## Decision

- **Anchors are lazy and readable.** A block gets `^id` at the end of its attributes' line only when something refers to it: a link to it, an embed, a synced block, the importer or an agent writing by the spec. The id is the block's first words, readable in a diff, unique per page and never changed, as GitHub's and Pandoc's heading ids. The body spec's [block anchors](../../crates/kioku-markdown/SPEC.md#84-block-anchors) has the rules; `kioku_format::anchors` makes every id.
- **A copy is a reference.** `![[page]]` and `![[page#^id]]` on a line of their own show the page or block as it is now, and the page holding the line holds none of it. The original of a synced block is a `:::synced ^id` container in its page, even around one block, so Enter inside adds to it, as in Notion. See [embedded pages and blocks](../../crates/kioku-markdown/SPEC.md#63-embedded-pages-and-blocks) and [synced block](../../crates/kioku-markdown/SPEC.md#106-synced-block).
- **Rust resolves.** Which block an embed shows, its cycles and depth, which pages show a block and the ops that anchor, sync and unsync blocks are Rust's, in `pages::blocks`, over the index's anchors and embeds. Moves and renames rewrite embeds as they rewrite links.
- **`$this` stays the original's page.** A view inside a copy filters by the page holding the original, as a view in Notion's synced block does, so a view's meaning doesn't change with where it shows.
- **Editing through a copy writes the original.** The window shows a copy through the original's page and writes any change there, so a copy never holds text of its own.

## Consequences

- GitHub and other editors show a copy as its line, `![[page#^id]]`, and Obsidian shows a synced block's copy as its opening line only.
- A block moved to another page in another editor breaks the links to it, which then say the block is missing and offer the page that has its id, when one does.
- Deleting an original that copies show asks first, as Notion does: the copies then say the block is missing, or become their own blocks.
- Embedded text is found by search once, in its original, as in Obsidian.
- Adding embeds and the `synced` container is an addition to the format, so the workspace's version stays: an older reader shows a synced block as an unknown frame and keeps the embed's line.
