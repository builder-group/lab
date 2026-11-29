# Files Are the Truth

Date: 2026-11-27
Last reviewed: 2026-11-29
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

A workspace is a folder of plain files in a git repository, described in full in [workspace format](../workspace-format.md):

- A page is a `.md` file. Its title is its file name, and its properties are YAML frontmatter, read with the YAML 1.2 core schema.
- A database is a folder with a `database.yaml`. Its rows are the `.md` files directly inside it, and titles are unique within it.
- Workspace settings are an optional `kioku.yaml` at the root.
- Images and attachments are files beside their pages, linked by relative path, see [media in plain git](media-in-plain-git.md).
- Computed values are never written to files: reverse relations, rollups, formulas, created and edited times and search live in the index, a cache that rebuilds itself when deleted.
- A page is identified by its path. There is no `id:` in frontmatter, and blocks carry no ids in the file.
- `database.yaml` and `kioku.yaml` name their format with a `kioku:` tag. Files are read tolerantly, and a file in a newer format is read but never written. Kioku never rewrites a file to move it to another format; a change that needs one comes with a one-off script.

## Consequences

- Any change made outside Kioku is just a change of files. Kioku notices it and shows it for review, see [versions and sync](../versions-and-sync.md).
- Because a page is its path, a rename or move rewrites every link to it in the same operation, and links by title need a resolution rule and an ambiguity state.
- Unique titles in a database follow from links and relations naming rows by title.
- An `id:` in every page would have made renames trivial, at the cost of noise in every file, ids that other tools and copies duplicate, and a rule every agent must keep. Block links aren't built; the attribute syntax already keeps `{#id}`, which is where a block's id would go when something refers to it.
- A database of hundreds of thousands of rows without page text would be better as one CSV file, which the format doesn't support.
- The index must follow the files. Kioku watches the folder rather than owning the data, see [architecture](../architecture.md#the-index).
