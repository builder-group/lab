# Databases

How Kioku reads and writes `database.yaml`, runs queries over rows, makes pages from templates and repeats, and draws views in the window. What the files hold is the spec's [databases and templates](../../crates/kioku-format/SPEC.md#7-databases-and-templates). Part of [architecture](../architecture.md).

## Database files

`database.yaml` has one reader, `database::definition`, and everything reads it through it: the index's schemas, queries, `kioku mcp` and the window. So they never disagree about a file.

The file's words, such as a property's type, an option's color or a repeat's period, its keys, the color an option shows in, a new database's file and how new entries are written are the format's, in `kioku_format::database`. The reader, the edits and the importer all ask it, so a file Kioku makes and one an import makes are written alike.

- **The window** gets a typed database from `read_database` or `read_databases`: its own properties, the reverse sides other databases add, views, templates and repeats, icon and cover, its format's version, whether it is read-only, and its diagnostics. It never reads `database.yaml` itself.
- **Diagnostics** list what the reader kept or left out, by kind: the file's syntax or format, an unknown key, a property, a view (with the view's name) or a template. Every kind but an unknown key is a problem. A view's problems come from the same check `query_database` applies to an agent's filters, and show as a notice in the view.
- **Caching.** Parsed files are kept per workspace with the stamp they were read at. While a watcher follows the workspace, a file is read again only once the watcher or `apply` named it or a folder above it. Views' diagnostics are worked out on each read, since they depend on other databases' reverse sides.
- **Writes.** `apply` checks every write of a `database.yaml`: the new text must read as YAML and be in no newer format, and `definition::check` lists the problems it adds to the file's, compared view by view. An agent's write that adds one is refused with the message the notice shows, naming the file and the view. The person's isn't, since a person's edit can make a view stale on purpose, such as changing the type of a property a view filters by; the view then says so.
- **Edits.** Every change of the file is an op of `apply` worked out in Rust: a rename of a property or an option (`property_rename`, `option_rename`), which also changes rows and other databases, and every other change as a typed `DatabaseEdit` of one file (`database::edit`): a property added, duplicated, changed or removed, a view added, set or removed, the icon, the cover and the templates. The window sends what to change, never text. An edit changes the file's content and `edit::lines` writes only the lines of what changed: entries and list items that stay keep their text and comments, an item that only moved keeps its text, and what changed is written as people write it by hand, by the format's writer. The result must read as meant, or the edit is refused. Undo writes the text from before the edit back, merged with what changed since like any write.
- **Removing a property** takes it out of its views' columns, sorts, grouping, filters, widths and calculations. Rollups and formulas that read it, of its own database or another, through a relation or its other side, stay as written and break, as in Notion: the edit names them (`property_rename::readers`), the window says so in the toast with Undo, and each shows its error.
- **View blocks.** A ` ```kioku-view ` block's own settings are read in the window, with the operator words Rust exports, since the block's edits follow what it shows as the person types. The database its `database:` names comes from Rust's `find_databases`, the reading of a database's name that queries use, and `kioku mcp` checks a block an agent writes through `definition::check_block`.
- **What a type offers in a view**, its filter conditions in Notion's order and the one a new filter starts with, its calculations, whether it is worked out on reading and whether a view groups by it, is one table in `database::property_types`, which the window reads through the bindings and words itself.
- **Format tags** are `kioku_format::versions`: reading a file's `$kioku:` tag tolerantly, refusing a write in a newer version, and the line a new file starts with.

## Queries

The index reads `database.yaml` through the same reader, so it knows every type, also the reverse sides other databases add. Relations are page links in frontmatter; reverse sides, date matches, rollups, formulas and created and edited times are worked out per query and never written (`database/query.rs`, `compute.rs`, `formula/`). Sorting, filtering, grouping and counting run in SQL.

- Each database a query touches loads once, rows parse their frontmatter on first use, and values are cached per row, so a rollup over thousands of linked rows reads each once.
- Only computed values a filter, sort or group reads are worked out for every row, into a temporary table SQL then filters; the rest only for the rows shown.
- In query results, relations are lists of `{ path, title }`, `path` being `null` for a link that names no row, dates are as stored, and a computed value that fails is `{ error }`.
- The window asks only for rows near what it shows: a table or list fetches the rows near the visible part with a margin on either side, an embedded view its first rows up to its `limit`, and a board first the groups and their counts without rows, then each shown column's window of rows. A view's hand-placed `order` goes to the query as titles, which come first in their group.

## Templates and repeats

Rust renders templates and makes their pages for the window and agents alike (`modules/templates`), so New, the empty row's template picker, the repeats and `create_from_template` make the same page: its variables filled in, its presets set where the page has no value, and the template's comments kept. A page from a template that isn't written yet, such as today's page that ⌘J opens before its repeat made it, comes back as text the window keeps in memory until its first edit, or until its file is made by its repeat, `kioku mcp` or a pull; typing then merges with that file.

The repeats run in Rust once per due page and device, and each device remembers the occurrences it made in `repeats.json` among its [local records](../versions-and-sync.md#local-records), so a page deleted after it was made doesn't come back. The window's `RepeatsCx` asks for them when the workspace opens, at the next due moment and when the window gets focus, passing its local time. Opening runs them before it first reads the tree, so the first open of a day shows today's page at once. `kioku mcp` runs them before an agent's tool call, at most once a minute, so today's page is there while the app is closed. Pages a repeat makes are the person's, not the agent's.

## Views in the window

`src/modules/database` draws views, rows and property editors, and sends the edits of `database.yaml`, its `templates:` included, through `DatabaseWrites.edit`. A view's changes show at once and are sent a moment later as one `setView` patch of the settings that changed (`useViews`).

- **Layouts** form a registry: each layout is a folder under `database/layouts/` whose descriptor, a `TLayout` in `LAYOUTS`, says what differs by layout: its component, how it fetches rows, how it groups, where New goes, how many properties it shows and its parts of the view menu. The view hands every layout the same props. Only the code that picks a layout imports `LAYOUTS`; the parts layouts build on, such as the column menus, are given the layout they need, so no import runs in a circle. Rust's `ViewType` in `kioku-format` names the same layouts and the keys each reads. Adding one is [a view layout](../extending.md#a-view-layout).
- **A new row** in any layout comes from `createRow` given the view, and in a group the group's value: Rust's `new_row_values` works out what it starts with from the view's query (`database::new_row`), so a table's New page, a board's column and a gallery's card give the same row.
- **Opening a row** goes through `useOpenRow`: as a full page, or in the workspace's peek. New opens the new row the same way, so the row's title takes the keys typed since the click wherever it shows.
- **Subscriptions.** A view queries again when a change touches a database its last answer read, and a schema when its `database.yaml` changed, so a save elsewhere queries nothing.
