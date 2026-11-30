# Writing the UI

The words Kioku shows, so every surface names the same thing the same way. Notion's word wins where Notion has one; Kioku's own parts, versions and agents, use the words below. A person who has never used git never needs a git word.

## Style

- American spelling in the UI, as Notion's: Favorites, color, license. Docs and comments keep their own spelling.
- Sentence case for labels, buttons, menu rows and titles: "Move to Trash", "New page", "Version history". Trash and Favorites keep their capitals as names.
- An action that asks for more before it happens ends in "…": "Move to…", "Back up…", "Open another workspace…". One that happens at once doesn't.
- A search field in a menu or picker ends its placeholder in "…": "Search actions…", "Filter by…", "Search options…". A field that stays on screen doesn't: "Search", "Search pages in Trash".
- Straight apostrophes, "Couldn't", "Today's page". Curly quotes around a name in a sentence: Couldn't open “Notes”.
- A failure says what didn't happen, "Couldn't move the page", and the reason after it when there is one.
- A date with its time is written one way, `fullTime` in `src/lib/relative-time.ts`: "30 Nov 2026 at 12:54". A recent one is relative: "just now", "5 min ago".

## Words

| Say                           | For                                                                                       | Not                         |
| ----------------------------- | ----------------------------------------------------------------------------------------- | --------------------------- |
| Page                          | any page, also a database's row opened as a page                                          | note, document, file        |
| Database, view, property      | a database, one of its tables, boards, lists or galleries, and one of its columns         | collection, field, column   |
| New page, New                 | making a page; New in a database's toolbar, as Notion's                                   | Add page, Create            |
| Move to Trash, Moved to Trash | a page or row going to Trash; the toast that follows says what happened in the same words | Delete, Remove              |
| Restore, Delete forever       | Trash's two actions on a page                                                             | Undelete, Purge             |
| Delete                        | something that doesn't go to Trash: a block, a template, a property                       | Remove, Trash               |
| Remove                        | taking something out of a list without deleting it: from Favorites, a sort, a filter      | Delete                      |
| Page, Markdown                | the two ways to see a page; "Edit as Markdown" switches                                   | Rendered, Source, Raw       |
| Edited                        | the last change to a page: "Edited 2 min ago by you", Edited in the page panel's Info     | Modified, Updated, Changed  |
| Version                       | a saved state of the workspace, made by hand or at a natural break                        | commit, snapshot, revision  |
| Save version                  | making a version; the Changes box shows "Save" beside its name field, named Save version  | Commit, Save (alone)        |
| Version history, History      | a page's versions in the page panel, and the workspace's in Versions                      | Log, Timeline               |
| Changes                       | edits that aren't in a version yet                                                        | Uncommitted, Working copy   |
| Not in a version yet          | a change, page or edit waiting for a version                                              | unsaved, uncommitted, dirty |
| Discard                       | dropping a change that isn't in a version yet                                             | Revert, Reset               |
| New, Edited, Deleted, Renamed | what happened to a file in Changes, shown as N, E, D and R                                | Added, Modified, Removed    |
| Outside Kioku                 | a change made by another app                                                              | external, on disk           |
| Back up, backup               | connecting the workspace to a copy elsewhere, and that copy; Settings › Backup            | push, remote, origin        |
| Sync, Syncing, Backed up      | exchanging versions with the backup, and how that stands                                  | pull, fetch, push           |
| Only on this Mac              | a workspace without a backup                                                              | local only, no remote       |
| Agent                         | Claude Code or another app editing through `kioku mcp`                                    | bot, AI, assistant          |

Git's own words show only to people who use git: a branch's name when the workspace is on one other than its main branch, and "repository" where the person makes one on GitHub to back up to.

## Settings

Settings' sections are nouns, grouped by where they apply: Preferences on this Mac; Workspace and Backup of this workspace; About Kioku. A setting's label names what it sets, "Start week on Monday", and its hint says when it matters in one short sentence.
