# Personal State Stays on the Device

Date: 2026-11-29
Last reviewed: 2026-12-09
Status: accepted

## Context

A workspace is a folder that is versioned and synced through git, possibly across devices and people. Much of what the app remembers is about one person on one device: the person's view, such as open tabs, which toggles are open, which view of a database was shown last and the sidebar's width, and the person's settings, such as the theme, wrapping code, the week's first day and how often versions are made.

Notion keeps much of this in the workspace itself. In Kioku every byte in the workspace is a change to version, review and sync.

The choice needs to:

- keep the workspace's files to content and settings that belong to the workspace
- never make a version, a change to review or a sync conflict out of looking at a page
- let each device keep its own view
- keep the person's settings when the window's storage is cleared, readable and editable by hand, and readable by Rust, the CLI or an agent
- keep the theme applied before the first paint, with no flash
- give each setting one place to find it, whether it is the app's or one workspace's, with or without a workspace open

## Options Considered

### In the workspace, such as `kioku.yaml` or a hidden folder

Travels with the workspace to every device. Not chosen because every click would change a file, versions would fill with view changes, two devices would conflict over them, and one person's view would become everyone's.

### In Kioku's local records in the git folder

Per checkout and never committed. Kept for what Kioku knows about the files, such as which pages a device made from repeating templates, not for the person's view of the app.

### Everything in the window's storage

One record per value, read synchronously, the same in the app, the browser build and the tests, and keyed by workspace and path where it belongs to one. Kioku started so. Clearing the window's storage resets the settings with the view, a person can't read or edit them, and nothing outside the window can read them. Kept for the view, whose values change at every click and are cheap to lose.

### The app's data folder, through Tauri's store

Kept outside the window's storage. Not chosen because it is a file without being one a person reads, and it gives no owner of its rules beyond a key-value API.

### A settings file in the app's folder, owned by Rust

`settings.json` in Application Support beside the app's other records, readable, editable by hand and kept when the window's storage is cleared. Rust owns another file, the window needs its settings before it paints, and the browser build and the tests need their own copy. Abstand, the owner's earlier app, keeps its settings so.

This is the current fit for settings.

### A file in the home folder, `~/.config/kioku/settings.yaml`

Easy to keep in a dotfiles repository, so a new Mac starts with the same settings. Not chosen now: Application Support is where a Mac app keeps its records, and the file moves there as easily once settings should follow a person.

### Settings' places: one mode for both, a Settings window, or two scopes

Settings showed as one mode of the workspace, its sections grouped "On this Mac", "This workspace" and "Kioku". The app's own settings then showed as a part of a workspace, didn't exist without one, so Home's gear stayed disabled, and Kioku › Settings… opened a workspace's tab. A separate macOS Settings window is native, but it is a second window for a handful of sections with a search of its own beside ⌘K. Two scopes, each one place, is the current fit: Kioku settings the window's own tab, open with a workspace or without, and a workspace's settings its sidebar's Workspace settings mode, where most people in a workspace come to change it.

## Decision

- Personal state never goes into the workspace. The person's view and settings are kept on this device, per workspace where they belong to one.
- **Settings come in two scopes, each one place.** Kioku settings are the app's, the same in every workspace on this Mac: General, Appearance, Shortcuts and About, and later the account, license key and updates. They are the window's own tab, `WindowCx`'s, beside the house in the window's own track, opened by ⌘,, Kioku › Settings…, Home's Kioku settings row and ⌘K, and left as any tab, see [every tab has a mode](tabs-and-modes.md). Workspace settings belong to one workspace: General, its name and folder, Connections, its agents and import, and Versions and backup, the sidebar's Workspace settings mode inside it. Every setting goes in exactly one scope, by its section (`shell/settings/settings-sections.ts`). The scope says where a setting shows, not where it is kept: the workspace's name travels in `kioku.yaml`, and how its versions are made is this device's, in `settings.json` under the workspace's path. There is no separate Settings window and no link between the two beyond Kioku settings' Workspaces, which open a workspace at its settings: a row for the app's settings inside the workspace's read as a third place. See [extending](../extending.md#a-setting) for choosing a new setting's scope.
- **A setting** is what a person sets on purpose and expects to keep: a choice of how something works or looks everywhere, such as Kioku settings › General and Appearance, how versions are made and backed up, how reviews show a change and the emoji's skin tone. Settings live in `settings.json` in the app's folder in Application Support, `com.buildergroup.kioku`, the folder Tauri's `app_data_dir` names, or `KIOKU_STATE_DIR`.
- **View state** is where the person is and what they had open or picked lately: tabs, open toggles and rows, which view or tab shows, panel widths and heights, recent workspaces, pages, emoji, blocks and colors, and the setup card's progress. It stays in the window's storage as device records.
- Rust owns `settings.json`: `modules::device_settings` reads it, checks its shape and writes it, and the window asks it through two commands and never writes the file. The file is a JSON object with its `version` and one key per setting, a setting of one workspace an object under its key by the workspace's path. A write changes one key of the file as it is on disk, written to a new file and renamed over the old one, so keys Kioku doesn't know and edits by hand are kept. Each write goes out at once, so a reload or quit right after it keeps it, with no debounce, since settings change at a person's pace; Rust drops a write that arrives after a later one of the same setting from the same window.
- Each setting is defined once by the code that owns it in the window with `deviceSetting`: its key, a validator and a fallback, read and written only through that owner. A value that doesn't validate reads as its fallback. Rust checks the file, not each value, so adding a setting is one step in the window, and Rust reads a key only where it needs one, such as the theme for the window's background.
- The file's `version` goes up only when the file's shape changes. A file that doesn't read or has no version Kioku knows reads as the defaults and is set aside as `settings-unreadable-<unix seconds>.json`, said in the log. A file of a newer version reads as far as its keys go and is never written, so a newer Kioku's settings survive an older one; a change then lasts until the app quits. A file of an older version is moved up by the chain of steps in `modules::device_settings`, one step per version, the same shape as the workspace format's chain in `kioku-format`, and written at the current version with the old file kept as `settings-v<version>.json`; a step that fails reads as an unreadable file. The version is the chain's length, so it can't go up without a step. Kioku hasn't shipped, so the chain is empty, and the window's settings from before the file reset once.
- A new window has the settings before its first paint: Rust reads the file as it makes the window, gives them to the page as `window.__KIOKU_SETTINGS__` and sets the window's theme and background by the chosen theme. After a reload, which keeps a window's first ones, and in the browser build, the window asks Rust before the app's modules load. A change in one window reaches the others through `DeviceSettingChanged`.
- Every value the window keeps in its storage is a device record, defined once by its owner with a name, a version and a validator. A record is stored as `{"$schema": "<name>@<version>", "value": …}`, the tag of the `versjon` library without depending on it. Reading validates a value of the current version; anything else reads as the record's default, never a crash. A change of a value's shape raises its version, and records keep no migrations. Lint allows the browser's storage only in the module that defines records.
- The browser build's settings are the browser profile's own: `kioku serve` keeps a file per profile in a folder of its run, under `KIOKU_STATE_DIR` or a temporary one, never the app's. So each e2e test, a browser context of its own, starts from the defaults.
- Start week on Monday changes only what the person sees and picks: the calendar's first column and a new weekly repeat's day. What the workspace stores stays the same on every device: a weekly repeat's dates and the "this week" filter are ISO weeks from Monday, since two devices with different settings must mean the same week.
- The name versions are saved under is git's own `user.name` in the repository's settings, which git keeps on this device and uses itself.
- What a device knows about the files, such as the repeats it made and what Delete forever took off Trash, lives in Kioku's local records, see [versions are git commits](versions-are-git-commits.md) and [Trash is read from history](trash-from-history.md).
- Files in the workspace hold content and the workspace's own settings: pages, `database.yaml` with its saved views and templates, and `kioku.yaml`, whose keys, such as `name:`, are written through `pages::apply`.
- The workspaces opened lately and the pages visited across them, which Home lists, are device records of the window, not of any one workspace: a page visited is kept with its workspace's folder and the time, see [Home is above workspaces](home.md).
- The last workspace opened is remembered twice, for two readers. The window's record, beside the recent workspaces, decides what opens when the app starts. Rust also writes its path to a `last-workspace` file in the app's folder, since `kioku mcp` runs without a window and can't read the window's storage: it is the workspace an agent works in unless `KIOKU_WORKSPACE` names another.

## Consequences

- Opening, scrolling, folding or switching a view never changes a file.
- Clearing the window's storage resets the view and keeps the settings. A second device starts with its own tabs, toggles and settings. Nothing of the workspace depends on them.
- The theme applies before the first paint: `index.html` reads it from what Rust gave the window, and the window's background matches it from the start. The browser build has no such early copy and may paint once in the system's theme.
- Settings can be read without a window, such as by `kioku mcp` or a script, and a person can copy the file to another Mac.
- Favorites are the exception: they live in `kioku.yaml`, so they follow the workspace to every device and are shared with anyone who has it. Revisit this when a workspace is shared between people.
- Revisit the file's place when settings should follow a person across devices, such as through a dotfiles repository.
