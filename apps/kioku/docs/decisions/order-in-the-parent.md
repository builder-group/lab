# A Page's Subpages Keep Their Order in the Page

Date: 2026-11-30
Last reviewed: 2026-11-30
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

## Decision

- A page's `order:` lists the titles of its subpages in the order the sidebar shows them; `kioku.yaml`'s `order:` lists the top level. Listed pages, folders and databases come first, in that order, and the rest after them by title, as before anything was dragged. A name that names nothing there is skipped. See [workspace format](../workspace-format.md#pages).
- Only the parent's file holds the order. A plain folder without a page of its name has nowhere to keep one, so it lists by title. A database's rows have their order in its views, and a row's subpages aren't in the sidebar, so rows get no `order:`.
- `order:` is the page's own, like `icon:` and `cover:`, not a property.
- The sidebar's drag writes it with `Op::Place`, which moves the page into the parent when it is elsewhere and writes the parent's list in the same op. A parent without an order gets none while the drop leaves its pages in title order, such as a page dropped into one that held none. A rename in Kioku renames the entry, and a move out of a parent takes it out of the old list, like `favorites:` follows a rename.
- The Notion import writes `order:` where Notion's order differs from the titles', from the order of each page's child blocks.

## Consequences

- A drag shows in Versions as one changed line in the parent page, or a few for the first drag in a folder, which lists every sibling.
- A page renamed or moved outside Kioku drops out of its parent's list and goes after the listed pages, among the others by title; the rest keep their places. Putting it back is one drag.
- A new page goes after the listed ones, so in an ordered folder it lands near the end, as in Notion; in a folder without an order it sorts by title.
- A page's frontmatter can hold a list of names that isn't about the page itself. Markdown mode and other tools show it.
- Two devices that reorder the same folder before syncing change the same lines, and the merge asks the person to pick one, as for any other edit of one line.
