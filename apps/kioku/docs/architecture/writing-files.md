# Writing files

How Kioku changes a workspace's files: one pipeline for the window and agents, what it guarantees, and how names, frontmatter, renames, links and the window's saves go through it. What the files must hold is the [workspace format](../workspace-format.md); why there is one pipeline is [one write pipeline](../decisions/one-write-pipeline.md). Part of [architecture](../architecture.md).

## One pipeline

Kioku changes a workspace's files one way: `pages::apply(root, author, ops)`. The app's commands and `kioku mcp`'s tools both call it, so the person and agents get the same checks, merges, renames and records. `author` is the person or an agent with its reason and summary.

The ops are the kinds of change, each defined in `pages/apply/mod.rs` with its own documentation, and their bodies sit beside it by group:

- **Writing and creating** (`write.rs`): new text for a file, made from the text the caller read; a new page or database named for its title, last in its parent's order when the window asks; a file such as an image under a free name; and files written back byte for byte, as Trash restores them.
- **Properties** (`properties.rs`): properties of one page set, removed, kept with no value or renamed in place, a property's new name in every row of a database and every `database.yaml` naming it at once, and an option's in every row and its `database.yaml`.
- **Moving and copying** (`relocate.rs`): renames, moves, a title's new file name, the sidebar's drag, and a copy of a page or database with what belongs to it, see "Renames and moves".
- **Removing and bringing back** (`remove.rs`): deleting a page or folder, reverting the changes of one file or many in one op, each whole, the credited part, agents' and outside ones, or a deletion, and putting back what a revert overwrote, with its credits. Discarding a rename, which renames back first, is with the moves in `relocate.rs`.
- **Blocks that refer to blocks** (`blocks.rs`): an anchor added to a block, blocks wrapped in a synced block, an embed or a synced block unsynced, an original deleted with its copies made its blocks, blocks moved to another page with their anchors, and a view an embed shows changed in its original's fence. The texts come from `pages::blocks`, see "Embeds and synced blocks"; every page such an op changes is planned with its checks and merge before the first is written.
- **Settings** (`settings.rs`): `kioku.yaml`'s favorites, its top-level keys and the types of plain pages' properties, each written line by line by `pages::settings`, the file's one writer.

The ops of one call run in order and stop at the first refusal. Those before it stay applied and recorded, and an op that fails partway records what it changed.

No op changes a path with a hidden part, such as `.git/config`, whose settings can run commands, another app's `.obsidian/` or the workspace's `.gitignore`: the person is refused with `invalid`, and an agent is told the path is hidden from it.

### Adding a change

A new kind of change of files is a new op, never a command that writes on its own. Its checks go in the op's body, worded for both authors, and it returns the files it touched so `apply` records them. A command or tool around it only builds the op and reads what it gets back; a command whose op makes, moves or deletes pages or folders answers the window with how the file list changed there too (`listing::Listed`).

## Guarantees

Each op holds `records.lock` among the workspace's [local records](../versions-and-sync.md#local-records) from its first check to its last record. It is a file lock, so the app, the dev bridge, tests' threads and every `kioku mcp` process wait for each other alike. Under it:

- **No write overwrites one it didn't see.** A write whose base is no longer the file merges three ways with it (`git merge-file`), and a YAML file's write, where the lines touch, by entries as a sync merges YAML (`kioku_format::yaml_merge`). Where both change the same or neighboring lines, the write's merge rule decides: refuse with `changedSinceRead`, as agents' edits do; let the new text take those lines and answer `replaced`, as typing does; or refuse whenever the file moved on, as discarding parts of a change does, since those parts were worked out against the text the person saw.
- **An outside change is credited first.** Before an op checks a file, a change made outside Kioku in it is credited to Outside Kioku (`agent_edits::credit_outside_at`), so the op's write merges with it and never makes it the author's, see [outside edits are credited](../decisions/outside-edits-are-credited.md).
- **Every change is recorded.** Each file an op changed goes into the trust record as the author's, so it is no outside change. An agent's change is also credited to its session with its reason and the file as it was before, which is how Discard takes only the agent's change out and how versions split by author.
- **A delete can be brought back.** A deleted file's entry keeps its blob, so Revert restores it byte for byte, also a file never in a version, see [deleted files](../versions-and-sync.md#deleted-files).
- **An op is whole or not done, or recorded as far as it got.** Its checks come before its first write. An edit that gives a page a new title makes its checks and merge first, then renames, so links by the old title follow, then writes the merged text; a property change that does is checked with the rename, made, then the rename writes the title. Either way an edit refused as stale renames nothing. A rename, a rename across a database's rows and a restore that fail at a later step undo the steps before it in reverse. A delete the disk stops halfway, and a sidebar move whose order can't be written after the move, record what they changed as a whole op's would.
- **Nothing changes that doesn't need to.** A write that leaves a file as it is writes nothing and credits nobody.
- **A file is never cut off.** A file is written to a hidden file in the same folder, synced to the disk and renamed over the file, so any reader finds it as it was or as it is now. It keeps its name's case on disk and its permissions. The hidden file names the process writing it, and opening a workspace removes those of processes that ended before renaming them, such as in a crash (`files::remove_stale_writes`).
- **Kioku's YAML stays readable.** Every write of a `database.yaml` or `kioku.yaml` must read as YAML, and neither the file as it is nor the new text may be in a newer format. An agent's write of a `database.yaml` may also not add a problem the file didn't have, see [database files](databases.md#database-files).

After the lock is released, `apply` emits `FilesChanged` for the files it changed, and under the lock it tells the watcher what each file is now, so the watcher doesn't report the app's own writes again, see [events](index-and-events.md#events).

## Names

`kioku_format::names` is the one owner of how files are named, for every writer: the window's ops, `kioku mcp`, templates, repeats and the importers. The rules are the spec's [names](../../crates/kioku-format/SPEC.md#3-names). The window names no file: it sends a title and gets the path back, and lists files as Rust gives them, each with its kind, the folder or page of its name beside it, and whether it is one of the files at the root for the workspace's tools, such as `AGENTS.md`.

Whether a name is free depends on the disk: `files::names` asks it, while the importers' `Names` in `kioku-interop` reads a folder once and keeps the names it claimed in memory, since it writes the files later. A write of a new page and a rename take the path as given, and a new row under a title one of its database's rows has is refused with `invalid`.

## Frontmatter

Properties have one writer, `kioku_format::frontmatter`, and every change of them goes through it: a cell or a row page's property, a page's icon and cover, linking rows, renaming a property or an option, and `kioku mcp`'s `edit_page` and `create_page`. So the same edit makes the same diff whoever makes it. The window only reads frontmatter; a page it hasn't written yet, such as a new row from a template, gets its properties through the same writer without writing.

The writer changes the frontmatter line by line, as the spec's [frontmatter](../../crates/kioku-format/SPEC.md#5-frontmatter) and [YAML values](../../crates/kioku-format/SPEC.md#6-yaml-values) say. Each change is read back before it is written: the properties must be the old ones with only that change, and the body the same, or the change is refused with `invalid` rather than written. A frontmatter that doesn't read as properties is refused too, since writing it could drop what is there.

- **A property edit** carries the values the person saw of the properties it changes, rather than a text, since a table's rows have none. A property that changed since to another value is refused with `changedSinceRead`; other changes since stay.
- **Renaming a property or an option** reads every row of the database and its templates under one lock, a template's frontmatter with its `{{…}}` variables masked so it reads and stays as written, and works out every new text before writing any. A property's rename also changes every `database.yaml` that names it (`database::property_rename`): its own database's property, views and the rollups and date matches naming it there, the rollups of any database that read it through a relation, a relation's `reverse:` when it is that other side, and formulas' `prop("…")` that read it, of their own row or a related row of its database. What a name refers to comes from the relations, so a property of the same name in another database stays. Each file changes only those names' lines, must read back as the file with only those names changed, and is checked like any write of it, all before a row is written. An option's rename changes its database's `database.yaml` the same way (`database::option_rename`): the option in its property's `options:`, keeping its color and group, and its views' filter values and hidden groups that name it, while an option of the same name in another property stays; a removed option leaves `options:` and its rows. The window sends only the names, and its undo is the rename the other way. A write that fails puts back the files written before it.

## Renames and moves

A rename or move is one op, the same for the window and agents, in `pages/apply/relocate.rs`, which carries it out through `pages/rename.rs`: `plan` works out every path and link that follows, and `carry_out` moves and rewrites them. What moves with a page and which paths follow it is the spec's [files and folders](../../crates/kioku-format/SPEC.md#2-files-and-folders) and [keeping links true](../../crates/kioku-format/SPEC.md#8-links-and-paths).

- **Plan, then carry out.** `rename::plan` works out under the lock, from the files as they are, every move and the new text of every file that changes: links to the moved pages, found through the index and rewritten where `kioku-markdown` reads a link; relative paths in the moved pages; `database:` names, in the `database.yaml` files and in the pages whose view blocks the index finds naming a moved database, so a move never reads every page; a renamed template in `templates:`; `favorites:`; and the parent's `order:`. Any refusal comes here, so nothing has moved. `rename::carry_out` then moves the folders and files and writes the new texts, undoing the steps before a failing one in reverse. The pages a rename rewrites are read and rewritten on several threads and written as one write of many files, each to its hidden file first and one sync of the disk for all, since a page with a thousand backlinks rewrites a thousand pages.
- **What refuses it.** A name a file or folder has there, a folder of the new name already there, and a page or folder moving into itself. The moved files' credits go with them.
- **What the window gets** is the new path, the moves, for tabs to follow, the files rewritten in place, so an open page among them reloads, and how the file list changed (`pages::listing`), which the window lists at once. The window writes the typing of every open page first, since any may link to or show what moves.

## Resolving links

`pages::resolve` is the one reading of what a page link names, for the window and `kioku mcp`: `kioku_format::links` over the index's pages, by the order in the format's [compatibility](../../crates/kioku-format/COMPATIBILITY.md#3-links). A link more than one page fits is ambiguous, with all of them, and picking one rewrites the link by its full path. Backlinks read the same rule the other way round: the index's links that may name the page, each resolved from its source, so only links that name this page count.

The window's `LinkResolver` keeps the answers until pages or databases come, go or move, and sends the links asked for in one moment as one call.

## Embeds and synced blocks

`pages::blocks` is the one reading of what an embed, `![[page]]` or `![[page#^id]]`, shows, by the body spec's [embeds](../../crates/kioku-markdown/SPEC.md#63-embedded-pages-and-blocks): its target names a page as a link does, through `pages::resolve`, and the block is the first holding the anchor, its id compared without case (`kioku_markdown::anchored`). The window asks with the embeds around the one it shows, so an embed of a page or block already shown around it, or more than four deep, answers why instead. It gets the original's path, its text as read and the block's span in it, and shows the original through that page, so a change made in a copy, such as a view's settings (`Op::EditEmbeddedView`), is written in the original. A block whose page doesn't hold its id answers the one other page that does, from the index's anchors, when one does.

- **Anchors** are added only when something comes to refer to a block, with an id from `kioku_format::anchors`, unique in the page; `Op::Anchor` answers the one a block has.
- **Which pages show a block** comes from the index's embeds, each resolved from its page as backlinks are, for "Shown in N pages" and before an original is deleted.
- **Unsync** writes a copy of what an embed shows in its place, without anchors (`kioku_markdown::replaced_by`), at any depth, its bytes kept but for its line prefixes. On a synced block's original it does so in every page showing it, as Notion's Unsync all, and turns the original into its blocks.
- **Moves and renames** of pages rewrite embeds as they rewrite links, keeping their `#^id`. Blocks moved to another page, `Op::MoveBlocks`, take their anchors along, an id that page has getting `-2` or more, and every link and embed naming one follows in the same op.

## Saving from the window

The editor writes a page 300 ms after typing stops, and at once before the page reloads, is deleted or reverted, before any page or database is renamed or moved, and before the window closes. A rename rewrites links in the files as they are on disk, so a link typed a moment before has to be there first. A close or Quit waits for it: Rust holds the close, sends `AppClosing`, waits up to 2 seconds for the window to write its typing, then makes the closing version.

Every write the window makes carries the text it was made from, so `apply` merges it with a write that landed since, such as an agent's: typing takes the lines both changed and the page says so, and any other write is refused there. A save refused for any reason keeps the typing on the page, which reads show as typed rather than the file, and in a toast whose Write it again writes it from the text it was made from: a page deleted meanwhile is written anew, and a full disk or a file that can't be written merges once it can. The next typing that saves writes it too. Opening a page never rewrites it, and the editor keeps every untouched block's bytes, see [the editor](editor.md#reading-and-saving).
