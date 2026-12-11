# kioku-format

The rules of Kioku's workspace format that need no disk: how a file is named from its title, what a page's title is, which page a link names, how frontmatter and YAML change, and the format's versions. Every writer that asks this crate, an app, an agent's tool or an importer, names a file and edits a property alike.

```rust
use kioku_format::{frontmatter, names, title};
use serde_json::{json, Map};

// The file name a title gets
assert_eq!(names::file_name("Q1: plan", names::NameStyle::Slug), "q1-plan");

// A property set: only its line changes, the comment and the other keys stay as written
let page = "---\ntitle: Garden plan\nStatus: Draft # by hand\nTags: [a, b]\n---\nBeds\n";
let set = Map::from_iter([("Status".to_string(), json!("Done"))]);
let page = frontmatter::set(page, &set, &[])?;
assert_eq!(page, "---\ntitle: Garden plan\nStatus: Done # by hand\nTags: [a, b]\n---\nBeds\n");
assert_eq!(title::read("garden-plan.md", &page).written, "Garden plan");
# Ok::<(), kioku_format::frontmatter::Refusal>(())
```

## Install

The crate lives in Kioku's repository and isn't published. Depend on it by path:

```toml
[dependencies]
kioku-format = { path = "../kioku-format" }
```

The `specta` feature derives `serde::Serialize`, `serde::Deserialize` and `specta::Type` on the types an app sends to a TypeScript window and back, such as `views::ViewType` and `database::PropertyType`, written as their names. It is off by default.

## What it owns

- **Names** (`names`): what a path is, the slug a title gets, how names compare (NFC and simple case folding, accents kept), what they clash by, and the first free name. Callers say which names a folder holds through an `is_taken` callback.
- **Titles** (`title`): `title:`, else the body's leading level-1 heading, else the file name; a page's `aliases`; and setting the title, which moves a leading heading into `title:`.
- **Text** (`text`): text compared without case or accents, as a view's filters compare values.
- **Links** (`links`): a link's target, the links a property's value holds, which page a link names over any `Pages`, by path, row, path end, then title or alias, with ambiguity, and the form a writer writes.
- **Anchors** (`anchors`): a new block anchor's id, from the block's first words, unique in its page compared without case, and the anchor a link's `#^id` names.
- **Frontmatter** (`frontmatter`): a page's properties as JSON values, set, removed and renamed line by line. A change that wouldn't read back exactly as meant is refused with a `Refusal`.
- **Media** (`media`): the files a page links by path, read relative to the page with each segment percent-decoded, the folder a page's new files go in, and the link a page writes to one, in Markdown or as a value.
- **YAML** (`yaml`, `yaml_merge`): YAML 1.2 core schema read as JSON, strings written plain or quoted by the spec, and the three-way merge of YAML that two devices changed, entry by entry.
- **Versions** (`versions`): the one version of a workspace's files, `format:` in its `kioku.yaml`, and whether it is one this build doesn't know.
- **Views** (`views`): the layouts a database's view shows its rows in, `ViewType`, and the keys each layout reads.
- **Dates** (`dates`): a date property's value, a day, a day and time or a range of either, as every writer writes and every reader reads it.
- **Databases** (`database`): the words `database.yaml` takes, such as a property's type, an option's color or a repeat's period, its keys, its title, the color each option shows in, and the writer of new entries in the style people write by hand.
- **Templates** (`template`): a template's variables, `{{date}}`, and its frontmatter read and changed with them in it.
- **Apps** (`apps`): an app's manifest, `app.yaml`, read with each problem and its fix, the permissions it asks for as words, the web origins it may reach, and an app block's YAML body read and written.
- **Layout and order** (`layout`, `order`): the names of the format's own files, and a folder's `order:` list.

`schemas/` holds the JSON Schemas of `database.yaml`, `kioku.yaml`, a page's view block and an app's `app.yaml`, for editors and agents. The app writes them from the types it reads those files into, and a test fails when they are stale.

Errors are typed (`Refusal`, `YamlError`, `Conflict`) with a neutral `Display`; the words a person reads belong to the app.

## What it isn't

- **A file layer.** It never reads a folder or a file and keeps no state.
- **A Markdown reader.** A page's body, and where its frontmatter ends, belong to `kioku-markdown`, which this crate builds on.
- **The database engine.** The spec says what a `database.yaml`'s properties, views and templates mean (section 7); reading them with what doesn't fit, editing them line by line, queries, rollups and formulas belong to the app's `database` and `templates` modules. This crate has the file's words and keys, and writes new entries.

## Specs

The rules are normative in two documents beside the crate, and `tests/spec.rs` runs every example in them by its anchor:

- [SPEC.md](SPEC.md): the workspace format a writer writes
- [COMPATIBILITY.md](COMPATIBILITY.md): how a reader takes files from other tools

[views/](views/README.md) is a small workspace of views with the rows each must show, for anyone's reader. Kioku's engine runs it in the app's tests.

A page's body is `kioku-markdown`'s [SPEC.md](../kioku-markdown/SPEC.md).

Where Kioku doesn't match the spec yet:

- **A string-typed key's source text** (SPEC section 6): `title: 1.50` should read as "1.50", but YAML values are read as JSON, so a number keeps only its value and the title reads as "1.5".

## Tests

```sh
cargo test -p kioku-format
cargo clippy -p kioku-format --all-targets -- -D warnings
```

## Rust version and license

Rust 1.89 or newer, as comrak, which `kioku-markdown` builds on, needs. AGPL-3.0-only, as Kioku.
