# Personal State Stays on the Device

Date: 2026-11-29
Last reviewed: 2026-12-05
Status: accepted

## Context

A workspace is a folder that is versioned and synced through git, possibly across devices and people. Much of what the app remembers is about one person on one device: the person's view, such as open tabs, which toggles are open, which view of a database was shown last and the sidebar's width, and the person's settings, such as the theme, wrapping code, the week's first day and how often versions are made.

Notion keeps much of this in the workspace itself. In Kioku every byte in the workspace is a change to version, review and sync.

The choice needs to:

- keep the workspace's files to content and settings that belong to the workspace
- never make a version, a change to review or a sync conflict out of looking at a page
- let each device keep its own view
- keep the theme applied before the first paint, with no flash
- be simple to move later, such as to a settings file that follows a person, without migrating people's files in a hurry

## Options Considered

### In the workspace, such as `kioku.yaml` or a hidden folder

Travels with the workspace to every device. Not chosen because every click would change a file, versions would fill with view changes, two devices would conflict over them, and one person's view would become everyone's.

### In Kioku's local records in the git folder

Per checkout and never committed. Kept for what Kioku knows about the files, such as which pages a device made from repeating templates, not for the person's view of the app.

### A file in the home folder, `~/.config/kioku/settings.yaml`

Readable, editable by hand and easy to keep in a dotfiles repository, so a new Mac starts with the same settings. Not chosen now because Rust would own another file with its own reader, writer and watcher, the window would read it through a command before the first paint, and the browser build and the e2e tests would need their own copy. Worth it once settings should follow a person across devices.

### The app's data folder, through Tauri's store

Kept by the app outside the window's storage, so clearing web data doesn't lose it. Not chosen because it has the same costs as a file without being one a person can read or sync, so it is the weaker version of the option above.

### The window's storage on the device

One record per value, read synchronously, the same in the app, the browser build and the tests, and keyed by workspace and path where it belongs to one. Clearing the window's storage resets them, and nothing follows a person to another device.

This is the current fit.

## Decision

- Personal state never goes into the workspace. The person's view and settings are kept by the window on this device, per workspace where they belong to one.
- Every value the window keeps is a device record, defined once by the code that owns it with a name, a version and a validator, and read and written only through that owner. Settings shows and changes the person's settings through their owners, never by key. A record is stored as `{"$schema": "<name>@<version>", "value": …}`, the tag of the `versjon` library without depending on it. Reading validates a value of the current version; a value of another version, one that doesn't validate or storage that is blocked reads as the record's default, never a crash. A change of a value's shape raises its version, and the old value reads as the default: a device's view and settings are cheap to set again, so records keep no migrations. Lint allows the browser's storage only in the module that defines records.
- Start week on Monday changes only what the person sees and picks: the calendar's first column and a new weekly repeat's day. What the workspace stores stays the same on every device: `2026-W49` pages and the "this week" filter are ISO weeks from Monday, since two devices with different settings must name a week alike.
- The name versions are saved under is git's own `user.name` in the repository's settings, which git keeps on this device and uses itself.
- What a device knows about the files, such as the repeats it made and what Delete forever took off Trash, lives in Kioku's local records, see [versions are git commits](versions-are-git-commits.md) and [Trash is read from history](trash-from-history.md).
- Files in the workspace hold content and the workspace's own settings: pages, `database.yaml` with its saved views and templates, and `kioku.yaml`, whose keys, such as `name:`, are written through `pages::apply`.
- The workspaces opened lately and the pages visited across them, which Home lists, are device records of the window, not of any one workspace: a page visited is kept with its workspace's folder and the time, see [Home is above workspaces](home.md).
- The last workspace opened is remembered twice, for two readers. The window's record, beside the recent workspaces, decides what opens when the app starts. Rust also writes its path to a `last-workspace` file in the app's support folder, since `kioku mcp` runs without a window and can't read the window's storage: it is the workspace an agent works in unless `KIOKU_WORKSPACE` names another.

## Consequences

- Opening, scrolling, folding or switching a view never changes a file.
- A second device, or a cleared window storage, starts with its own tabs and toggles and the default settings. Nothing of the workspace depends on them.
- The theme still applies before the first paint: `index.html` reads the theme's record and its tag itself, since it runs before any module.
- Favorites are the exception: they live in `kioku.yaml`, so they follow the workspace to every device and are shared with anyone who has it. Revisit this when a workspace is shared between people.
- Moving the settings to a file later means one reader and writer behind their owners, and reading the old records once on the first start. The keys stay named `kioku:<setting>`, so that reader can find them. Revisit this when settings should follow a person across devices, or when a setting must be read without a window, such as by `kioku mcp`.
