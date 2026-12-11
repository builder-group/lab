# A Table of Contents Is an Empty Fence

Date: 2026-11-29
Last reviewed: 2026-11-29
Status: accepted

## Context

Notion's table of contents block lists the page's headings as links and follows them as they change. Dashboards and long reference pages use it often. Kioku's page panel has Contents, but a page had no block for it. By [why pages are written this way](../../crates/kioku-markdown/DESIGN.md#three-marks-one-job-each), a block is colons, for one holding Markdown, or a fence, for one drawn from data.

## Options Considered

### Written out headings

The importer writes the headings as a list of `[[#Heading]]` links. Readable anywhere, but a copy that goes stale with every edit, which is what the block exists to avoid.

### A directive, `:::contents` … `:::`

Directives hold Markdown, and this block holds none. An empty directive reads as a container waiting for content, and the editor would offer to write in it.

### An empty fence, ` ```kioku.contents `

A fence holds data a block draws, and the table of contents has none to keep. Other tools show an empty code block, which is quiet.

This is the current fit.

## Decision

A table of contents is ` ```kioku.contents ` and ` ``` ` with nothing between, see [table of contents](../../crates/kioku-markdown/SPEC.md#105-table-of-contents). What it lists comes from the page as the editor holds it, through the block core's `outline` part prop, so it is never written to the file. Notion's color for the block is left out.

## Consequences

- The file never goes stale, and a page's table of contents costs two lines.
- Outside Kioku, the block shows as an empty code block, not as the headings.
- A setting added later, such as how deep it lists, goes inside the fence as YAML, as the database view's do.
