# Personal State Stays on the Device

Date: 2026-11-29
Last reviewed: 2026-11-30
Status: accepted

## Context

A workspace is a folder that is versioned and synced through git, possibly across devices and people. Much of what the app remembers is about one person on one device: open tabs, which toggles are open, which view of a database was shown last, the sidebar's width, the theme, and how often versions are made.

Notion keeps much of this in the workspace itself. In Kioku every byte in the workspace is a change to version, review and sync.

The rule needs to:

- keep the workspace's files to content and settings that belong to the workspace
- never make a version, a change to review or a sync conflict out of looking at a page
- let each device keep its own view

## Options Considered

### In the workspace, such as `kioku.yaml` or a hidden folder

Travels with the workspace to every device. Not chosen because every click would change a file, versions would fill with view changes, two devices would conflict over them, and one person's view would become everyone's.

### In Kioku's local records in the git folder

Per checkout and never committed. Kept for what Kioku knows about the files, such as which pages a device made from repeating templates, not for the person's view of the app.

### In the app's storage on the device

The window's own storage, keyed by workspace and path where it belongs to one.

This is the current fit for the person's view.

## Decision

- Personal UI state never goes into the workspace. Open tabs, open toggles, the sidebar's expanded pages, a database's shown view, the sidebar and peek sizes, the theme, a code block's wrap, the review's layout, whether the "Finish setting up" card was put away and the version settings (automatic versions, the length of a break, backing up after each version) are kept by the window on this device, per workspace where they belong to one.
- What a device knows about the files, such as `repeats.json`, lives in Kioku's local records, see [versions are git commits](versions-are-git-commits.md).
- Files in the workspace hold content and the workspace's own settings: pages, `database.yaml` with its saved views and templates, and `kioku.yaml`.

## Consequences

- Opening, scrolling, folding or switching a view never changes a file.
- A second device starts with its own tabs, toggles and settings.
- Favourites are the exception: they live in `kioku.yaml`, so they follow the workspace to every device and are shared with anyone who has it. Revisit this when a workspace is shared between people.
- Settings that should follow a person across devices, rather than a workspace, belong in a personal settings file outside every workspace, such as one a dotfiles repository can hold, not in `kioku.yaml`. Where Settings keeps them now is [personal settings stay in the window's storage](personal-settings-on-the-device.md).
- What Delete forever took off Trash is per device too, in Kioku's local records, see [Trash is read from history](trash-from-history.md).
- View state in the window's storage can be lost when the storage is cleared. Nothing of the workspace's content depends on it.
