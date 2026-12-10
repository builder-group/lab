# Format Versions

Date: 2026-12-01
Last reviewed: 2026-12-05
Status: accepted

## Context

Kioku's files outlive any one build. A workspace is synced between devices that may run different builds, edited by agents and other tools that never saw Kioku's changelog, and kept for years. When the format changes in a way an older reader would misread or lose, the files need to say which format they are in, and there has to be a way to move them on.

It needs to:

- keep files readable by hand, with as little noise in pages as possible
- never let an old build overwrite what it doesn't understand, nor a new build silently rewrite a workspace on open
- make a format change one reviewable step that a version holds and Restore undoes
- stay deterministic, so two devices that update write the same bytes

## Options Considered

### No versions, a one-off script per change

Kioku reads tolerantly and a breaking change ships a script. Simple until the first change: an older device on the same repository then writes the old form back, and nothing tells it the files moved on.

### A tag in every file, pages included

`$kioku: page@1` as each page's first key, next to `database.yaml`'s and `kioku.yaml`'s. Exact per file, but every page carries a property Obsidian and GitHub show, and Kioku would write it on any write, so a rename's link rewrite tags pages it touches for no other reason.

### A tag in `kioku.yaml` that covers the pages, and in each `database.yaml`

`$kioku: workspace@N` in `kioku.yaml` versions the workspace's pages as a whole; `$kioku: database@N` versions each database's file, whose contents change on their own; a Kioku fence carries its own `@N`. Pages carry nothing. An untagged file is the current version, since what writes no tag is a person, an agent or another tool writing today's format.

This is the current fit.

### Upgrading a file whenever it is next saved

As Jupyter does. It puts format changes into the person's own versions file by file, and a save would change blocks the person didn't touch, which the write guard refuses.

## Decision

- **Tags.** `kioku.yaml` holds `$kioku: workspace@N` as its first key, and every `database.yaml` `$kioku: database@N`; Kioku writes them when it makes the file. `$` marks a key about the file rather than the page; no other key takes it. A ` ```kioku.view ` block's version belongs to its fence.
- **Untagged is current.** A file without a tag, and a workspace without `kioku.yaml`, read as the current version.
- **Newer is read-only.** A file in a newer version than this build knows is read as well as it can be and never written, with a notice that says to update Kioku; a newer `kioku.yaml` refuses every write in the workspace. An older file is read-only too, until the update step moves it on.
- **The spec holds the rules.** [Versions](../../crates/kioku-format/SPEC.md#9-versions) in the workspace spec is the normative statement of tags, families and what changes a version; this decision holds the reasons.
- **When a version changes.** Only when an older reader would misread or lose data: removing or renaming a key or form. Adding never changes a version, since older readers keep what they don't know. An old name never gets a new meaning, so a stray untagged file is at worst shown as unknown, never misread.
- **Families and migrations.** `kioku_format::versions` lists the families, `workspace` (which covers every page), `database` and the fenced blocks' `view`, `embed`, `bookmark` and `contents`, each with its migrations, in the spirit of the versjon library: a family's current version follows from its list, and `migrate` runs the chain on a text one step at a time, checking each step's output before the next. Every list is empty, so every family is at version 1.
- **The update step comes with the first breaking change.** It is one explicit step the person runs, never on open, that moves every older file through its migrations and becomes one version Restore undoes. Until a family has a migration there is nothing for it to do, so it isn't built.
- **Version 1 is frozen by the first release.** Until then, a family's version 1 may still change, a key's meaning or default included, without a new version or a migration, since no release wrote a workspace that would be misread. The rule that an old name never gets a new meaning holds from the first release on. A change before then is written into the spec's version 1 as it is.
- **No conversion of earlier files.** Workspaces written before `$kioku:` tags and slug file names, or under an earlier meaning of a key, aren't converted, since no release wrote them.
- **Schemas.** `database@1.json` and `workspace@1.json` in `crates/kioku-format/schemas/` are generated from Rust types that describe what Kioku writes, strictly, and a test fails when they are stale. The readers stay tolerant and the authority.

## Consequences

- An older device on a repository a newer one changed sees the newer files read-only rather than writing the old form back.
- Pages stay free of a version key. The cost is that a page copied out of its workspace carries no version; the rule that old names never change meaning keeps that safe.
- The first breaking change has to ship its migration with a test pair of before and after, and the update step with it.
- This supersedes "a format change comes with a one-off script" in [files are the truth](files-are-the-truth.md).
