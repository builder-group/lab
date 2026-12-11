# Home Is Above Workspaces

Date: 2026-12-05
Last reviewed: 2026-12-11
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

### A place above workspaces, before the tabs

Figma's file browser: the house before the file tabs shows the browser in place of the editor, and a file's tab goes back to it. Home covered the sidebar and the page while it showed, but the workspace's tabs stayed in the header above it, with the house as the current chip before them: the band floated over a screen it didn't belong to, and its tabs said a page was open where none showed.

### A place above workspaces, the window's whole

Home owns the whole window below a band that holds only the way back, "← workspace", and the gear to Kioku settings. It reads clean, but the band takes the tab strip's place: the sidebar toggle, ← → and the tabs leave and come back on every switch, the back pill is a control no other screen has, and Home's own composition, the app's mark and the ways to start beside the cards, is a layout no other screen has. Not chosen.

### Home under the same top bar, with a sidebar

Every screen has one shape: the same top bar, a sidebar at the same width with the same toggle, and a card beside it. Home's sidebar holds what is Home's to do, search and the ways to start a workspace, and its card what a person comes back for, the pages visited and the workspaces. It is closer to Notion's Home, which sits beside its sidebar, the bar's sidebar toggle works on every screen, and nothing in the bar moves between Home, a page and Kioku settings. This is the current fit.

### Workspaces as tabs

Each open workspace a tab in the band, Home a tab of its own, as a browser's windows of tabs. It would put several open workspaces, each with a lock, a watcher and an index, in one window, for a person who keeps a handful of folders. Not now.

## Decision

- **Home is the house's screen**, the house first in the window's own track between the capsule and the workspace's tabs, with the Kioku settings tab beside it while open, since neither belongs to a workspace, one of the window's screens in `WindowCx` beside the workspace's tabs and the Kioku settings tab. It shows the same top bar as a workspace's window with the house raised as a current tab is, on the plate and in the label color rather than the accent, since going Home is switching tabs and the workspace's tabs stay open, and nothing in the bar moves between Home, a page and Kioku settings, the traffic lights' inset included. It has no back button: the workspace's tabs stay in the strip, so a click on one goes back, as Home's recently visited pages and workspaces do too, and ← → are off, since Home has no page history. Anything that moves the tabs, such as ⌘T, shows them. Its card has a pane's title, "Home", at its top left, as Kioku settings' sections and a page's header have theirs, so every card starts the same way. It isn't saved: a restart opens on the pages.
- **Home has a sidebar like every screen**, at the workspace's width and with the bar's toggle, one frame for all: Search ⌘K at its top where the others have it, the ways to start a workspace as its rows, New workspace…, Open folder…, Import from Notion… and Take the tour, in the order the New tab lists its own, and at its foot "Kioku settings", which opens the Kioku settings tab beside the house, as Notion's sidebar keeps Settings at its foot. A gear in Home's bar was the other place for it, and was left out: the bar is the same on every screen.
- **The card holds Recently visited, then Workspaces.** What a person comes to Home for is mostly to get back to something they worked on, a page, whichever workspace it is in; switching workspace is rarer, since a person keeps a handful and a recent page switches too. So the pages lead, under Notion's own heading for them, "Recently visited", which says what the list is where "Recent" beside "Workspaces" didn't. Workspaces follow. The sections start at the top of a column as wide as a page's, the cards filling it from its left at their one width, as a page's content starts under its header: centered both ways, the cards floated in the card's middle, far from its title, and moved as cards came and went. On a first start nothing was visited and no workspace is kept, so the card welcomes with the app's icon and name and a line on what Kioku is, centered, then shows the first steps: New workspace…, Import from Notion… and Take the tour as rows, each an icon on a small plate, its name and a line, as a welcome window's rows are. Large cards with big glyphs made the first screen loud, and a fourth choice made it a menu; Open folder…, for someone who has Markdown already, stays in the sidebar alone. This is the one deliberate repeat of the sidebar's rows: on an empty first screen the eye lands in the content, not in the sidebar, as Xcode's and Keynote's welcome windows put their actions there. Once anything is visited or a workspace is kept, the card shows Recently visited and Workspaces without the first steps. The app's icon, name and version are Kioku settings › About's, not Home's.
- **Without a workspace open** the window is Home, `HomeWindow`, under the same top bar with no workspace's track; Kioku settings opened there is the bar's only tab, right after the house, and closing it shows Home.
- **The sidebar's pages mode is Pages**, so Home means one thing, see [every tab has a mode](tabs-and-modes.md).
- **Workspaces are cards** with one of their pages in small, drawn from their files: the page visited last there on this device, else the one edited last. The page in small shows its icon and title, not its lines: at its scale they would be 6pt, below the 11pt footnote, and a card shows no text too small to read. Its title comes out at the chrome's 13pt on every card, since one scale draws every page in small. A card's folder abbreviates the home folder to `~` and is cut in its middle, as Finder and Xcode show a path. Rust reads a workspace that isn't open with `workspace_glimpse`, from its files alone: no index, lock or git, and nothing written, so reading never sets a folder up or marks it opened. It reads only a folder this device opened as a workspace, from Rust's own list of them, so the window can't have it read any other folder. Images in other workspaces aren't served to the window, so cards show emoji icons and glyphs.
- **Home's cards are one set of roles.** A page's card and a workspace's are two kinds, but they share one grid of columns and one band height, so their edges and their bands line up (a workspace's taller band, for standing for more, read as two rows out of step when both sections sat side by side), and one text tier per role: the title 13 medium, the meta lines 11 in the secondary color, the page in small at one scale and inset. Two card widths and two scales of page in small read as two compositions side by side, a 10pt title on one card and 15 on the next.
- **Recently visited is across workspaces**: the pages visited last, newest first, two rows of the column at most, each opening in its own workspace, each card with the page in small as a workspace's card has, since a card with only a band and an icon on top read as empty. Visits are one device record, `recent-pages`, with the workspace, path and time, which each workspace's ⌘K and empty tab read their slice of.
- **Starting a workspace is Home's**: New workspace… and Open folder… start an empty folder bare, Import from Notion… is the import's flow, and Take the tour opens the tour without asking where, as Apple's and Notion's samples never ask: a workspace in a folder of Kioku's own, `Kioku Tour` in the app's state folder, made the first time and opened as it was left after that, so it stays one workspace. A card for the tour, to put away, sat among the person's workspaces as one of them, and its save panel asked a question nobody taking a tour has an answer to. The workspace menu keeps Notion's switcher, the same list as rows, for people who reach for it there; Home adds the overview.
- **Removing a workspace from Home forgets it on this device** and never touches its files. A workspace card's ⋯ and right-click give one menu, its rows with icons as every menu's are, Reveal in Finder with the icon a page's has in the sidebar.

## Consequences

- One place to start workspaces and see them all, which looks the same with a workspace open or not; the workspace menu switches between the same workspaces in two clicks, as Notion's does, from the same list on the device.
- One shape on every screen: the bar says where the person is by its current tab or the selected house, and the sidebar's toggle, ← →, the house and the tabs never move. The workspace's tabs, its card, a recently visited page and ⌘T are the ways back to the workspace.
- Without a workspace open the bar holds the capsule, the house, and the Kioku settings tab while it is open.
- Closing a workspace is rare, releasing its folder, so it lives in the File menu and ⌘K rather than the workspace menu, and goes to Home with no workspace open.
- Home reads every listed workspace's files each time it shows: a workspace's newest file time and a few pages, and git's record of their last edits, which takes a while on a big workspace. So it shows at once what it showed last that day, kept in the window's storage as `home-shown-last`, device state like `recent-pages`, and the read replaces it card by card; a recent page not read yet keeps its place as an empty card, so nothing moves as the cards come.
- A folder opened from the command line or `KIOKU_WORKSPACE` that is empty still starts as the sample, so a first `kioku ~/Notes` is a tour.
- Covers and image icons of other workspaces don't show on their cards until the window can be served their files.
- Revisit when a person keeps many workspaces, where sorting, search or folders in Home would earn their place.
