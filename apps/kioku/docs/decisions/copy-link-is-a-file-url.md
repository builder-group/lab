# Copy Link Copies the Page's File URL

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: provisional

## Context

Notion's page menu starts with Copy link, a link to the page that opens it from anywhere and pastes into another page as a mention. People who move over reach for it first: to point a note at a page, to hand a page to an agent or to keep it in another app.

Kioku's pages are files in a folder on the person's Mac, so a link can't open the page for someone else, as Notion's does. It needs to:

- open the page from other apps, such as Finder, a terminal or a task app
- paste into a Kioku page as a link to the page, as Notion's does
- say where the page is in a way an agent or a script can use as it is

## Options Considered

### A `kioku://` link

Such as `kioku://open?workspace=…&page=…`, which would open the page in Kioku from anywhere. Not chosen for now: it needs the app to register the scheme with macOS and to take links while it runs and as it starts, which is how the app reads what it was opened with and belongs with that work. A link also names the folder, so it breaks when the workspace moves, as a file URL does.

### The page's `[[link]]`

Such as `[[Pillars/Health]]`, which pastes into a page as a link. Not chosen: no other app reads it, and the page panel's Copy path covers handing the path to an agent.

### The page's `file://` URL

Such as `file:///Users/me/Notes/Pillars/Health.md`, each part of the path URL-escaped. Finder, terminals, editors and most apps open it, an agent reads the path out of it, and Kioku turns it back into a link to the page when it is pasted alone into a page of the same workspace.

This is the current fit.

## Decision

Copy link in a page's ⋯ menu copies the page's `file://` URL. Pasting one alone into a page writes `[[path of the page]]` when the URL names a page of the open workspace, and leaves any other URL as text. A database, which has no page of its own to open, keeps Copy path in its menu.

## Consequences

- Opening the link from another app opens the file in the app macOS gives `.md` files, which may not be Kioku.
- A `kioku://` link can replace it once the app takes links, and pasting can read both.
- The link names the folder on this Mac, so it doesn't work on another device; a synced workspace has the same pages under another path there.
