# Files Are the Truth

Date: 2026-11-27
Last reviewed: 2026-12-02
Status: accepted

## Context

Kioku holds notes people want to keep for years: a daily journal, reviews, projects and the databases that tie them together. People should be able to read and change them without Kioku, with another editor, a script, git or an agent, and leave Kioku without an export step.

Versions are git commits (see [versions are git commits](versions-are-git-commits.md)), so the stored form also decides what a version's diff shows.

The store needs to:

- be readable and editable in any text editor, and render sensibly on GitHub and in Obsidian
- diff by line, so a version shows what changed in words a person reads
- hold Notion's model: pages with properties, databases with typed properties, views and templates
- work for agents without the app running

## Options Considered

### A database as the store, with files as an export

SQLite or a document store holds pages, and Markdown is written out on demand. Queries are fast and the model can be anything.

Not chosen because the files would be a copy. Other tools and agents would edit something the app overwrites, and a version would be a binary diff or a second serialization to keep in step.

### One structured file per page, such as JSON

Every field is explicit and easy to parse. Not chosen because nobody reads or writes JSON notes by hand, and other Markdown tools can't open them.

### Markdown pages with YAML frontmatter, a database as a folder

A page is a `.md` file. Its properties are YAML frontmatter. A database is a folder holding a `database.yaml` with its properties, views and templates, and its rows are the pages directly inside it. This is what Obsidian, static site generators and GitHub already read.

This is the current fit.

## Decision

A workspace is a folder of plain files in a git repository. Its rules are the specs of the [workspace format](../../crates/kioku-format/SPEC.md) and the [page body](../../crates/kioku-markdown/SPEC.md), each with a COMPATIBILITY for other tools' files, and nothing else is normative; [workspace format](../workspace-format.md) gives an overview:

- A page is a `.md` file. Its title is `title:` in its frontmatter, and its file name a slug of the title that follows it when the title changes in Kioku. Its properties are YAML frontmatter, read with the YAML 1.2 core schema.
- A database is a folder named by the slug of its title, with a `database.yaml` that holds the title. Its rows are the `.md` files directly inside it; two rows may share a title, since their file names differ.
- Workspace settings are an optional `kioku.yaml` at the root.
- Images and attachments are files beside their pages, linked by relative path, see [media in plain git](media-in-plain-git.md).
- Computed values are never written to files: reverse relations, rollups, formulas, created and edited times and search live in the index, a cache that rebuilds itself when deleted.
- A page is identified by its path. There is no `id:` in frontmatter, and blocks carry no ids in the file.
- `database.yaml` and `kioku.yaml` name their format with a `$kioku:` tag, and `kioku.yaml`'s covers every page. Files are read tolerantly. A file in a newer format is never written. A format change that an older reader would misread comes with a migration in `kioku-format` and an update step the person runs as one version, the first after release. See [format versions](format-versions.md).

## Consequences

- Any change made outside Kioku is just a change of files. Kioku notices it and credits it to Outside Kioku, see [outside edits are credited](outside-edits-are-credited.md).
- Because a page is its path, a rename, move or new title rewrites every link that would no longer name it in the same operation. Kioku writes links by the page's full path, and reads other tools' links by file name, path end, title or alias, so they need a resolution rule and an ambiguity state.
- The title is data, so it holds any character, and a database's Name is a frontmatter value like its other properties. The file name is a slug, which Finder and Obsidian show instead of the title.
- An `id:` in every page would have made renames trivial, at the cost of noise in every file, ids that other tools and copies duplicate, and a rule every agent must keep. Block links aren't built; the attribute syntax already keeps `{#id}`, which is where a block's id would go when something refers to it.
- A database of hundreds of thousands of rows without page text would be better as one CSV file, which the format doesn't support.
- The index must follow the files. Kioku watches the folder rather than owning the data, see [architecture](../architecture/index-and-events.md#the-index).
