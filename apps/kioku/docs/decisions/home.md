# Home Is Above Workspaces

Date: 2026-12-05
Last reviewed: 2026-12-09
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

Figma's file browser: the house before the file tabs shows the browser in place of the editor, and a file's tab goes back to it. Home covered the sidebar and the page while it showed, but the workspace's tabs stayed in the header above it, with the house as the current chip before them: the band floated over a screen it didn't belong to, and its tabs said a page was open where none showed.

### A place above workspaces, the window's whole

Home is a place the window goes to, as a browser's start page is: the house in the workspace's tab strip goes there, and Home owns the whole window below the band, which holds only the way back and the gear to Kioku settings. The way back is "← workspace" there, the open workspace's card, ⌘[ and Escape, and the workspace comes back with its tabs as they were. This is the current fit.

An empty band was tried first, so Home's top read clean. It left a screen whose only exits were a card to recognize and keys to know. The band then kept the sidebar toggle, ← and → where every screen has them, as Figma's file browser keeps its tab strip, but Home has no page history, so → was always off and the toggle meant back. One "← workspace" says where it goes.

### Workspaces as tabs

Each open workspace a tab in the band, Home a tab of its own, as a browser's windows of tabs. It would put several open workspaces, each with a lock, a watcher and an index, in one window, for a person who keeps a handful of folders. Not now.

## Decision

- **Home is a place, not a tab**, one of the window's places in `WindowCx`, beside the workspace and Kioku settings. The house at the tab strip's start goes there, and shows only while a workspace is open. While Home shows, its band has one button on its left, "← workspace" by the open workspace's name, the window's `NavButton` with a title, and on its right the gear to Kioku settings, the app's own, whose back then says "← Home". Its card has no title bar: a "Home" title said nothing the page didn't. Home is above the workspaces, so the page history's ← and → and the sidebar toggle, which are a workspace's, don't belong in its band: ← there was the only one that did anything, and → was always off. The workspace's tabs and the house leave the band, and the sidebar and the tab's card stay mounted underneath. It isn't saved: a restart opens on the pages.
- **Back to the workspace** is "← workspace" in the band, the open workspace's card, first among the workspaces and saying "Open in this window", ⌘[ and Escape, unless a menu, a dialog or a field has the keys; each shows the tabs as they were. Anything that moves the tabs, such as ⌘T or a recently visited page, leaves Home too. The workspace's Settings in the band was considered and left out: it is a mode of a workspace, so it has no place on Home without one; Kioku settings, the app's, is the band's gear.
- **Recently visited comes first, then Workspaces.** What a person comes to Home for is mostly to get back to something they worked on, a page, whichever workspace it is in; switching workspace is rarer, since a person keeps a handful and a recent page switches too. So the pages lead, under Notion's own heading for them, "Recently visited", which says what the list is where "Recent" beside "Workspaces" didn't. Workspaces follow. Starting one has a column of its own at Home's left, as Apple's welcome windows, Xcode's and Keynote's, keep their actions in one column beside the recent files: the app's icon, name and version over New workspace…, Open folder…, Import from Notion… and Take the tour, each a row as Xcode's are, an icon on a plate, its name and a quiet line on what it does, rather than a bare link. An action beside the Workspaces heading read as the list's own and sat apart from the tour. The two sides are one composition centered in the window at a readable width, as a welcome window is, rather than a column at the window's left with the right of a wide window empty; the cards' column is as wide as the most cards a section has, up to the room there is, so the composition stays centered with one card as with many, as Notion's Home keeps its column centered, rather than leaving empty columns on its right. On a first start nothing was visited and no workspace is kept, so that column is Home's one thing, centered, as the welcome window of a first launch. Its rows keep one order everywhere, new, open, import, then the tour, as the New tab lists its own ways to start, so a person meets the same rows in the same places on every first screen; leading with the tour on a first start ordered the same four rows two ways.
- **Without a workspace open** the window is Home, `HomeWindow`, under a band with only the gear to Kioku settings, since there is nothing to go back to; Kioku settings opens there too, its back "← Home".
- **The sidebar's pages mode is Pages**, so Home means one thing, see [every tab has a mode](tabs-and-modes.md).
- **Workspaces are cards** with one of their pages in small, drawn from their files: the page visited last there on this device, else the one edited last. The page in small shows its icon and title, not its lines: at its scale they would be 6pt, below the 11pt footnote, and a card shows no text too small to read. Its title comes out at the chrome's 13pt on every card, since one scale draws every page in small. A card's folder abbreviates the home folder to `~` and is cut in its middle, as Finder and Xcode show a path. Rust reads a workspace that isn't open with `workspace_glimpse`, from its files alone: no index, lock or git, and nothing written, so reading never sets a folder up or marks it opened. It reads only a folder this device opened as a workspace, from Rust's own list of them, so the window can't have it read any other folder. Images in other workspaces aren't served to the window, so cards show emoji icons and glyphs.
- **Home's cards are one set of roles.** A page's card and a workspace's are two kinds, but they share one grid of columns and one band height, so their edges and their bands line up (a workspace's taller band, for standing for more, read as two rows out of step when both sections sat side by side), and one text tier per role: the title 13 medium, the meta lines 11 in the secondary color, the page in small at one scale and inset. Two card widths and two scales of page in small read as two compositions side by side, a 10pt title on one card and 15 on the next.
- **Recently visited is across workspaces**: the pages visited last, newest first, two rows of the column at most, each opening in its own workspace, each card with the page in small as a workspace's card has, since a card with only a band and an icon on top read as empty. Visits are one device record, `recent-pages`, with the workspace, path and time, which each workspace's ⌘K and empty tab read their slice of.
- **Starting a workspace is Home's**: New workspace… and Open folder… start an empty folder bare, Import from Notion… is the import's flow, and Take the tour opens the tour without asking where, as Apple's and Notion's samples never ask: a workspace in a folder of Kioku's own, `Kioku Tour` in the app's state folder, made the first time and opened as it was left after that, so it stays one workspace. A card for the tour, to put away, sat among the person's workspaces as one of them, and its save panel asked a question nobody taking a tour has an answer to. The workspace menu keeps Notion's switcher, the same list as rows, for people who reach for it there; Home adds the overview.
- **Removing a workspace from Home forgets it on this device** and never touches its files. A workspace card's ⋯ and right-click give one menu, its rows with icons as every menu's are, Reveal in Finder with the icon a page's has in the sidebar.

## Consequences

- One place to start workspaces and see them all, which looks the same with a workspace open or not; the workspace menu switches between the same workspaces in two clicks, as Notion's does, from the same list on the device.
- The band says where the person is: tabs while a workspace shows, "← workspace" on Home, at the band's start on both. Home has no tab strip of its own to close, reorder or reopen: "← workspace", the open workspace's card, ⌘[ and Escape are the ways back, and a recently visited page goes back too.
- Without a workspace open the band holds only the gear to Kioku settings: there is nothing to go back to.
- Closing a workspace is rare, releasing its folder, so it lives in the File menu and ⌘K rather than the workspace menu, and goes to Home with no workspace open.
- Home reads every listed workspace's files each time it shows: a workspace's newest file time and a few pages, fast for a handful of workspaces, and fresh, since nothing is cached.
- A folder opened from the command line or `KIOKU_WORKSPACE` that is empty still starts as the sample, so a first `kioku ~/Notes` is a tour.
- Covers and image icons of other workspaces don't show on their cards until the window can be served their files.
- Revisit when a person keeps many workspaces, where sorting, search or folders in Home would earn their place.
