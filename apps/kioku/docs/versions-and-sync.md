# Versions and sync

Every edit is on disk at once. A version is a git commit of what changed since the last one, sync is push and pull to a git remote, and Kioku tells the person's edits from changes made outside it by a record of what it wrote. The code is `history` and `changes` in Rust and `src/modules/source-control` in the window, see [source control](architecture.md#source-control).

## Your edits and outside changes

Every write by the app or by an agent through `kioku mcp` records the file's git blob id as trusted in `trusted.json` and stores the blob, so it is never committed and can be restored (`files/trust.rs`). A file that differs from its last version and from its trusted blob was changed by something else: another editor, a script, git, or an agent writing files directly.

- An outside change shows in Changes with a file for its avatar, and its page shows the change in place and stays read-only, with a bar whose Keep or Discard resolves it.
- Keep records the content the person reviewed, so a file that changed again meanwhile stays for review. Discard restores the person's own last content byte for byte, not only the last version.
- The app never records a file with a waiting outside change as the person's: saving it, linking rows in it and an agent's write to it are refused with `outsideChanged` until the change is reviewed. The person can still delete it, and bring it back from Changes, where it waits for review again.
- After a pull, the trust record drops files that match their last version, so Discard never brings back content older than a pull.

## Deleted files

A delete by the person or an agent stores each file's blob and records it as `deleted:<blob>`, so the deletion is a change in Changes and Revert brings the file back byte for byte as it was deleted: with the edits made since its last version, and for a file with an outside change, that change, still waiting for review (its entry then also keeps the one before it, `deleted:<blob>:<entry>`). Revert again goes back to the last version. The toast's Undo of a delete brings every file back the same way (`bring_back`, `Revert::Deleted`), each still credited to whoever made it, and leaves a file made again meanwhile as it is.

- **A file never in a version**, such as today's page or an image pasted today, isn't in git, so Changes lists its deletion from the record alone. It comes back until the next version, which drops it like the entries of files that match their last version. A version never holds such a deletion.
- **An agent's delete** is credited like its other writes, so Discard brings back the file as it was before the agent's writes.
- **Hidden files and links.** A folder holding anything Kioku doesn't list, a hidden file or folder such as `.obsidian`, a nested repository's `.git`, or a link, isn't deleted: the refusal (`invalid`) names what is there, since Changes couldn't bring it back. macOS's `.DS_Store` doesn't count.

## Trash

Trash lists the pages and databases that are gone, newest first, from what keeps deleted files already: the trust record and `git status` for deletions not in a version yet, then the versions that deleted them (`modules/trash`). Nothing moves into a trash folder. See [the decision](decisions/trash-from-history.md).

- **What a row is.** A page with its folder of subpages and files, or a database's folder, as one deletion took them. A page deleted with its parent is part of the parent's row. A rename or move isn't a deletion.
- **How long.** A page is listed while its deletion is the last change history has of its path: once the path is there again, or a later version adds, renames or deletes it again, its newest deletion counts. Trash lists the newest thousand.
- **When and who.** A version's time; before a version, when the person deleted it, kept in `trash.json`, or the agent's time from its credit. A deletion outside Kioku has no time until its version.
- **Restore.** Before a version it is the same `Revert` as Changes and the toast's Undo, each file still credited to whoever made it. After it, the files come back from the version before the deletion through `Write` and `Add`. A page whose folder is gone comes back at the top level under a free name, and leaves Trash.
- **Delete forever** takes the row off Trash on this device, recording its blobs in `trash.json`. History keeps its versions, and a deletion not in a version yet stays in Changes until the next version.

## Versions

A version is an ordinary git commit on the workspace's current branch of everything not in a version yet, made at the first natural break:

- some minutes without edits, 15 by default, or 5 or 30
- closing the workspace, the window or the app, once the window has written the typing it held back
- midnight, so a version never spans two days
- before a sync, so a pull merges onto a clean state
- about an hour of continuous editing

Breaks are timers set from the last edit; nothing counts down, and Changes doesn't say when the next comes. ⌘S makes a version at once, named with what was typed in Changes' field, such as `Before restructuring PPV`.

Its message is generated from the files' titles, up to three and then a count: `Edited Daily 28 Nov, Garden plan and Projects`, `Edited A, B, C and 4 more`, `Added Dune`. A dated page is its folder and short date, a `database.yaml` its database (`history/versions.rs`).

- **Agents' changes.** Files agents wrote never mix with the person's edits: at a break, the person's edits become one version, then the agents' files another, named by the session's `summary` or its first reason, with a `Kioku-Agent:` and a `Kioku-Session:` trailer for each agent. A file both edited splits by author: the person's version has it without the agents' change, worked out as Discard does, and the agents' version has it as it is. Where their edits change the same or neighbouring lines, the whole file counts as the agents'. History credits the version to the agent, saved by you. See [agents](agents.md).
- **Outside changes** waiting for review are never committed. Keeping one makes it the person's edit, which goes into the next version.
- **Settings.** Automatic versions or only when the person saves, the length of a break, and backing up after each version are personal preferences, kept per workspace on this device and not in `kioku.yaml`. Version settings… in the Versions tab's ⋯ menu sets them.
- **Who saved it.** The person's versions are signed with git's `user.name`, or "Kioku" without one. Settings sets it in the repository's own git settings, which stay on this device; a name without an email gets `kioku@localhost`.
- **Branches.** Versions go on the current branch. The workspace at the sidebar's foot names it only when it isn't the main one: the remote's HEAD, else `main` or `master`. Switching, in the workspace menu, needs every edit in a version first and offers to save one.
- **A new workspace.** Opening a folder without versions sets it up as one version, under the lock, so an agent's write waits for it (`modules/workspace/set_up.rs`). Only an empty folder, ignoring hidden files, starts with the example workspace, "Create workspace". A folder that has files, such as an Obsidian vault, keeps every file as it is, gets a `.gitignore` listing its hidden files if it has none, and its visible files are saved as a first version, "Start versions". Hidden files a `.gitignore` already there doesn't ignore stay as outside changes.

## Where versions live

A workspace is a git repository's folder: its top, or a folder inside a checkout, whose versions are then that repository's commits of the folder. Opening a folder in no repository runs `git init` there. A folder inside a repository's checkout is part of that repository and gets none of its own (`git::init_if_needed`), unless the repository ignores it, as a project ignores its `.local`.

Git then runs in the workspace's folder: arguments are paths from there already, `<rev>:<path>` specs read as `<rev>:./<path>`, and output git writes from the checkout's top, such as `status --porcelain` and `--cacheinfo`, has the workspace's prefix taken off or put on in `environment/git.rs` and `history/git.rs`. A workspace inside a checkout makes versions and syncs on that repository's branch, so saving a version unstages what was staged outside the folder, and sync rebases the whole branch.

A version may hold any number of files: `git add` reads its paths from stdin, and `status` and `hash-object` take them 500 at a time, so a first version of a big Notion export stays below the argument length limit. "Start versions" of 20,000 files takes about half a minute in a debug build. Reading a file from a version, `read_blob_bytes`, answers that there is no such file only when the version has none, or there is no version yet. A blob git can't read, damaged or missing from the object store, is an error, so Revert and Discard never take it for a file the version doesn't have and delete the file.

## Sync

Back up connects an empty git repository as the remote. After each version, and after making one of pending edits before a sync, the app rebases onto the remote and pushes in the background, using the person's own git credentials. Offline, versions wait and sync later. Fetching and pushing don't hold up saving, and pages reload after a pull.

- **Unsaved edits against remote ones.** When a file has changes not in a version here and new versions on the remote, sync stops and asks for a version first, because git's autostash would leave conflict markers while reporting success. Should markers or a stash be left anyway, sync reports a conflict.
- **Conflicts.** A rebase that conflicts is aborted and reported, leaving the workspace as it was. Kioku doesn't resolve conflicts in the app.
- **Where it shows.** The sidebar's foot says how syncing stands, such as "Synced 2 min ago", "Couldn't sync · Retry", or "Only on this Mac · Back up" while there are versions and no remote. Sync also lives in the workspace menu.

## Media

Images and attachments are files beside their pages, committed in versions and synced like pages.

- An image pasted or dropped into a page, and an icon or cover uploaded in the app, are copied into the folder of the page's name beside it (`Trips/Lisbon.md` gets `Trips/Lisbon/photo.png`), where the Notion importer puts a page's attachments too. A database's go in its own folder. See [pages](workspace-format.md#pages) for the paths.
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

| File               | What it holds                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `trusted.json`     | each path's blob as the app last wrote it, which tells your edits from outside ones, or what a delete deleted                         |
| `index.sqlite`     | properties, wikilinks, headings, date mentions and full-text search, rebuilt when deleted, see [the index](architecture.md#the-index) |
| `attribution.json` | the agents whose writes are not in a version yet, see [agents](agents.md#attribution)                                                 |
| `records.lock`     | the lock the app and every `kioku mcp` process take before changing a file and these records                                          |
| `repeats.json`     | per repeating template, the day of the last page this device made for it, see [templates](workspace-format.md#templates)              |
| `trash.json`       | when the person deleted each page, and the deletions Delete forever took off Trash, see [Trash](#trash)                               |

An import's staging folder lives here too while an import runs.

- **The blobs they name.** `trusted.json` and `attribution.json` name blobs no commit reaches, such as the person's text under an outside change. Git's gc prunes such objects after two weeks, so each write of a record first points a ref of its own at a tree of every blob it names (`environment/keep.rs`): `refs/kioku/<workspace>/trusted` and `…/attribution`, under `refs/kioku/worktrees/<name>/` for a linked worktree, since refs are shared between worktrees. Sync pushes only the branch, so the refs stay on this device.
- **A record that doesn't read**, such as one a disk error damaged or a newer build wrote, is never saved over. Read under the lock, it is set aside as `<record>-unreadable-<unix seconds>.json` and that change is refused, so the next change starts a new record. The person's edits not in a version then show as outside changes, which Keep makes theirs again. Read without the lock, as the changes poll does, it fails the read.
