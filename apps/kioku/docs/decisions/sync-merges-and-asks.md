# Sync Merges, and Asks Only About What Doesn't Merge

Date: 2026-11-30
Last reviewed: 2026-12-02
Status: accepted

## Context

Two devices back up to one repository and save versions while apart. Bringing the other device's versions in has to feel like nothing in the usual case, never lose a word from either device, and never touch the person's edits that aren't in a version yet. When both devices changed the same lines, the person chooses, in words without git.

The approach needs to:

- merge what doesn't overlap without asking, including two pages added to the same `order:` or two views added to one `database.yaml`
- keep both sides in the history whatever the person chooses
- leave the files untouched until the merge is whole, so the editor never shows conflict markers
- handle edits not in a version yet without losing or committing them behind the person's back

## Options Considered

### Rebase this device's versions onto the other's

A straight history. Not chosen because it rewrites versions this device already showed in History, a conflict stops halfway through a rebase with files in a broken state, and git's autostash leaves conflict markers in unsaved files while reporting success.

### Merge in the working tree, as `git pull` does

Not chosen because a conflict writes markers into the person's pages and leaves the repository mid-merge until resolved, which every other part of Kioku then has to know about.

### Last write wins, or a conflict copy for every overlap

Tolaria's server keeps one side at the path and the other as a copy. Never blocks, but every overlap becomes a copy the person has to find and merge by hand, also for YAML lists that merge cleanly by entry.

### Merge in git's object store, then move the files

`git merge-tree --write-tree` works the merge out without touching the index or the files. Kioku merges what git left in YAML by entries, the person chooses for what is left, and a merge commit with both devices' versions as parents is made from the result. Only then does the branch move, as a fast-forward that keeps every edit not in a version.

This is the current fit.

## Decision

- A sync fetches, then fast-forwards when only the other device saved versions, else merges with `merge-tree`. Files a line merge leaves in conflict, and files both changed whose YAML no longer reads after the line merge or whose `order:` names a thing twice, as when both devices dragged the same row to far-apart places, go to Kioku's own merge (`kioku_format::yaml_merge`): a page's frontmatter and a `database.yaml` merge by key, lists of plain values by value, and lists of named mappings, such as properties and views, by name. A list both devices reordered keeps both devices' moves: what neither moved keeps its order, each moved item goes after the one before it on the side that moved it, and an item both moved goes where this device put it, once. A page's body merges as git merges lines.
- What still conflicts waits for the person on one screen, "Changed on both devices": this Mac's and the other device's file side by side, each marked against the version both had, with Keep this Mac's, Keep the other device's, Keep both (the other as `name-other-device.md`, titled with "(other device)" after) and Edit, which starts from both texts, merged where they merge and both devices' lines where they don't. Once every file has a choice, the merge commit is saved and pushed. A `database.yaml` or `kioku.yaml` has no Keep both.
- The merge commit's message names each choice, and its parents are both devices' versions, so the side not kept stays in History.
- Edits not in a version yet never go into a merge. A file with such edits that the merge would change is saved as a version first while versions are automatic, as at any natural break. An outside change counts as such an edit once credited. Otherwise the sync stops with "Needs you", and the sync line's Save version resolves it. Files the merge doesn't change keep their edits through it, so a sync every few minutes doesn't make a version every few minutes.

## Consequences

- History holds a "Synced with another device" version wherever two devices' versions came together, and the other device's versions with their own authors.
- The usual overlaps of Kioku's own files merge on their own: reordering a folder and adding a page on the other device, adding views or select options on both, and dragging rows of one view on both.
- Kioku's YAML merge takes apart only the shapes Kioku writes: block mappings, flow lists of plain values, block lists of plain values or named mappings. Anything else both devices changed is the person's to choose.
- A resolution is refused when this Mac saved a version while the person chose, so a choice never applies to text they didn't see; the screen loads again.
- Needs git 2.38 or later for `merge-tree --write-tree`. The Command Line Tools' git is newer from macOS 13 on, and macOS 12's can be 2.37. Three-way merges of single files go through files rather than `merge-file --object-id`, which would need 2.43.
