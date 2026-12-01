# Personal Settings Stay in the Window's Storage

Date: 2026-11-30
Last reviewed: 2026-12-01
Status: provisional

## Context

Settings has two kinds of setting. The workspace's own, such as its name and favorites, belong in `kioku.yaml` and travel with the workspace. The person's, such as the theme, wrapping code and how often versions are made, belong to one person on one device and never go into the workspace, see [personal state stays on the device](personal-state-stays-on-the-device.md).

The question is where the person's live. Today each is a key in the window's `localStorage`, such as `kioku:theme`, which `index.html` reads before the first paint. A later wish is a settings file a dotfiles repository can hold, such as `~/.config/kioku/settings.yaml`, so a new Mac starts with the same settings.

The choice needs to:

- keep the theme applied before the first paint, with no flash
- stay out of the workspace, its versions and sync
- be simple to move later, without migrating people's files in a hurry

## Options Considered

### A file in the home folder, `~/.config/kioku/settings.yaml`

Readable, editable by hand and easy to keep in a dotfiles repository. Not chosen now because Rust would own another file with its own reader, writer and watcher, the window would read it through a command before the first paint, and the browser build and the e2e tests would need their own copy. Worth it once settings should follow a person across devices.

### The app's data folder, through Tauri's store

Kept by the app outside the window's storage, so clearing web data doesn't lose it. Not chosen because it has the same costs as a file without being one a person can read or sync, so it is the weaker version of the option above.

### The window's `localStorage`

What Kioku does today: one key per setting, read synchronously, the same in the app, the browser build and the tests. Clearing the window's storage resets them, and nothing follows a person to another device.

This is the current fit.

## Decision

- The person's settings stay keys in the window's storage, each read and written by the code that owns it: the theme by `ThemeProvider`, code wrapping by `editor/state/code-wrap.ts`, version settings by `VersionsCx`, the week's first day by `date-picker/week-start.ts`, and Open on start with the remembered workspaces by `shell/start/start-folders.ts`. Settings shows them and changes them through those owners, never by key.
- Every value the window keeps in its storage, settings and view state alike, is a record of `src/environment/device-storage.ts`, defined once next to its owner with a name, a version and a validator. It is stored as `{"$schema": "<name>@<version>", "value": …}`, the tag of the owner's `versjon` library without depending on it. Reading runs the migrations of an older version and validates; a value from a newer build, one that doesn't validate or storage that is blocked reads as the record's default, never a crash. A change of a value's shape raises its version, with a migration when the old value is worth keeping. Lint allows `localStorage` and `sessionStorage` only in that module.
- Start week on Monday changes only what the person sees and picks: the calendar's first column and a new weekly repeat's day. What the workspace stores stays the same on every device: `2026-W49` pages and the "this week" filter are ISO weeks from Monday, since two devices with different settings must name a week alike.
- The name versions are saved under is git's own `user.name` in the repository's settings, which git keeps on this device and uses itself.
- The workspace's settings are keys of `kioku.yaml`, written through `pages::apply`, such as `name:` by `Op::SetSettings`.

## Consequences

- Settings needs no new storage, and the theme still applies before the first paint: `index.html` reads the theme's record and its tag itself, since it runs before any module.
- The values kept before records had versions read as their defaults once, as Kioku has no release to migrate from.
- A second Mac, or a cleared window storage, starts with the default theme and settings. Nothing of the workspace depends on them.
- Moving to a settings file later means one reader and writer behind the owners above, and reading the old keys once on the first start. The keys stay named `kioku:<setting>`, so that reader can find them.
- Revisit this when settings should follow a person across devices, or when a setting must be read without a window, such as by `kioku mcp`.
