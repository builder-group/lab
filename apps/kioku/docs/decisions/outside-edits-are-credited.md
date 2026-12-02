# Outside Edits Are Credited and Merged, Not Locked

Date: 2026-12-02
Last reviewed: 2026-12-02
Status: accepted

## Context

Files are the truth, so other apps change them too: Obsidian or VS Code open on the same folder, Finder, an iCloud or Dropbox sync, a script, or an agent writing files without `kioku mcp`. Kioku can't know which app wrote a file. It knows only that the file is no longer what it last wrote, through the trust record.

Such a change used to lock its page read-only behind a "Changed outside Kioku" bar until the person pressed Keep or Discard, refuse every write to the file, and stop sync. The person using Kioku beside another editor or a cloud folder met locked pages and a stopped sync all day.

The approach needs to:

- keep the page editable, and merge another app's change with the typing on screen
- say honestly who made a change, without guessing an app's name
- keep every change reviewable and reversible until a version, as agents' are
- keep the person's versions free of changes they didn't make

## Options Considered

### Lock until reviewed

Keep and Discard before anything else can write the file. Not chosen because the lock is what the person runs into, and review needs credit, not a lock.

### Count it as the person's

Reload the page, as Obsidian does, and treat the change as the person's own. Not chosen because it puts another app's change into the person's version under their name, and Discard can't tell it from their typing.

### Credit it like an agent's write

An outside change is credited to "Outside Kioku" as soon as Kioku sees it, as an agent's write is credited to its session, and goes through the same merges, review, Discard and versions. SilverBullet credits such changes to "External" the same way.

This is the current fit.

## Decision

- An outside change is a credit in `attribution.json` beside the agents', under the author Outside Kioku, one per file: `before` is the file as Kioku last knew it, `written` the file as found. Its file is then recorded as trusted. `agent_edits::credit_outside` does it, from the listing of changes and before any op of `pages::apply` touches the file, so a write never makes the change its author's.
- The open page takes the change as it takes an agent's write, and typing merges with it by the same three-way merge: where both changed the same lines, the typing wins and the page says so.
- Every file takes this one path, Kioku's YAML files too: a `database.yaml` or `kioku.yaml` changed outside Kioku is read again and credited the same way, and Kioku's own write of it merges by entries (`kioku_format::yaml_merge`, as a sync merges two devices' YAML) where the lines touch. YAML that doesn't read shows its problems read-only until the file is fixed, as before.
- Changes shows the file under Outside Kioku's mark, in the neutral tint of a person's change since nothing waits, with the person's mark too when they edited it since. A credit moves with its file when the person or an agent renames or moves it, as agents' credits do. Discard, of the file or a part, takes out only the credited change, and Undo puts it back credited again.
- At a break, credited files go into a version apart from the person's, with a `Kioku-Outside: <path>` trailer per file changed outside Kioku beside the agents' `Kioku-Agent:` and `Kioku-Session:`. History marks such a version with Outside Kioku's mark.
- Sync waits on an outside change no more than on the person's edits: a file the other device changed too is saved in a version first while versions are automatic.

How it works is in [versions and sync](../versions-and-sync.md#your-edits-and-outside-changes) and [source control](../architecture/source-control.md).

## Consequences

- Nothing waits for a decision before a version: an outside change is in the next one unless the person discards it first.
- Kioku can't tell two apps apart, so every outside change of a file is one credit, and a version names files, not apps.
- An outside change and the person's typing on the same or neighboring lines can't be told apart, as with agents: Discard then offers to discard the whole file.
- A trust record that doesn't read is set aside, so the person's edits not in a version yet are then credited to Outside Kioku.
