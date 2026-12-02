# A Page's Subpages Keep Their Order in the Page

Date: 2026-11-30
Last reviewed: 2026-12-01
Status: accepted

## Context

Notion's sidebar shows pages in the order the person gave them: a new page goes last, and a drag puts it anywhere. Kioku listed them by title, so an imported workspace lost its order and nothing could be moved up or down.

The order is the workspace's, not the device's: it follows the workspace to every device, like the pages. It needs to:

- read well in a diff and in other tools, as YAML a person can edit
- hold up when a page is renamed outside Kioku, in Finder or another editor
- be absent while nobody reordered, so pages then sort by title as before
- change one file for one drag, through `pages::apply` like every write

## Options Considered

### A key on each page, such as `order: 3`

Each page says where it goes among its siblings. A page renamed outside Kioku keeps its place, since the key moves with it. Not chosen because:

- the order of a folder is spread over every page in it, so no file shows it and a diff of one drag touches the pages it passes
- the first drag in a folder has to number every sibling, and later drags renumber them or use ever longer fractions
- a page moved to another folder carries a number that means nothing there
- every page gets a line that isn't about the page

### A file in the folder, such as `Trips/order.yaml`

The folder's order in one file. Not chosen because it adds a file to every ordered folder that isn't a page, which people would wonder about, and that other tools show as clutter. A hidden name would be one Kioku refuses to write, see [one write pipeline](one-write-pipeline.md).

### A list of names in the parent

`order: [Lisbon, Porto, Day trips]` in the frontmatter of the page that holds the subpages, `Trips.md` for `Trips/`, and `order:` in `kioku.yaml` for the top level. One drag changes one line of one file. Names are titles, the file names without `.md`, like a board's dragged `order:` in a view.

This is the current fit.

### Where a new page goes

Notion puts a new page last, where the person looks for it. Sorted by title among the pages nobody ordered, a new page lands among the U's as "Untitled", moves again once titled, and in an ordered folder goes among the unlisted pages rather than at the end. The options:

- **Title order.** No extra lines, but Kioku differs visibly from Notion each time a page is made.
- **Append to an existing `order:` only.** One line per page, but a parent nobody ordered still sorts by title, every new workspace's top level included.
- **Append always**, listing the parent's pages first when it kept no order. The first new page in such a parent writes a few lines, each later one a line.

The last is the current fit.

## Decision

- A page's `order:` lists the titles of its subpages in the order the sidebar shows them; `kioku.yaml`'s `order:` lists the top level. Listed pages, folders and databases come first, in that order, and the rest after them by title, as before anything was dragged. A name that names nothing there is skipped. See [workspace format](../../crates/kioku-format/SPEC.md#5-frontmatter).
- Only the parent's file holds the order. A plain folder without a page of its name has nowhere to keep one, so it lists by title. A database's rows have their order in its views, and a row's subpages aren't in the sidebar, so rows get no `order:`.
- `order:` is the page's own, like `icon:` and `cover:`, not a property.
- A page the person makes in the window, such as by ⌘N, the sidebar's New page and New page inside, or a new tab's New page, goes last among its siblings, as in Notion: `Op::Create` appends its name to the parent's `order:`. A parent without an order first gets its pages in the order the sidebar shows them, the new one last. Agents, templates' repeats, a database's rows and Duplicate add nothing, so their pages sort by title after the listed ones.
- The sidebar's drag writes it with `Op::Place`, which moves the page into the parent when it is elsewhere and writes the parent's list in the same op. The list changes only as much as the place needs: it keeps what it listed and adds the dropped page and the pages before it that title order wouldn't put there, so a parent without an order gets none while the drop leaves its pages in title order. A page dropped onto another goes after the pages that one lists, or where its title puts it when it lists none, rather than last, which would list every sibling. A move out of a parent takes its entry out, and the list goes once what is left is the order by title, so an undone drag leaves the parent byte for byte as it was. A rename in Kioku renames the entry, and a move out of a parent takes it out of the old list, like `favorites:` follows a rename.
- The Notion import writes `order:` where Notion's order differs from the titles', from the order of each page's child blocks.

## Consequences

- A drag shows in Versions as one changed line in the parent page, or a few for the pages it passed in a folder that listed none.
- A page renamed or moved outside Kioku drops out of its parent's list and goes after the listed pages, among the others by title; the rest keep their places. Putting it back is one drag.
- A new page lands where the person looks for it, at the end, and stays there while its title is typed, since a rename in Kioku renames its entry. Sorting by title would put "Untitled" among the U's and move it again once titled.
- Each new page adds one line to its parent's file. The first in a parent that kept no order lists every sibling, a few lines, as the first drag does, and the top level's order is in `kioku.yaml`, so a new top-level page also shows "Workspace settings" in Changes and in the version's name. Notion shows the same: adding a subpage edits its parent, since the parent gets a link block.
- Pages that arrive other ways, from an agent, a repeat or another app, go after the listed ones by title, so an agent's new page changes only its own file.
- A page's frontmatter can hold a list of names that isn't about the page itself. Markdown mode and other tools show it.
- Two devices that reorder the same folder before syncing change the same lines, and the merge asks the person to pick one, as for any other edit of one line.
