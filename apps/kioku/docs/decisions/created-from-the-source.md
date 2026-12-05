# An Import Keeps When a Page Was Made

Date: 2026-11-30
Last reviewed: 2026-12-05
Status: accepted

## Context

A page's Info says when it was made, from the version that added its file, followed through renames. An import adds thousands of pages in one version, "Import from Notion", so every imported page said it was made on the day of the import. Notion's API returns each page's `created_time`, which is what the person expects to see, as in Notion.

The choice needs to:

- show the time the page was made where it was made, also after a clone, a pull or a move
- stay honest: say only what the source recorded, and never rewrite history
- keep the page readable by other tools, and cost nothing for pages made in Kioku

## Options Considered

### Git author dates per file

A version has one author date, and an import is one version so it can be undone as one. Giving each file its own date means a version per page, or per day pages were made: thousands of versions that say nothing and a history that reads as written then.

### A record beside the import, such as a JSON file of times by path

One file for the whole import, out of the pages' way. Not chosen because it doesn't follow a page renamed or moved outside Kioku, adds a file people would wonder about, and splits a page's facts over two files.

### `created:` in the page's frontmatter

The importer writes `created: 2024-08-26T10:00` from Notion's record, beside `icon:` and `cover:`. It moves with the page in any tool, and Obsidian and static site generators read the same key.

This is the current fit.

## Decision

A page's `created:` says when it was made, a local `YYYY-MM-DDTHH:MM` or a day, and every reader of when a page was made takes it in place of the version that added the file: Info, a `created` property, and the order of rows a view's sorts tie. Kioku writes it only on import, from the source's own record, and never for templates, so a page made from a template doesn't take the template's time. A row of a database with a property named `created` gets none. Like `icon:` and `cover:`, it is the page's own, not a property. See [workspace format](../../crates/kioku-format/SPEC.md#5-frontmatter).

## Consequences

- Imported pages show Notion's times; pages made in Kioku keep their history as their record.
- The key is a line in each imported page, which shows in Markdown mode and in other tools.
- A copy of an imported page made outside Kioku keeps the original's `created:` until it is removed.
