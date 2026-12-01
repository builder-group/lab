# kioku-format

The rules of Kioku's workspace format that need no disk, window or app: how files are named, what a page's title is, which page a link names, the format's own files and their versions, how frontmatter changes, how YAML merges and the sidebar's order. It is the layer above the page body's grammar, `kioku-markdown`, which it asks for a page's leading heading and links; that crate never depends on this one. Kioku's writers, `kioku mcp` and the Notion importers ask this crate, so every writer names a file and edits a property alike. It does no I/O and keeps no state.

```rust
use kioku_format::{frontmatter, names};
use serde_json::{json, Map};

assert_eq!(names::file_name("Q1: plan", names::NameStyle::Slug), "q1-plan");
assert_eq!(names::companion("trips.md", false).as_deref(), Some("trips"));

// Setting a property rewrites only its lines: the comment and the other keys stay as written
let page = "---\nStatus: Draft # by hand\nTags: [a, b]\n---\nBody\n";
let mut set = Map::new();
set.insert("Status".into(), json!("Done"));
let changed = frontmatter::set(page, &set, &[])?;
assert_eq!(changed, "---\nStatus: Done # by hand\nTags: [a, b]\n---\nBody\n");
```

Two documents are the normative spec these rules implement:

- [SPEC.md](SPEC.md): the workspace format a writer writes: pages as files, slug names, `title:`, frontmatter's keys, databases and `_templates`, links' paths, versions and the family registry, and reserved names
- [COMPATIBILITY.md](COMPATIBILITY.md): files from other tools: pages without `title:`, names that aren't slugs, short and title links, and `aliases`

The page's body is `kioku-markdown`'s [SPEC.md](../kioku-markdown/SPEC.md). The [workspace format](../../docs/workspace-format.md) describes the rest of the files, and [architecture](../../docs/architecture.md#names) says how the app uses these rules.

## The rules it owns

- **Names** (`names`). What a path is: a page is a file ending in `.md` in any case, its companion is the folder of the same name beside it, a database's file is `database.yaml` in a folder (`is_database_file`, `database_of`), and paths are workspace-relative with `/`. The one derivation from a title to a name, `file_name`, with the workspace's naming style as a parameter (`NameStyle`, the slug for now), an attachment's (`asset_name`), how names compare after NFC and simple case folding, accents kept (`fold`, `same`), what names clash by (`name_key`, `is_reserved` for Windows' device names), and the first free name with `-2` on a clash (`free_name`, `copy_name`). Callers say which names a folder holds through `is_taken`.
- **Titles** (`title`). A page's title: `title:`, else the body's leading level-1 heading as `kioku-markdown` reads it, else the file name (`read`, or `of` for a page parsed already); a database's (`of_database`); a page's `aliases`; and setting the title, which moves a leading heading into `title:` (`with_title`).
- **Links** (`links`). Which page a link names, by COMPATIBILITY's order, over any `Pages`: by path, a row of the same database, a path's end, then a title or alias, with ambiguity (`resolve`); the form a writer writes, the full path (`target_for`); and `Changed`, the pages as an op would leave them, so a rename can tell which links would name another page.
- **Layout** (`layout`). The names the format gives its own files and folders: `DATABASE_FILE`, `SETTINGS_FILE` and a database's `_templates/` (`TEMPLATE_FOLDER`, `template_folder`, `template_database`), and the files at the root for the workspace's tools that the sidebar doesn't list, `HIDDEN_AT_ROOT` (`names::is_hidden`).
- **Format versions** (`format`, `versions`). The `$kioku:` tag of `database.yaml` and `kioku.yaml`, read tolerantly with untagged as current (`read`), the line a new file starts with (`Format::tag_line`), and the refusal of a write in a newer version (`check_write`). The families, `workspace`, `database` and `view`, each with its current version from its list of migrations, and `migrate`, which runs the chain on a text and checks each step. Every list is empty: every family is at version 1.
- **Frontmatter editing** (`frontmatter`, `yaml`). Reading a page's properties with the YAML 1.2 core schema as JSON values, and setting, removing and renaming them line by line, every other byte kept. A change that wouldn't read back as meant is refused with a `Refusal` rather than written.
- **YAML merge** (`yaml_merge`). The three-way merge of a frontmatter or `database.yaml` that two devices changed, entry by entry, and of plain lists by value (`merge_mapping`, `merge_sequence`). `None` is a conflict for the person.
- **Order** (`order`). The rules of a folder's `order:` list: which names it keeps, whether names are already in title order, the shortest list that gives an order, and the list after a rename or removal.

## What it isn't

- **A file layer.** It never reads a folder or a file. Kioku's `files::names::free_path` lists a folder and asks `free_name`, and `pages::order` reads and writes the list in its file.
- **A Markdown reader.** A page's body belongs to the `kioku-markdown` crate, which this crate asks for a page's leading heading. This crate reads only the frontmatter at its top.
- **The database reader.** What a `database.yaml` means, its properties, views and their problems, belongs to the app's `database::definition`. This crate knows only the file's name and format tag.
- **The app's contract.** It has no Tauri or specta types and no `KiokuError`. Errors are its own: `Refusal`, or a message for the person.

## Tests

```sh
cargo test -p kioku-format
cargo test -p kioku-format --test spec      # the specs' examples alone
```

The tests sit beside the code they check and need nothing beyond the crate, and the example above runs as a doc test. `tests/spec.rs` takes every example of `SPEC.md` and `COMPATIBILITY.md` by its anchor: a `read-…` reads as its `Reads:` line states, a title or which page each link names, and an `ex-…` is what a writer writes from what its `Writes:` line states. It checks the spec's table of titles and file names too. The test that every writer names a page alike stays in the app, since it drives the app's commands, `kioku mcp`, templates and the importer.
