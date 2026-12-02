# Trash Is Read From History

Date: 2026-11-30
Last reviewed: 2026-12-02
Status: accepted

## Context

Notion keeps deleted pages in Trash for 30 days, where they can be found, restored or deleted for good. People coming from Notion look for the same: an entry at the bottom of the sidebar, a list of what they deleted with where it was, search, Restore and Delete forever.

In Kioku a delete removes the files, and two things already keep them. Before the next version, the trust record keeps each deleted file's blob as `deleted:<blob>`, so Changes and the toast's Undo bring it back. After it, the version that deleted the file holds it in git's history, for good. A file no version has is kept by its entry alone, `deleted-new:<blob>`, which versions don't drop.

Trash needs to:

- list deletions made in Kioku, by agents, and outside Kioku once they are in a version
- bring a page back with its subpages and files, credited as it was
- say honestly what Delete forever can do, since a version can't be taken out of history without rewriting it
- add no folder or file to the workspace, and nothing to sync

## Options Considered

### A trash folder in the workspace

Deleting moves the page into a folder such as `.trash/`, and Delete forever removes it there. Familiar from Finder and Obsidian. Not chosen because every delete becomes a move other devices sync, the folder needs hiding from every list, search and agent, and the files would still be in history after Delete forever.

### No Trash, history is the recovery

Tolaria removed its Trash for this reason: delete asks first, and git history keeps every page. Not chosen because finding a deleted page in history means knowing its name and the version, which people coming from Notion don't, and the page's own History is gone with the page.

### Trash read from what already keeps deletions

The list is worked out when Trash opens: deletions not in a version yet from the trust record and `git status`, then deletions in versions from `git log --diff-filter=ADR --raw`, newest first. A page counts while that deletion is the last change history has of its path. Restore writes the files back through `pages::apply`. Delete forever takes the entry off this device's list.

This is the current fit.

## Decision

- Trash lists pages and databases, each with what went with it: a page with its folder of subpages and files, a database with its folder. One deleted with its parent belongs to the parent's entry. A rename or move isn't a deletion.
- A page leaves Trash once its path is there again or a later version adds, renames or deletes it again. Its newest deletion is the one listed.
- Restore before a version is the same `Revert` as Changes and the toast's Undo, so each file comes back as it was deleted and still credited to whoever made it. After a version, the files are written back from the version before the deletion through one `Restore` op, all of them byte for byte under their own names or none: a path taken meanwhile, or a file the ops would change, refuses the restore before the first file comes back.
- A page whose folder is gone comes back at the top level under a free name, as Notion adds a page whose parent is deleted to the private pages. The entry then leaves Trash.
- Delete forever records the entry's blobs in `trash.json` among Kioku's local records, and Trash leaves it out on this device. Versions keep every saved page, so the page's history and the review still read it, and a deletion not in a version yet stays in Changes until the next version. A page no version has is kept only by the trust record, so Delete forever is the person letting it go: its entries leave the record, and git's gc may then remove its blobs.
- `trash.json` also keeps when the person deleted a page, so Trash says when before the deletion is in a version. An agent's delete has its time in its credit; a deletion outside Kioku has none until its version.
- A deletion outside Kioku of a file that was never in a version, such as today's page removed in Finder, isn't in git or the record's deletions, so neither Changes nor Trash lists it. Its blob stays reachable from the trust record's ref until the next version.

## Consequences

- Nothing moves on delete and nothing is added to the workspace or synced. Trash works for deletions made by any tool once they are in a version.
- Trash is the same on every device for what is in versions, but Delete forever only hides on the device that did it.
- Delete forever never frees space or removes a page from history, except a page no version has, whose blobs no longer have a ref. Removing a page from history for good, such as a secret pasted by mistake, means rewriting history outside Kioku.
- Trash keeps no 30-day limit: it lists the newest thousand deletions.
- A page never in a version stays in Trash, and in Changes when an agent deleted it, until it is restored or deleted forever, since nothing else keeps it.
- A page edited and deleted before a version comes back from Trash with those edits only until the version is made; after it, Trash restores the page as its last version had it, since the edits were never saved in one.
- Listing reads the whole log once per opening. For a workspace with a long history this takes as long as `git log` over it.
- See [deleted files](../versions-and-sync.md#deleted-files) and [Trash](../versions-and-sync.md#trash) for how deletions are kept.
