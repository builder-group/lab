# Workspace format

What a Kioku workspace holds and how its files relate, with a link to the rule for each. The rules themselves are in four specs, the only normative source for the format:

- the [workspace format](../crates/kioku-format/SPEC.md): names, titles, frontmatter, YAML, databases, templates, links, versions and settings
- the [page body](../crates/kioku-markdown/SPEC.md): the Markdown after a page's frontmatter, every block and inline form
- their COMPATIBILITY files, what a reader also accepts from other tools: [the workspace's](../crates/kioku-format/COMPATIBILITY.md) and [the body's](../crates/kioku-markdown/COMPATIBILITY.md)

A change to what Kioku writes is a change to a spec first. Why the format is plain files is in [files are the truth](decisions/files-are-the-truth.md).

## What a workspace holds

A workspace is a folder, usually a git repository's, that anyone can read and edit without Kioku:

```txt
notes/
├── kioku.yaml                 the workspace's version and shared settings
├── AGENTS.md                  how the workspace is organized, for agents
├── garden-plan.md             a page
├── garden-plan/               its subpages, databases and attachments
│   ├── beds.md
│   └── beach-day.png
└── reading-list/              a database
    ├── database.yaml          its title, properties, views and templates
    ├── piranesi.md            a row: its properties in frontmatter, notes below
    └── _templates/
        └── book.md            a template for new rows
```

| Piece                                    | What it is                                                                                                                                                                                                                                                    | Its rules                                                                                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page                                     | a `.md` file named by its title's slug, `title:` and properties in YAML frontmatter, Markdown below                                                                                                                                                           | [names](../crates/kioku-format/SPEC.md#3-names), [titles](../crates/kioku-format/SPEC.md#4-titles), [frontmatter](../crates/kioku-format/SPEC.md#5-frontmatter), [YAML values](../crates/kioku-format/SPEC.md#6-yaml-values) |
| Body                                     | blocks in CommonMark and GFM, then the forms GitHub and Obsidian render, then Kioku's own: date mentions, colors, toggles, columns, block anchors, embeds of pages and blocks, synced blocks, and fenced blocks for views, bookmarks, web embeds and contents | [the body spec](../crates/kioku-markdown/SPEC.md)                                                                                                                                                                            |
| Subpages and attachments                 | in the folder of the page's name beside it, moving with it                                                                                                                                                                                                    | [files and folders](../crates/kioku-format/SPEC.md#2-files-and-folders)                                                                                                                                                      |
| Database                                 | a folder with a `database.yaml`; its rows are the pages directly inside it, its templates in `_templates/`                                                                                                                                                    | [databases and templates](../crates/kioku-format/SPEC.md#7-databases-and-templates)                                                                                                                                          |
| Properties, relations, rollups, formulas | declared in `database.yaml`, stored in rows' frontmatter, or worked out by the reader                                                                                                                                                                         | [properties](../crates/kioku-format/SPEC.md#72-properties), [relations](../crates/kioku-format/SPEC.md#73-relations), [rollups and formulas](../crates/kioku-format/SPEC.md#74-rollups-and-formulas)                         |
| Views                                    | a database's saved views in `database.yaml`, and views shown in a page as ` ```kioku.view ` blocks                                                                                                                                                            | [views](../crates/kioku-format/SPEC.md#75-views), [filters](../crates/kioku-format/SPEC.md#76-filters), [the view block](../crates/kioku-markdown/SPEC.md#104-view)                                                          |
| Templates and repeats                    | pages in `_templates/`, `templates:` in `database.yaml`                                                                                                                                                                                                       | [templates and repeats](../crates/kioku-format/SPEC.md#77-templates-and-repeats)                                                                                                                                             |
| Settings                                 | `kioku.yaml` at the root: the name, favorites, the top level's order and the types of plain pages' properties                                                                                                                                                 | [settings](../crates/kioku-format/SPEC.md#11-settings)                                                                                                                                                                       |
| Versions                                 | `format: N` in `kioku.yaml`, one version for every file                                                                                                                                                                                                       | [versions](../crates/kioku-format/SPEC.md#9-versions), [format versions](decisions/format-versions.md)                                                                                                                       |
| `AGENTS.md`                              | a page at the root that tells agents how the workspace is organized                                                                                                                                                                                           | [agents](agents.md)                                                                                                                                                                                                          |

Files and folders whose names start with `.` aren't part of the workspace, and `.kioku/` at the root is reserved, see [reserved names](../crates/kioku-format/SPEC.md#10-reserved-names).

## How the pieces relate

- **Links name pages by path.** A page link names a page by its path from the workspace's root, a relation is page links in a row's frontmatter, and a view names its database by folder path. Images and files are linked relative to the page. A rename or move rewrites every link and path that named what moved, see [links and paths](../crates/kioku-format/SPEC.md#8-links-and-paths).
- **A title names its file.** A page's file and folder take the slug of its title's words when the title changes, a date mention as its day, and a database's folder takes its title's likewise.
- **Rows are pages.** A database's row is an ordinary page whose properties its `database.yaml` types, and a page moved in or out keeps every key.
- **Unknown things are kept.** A key, block or attribute a reader doesn't know is kept as written, and an edit rewrites only the lines it changes, so a version's diff shows what the person did.

## What isn't in the files

- **Computed values,** such as reverse relations, rollups, formulas and search, live in the index, one of Kioku's [local records](versions-and-sync.md#local-records), and are never written back.
- **What Kioku knows about the files,** who wrote what and which changes wait for review, is in the local records too, see [versions and sync](versions-and-sync.md).
- **One person's settings,** such as the theme, open tabs and how versions are made, stay on the device, see [personal state stays on the device](decisions/personal-state-stays-on-the-device.md).
- **A version** is an ordinary git commit, with a `Kioku-Agent:` trailer for each agent whose files it holds and a `Kioku-Outside:` trailer for each file changed outside Kioku, see [versions](versions-and-sync.md#versions).

Where Kioku's code doesn't follow the specs yet, each crate's README says so: [kioku-format](../crates/kioku-format/README.md#specs) and [kioku-markdown](../crates/kioku-markdown/README.md#grammar).
