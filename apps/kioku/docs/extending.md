# Extending Kioku

Five things are made to be added: a block, a view layout, a property type, a command and a setting. Each is described here by its concept, with one real example to copy from. The rules every change keeps, one write pipeline, files as the truth and personal state off the workspace, are in [AGENTS.md](../AGENTS.md#principles); the checks are in [testing](testing.md).

Whatever you add, give it a test of what a person sees and does, add its behavior to [behavior](behavior.md) with that test, and name what it shows as [writing the UI](writing-ui.md) says.

## A block

A block is data: a spec made with `defineBlock` and registered in the block registry, which the editor's reading, writing, keys, menus, drops and `kioku mcp`'s guide are derived from. It picks one of the grammar's fixed Markdown forms, so the Markdown crate never changes. A built-in takes its folder, a line in `BUILT_IN_BLOCKS`, its look in `kernel.css`, the generated `blocks.gen.json`, its section of the body spec, and its line in behavior. An app's block takes the same spec, with its owner and version, but none of the built-ins' native forms or in-process parts, see [apps](apps.md). [Adding a block](blocks.md#adding-a-block) has the steps, [why pages are written this way](../crates/kioku-markdown/DESIGN.md) the reasons for the forms, and [custom blocks](decisions/custom-blocks.md) the contract every block follows, also one from outside the app.

Example: the toggle, `src/modules/editor/blocks/toggle/`, a directive with a trait.

## A view layout

A layout, such as a table or a board, is how a database's view shows its rows. Rust's `ViewType` in `kioku-format` names the layouts, and everything that names one asks it: the reader of `database.yaml`, its checks, `kioku mcp`'s guide, the JSON schema and the importers. The window has a descriptor for each, a `TLayout` listed in `LAYOUTS`, and `DatabaseContent`, View settings, the review's words and ⌘K ask it rather than the layout's name.

1. **Rust.** Add a variant to `ViewType` with its name, in `keys` any keys of a view only it reads, in `default_columns` how many properties it shows without `columns:`, and in `calculates` whether its foot calculates; what it fills in, as a board its grouping, goes in `database::view_query`. The bindings' `ViewType` and `VIEW_TYPES`, and the schema in `crates/kioku-format/schemas/`, are written again by `test:rust`; commit them. A Notion view of the same name then imports as it.
2. **Its folder.** Make `src/modules/database/layouts/<name>/` with its component and a `<name>.tsx` exporting its `TLayout`: its label and icon, the component drawn from the props every layout gets, how it fetches rows, whether its groups are optional sections or its columns, whether it shows sub-groups (as Rust's `ViewType::sub_groups` says), where New page goes and whether it opens the row, and its rows of View settings › Layout and › Group. Build it from the shared parts in `layouts/parts/` and the database module, never from another layout.
3. **The registry.** Add it to `LAYOUTS`, in `VIEW_TYPES`'s order; a unit test checks the two agree.
4. **Its words.** Name it in the spec's [views](../crates/kioku-format/SPEC.md#75-views) and [behavior](behavior.md) with a test of what a person sees.

These steps are the whole layout as long as it reads only the keys every view has. A key of its own, such as a gallery's preview, is a change of the format: read it in `definition::read_view` onto `DatabaseView`, write it from `ViewPatch` in `database::edit::views`, describe it in the schema's `View`, and write it into the workspace format. Example: the gallery, `src/modules/database/layouts/gallery/`, with its Card preview and Card size as its rows of View settings › Layout.

An app's layout needs none of these steps: the apps module adds a `TLayout` for each view an app declares to `$appLayouts`, with its `appType`, and Rust works its rows out as a table's, see [apps](apps.md).

## A property type

A property type is a value in a row's frontmatter that the whole app agrees on: Rust reads, checks, queries and computes it, and the window shows and edits it. There is no registry of types yet, so a type is added in each place that reads one, in this order:

1. **The file format.** How it is written in `database.yaml` and in a row's frontmatter, and how a value that doesn't fit is read, in the spec's [properties](../crates/kioku-format/SPEC.md#72-properties). Prefer a form that reads well as plain YAML.
2. **Rust's reader.** The type's name in `kioku_format::database::PropertyType`, and its kind in `database::schema`, which the index, queries and `kioku mcp` use. Then how its values filter, sort, group and compare in `database::query` and `database::compute`, and what it offers in a view, its filter conditions, calculations and grouping, in `database::property_types`. A setting of its own is a `Setting` of `database::edit`, and what a change to or from the type keeps is `edit::properties`' retype. The bindings follow from `test:rust`.
3. **The window.** How a value shows and how a person edits it, in the property value and property field components, with its icon and label in the list of types a person can pick; and how cells of it copy and paste.
4. **Writing values.** Values are written through the frontmatter writer by `set_properties`, as for every type, so a new type needs no writer of its own; its form goes in the writer's rules only when YAML alone can't hold it.
5. **Imports**, when Notion has the same type: map it in the importers.

Example: Files & media, `files`, which went through each of these steps in one change, with `tests/e2e/database/files-property.e2e.ts` as its test.

## A command

A command is something the person runs by name. It has one entry, and every way of running it reads that entry, so ⌘K, the menu and the keys never disagree.

1. Add it to `WINDOW_COMMANDS` when it needs no workspace, such as the appearance, or `WORKSPACE_COMMANDS` when it acts on the open one, in the shell module's `palette/app-commands.ts`: an id, icon, a verb-first label, a description of what it does for ⌘K's preview, keywords for search, and what it runs, or `isAvailable` when it applies only sometimes. Name the `screen` it belongs to, a database or Versions, when ⌘K should suggest it there before typing and keep it under that screen's chip.
2. When it is also an app menu item, name the item as its `menu`: ⌘K then runs it as the menu does and shows the menu's shortcut. A new menu item goes in Rust's app menu with its shortcut, and is handled where the shell runs menu items, so the native menu, its keys and the browser build run the same code.
3. When it needs Rust, call a command through `@/environment`; a new Rust command goes in its module's `commands.rs` and the command table, see [commands](architecture/rust.md#commands). One that changes files is a new op of `pages::apply`, never a command that writes on its own, see [adding a change](architecture/writing-files.md#adding-a-change).
4. When agents should have it too, `kioku mcp` exposes it as a tool calling the same module code, see [agents](agents.md#tools).

Examples: "New database", an entry that runs a workspace op itself, and "Save version", an entry for the menu item with ⌘S. When a command mixes into search above pages is in [commands in search](decisions/commands-in-search.md).

## A setting

First decide its scope, which says where it shows, then where it is kept.

- **Kioku settings** when it is the same in every workspace on this Mac and a person would look for it without a workspace open: how the app looks and types, such as the theme or smart quotes, and later the account and updates. Its section is one of `KIOKU_SECTIONS`.
- **Workspace settings** when it belongs to one workspace, so two workspaces may differ: its name, its folder and connections, how its versions are made and backed up. Its section is one of `WORKSPACE_SECTIONS`, a section of the Settings tab, `TSettingsSection`.

A setting is in exactly one scope, by its section; never show one in both. Then decide whose it is, which says where it is kept:

- **The workspace's**, which travels with it to other devices and to agents: a top-level key of `kioku.yaml`, written through the `SetSettings` op, so it merges and is recorded like any write, and documented under [settings](../crates/kioku-format/SPEC.md#11-settings). Example: the workspace's name, `set_workspace_name`.
- **The person's on this device**, such as the theme or the week's first day: a small owner in the window that defines one `settingState`, with its key in `settings.json` in camelCase, a validator and a fallback: state read at once at start, which follows other windows' changes. Rust keeps the file and needs no change; one workspace's setting is a `deviceSetting` read and written `at` the workspace's path. Never in the workspace's files, see [personal state stays on the device](decisions/personal-state-stays-on-the-device.md). A change of a setting's shape is a new key, or, once Kioku has shipped, a step in the settings file's chain, `MIGRATIONS` in `modules::device_settings`, which raises the file's version. Example: the week's start, `src/hooks/use-week-start.ts`. What changes at every click, such as a width or what is open, is view state instead, a `deviceRecord`.

Then show it: a `Setting` row in its section, in the `SettingsGroup` it belongs to, whose id is an entry of `SETTINGS_ENTRIES` with keywords, so ⌘K finds it and lands on the row in the place of its scope. A surface may also open the setting from where it applies, through `ShellCx.openSetting`, or a page through `OpenSettingContext`, as an embed's Change in Settings opens Load embeds in Kioku settings, and History's ⋯ menu opens Versions and backup at Make versions.
