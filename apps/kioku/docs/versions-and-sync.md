# Versions and sync

Every edit is on disk at once. A version is a git commit of what changed since the last one, sync is push and pull to a git remote, and Kioku tells the person's edits from changes made outside it by a record of what it wrote. The code is `history`, `changes` and `sync` in Rust and `src/modules/source-control` in the window, see [source control](architecture/source-control.md).

## Your edits and outside changes

Every write by the app or by an agent through `kioku mcp` records the file's git blob id as trusted in `trusted.json` and stores the blob, so it is never committed and can be restored (`files/trust.rs`). A file that differs from its last version and from its trusted blob was changed by something else: another editor, a script, a cloud folder, or an agent writing files directly. Kioku can't tell which, so it credits the change to Outside Kioku, as it credits an agent's write to its session, see [the decision](decisions/outside-edits-are-credited.md).

- **Credited when seen.** The listing of changes, a version, a sync and every op of `pages::apply` that touches the file credit an outside change first (`agent_edits::credit_outside`): `before` is the file as Kioku last knew it, the person's own last text or the last version, and the file is then trusted. So a write never makes the change its author's.
- **Merged, never locked.** The open page takes the change as it takes an agent's write, and stays editable. Typing saved after it merges three ways; where both changed the same lines, the typing wins and a warning says it replaced part of that edit. Cells, properties, renames and agents' writes merge with it the same way.
- **Reviewed like an agent's.** Changes shows the file under Outside Kioku's mark, a dashed page, with the person's mark too once they edited it since. Discard, of the file or of a part, takes out only the outside change and keeps the person's edits, and the toast's Undo puts it back, credited again.
- After a pull, the trust record drops files that match their last version, so Discard never brings back content older than a pull.

## Deleted files

A delete by the person or an agent stores each file's blob and records it as `deleted:<blob>`, so the deletion is a change in Changes and Revert brings the file back byte for byte as it was deleted: with the edits made since its last version, and an outside change in it still credited. Revert again goes back to the last version. The toast's Undo of a delete brings every file back the same way (`bring_back`, `Revert::Deleted`), each still credited to whoever made it, and leaves a file made again meanwhile as it is.

- **A file never in a version**, such as today's page or an image pasted today, isn't in git, so its deletion is no change to the last version and no version holds it. Only its entry keeps it, as `deleted-new:<blob>`, which versions and syncs keep: Changes leaves the person's out and Trash lists it, and an agent's shows in Changes, credited, so the person can discard it. Revert, Trash and the toast's Undo bring it back until the person lets it go with Delete forever.
- **An agent's delete** is credited like its other writes, so Discard brings back the file as it was before the agent's writes.
- **Hidden files and links.** A folder holding anything Kioku doesn't list, a hidden file or folder such as `.obsidian`, a nested repository's `.git`, or a link, isn't deleted: the refusal (`invalid`) names what is there, since Changes couldn't bring it back. macOS's `.DS_Store` doesn't count.

## Trash

Trash lists the pages and databases that are gone, newest first, from what keeps deleted files already: the trust record and `git status` for deletions not in a version yet, then the versions that deleted them (`modules/trash`). Nothing moves into a trash folder. See [the decision](decisions/trash-from-history.md).

- **What a row is.** A page with its folder of subpages and files, or a database's folder, as one deletion took them. A page deleted with its parent is part of the parent's row. A rename or move isn't a deletion.
- **How long.** A page is listed while its deletion is the last change history has of its path: once the path is there again, or a later version adds, renames or deletes it again, its newest deletion counts. Trash lists the newest thousand.
- **When and who.** A version's time; before a version, when the person deleted it, kept in `trash.json`, or the agent's time from its credit. A deletion outside Kioku has no time until its version.
- **Restore.** Before a version it is the same `Revert` as Changes and the toast's Undo, each file still credited to whoever made it. After it, the files come back from the version before the deletion through the `Restore` op. Either every file comes back byte for byte under its own name, or none does: a file made meanwhile at one of the paths refuses the restore, and so does a file the ops can't write back unchanged, such as an attachment whose name a new file would get in another form. A page whose folder is gone comes back at the top level under a free name, and leaves Trash.
- **Delete forever** takes the row off Trash on this device, recording its blobs in `trash.json`. History keeps its versions, and a deletion not in a version yet stays in Changes until the next version. Files no version has are let go of for good: their entries leave the trust record, so neither Changes nor Undo brings them back.

## Versions

A version is an ordinary git commit on the workspace's current branch of everything not in a version yet, made at the first natural break:

- some minutes without edits, 15 by default, or 5 or 30
- closing the workspace, the window or the app, once the window has written the typing it held back
- midnight, so a version never spans two days
- before a sync that brings in another device's changes to files with edits, so a pull merges onto what is saved
- about an hour of continuous editing

Breaks are timers set from the last edit; nothing counts down, and Changes doesn't say when the next comes. ⌘S makes a version at once, named with what was typed in Changes' field, such as `Before restructuring PPV`.

Its message is generated from the files' titles, up to three and then a count, in the words Changes and History show beside each file, New, Edited, Renamed and Deleted: `Edited Lisbon, Garden plan and Projects`, `New Porto, edited Garden plan`, `Edited A, B, C and 4 more`, `Deleted Old notes`. A page is its title, whatever it says, and a `database.yaml` its database (`history/versions.rs`). History counts a version in pages, a page's `.md` or a database's `database.yaml`, not the images beside them, and shows `kioku.yaml` as Workspace settings, its change in words such as "Favorites changed".

A page's history in its panel follows the page through its renames: the versions that changed it at its path, and where one added it, the file that version deleted and is most like it, at least half the same, whose versions before it come next. A page made by copying another, such as from a template, starts its history at the copy. Git's `--follow` would compare the page with every file of the version that added it, for copies too, reading each, which in a big workspace takes as long as the rest of its history together (`history/git.rs`).

- **Credited changes.** Files agents wrote or something outside Kioku changed never mix with the person's edits: at a break, the person's edits become one version, then the credited files another, named by an agent session's `summary` or its first reason, else by its files, with a `Kioku-Agent:` and a `Kioku-Session:` trailer for each agent and a `Kioku-Outside: <path>` trailer for each file changed outside Kioku. A file both edited splits by author: the person's version has it without the credited change, worked out as Discard does, and the credited version has it as it is. Where their edits change the same or neighboring lines, the whole file counts as credited. History leads the version with the agent's mark or Outside Kioku's, saved by you. See [agents](agents.md).
- **What a version holds.** Each file as the change list it was made from read it, by its stored blob, never the file as it is on disk by then, so another app's write while a version is saved stays out of it and goes into the next.
- **Settings.** Automatic versions or only when the person saves, the length of a break, and backing up after each version are personal preferences, kept per workspace on this device and not in `kioku.yaml`. They are in Settings › Workspace › Versions, which Version settings… in Changes' ⋯ menu opens, and backing up after each version sits beside Backup.
- **Who saved it.** The person's versions are signed with git's `user.name`, or "Kioku" without one. Settings sets it in the repository's own git settings, which stay on this device; a name without an email gets `kioku@localhost`.
- **Branches.** Versions go on the current branch. The workspace at the sidebar's foot names it only when it isn't the main one: the remote's HEAD, else `main` or `master`. Switching, in the workspace menu, needs every edit in a version first and offers to save one.
- **A new workspace.** Opening a folder without versions sets it up as one version, under the lock, so an agent's write waits for it (`modules/workspace/set_up.rs`). An empty folder, ignoring hidden files, opened by `kioku <folder>`, `KIOKU_WORKSPACE` or Take the tour, starts with the example workspace, "Create workspace": a tour of Kioku under "Welcome to Kioku", one short page per part, and a reading list, opening on the tour. Home's Take the tour names a new folder for one. Home's New workspace… and Open folder…, and an import into an empty or new folder, from the import dialog's new workspace or `kioku import-notion` and `kioku import-notion-api`, start it bare instead: a `kioku.yaml` and an `AGENTS.md`, no tour or sample databases. A folder that has files, such as an Obsidian vault, keeps every file as it is, gets a `.gitignore` listing its hidden files if it has none, and its visible files are saved as a first version, "Start versions". Hidden files a `.gitignore` already there doesn't ignore are credited to Outside Kioku.

## Where versions live

A workspace is a git repository's folder: its top, or a folder inside a checkout, whose versions are then that repository's commits of the folder. Opening a folder in no repository runs `git init` there. A folder inside a repository's checkout is part of that repository and gets none of its own (`git::init_if_needed`), unless the repository ignores it, as a project ignores its `.local`.

Git then runs in the workspace's folder: arguments are paths from there already, `<rev>:<path>` specs read as `<rev>:./<path>`, and output git writes from the checkout's top, such as `status --porcelain` and `--index-info`, has the workspace's prefix taken off or put on in `environment/git.rs` and `history/git.rs`. A workspace inside a checkout makes versions and syncs on that repository's branch. A version is built in an index of its own, so what is staged outside the folder stays staged and out of it, and sync merges the whole branch.

A version may hold any number of files: git reads long lists of paths from stdin or in parts, so a first version of a big Notion export stays below the argument length limit. A version is built with git's plumbing in an index of its own and runs no hooks, so a hook in the repository never rewrites pages or holds up a save. Reading a file from a version, `read_blob_bytes`, answers that there is no such file only when the version has none, or there is no version yet. A blob git can't read, damaged or missing from the object store, is an error, so Revert and Discard never take it for a file the version doesn't have and delete the file. What git reads from stdin, such as the ids of every object a first backup holds for `cat-file --batch-check`, is written from a thread while its output is read (`environment/git.rs`), so neither side waits on a full pipe however large the workspace.

## Sync

Back up connects a repository as the remote, `origin`, and syncs this device's versions with it. Other devices back up to the same repository and sync through it. The code is `modules/sync` in Rust and `SyncCx` in the window.

- **Connecting.** Back up, from "Only on this Mac · Back up…" at the top of Versions or the setup row, opens Settings at Backup, which asks for the repository's address, HTTPS or SSH, and checks with `git ls-remote` that this Mac reaches it before keeping it. The repository must be empty or hold this workspace's versions already, such as one another device backs up to; one with other versions is refused. Signing in is the Mac's own git setup and Kioku keeps no secret, see [sync signs in with the system's git](decisions/sync-with-the-systems-git.md). When it fails, the dialog says what to do for that kind of address.
- **The first backup.** Connecting runs the first sync while the dialog waits. Its upload says how far it is, "Uploading 3.1 GB… 40%", from git's progress (`BackupProgress` events), and Stop ends git and the processes it started (`stop_connecting`). A connect that fails or is stopped removes `origin` again and says what happened in words, so a half-connected backup never stays; one that ends waiting for the person, on pages changed on both devices or edits to save, stays connected. Connecting again sends only what the remote doesn't have yet, parts uploaded before included.
- **When.** A sync runs in the background when the workspace opens, when the window gets focus after 30 seconds or more, every 5 minutes, and after each version: the person's, an agent's or an import's, unless backing up after each version is off in Version settings. Offline, it tries again on its own after 15 seconds, then twice as long each time up to 5 minutes, and when the Mac is back online. Fetching and pushing don't hold up saving, and pages reload after a pull.
- **Merging.** A sync fetches, then fast-forwards when only the other device saved versions, or else merges both devices' versions in git's object store with `git merge-tree`, without touching the files. What git's line merge leaves in a page's frontmatter or a `database.yaml`, Kioku merges by key, list item or name, so two pages added to one `order:` or two views added on two devices merge without asking. The merge is a version with both devices' versions as parents, "Synced with another device", and only then do the branch and the files move. See [sync merges, and asks only about what doesn't merge](decisions/sync-merges-and-asks.md).
- **Conflicts.** Files both devices changed in the same lines wait for the person: the backup cloud on History's title turns red and the Versions tab carries a dot, and Choose in Settings › Versions and backup opens "Changed on both devices", this Mac's file and the other device's side by side, each marked against the version both had, or in Markdown as one diff from this Mac's to the other's. Keep this Mac's, Keep the other device's, Keep both, with the other device's as `name-other-device.md` beside it, titled as the page with "(other device)" after, such as "2026-11-30 (other device)", or Edit, which starts from both texts, merged where they merge, both devices' lines where they don't. A file one device deleted offers Delete it. Once every file has a choice, the merge is saved with the choices in its message and pushed, so the side not kept stays in History, and the screen says "All chosen · Saved" with where Keep both put each copy and Open. A resolution is refused when this Mac saved a version while the person chose, and the files show again.
- **Edits not in a version yet.** They never go into a merge and are never stashed. Files the merge changes must have no such edits, the person's or credited ones, outside changes included. When some do, a sync with automatic versions saves a version of the person's edits and goes on, as at any natural break; otherwise it stops with "Needs you", whose Save version or Review is the way on, and nothing moves. Edits in other files stay as they are through a pull, so syncing every few minutes doesn't cut versions short.
- **Large backups.** Versions to push that hold more than 1 GB of files go up in parts first, on a `kioku-upload` branch deleted afterwards, since GitHub refuses a push over 2 GB. For a GitHub remote, a file over 100 MB stops the sync before uploading, naming the file. See [large backups go up in parts](decisions/large-backups-in-parts.md).
- **Where it shows.** The line at the top of Versions says how syncing stands: "Backed up" with "2 min ago" at its end, which Sync now takes the place of on hover, "Syncing…", "Offline, will retry", or "Needs you" with what to do, which also puts a dot on the Versions tab. Its tooltip has the detail. A backup that takes more than a moment shows as "Backing up · 40%" at the sidebar's foot. Back up, the workspace menu's Backup and a sync problem's Details open Settings at Sync: where the workspace backs up to, how it stands, Sync now and Stop backing up.

## Media

Images and attachments are files beside their pages, committed in versions and synced like pages.

- An image pasted or dropped into a page, and an icon or cover uploaded in the app, are copied into the folder of the page's name beside it (`Trips/Lisbon.md` gets `Trips/Lisbon/photo.png`), where the Notion importer puts a page's attachments too. A database's go in its own folder. See [pages](../crates/kioku-format/SPEC.md#5-frontmatter) for the paths.
- The window loads images linked by relative path through the app's `kioku-file:` protocol, or the dev bridge's `/file/` in the browser. Both serve only image and video files inside a workspace opened in that run (`modules/workspace/media.rs`).
- Uploads go through the file dialog in the app and a file input in the browser, both through `add_file`.
- The watcher doesn't hash files over 64 MB, so they always count as changed when they move on disk.

## Local records

Kioku keeps what it knows about a workspace's files, and never commits or syncs, in one folder per workspace, `Workspace::local_dir`:

```txt
<git dir>/kioku/<workspace>/
```

- `<git dir>` is the checkout's own git folder, as `git rev-parse --absolute-git-dir` names it: `.git` at the top of the main checkout, or `.git/worktrees/<name>` for a linked worktree. So each worktree keeps its own records, git removes them with the worktree, and the blobs they name are in the repository's shared object store.
- `<workspace>` is `root` for a workspace at the checkout's top. A workspace in a folder inside the checkout gets the folder's name and a hash of its path from the top, such as `Notes-1a2b3c4d`, so one repository holds several.

| File               | What it holds                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `trusted.json`     | each path's blob as the app last wrote or credited it, which tells your edits from outside ones, or what a delete deleted                              |
| `index.sqlite`     | properties, wikilinks, headings, date mentions and full-text search, rebuilt when deleted, see [the index](architecture/index-and-events.md#the-index) |
| `attribution.json` | the agents and outside changes whose writes are not in a version yet, see [agents](agents.md#attribution)                                              |
| `records.lock`     | the lock the app and every `kioku mcp` process take before changing a file and these records                                                           |
| `repeats.json`     | per repeating template, the day of the last page this device made for it, see [templates](../crates/kioku-format/SPEC.md#77-templates-and-repeats)     |
| `trash.json`       | when the person deleted each page, and the deletions Delete forever took off Trash, see [Trash](#trash)                                                |
| `discarded.json`   | what the newest Discards and Reverts overwrote, with its credits, for their Undo, see [source control](architecture/source-control.md#changes)         |

An import's staging folder lives here too while an import runs.

- **The blobs they name.** `trusted.json`, `attribution.json` and `discarded.json` name blobs no commit reaches, such as the person's text under an outside change. Git's gc prunes such objects after two weeks, so each write of a record first points a ref of its own at a tree that reaches every blob it names (`environment/keep.rs`), made of only the blobs the write adds and the tree before, and made whole again every so often: `refs/kioku/<workspace>/trusted` and `…/attribution`, under `refs/kioku/worktrees/<name>/` for a linked worktree, since refs are shared between worktrees. Sync pushes only the branch, so the refs stay on this device.
- **A record that doesn't read**, such as one a disk error damaged or a newer build wrote, is never saved over. Read under the lock, it is set aside as `<record>-unreadable-<unix seconds>.json` and that change is refused, so the next change starts a new record. The person's edits not in a version are then credited to Outside Kioku. Read without the lock, as the changes poll does, it fails the read.
