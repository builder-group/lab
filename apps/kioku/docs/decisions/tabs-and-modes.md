# Every Tab Has a Mode

Date: 2026-11-30
Last reviewed: 2026-12-09
Status: accepted

## Context

Kioku's window has two ways to change what it shows: the tab strip at the top, like Notion's and VS Code's, and the sidebar's modes, Pages for the pages and Versions for changes and history, with Workspace settings as a third. A change or a version opens in a tab of its own, the review tab, and Settings was a dialog.

The two moved apart. Versions could show in the sidebar while a page's tab was current, a review tab could stay open while the sidebar showed the pages, and closing a review left the sidebar where it was. People couldn't tell which of the two said where they were, and the review views had a close button of their own beside the tab's.

The model needs to:

- say in one rule what the sidebar shows, whatever the person did last
- keep tabs as they work in Notion and VS Code: closing one shows the next, ⌘W closes, ⌘⇧T reopens
- not stack a tab per change reviewed or per settings section
- start after a restart on the pages, as Notion does

## Options Considered

### The sidebar and the tabs apart

Each keeps its own state, as before. VS Code works this way: its activity bar switches the side bar and leaves the editors alone. It costs nothing to build, but it is the confusion above: the sidebar can say Versions while a page shows, and a review tab outlives the mode it came from.

### Mode tabs that close when the mode is left

A review or Workspace settings tab belongs to its mode and closes once the sidebar goes back to Pages, so the two never disagree. It holds the rule, but a click on a page's tab would close the review the person meant to come back to, and a mode's tab couldn't be closed from the strip.

### Every tab has a mode

A tab's place says its mode: a page, a database, a folder or an empty tab is Pages, a review is Versions, a section of the workspace's settings is Workspace settings. The sidebar shows the current tab's mode, so selecting a tab switches it, and choosing a mode in the sidebar selects that mode's tab. Mode tabs stay tabs: they close like any other, and the tab that comes next brings its mode with it.

This is the current fit.

### Kioku settings beside the tabs

Kioku settings, the app's own, belongs to no workspace and opens with none open, so it can't be a place of a workspace's tabs. It was a place of the window that swapped the top bar for a band with "← workspace" or "← Home": the sidebar toggle, ← → and the tabs left and came back on every switch, and the back pill was a control no other screen had. As a tab of the window's own, beside the house in the window's track before the workspace's, it is left as any tab is, and the bar stays put. Inside the workspace's track it read as one of the workspace's tabs, which it isn't, and that track is kept for the workspace's tabs alone, so it can hold groups of them later. After the workspace's track it read as belonging to nothing; beside the house it reads as Home's, the app's, as it is. The house doesn't close it: a tab never closes its neighbor, and closing it would collapse the track and move the workspace's tabs on every way Home. A fake page path in `TabsCx` was the other way in, and was left out: it would be saved with a workspace's tabs, gone with the workspace, and absent without one.

## Decision

Every tab has a mode, read from its place (`modeOf` in `workspace/tabs/tab-mode.ts`), and the sidebar shows the current tab's mode. `TabsCx` holds the rules:

- **Selecting a tab** switches the sidebar to its mode.
- **Choosing a mode** in the sidebar's bottom bar or by ⇧⌘G selects that mode's tab, or opens it after the current tab on what the mode showed last. Versions without a choice shows an empty tab that asks for one; Workspace settings opens on Workspace.
- **One tab per mode.** Versions and Workspace settings each have one tab, which every change, version and section opened reuses, with its own back and forward. Duplicate leaves them out.
- **Leaving a mode** for another one in the bar, or by its shortcut, closes the mode's tab. Going back to Pages selects the Pages tab current last, or leaves an empty tab when no Pages tab is left. Selecting another tab in the strip only switches the sidebar and closes nothing.
- **Closing a tab** selects the tab that opened it, else the one now in its place, else the one before it, as Notion's and VS Code's tabs do, and the sidebar follows that tab's mode.
- **Opening a page from a mode** shows it in the Pages tab current last, or selects a tab already showing it, and the sidebar goes to Pages.
- **A restart** keeps the Pages tabs and drops the mode tabs, so the app opens on the pages.

The window's strip holds more than the workspace's tabs, and `WindowCx` holds its rules, the one place that says which of it shows and what closing one shows next:

- **The house** is on a track of its own after the capsule, raised as a current tab while Home shows, never in the accent; it belongs to no workspace, so it is no tab of the workspace's track, and it never closes or moves.
- **The workspace's track** follows, its tabs and New tab and nothing else, the rules above.
- **Kioku settings** is the window's own tab, gear and "Kioku settings", beside the house in the window's own track and one at most, since it belongs to no workspace either. ⌘,, Kioku › Settings…, Home's Kioku settings row and ⌘K's settings open it, or bring it forward, at the section or setting asked. It is left as any tab: its ×, ⌘W or another tab, and the tab-switching keys, which walk it before the workspace's tabs; ⌘1 to ⌘9 count the workspace's tabs alone, as ⌘, is its own. The house switches to Home and leaves it open, as any tab does. Closing it shows what showed before it, the workspace's tab or Home. Escape doesn't close it, as no app closes a tab on Escape. While it shows, the sidebar holds its sections. It isn't saved with a workspace's tabs, nor kept across a restart.
- **One top bar.** The sidebar toggle, ← →, the house, the workspace's tabs and Kioku settings sit in the same places on Home, a page and Kioku settings, so nothing moves between screens; ← → are off where there is no page history.

The modes sit in the sidebar's bottom bar, as the desktop reference has them, beside the workspace's icon, named on hover, which leaves the bar room for the current mode's name: Pages, Versions and Settings, always all three, so the bar never shifts. The current one is filled and shows its name, as Notion's sidebar tabs do; the others are icons named on hover. The bar is the one place to click for Workspace settings, and the workspace menu doesn't list it; ⌘, and the app menu's Settings… open Kioku settings, the app's, as a Mac app's Settings… does. There is no back row as in the desktop reference's Settings, since macOS's traffic lights sit above the sidebar: Workspace settings is left like any mode. Its name follows the context, see [writing the UI](../writing-ui.md#settings): the segment shows "Settings" beside the workspace's avatar, which says whose, and fits the bar; its tooltip, its tab and everywhere it stands alone say "Workspace settings", since the strip holds the Kioku settings tab too.

The pages' mode is called Pages, after what it shows. Home is the place above workspaces, the house before the tabs, as Figma's file browser is; two things named Home would be two places for one word.

Workspace settings is a mode, not a dialog, and it is the workspace's: its sidebar lists the workspace's sections with no heading, as Kioku settings lists its own, since the workspace around them says whose they are: General, its name and folder, Connections, its agents and import, and Versions and backup. Kioku settings isn't a row of it: ⌘, and Home reach the app's settings, and a row for them here made a third way that read as part of the workspace's, see [personal state](personal-state-stays-on-the-device.md). Its tab shows the chosen section.

Search stays Notion's field at the top of the sidebar in every mode, and in Home's and Kioku settings', and opens ⌘K with the chip of the screen it shows, naming it: "Search", "Search versions", "Search settings". A search field of Settings' own beside it was the other choice, and was left out: it would be a second search with its own results, while ⌘K's Settings chip finds the same settings and widens to everything with ⌫. ⌘K is one palette; the screen changes what shows before typing and the chip it opens with, which keeps typed results to the screen's kind without reordering them, see [commands in search](commands-in-search.md). Every setting is an entry with its section and keywords (`shell/settings/settings-entries.ts`), so "dark" or "backup" lands on its row in the place of its scope and highlights it. The review views have no close button: the tab's own close, ⌘W and Pages are the ways out. A discarded, kept or saved change leaves the Versions tab on its empty state rather than closing it, so reviewing several changes stays in Versions.

## Consequences

- One rule explains the sidebar, and it is the tab strip's, Home's and Kioku settings' included.
- Kioku settings opened from Home with no workspace is the bar's only tab, right after the house, and closing it shows Home.
- The workspace's track holds only the workspace's tabs, which leaves it ready for groups of them.
- A version picked in a page's panel shows in place of the page, in its Pages tab, as Google Docs shows one, so the sidebar stays on Pages; a version opened from Versions shows in the Versions tab.
- ⌘-click on a change opens no second review tab.
- Leaving a mode through the bar closes its tab, which ⌘⇧T opens again; going back to a mode opens it on what it showed last.
- Reviewing a change hides the page it belongs to, since the review is a tab of its own; Pages or the page's tab brings the page back.
- A mode needs no restore format: `TabsCx` saves only Pages tabs, and a saved list from before keeps its pages.
- The places `review:…` and `kioku:…` never clash with a page's path, which is relative and never starts with either.
