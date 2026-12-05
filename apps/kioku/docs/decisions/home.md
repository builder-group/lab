# Home Is Above Workspaces

Date: 2026-12-05
Last reviewed: 2026-12-05
Status: accepted

## Context

A person may keep several workspaces, each a folder of its own: notes, a project, a sample to try things in. Kioku showed them in two places that didn't know each other: an open screen while no workspace was open, with the five opened last as rows, and the workspace menu at the sidebar's foot, which listed the same rows to switch to. Neither showed what is in a workspace, and pages visited were remembered per workspace without times, so nothing could say what the person worked on last across them.

The sidebar's first mode was called Home and showed the pages, so the word was taken by something that isn't a home.

The choice needs to:

- show the person's workspaces as what they are, recognizable by their content, and the pages they were in last, across them
- give starting a workspace, opening a folder and importing one place, with or without a workspace open
- keep one natural place for each action, and one meaning for "Home"
- keep personal state off the workspaces

## Options Considered

### Home as a mode or a tab of the open workspace

Notion's Home is a view of one workspace. In Kioku a workspace's tabs are its own and saved with it, so a Home among them would list other workspaces from inside one, and the window would have no Home while none is open. Not chosen.

### A separate window or a sheet over the workspace

Readable, but a second window for a list of a handful of cards is heavy, and a sheet hides what is behind it without a way to tell where the person is.

### A place above workspaces, at the tab strip's start

Figma's file browser: the house before the file tabs shows the browser in place of the editor, and a file's tab goes back to it. Home covers the sidebar and the page while it shows, the workspace stays as it is underneath, and any tab goes back. Without a workspace open the window is Home, under the same band. This is the current fit.

## Decision

- **Home is the shell's place**, `ShellCx.$isHomeShown`, shown by the house chip at the tab strip's start and left by anything that moves the tabs. It isn't saved: a restart opens on the pages. Without a workspace open, `HomeWindow` is the whole window.
- **The sidebar's pages mode is Pages**, so Home means one thing, see [every tab has a mode](tabs-and-modes.md).
- **Workspaces are cards** with one of their pages in small, drawn from their files: the page visited last there on this device, else the one edited last. Rust reads a workspace that isn't open with `workspace_glimpse`, from its files alone: no index, lock or git, and nothing written, so reading never sets a folder up or marks it opened. It reads only a folder this device opened as a workspace, from Rust's own list of them, so the window can't have it read any other folder. Images in other workspaces aren't served to the window, so cards show emoji icons and glyphs.
- **Recent is across workspaces**: the pages visited last, newest first, each opening in its own workspace. Visits are one device record, `recent-pages`, with the workspace, path and time, which each workspace's ⌘K and empty tab read their slice of.
- **Starting a workspace is Home's**: New workspace… and Open folder… start an empty folder bare, Import from Notion… is the import's flow, and the tour is a card, Take the tour, that the person can put away for good. The workspace menu keeps Notion's switcher, the same list as rows, for people who reach for it there; Home adds the overview.
- **Removing a workspace from Home forgets it on this device** and never touches its files.

## Consequences

- One place to start workspaces and see them all, which looks the same with a workspace open or not; the workspace menu switches between the same workspaces in two clicks, as Notion's does, from the same list on the device.
- Closing a workspace is rare, releasing its folder, so it lives in the File menu and ⌘K rather than the workspace menu, and goes to Home with no workspace open.
- Home reads every listed workspace's files each time it shows: a workspace's newest file time and a few pages, fast for a handful of workspaces, and fresh, since nothing is cached.
- A folder opened from the command line or `KIOKU_WORKSPACE` that is empty still starts as the sample, so a first `kioku ~/Notes` is a tour.
- Covers and image icons of other workspaces don't show on their cards until the window can be served their files.
- Revisit when a person keeps many workspaces, where sorting, search or folders in Home would earn their place.
