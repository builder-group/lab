# Extending Kioku

Four things are made to be added: a block, a property type, a command and a setting. Each is described here by its concept, with one real example to copy from. The rules every change keeps, one write pipeline, files as the truth and personal state off the workspace, are in [AGENTS.md](../AGENTS.md#principles); the checks are in [testing](testing.md).

Whatever you add, give it a test of what a person sees and does, add its behaviour to [behaviour](behaviour.md) with that test, and name what it shows as [writing the UI](writing-ui.md) says.

## A block

A block is data: a spec made with `defineBlock` and registered in the block registry, which the editor's reading, writing, keys, menus and drops are derived from. It picks one of the grammar's fixed Markdown forms, so the Markdown crate never changes.

1. Pick its form: a CommonMark or GFM form where one fits, a directive (`:::name`) for a block holding Markdown, a fence (` ```kioku-name `) for one configured by settings.
2. Make a folder for it among the built-in blocks with its spec, its React parts and its CSS, importing the editor only from the block core, and list it in `BUILT_IN_BLOCKS`.
3. Give it the traits of the behaviour it shares with a built-in, such as `open` for one that folds, rather than code of its own in the kernel.
4. Write its Markdown form into [workspace format](workspace-format.md#blocks-beyond-commonmark), with a unit test that reads, saves untouched and saves an edit.

Example: the toggle, `src/modules/editor/blocks/toggle/`, a directive with a trait. [Blocks](blocks.md#adding-a-block) has every field and the steps in full; [a fixed grammar](decisions/fixed-grammar.md) has the reasons.

## A property type

A property type is a value in a row's frontmatter that the whole app agrees on: Rust reads, checks, queries and computes it, and the window shows and edits it. There is no registry of types yet, so a type is added in each place that reads one, in this order:

1. **The file format.** How it is written in `database.yaml` and in a row's frontmatter, and how a value that doesn't fit is read, in [workspace format](workspace-format.md#property-types). Prefer a form that reads well as plain YAML.
2. **Rust's reader.** The type's name in `database::definition`, and its kind in `database::schema`, which the index, queries and `kioku mcp` use. Then how its values filter, sort, group and compare in `database::query` and `database::compute`. The bindings follow from `test:rust`.
3. **The window.** The type in the database module's types, with its filter operators; how a value shows and how a person edits it, in the property value and property field components, with its icon and label in the list of types a person can pick; and how cells of it copy and paste.
4. **Writing values.** Values are written through the frontmatter writer by `set_properties`, as for every type, so a new type needs no writer of its own; its form goes in the writer's rules only when YAML alone can't hold it.
5. **Imports**, when Notion has the same type: map it in the importers.

Example: Files & media, `files`, which went through each of these steps in one change, with `e2e/files-property.e2e.ts` as its test.

## A command

A command is something the person runs by name. It has one entry, and every way of running it reads that entry, so ⌘K, the menu and the keys never disagree.

1. Add it to `APP_COMMANDS` in the shell module, with an id, icon, label, keywords for search, and what it runs, or `isAvailable` when it applies only sometimes.
2. When it is also an app menu item, name the item as its `menu`: ⌘K then runs it as the menu does and shows the menu's shortcut. A new menu item goes in Rust's app menu with its shortcut, and is handled where the shell runs menu items, so the native menu, its keys and the browser build run the same code.
3. When it needs Rust, call a command through `@/environment`; a new Rust command goes in its module's `commands.rs` and the command table, see [errors](architecture.md#errors). One that changes files is a new op of `pages::apply`, never a command that writes on its own, see [adding a change](architecture.md#adding-a-change).
4. When agents should have it too, `kioku mcp` exposes it as a tool calling the same module code, see [agents](agents.md#tools).

Examples: "New database", an entry that runs a workspace op itself, and "Save version", an entry for the menu item with ⌘S. When a command mixes into search above pages is in [commands in search](decisions/commands-in-search.md).

## A setting

First decide whose it is.

- **The workspace's**, which travels with it to other devices and to agents: a top-level key of `kioku.yaml`, written through the `SetSettings` op, so it merges and is recorded like any write, and documented under [settings](workspace-format.md#settings). Example: the workspace's name, `set_workspace_name`.
- **The person's on this device**, such as the theme or the week's first day: a small owner in the window that reads and writes one key of the window's storage, read at once at start, and never in the workspace's files, see [personal settings stay in the window's storage](decisions/personal-settings-on-the-device.md). Example: the week's start, `src/components/date-picker/week-start.ts`.

Then show it: a row in Settings, in its section, whose id is an entry of `SETTINGS_ENTRIES` with keywords, so ⌘K finds it and lands on the row. A rarely changed setting may stay in a dialog beside what it governs, as how versions are made does, but ⌘K finds only what Settings lists.
