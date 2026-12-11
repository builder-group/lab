# Decisions

Lasting decisions about Kioku, each with the options weighed and the reasons for the choice. Read the one behind a part of the code before changing how that part works.

## The product

- [Behave like Notion, look like a desktop app](notion-behavior-desktop-look.md): Notion for behavior, a native-feeling desktop app for the look, VS Code for changes and review
- [License](license.md): GNU AGPL v3, `AGPL-3.0-only`

## Files and history

- [Files are the truth](files-are-the-truth.md): Markdown with frontmatter, a database as a folder with `database.yaml`, computed values only in the index
- [Format versions](format-versions.md): one version for the workspace, `format:` in `kioku.yaml`; a newer workspace is shown and never written, an older one upgrades itself as it opens, as one version Restore takes back
- [Every block follows one contract](custom-blocks.md), built-in or custom: identity, versions, options, body, inline, examples
- [Apps are sandboxed pages in the workspace](apps.md), a draft: `.kioku/apps/<owner.name>/`, allowed per device, framed with `sandbox="allow-scripts"`, the web only through Rust
- [Versions are git commits](versions-are-git-commits.md): the system `git` CLI, and Kioku's records in the checkout's git folder
- [Media in plain git](media-in-plain-git.md): files beside their pages, linked by relative path, with no store named in the format
- [Sync signs in with the system's git](sync-with-the-systems-git.md): the person's own credentials, no OAuth app and no secrets in Kioku
- [Sync merges, and asks only about what doesn't merge](sync-merges-and-asks.md): `merge-tree` and a merge commit, YAML merged by entries, one screen for the rest
- [Large backups go up in parts](large-backups-in-parts.md): parts under GitHub's push limit on a branch of their own, no LFS yet
- [Pages outside a database have properties, typed by name](plain-page-properties.md): values in the page, one type per name in `kioku.yaml` as in Obsidian, shown in the page panel
- [Personal state stays on the device](personal-state-stays-on-the-device.md): views, tabs and settings never go into the workspace; settings in `settings.json` that Rust owns, the view in the window's storage as versioned device records
- [A view block is the database or its own views](a-view-block-is-the-database-or-its-own-views.md): a ` ```kioku.view ` with `database:` is the database itself; one with `views:` is a linked view, with views of its own
- [A table of contents is an empty fence](table-of-contents-fence.md): ` ```kioku.contents `, its headings read from the page
- [Formulas are Notion's](notion-formulas.md): Notion's formulas 2.0 with Notion's semantics, computed in Rust
- [An import keeps when a page was made](created-from-the-source.md): `created:` in the frontmatter from Notion's record, not a version per page
- [A page's subpages keep their order in the page](order-in-the-parent.md): `order:` in the parent page or `kioku.yaml`, absent until someone reorders
- [Trash is read from history](trash-from-history.md): no trash folder, restore through `pages::apply`, Delete forever hides on this device
- [A subpage is a link line in its parent](subpage-is-a-link-line.md): `/page` writes `[[Parent/Untitled]]` and makes the page in the parent's folder of subpages
- [Bookmarks and embeds are fetched once, and YouTube and refused PDFs show through a local server](embeds-and-link-previews.md): links with what the page said, previews kept beside the page, embeds loading as they come into view or on a click, a `127.0.0.1` page for YouTube's Referer, and PDFs whose sites refuse frames served from there
- [Block ids are lazy anchors, and a synced block's copy is an embed](synced-blocks-are-embeds.md): `^id` written only where something refers, readable and unique per page; `![[page#^id]]` holds no copy of its original, a `:::synced ^id` container
- [Copy link copies the page's file URL](copy-link-is-a-file-url.md): `file://`, which pastes back as a page link, until the app takes `kioku://` links

## Code

- [What Rust owns and what the window owns](rust-and-the-window.md): what must hold with the window closed is Rust's
- [One Markdown engine, in Rust](one-markdown-engine.md): `kioku-markdown` on comrak, with byte spans and a write guard
- [Kioku's own editor kernel on ProseMirror](editor-kernel.md): one block node for every kind, blocks declared as data
- [CodeMirror for text mode](codemirror-for-text-mode.md): a page's file as text, byte for byte, back to the page through `receive`
- [One write pipeline for the app and agents](one-write-pipeline.md): `pages::apply` under one file lock
- [The watcher checks that FSEvents keeps up](the-watcher-checks-it-keeps-up.md): a probe on the stream every 2 seconds while someone may be looking, and changes found by their stamps while it is late
- [Undo for data is the window's inverse ops](data-undo.md): ⌘Z on cells, cards, properties and views through the same ops, the editor keeping its own
- [Agents edit directly](agents-edit-directly.md): writes apply at once, credited per session, taken back with Discard
- [Outside edits are credited and merged](outside-edits-are-credited.md): another app's change is credited to Outside Kioku like an agent's, never locks a page
- [Typed commands and errors](typed-commands.md): tauri-specta, one command table and `KiokuError`
- [Commands mix into ⌘K's results](commands-in-search.md): no `>` prefix, one list of commands with the app menu's shortcuts
- [Every tab has a mode](tabs-and-modes.md): Pages, Versions or Settings, the sidebar showing the current tab's, one tab per mode
- [Home is above workspaces](home.md): the house before the tabs, workspaces as cards drawn from their files, recent pages across them
- [A version reads as a line of activity](version-header.md): "[mark] Claude Code edited Garden plan · Today at 09:24", Compared with, a labeled Restore and ⋯ in one row
- [The window runs only its own code, and frames only other origins](content-security-policy.md): a strict policy in `tauri.conf.json` that Vite also sends, frames that can't call Rust, `kioku-file:` held to the open workspace
- [Size follows place, and choosing among a few is one look](size-follows-place.md): regions set the sizes of the controls, fields and rows they hold, plates in a group are concentric, every block's hover tools sit on one plate, tabs and a segmented control that navigates share one track without the accent, and a form's choice is macOS's accent segmented control
- [A page's text is ratios of one body size](page-text-as-ratios.md): a 15px body by default, the title and headings at ratios of it, the column too, Page text size scaling all of it
- [One icon module](icons.md): Lucide and the library's glyphs from `@/components`, Kioku's own marks from `@/ui`, each mark's source recorded
- [The UI library is a package in waiting](ui-library.md): one public entry, one vocabulary, a theme contract and a boundary a test holds, Kioku's own parts in `src/ui`

## Recording a decision

A decision gets a file here when it shapes the code or the file format for longer than one change, and a future contributor would ask why. Each file has:

- the title, then `Date` (when it was decided), `Last reviewed` and `Status` (`accepted`, `provisional` or `superseded by …`)
- **Context**: the problem and what the choice needs to do
- **Options Considered**: each option and why it was or wasn't chosen
- **Decision**: what holds, in the present tense
- **Consequences**: what follows from it, including its costs and limits

Write it for someone who wasn't there: the reasons, not the history of how they were found. When a decision changes, update its file and its `Last reviewed` date, or mark it superseded and link the new one. Describe how the code works in the topic docs, and link them from the decision.
