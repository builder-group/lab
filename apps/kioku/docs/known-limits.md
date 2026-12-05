# Known limits

What Kioku doesn't do, or does differently from what a person might expect. A limit that is fixed leaves this list.

## Versions and sync

- Needs `git` 2.38 or later installed, which merging two devices' versions uses (`merge-tree --write-tree`); the Command Line Tools of macOS 12 can have 2.37, and newer ones or `brew install git` bring a later git. Nothing checks the version, so an older git fails at a sync that merges. Signing in to the backup is the Mac's own git setup: a person who never used git signs in once outside Kioku, such as with `gh auth login` for GitHub.
- A workspace in a folder inside a repository's checkout makes versions and syncs on that repository's branch: what is staged outside the folder stays staged and out of Kioku's versions, and sync merges the whole branch. A file outside the workspace's folder that both devices changed has to be resolved with git.
- GitHub can't hold a file over 100 MB, and Kioku doesn't take one out of the history once it is in a version. Media aren't put in Git LFS.
- A second device joins a backup by cloning the repository with git and opening the folder; Kioku has no "open from a backup" yet.
- Quitting from the Dock or by logging out ends the app without asking the window, so typing from the last 300 ms before it can be lost. Quit Kioku, ⌘Q, closing the window and ⇧⌘W wait for it.
- History of a renamed page shows versions from before the rename under their old name, without Restore.

## Changes and agents

- An agent's or an outside change and the person's edits on the same or neighboring lines can't be told apart: Discard then offers to discard the whole file, and the file goes into the credited version as a whole.
- Kioku can't tell which app changed a file outside it, so every such change is credited to Outside Kioku, and a version names the files, not the apps.
- A trust record that doesn't read is set aside, and the person's own edits not in a version yet are then credited to Outside Kioku, see [local records](versions-and-sync.md#local-records).
- Changes are shown and discarded by text lines, so a change inside a table or long paragraph is one change and a frontmatter change is discarded as a whole.
- An edit's reason shows beside the change whose new text holds the edit's replacement, so a very short replacement can show its reason beside another change too.
- A page renamed or moved outside Kioku, such as in Finder, shows in Changes as a rename only where its text is close enough to its last version.

## Files

- Symlinks in the workspace are ignored. Frontmatter that doesn't parse as YAML shows its properties read-only until it is fixed in the file.
- A rename or move follows the files the moved pages link by relative path, but not files other pages link inside a moved folder that way. A rename keeps a link by title alone that another page also has, since it may mean that page.
- A link to a heading, `[[Page#Heading]]`, names the heading's text, so changing the text leaves the link naming a heading that isn't there. Rewriting other pages' links while a heading is typed would change their files with every pause; a link to a block, from Copy link to block, names its anchor and stays.
- Pages whose titles clash in a database from outside Kioku, such as through a pull, aren't reported on the database; links to them show as ambiguous.
- A database with hundreds of thousands of rows that have no page text, such as an imported spreadsheet, would be better stored as one CSV file, which isn't supported.

## The editor

- Adding, duplicating or removing a table column rewrites the whole table, and a simple table has no row or column colors, header column or Fit to width, which GFM tables can't hold; a table with a row holding more cells than its header is edited as its Markdown; inline code inside bold or italic text reads as code alone; and a link ending in a space at the end of a heading loses that space.
- The caret moves into and out of page columns as the browser moves it. A file block links files in the workspace only, and an image's alt text is edited in its Markdown only, such as in Markdown mode. The import from Notion fetches no previews, so its bookmarks show their host and its videos no poster until Refresh preview.
- Code blocks have no in-block search and no line numbers.
- A synced block's copy is read-only: its original edits in its own page, which a click in the copy opens in the side peek.
- Turn into Page makes the page and leaves a link at once. The new page's title is the block's text without its formatting, its mentions and links included.
- A page's title edits its date mentions and links in the page's title only. The sidebar's rename field, a table's Name cell and a card's name take text, so a title renamed there loses its mentions and links to their words. A database's title is text.
- The icon picker has emoji and uploads but no icon set of its own, and no category bar.
- Typing in Markdown mode isn't in the page's undo history once the mode is left, and its own history is gone then. Its highlighting is CodeMirror's grammar, so it can differ in places from a Markdown code block's.

## Databases

- Dates have no reminders, Notion's Remind, since Kioku sends no notifications; a date property has Date format without Remind, and no Time format of its own.
- Property names containing `"` together with `.` or `[` can't be sorted or filtered by. Created and edited times run `git log` over the database folder on each query that shows them.
- Freezing database columns isn't built, and a view block takes the column widths of the saved view it names, without widths of its own to drag. Wrapper pages are designed but not built.
- Deleting a property leaves its values in the rows' frontmatter, so adding it again brings them back. Duplicating one copies its settings and options but not the rows' values. Renaming a property doesn't update the view blocks on pages that name it, nor a formula's `prop("…")` of a related row whose database the formula doesn't say, such as through `if`.
- A date filter's relative period is one of a fixed list, such as `this_week` or `past_30_days`, not Notion's free "past 3 weeks". Calculations under columns and conditional colors aren't built. A view's search finds words by their start, so `arden` doesn't find Garden, and leaves out formulas and rollups.
- A board shows a card in each of its options' columns only for a multi-select; a board grouped by a relation shows it under its first link.
- A view's dragged order, a table's or a board's, names rows by title, and renaming a row doesn't update it, so the row loses its place and goes after the ordered rows. Removing a sort by a drop keeps as the order the rows from the first through those fetched, so in a big table the rows past them follow by title rather than the sort.
- A grouped view block counts its first rows, 10 or its block's `limit`, across all groups, so a large first group can push later ones' rows behind "Load more". A gallery loads 100 cards at a time the same way.

## The browser build and imports

- In the browser, Home's New workspace…, Open folder…, Import from Notion… and Take the tour need the Tauri folder dialogs and do nothing. Open a folder with `KIOKU_WORKSPACE`, `kioku serve <folder>` or `?workspace=`.
- Notion's export leaves out property types, select options and their order, status groups, view filters, formulas and rollups, which the import through Notion's API brings; [moving from Notion](moving-from-notion.md) says what each import leaves out.
