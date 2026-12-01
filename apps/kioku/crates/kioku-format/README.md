# kioku-format

The rules of Kioku's workspace format that need no disk, window or app: how files are named, the format's own files and their versions, how frontmatter changes, how YAML merges and the sidebar's order. Kioku's writers, `kioku mcp` and both Notion importers ask this crate, so every writer names a file and edits a property alike. It does no I/O and keeps no state.

```rust
use kioku_format::{frontmatter, names};
use serde_json::{json, Map};

assert_eq!(names::file_name("Q1: plan"), "Q1\u{A789} plan");
assert_eq!(names::companion("Trips.md", false).as_deref(), Some("Trips"));

// Setting a property rewrites only its lines: the comment and the other keys stay as written
let page = "---\nStatus: Draft # by hand\nTags: [a, b]\n---\nBody\n";
let mut set = Map::new();
set.insert("Status".into(), json!("Done"));
let changed = frontmatter::set(page, &set, &[])?;
assert_eq!(changed, "---\nStatus: Done # by hand\nTags: [a, b]\n---\nBody\n");
```

The [workspace format](../../docs/workspace-format.md) is the contract these rules implement, and [architecture](../../docs/architecture.md#names) says how the app uses them.

## The rules it owns

- **Names** (`names`). What a path is: a page is a file ending in `.md` in any case, its companion is the folder of the same name beside it, a database's file is `database.yaml` in a folder (`is_database_file`, `database_of`), and paths are workspace-relative with `/`. The file name a title gets (`file_name`), an attachment's (`asset_name`), the untitled rule (`is_untitled`), how names compare without case or accents (`fold`), and the first free name for a page or folder with its companion (`free_name`, `copy_name`). Callers say which names a folder holds through `is_taken`.
- **Layout** (`layout`). The names the format gives its own files and folders: `DATABASE_FILE`, `SETTINGS_FILE` and `TEMPLATE_FOLDER`, and the files at the root for the workspace's tools that the sidebar doesn't list, `HIDDEN_AT_ROOT` (`names::is_hidden`).
- **Format versions** (`format`). The `kioku:` tag of `database.yaml` and `kioku.yaml`, read tolerantly (`read`), the line a new file starts with (`Format::tag_line`), and the refusal of a write this build couldn't read back (`check_write`).
- **Frontmatter editing** (`frontmatter`, `yaml`). Reading a page's properties with the YAML 1.2 core schema as JSON values, and setting, removing and renaming them line by line, every other byte kept. A change that wouldn't read back as meant is refused with a `Refusal` rather than written.
- **YAML merge** (`yaml_merge`). The three-way merge of a frontmatter or `database.yaml` that two devices changed, entry by entry, and of plain lists by value (`merge_mapping`, `merge_sequence`). `None` is a conflict for the person.
- **Order** (`order`). The rules of a folder's `order:` list: which names it keeps, whether names are already in title order, the shortest list that gives an order, and the list after a rename or removal.

## What it isn't

- **A file layer.** It never reads a folder or a file. Kioku's `files::names::free_path` lists a folder and asks `free_name`, and `pages::order` reads and writes the list in its file.
- **A Markdown reader.** A page's body belongs to the `kioku-markdown` crate. This crate reads only the frontmatter at its top.
- **The database reader.** What a `database.yaml` means, its properties, views and their problems, belongs to the app's `database::definition`. This crate knows only the file's name and format tag.
- **The app's contract.** It has no Tauri or specta types and no `KiokuError`. Errors are its own: `Refusal`, or a message for the person.

## Tests

```sh
cargo test -p kioku-format
```

The tests sit beside the code they check and need nothing beyond the crate, and the example above runs as a doc test. The test that every writer names a page alike stays in the app, since it drives the app's commands, `kioku mcp`, templates and the importer.
