# Format Versions

Date: 2026-12-01
Last reviewed: 2026-12-11
Status: accepted

## Context

Kioku's files outlive any one build. A workspace is synced between devices that may run different builds, edited by agents and other tools that never saw Kioku's changelog, and kept for years. When the format changes in a way an older reader would misread or lose, the files need to say which format they are in, and there has to be a way to move them on.

It needs to:

- keep files readable by hand, with as little noise in pages as possible
- never let an old build overwrite what it doesn't understand
- move a whole workspace at once, as one change a person can see and take back
- be in the first build anyone installs, since a copy can't be taught later

## Options Considered

### No versions, a one-off script per change

Kioku reads tolerantly and a breaking change ships a script. Simple until the first change: an older device on the same repository then writes the old form back, and nothing tells it the files moved on.

### A version in every file

A key in each page, next to one in each `database.yaml`. Exact per file, but every page carries a property Obsidian and GitHub show, and a write for another reason, such as a rename's link rewrite, would tag pages. Versions per kind of file have the same problem smaller: a workspace can then be in several at once, and every reader has to hold all of them.

### One version for the workspace

`format: 1` in `kioku.yaml` covers every file of the folder. It is one number to check before a write, and one thing to say to a person.

This is the current fit, for everything but what Kioku's fenced blocks hold.

### A version in each of Kioku's fenced blocks

A fenced block is data in a form of its own, inside a page that reads without it. Under the workspace's version, a change to the view block would leave an older Kioku unable to edit any page. With one of its own, ` ```kioku.view@1 `, as another owner's block has, only that block waits for a newer Kioku.

This is the current fit for fenced blocks. Containers stay under the workspace's version: their bodies are the page's Markdown.

### Upgrading a file whenever it is next saved

As Jupyter does. It puts format changes into the person's own versions file by file, and a save would change blocks the person didn't touch, which the write guard refuses.

## Decision

- **One version.** `kioku.yaml` holds `format: N` as its first key, which Kioku writes when it makes the file. A workspace without one is in version 1. It covers the pages' Markdown, `:::` and `{}`, frontmatter and the YAML files.
- **A fenced block's own version.** Kioku writes ` ```kioku.view@1 ` and ` ```kioku.contents@1 `, and reads one without a version as 1. A block in a version this Kioku doesn't know is kept byte for byte and shows its source under "This block needs a newer Kioku"; the rest of the workspace stays editable. Kioku's blocks follow the rules anyone's do, so those rules are tested on ours.
- **When it changes.** Only when an older reader would misread or lose something: a key or form removed or renamed. An old name never gets a new meaning, and adding never changes the version, since readers keep what they don't know.
- **What a reader doesn't know is kept and shown as such.** A filter's operator, a property's type, a fenced block or a key is never dropped by a write around it. A view with a condition Kioku doesn't know says so, since it shows rows the condition would leave out.
- **Version 1 freezes when the owner starts using Kioku for real notes,** and says so; merging a pull request doesn't freeze it. Until then the format changes without a new version, and nothing converts files from before a change.

### Files newer than Kioku

Kioku shows everything it can and changes nothing. A bar at the window's bottom says so and what to do, and stays. Typing, dragging, menus that write, agents' tools and versions are off from the start rather than refused afterwards, and `pages::apply` refuses a write that comes anyway. A sync stops, and says to update Kioku, when either side is newer, so an older device never merges its pages into an upgraded workspace.

### Files older than Kioku

Designed, and built with the first change of format that needs it. Kioku upgrades the workspace by itself as it opens:

1. Sync, so every device's edits are in before the files change.
2. Save what is open as a version, so nothing of the person's is in the next one.
3. Run the steps from the files' version to Kioku's, one version at a time, over all files. Nothing is written until every step is done: a step that fails leaves each file as it was, and the workspace opens to read only, the bar saying why.
4. Save the result as one version, "Updated to format 2", with nothing else in it, and say so in one toast. Restoring the version before takes it back.

A step sees the whole workspace, so it can rename a file and the links to it. It reads the files' version and nothing else about a device, so two devices that upgrade write the same bytes.

A folder that has no `kioku.yaml` is never rewritten for being opened: someone's Obsidian vault isn't in an old version of Kioku's format, it is in none.

### What is Kioku's own

`settings.json` and the records in git's folder each carry a version and upgrade silently. The rule: what is yours says so, in Versions, and what is Kioku's doesn't. A record newer than Kioku is left alone, like a workspace.

## Consequences

- An older device on a workspace a newer one upgraded reads it and can't edit until Kioku is updated there.
- A page copied out of its workspace carries no version, and old names never get a new meaning, so it is at worst shown as unknown.
- The first breaking change ships its step, with a test pair of before and after, and the upgrade above.
