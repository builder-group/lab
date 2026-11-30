# A Subpage Is a Link Line in Its Parent

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: accepted

## Context

Notion's `/page` makes a page inside the page being written and puts it in the text as a row that opens it. People write a meeting's notes or a trip's packing list this way, without leaving the page for the sidebar. Kioku needs the same, in its files:

- the new page must be a page of its own, which the sidebar shows inside its parent, as "New page inside" makes one
- the parent's text must show it where it was made, and keep showing it after the new page gets its title
- agents and other apps must read both without knowing Kioku

## Options Considered

### A block of its own

Such as a ` ```kioku-page ` fence naming the page, as Notion keeps a page block. Not chosen: it is a second way to say what a page link already says, other Markdown apps would show a code block, and every tool that follows links would need to read it too.

### A link by title

`[[Untitled]]`, as the `[[` search writes links. Not chosen: a new page is called Untitled until its title is typed, so the link would name every other Untitled page too, and resolve to none of them for sure.

### A link line by path

`[[Trip/Untitled]]` on a line of its own, pointing at the new page's file in the parent's folder of subpages. A line holding only a page link already shows as Notion's link to page, a row that opens it, see [behaviour](../behaviour.md#links-and-mentions). The path names the one page, and a rename rewrites it like any link to a moved page.

This is the choice.

## Decision

Database - Full page does the same for a database: its folder goes in the page's folder of subpages, `Trip/Untitled/database.yaml`, and its link line names the folder, `[[Trip/Untitled]]`, which a rename of the database rewrites like a page's. Database - Inline is a ` ```kioku-view ` block instead, since the page shows the database's rows there.

`/page` makes `Untitled.md` in the page's folder of subpages (`Trip/` for `Trip.md`) through `WorkspaceCx.createSubPage`, which goes last in the parent's `order:` as "New page inside" does. Its link, `[[Trip/Untitled]]`, takes the empty line's place, or goes on a new line below a line with text. The parent is written before the new page opens with the caret in its title, so the link is in the index when the title renames the page and the rename rewrites it, to `[[Trip/Packing]]`.

## Consequences

- The sidebar nests the page under its parent, since it is in the parent's folder; nothing else marks it as a subpage.
- Deleting the link line leaves the page, and deleting the page leaves a link to no page, as for any link. Notion moves the page to Trash with its block; Kioku keeps them apart, as files are.
- The link names the path, so it reads longer than a link by title. It stays right when another page has the same title.
