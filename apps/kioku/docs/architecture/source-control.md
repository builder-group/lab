# Source control

How Kioku runs git, lists what changed since the last version, splits a change into parts credited to their authors, reads versions, and shows all of it in the window. What a version is and how sync works, for the person, is [versions and sync](../versions-and-sync.md). Part of [architecture](../architecture.md).

The window's `src/modules/source-control` sits over two Rust modules: `changes`, for changes not in a version yet, their parts and who made them, agents or Outside Kioku (`changes::agent_edits`), and `history` on it, for git and versions.

## Running git

Every git call goes through `environment::git`, which runs the system's git in the workspace's folder. A workspace may be a folder someone else made, from a zip, a shared drive or a synced folder, and its `.git/config` comes with it. Git runs programs that config names, so every call overrides them, and opening such a folder, the changes poll, saving a version and sync run none of them (`environment::git_config`):

- **Settings by one name** every call sets: no hooks, no file-system monitor, no signing or signature checks, no `ext::` remotes and no recursing into submodules, whose configs are their own; status leaves submodules out.
- **The environment** wins over the config's own: `GIT_SSH_COMMAND` over `core.sshCommand`, `GIT_EDITOR=:` over `core.editor`, an empty `GIT_PROXY_COMMAND` over `core.gitProxy`, and no pager.
- **Programs named per driver or address,** a filter's `clean`, `smudge` and `process`, a diff driver's `textconv` and `command`, `diff.external`, a merge driver, credential helpers, `core.askPass`, `core.alternateRefsCommand` and the signing programs: where the repository's config sets one, the call sets it as the person's own global or system config, or the config their git ships with, has it, else to nothing, so a repository can't run its own and the person's Git LFS or Keychain helper still work. The config is read with `git config --list` and kept per folder until a file it was read from, or one it includes, changes.
- **Fetch and push** name git's own upload and receive programs, since a repository's `remote.<name>.uploadpack` would come before a setting. Blame reads the lines as written, without a `textconv`.

The changes poll runs `git status` without refreshing git's index, so it never holds the index's lock. Git's index keeps each file's times, and a file written in the same second as the index is read again by every status until the index is refreshed, which a version does. A workspace cloned or copied, such as from a backup on a new device, has its files in that state, so opening a workspace refreshes the index once, in the background under the workspace's lock (`workspace::refresh_git_index`).

Kioku needs the rest of the repository's config: the backup's remote, branches' upstreams and the name versions are saved under. A key that names a program and holds `=`, which a setting can't name, refuses git in that folder.

## Changes

`changes` lists every file that differs from its last version, and deletions of files never in a version, which only the trust record knows of. Outside changes in the list are checked again under the lock and credited to Outside Kioku (`agent_edits::credit_outside`), so every entry is then trusted and names what its change is against: the last version, or the deleted blob for a deletion. Each entry carries its credits, agents' sessions and Outside Kioku's, each with `outside` saying which.

A rename or move of the person's shows as one change. Kioku never stages, so git sees no renames, and `changes/renames.rs` pairs a deleted file with an added one itself, as git's detection does: the added file's text is the deleted one's last version, or at least half its lines are the same, only between files of the same kind and among a bounded number of files. A file moved outside Kioku pairs too, once credited. A rename or move in Kioku takes the moved files' credits, agents' and outside ones, to their new paths (`agent_edits::follow_moves_locked`).

Whole files are acted on by discarding only the credited change, agents' and outside ones (a three-way merge, refused as tangled where it overlaps the person's edits), and reverting to the last version or bringing a deletion back. Each acts only while the file is still what was reviewed, the blob id the review showed, and is refused with `changedSinceRead` once it moved on. One file's Discard and Discard all are the same op of `pages::apply`, `Op::Revert` over one file or many.

**Discard all** (`discard_all`) reverts every change the review listed in one op, under one lock: renames first, then every other file to its last version, a new one removed and a deleted one back. Every file is checked against the review before the first one changes, so a file changed since refuses the whole op. A rename discarded moves its folder back and rewrites the pages that link to it, so a later file of the same op is followed to where that left it, checked against what it left, and skipped once it is back to its last version, never reported as not discarded.

What a discard or revert overwrites or removes is stored and kept among the [local records](../versions-and-sync.md#local-records) in `discarded.json`, the newest hundred, with the file's credits and its entry in the trust record, and its blob id is in the answer. The window's Undo of the discard, a step of `DataHistory` that only the toast takes back, sends it to `undo_discard` (`Op::Undiscard`), which puts the file and its records back while it is still what the discard left, so an agent's or an outside change is credited to them again. Discard all's Undo, `undo_discard_all`, does that for each of its files in the opposite order, as one call.

## Parts

`change_parts(path)` splits one file's change into pieces in order, unchanged stretches and parts, with the blob id of the file it split:

- **Splitting.** A frontmatter change is one part, shown as property changes. The body splits by lines on a Myers diff that works in linear space and settles for a slightly longer edit on huge or very different texts, so a rewrite of a long page splits in milliseconds. Neighboring removals and additions are one part, and each view block is a part of its own, so the review can say what the view becomes.
- **Ids.** A part's id is a hash of its two texts, so a part keeps its id on every read and while the parts around it are discarded or kept.
- **Authors.** Each part is the person's, an agent's or Outside Kioku's, with its authors. They come from following lines along the texts the file went through: the last version, the file without the credited writes, the file as the newest session or outside change wrote it, and the file now. A line belongs to the step that brought it in, and a removed line to the step that took it out.

`discard_parts` discards parts by id, as the review showed them for a blob: it puts those parts back to their text before, through a write that refuses if the file moved on, then drops credits that no longer apply. A file that is no longer what was shown is refused.

## Versions

`versions(path, before, limit)` lists versions newest first, of the workspace or of one page followed through its renames, from `git log`. `before` lists the ones after a version: its place is found in a list of ids only, so versions merged from another branch keep the order the first page had them in. Each version has its agents from its `Kioku-Agent:` trailers and its files changed outside Kioku from its `Kioku-Outside:` trailers, and counts all its files, but lists only its first ones, since an import changes thousands. `version(id, path)` reads one version with all its files.

**Who last edited.** `last_edit` names who last changed a page: the agent or Outside Kioku whose write is the change not in a version yet, or the newest version's agents, outside mark or author. `page_created` answers who made it, from the version that added the file, so a clone or a pull, which resets files' times, keeps it. `block_edit` does the same for the block menu's foot, by `git blame` over the block's lines as the editor holds them: lines not in a version are "You · unsaved", or the agent's or Outside Kioku's when its last write has them.

## In the window

- **`VersionsCx`**, in the workspace module as `workspace.versions`, keeps the change list and makes versions at natural breaks, since pages, databases, the shell and source control all read it. It also keeps since when edits haven't been in a version, which the window mentions once it is overdue while versions are made only by hand. Keeping, undoing, discarding and reverting a change are `WorkspaceCx`'s, beside its other writes.
- **`SyncCx`**, `workspace.sync`, backs up: it syncs on open, focus, every few minutes and after each version, tries again while offline, and keeps the files changed on both devices with the person's choices until each has one, see [sync](../versions-and-sync.md#sync).
- **The Versions sidebar** stacks Changes, the change list as a tree, above History, each folding, with their sizes kept per device. Rows take VS Code's tree keys. Versions is always the whole workspace: a page's own history is in its page panel.
- **Rendering a change.** Rust splits every diff the window shows, a file's parts or two texts that are not a change, such as a version against the one before. The window only draws: `RenderedDiff` groups a change's lines into the page's top-level blocks as `parse_page` reads both texts, so a changed line inside a toggle or list item shows its whole block, and the window never reads Markdown itself. A section that is only properties or a view reads in words, and text that isn't a page shows as plain lines with words marked. Each section takes the color of who made its first part.
- **Review.** A review's place is a `review:` string beside page paths in the tabs, which makes its tab the Versions tab. The review renders a page as the page does, its header and its own renderer read-only, through `PageRenderContext`, which the shell fills from the page module, since source control can't import it. The editor marks what changed inside a part, see [the editor](editor.md#review). Discard per part shows on a changed file with more than one part, whoever made them.
- **Renames** show as one item under the new path, with the old title struck through. Discarding one is one op, `Revert::Rename` through `discard_rename`: it renames the page back, which points the links the rename changed back at it, reverts its text, and reverts each page the rename rewrote whose links, read as the pages they name through `kioku_format::links`, are then all that differs from its last version, wiki links and `[label](path.md)` links alike. Its Undo is one `Op::Undiscard` that renames the page again, with the title it had when the rename came with one, so links by the old title follow it again, then puts its text back.
