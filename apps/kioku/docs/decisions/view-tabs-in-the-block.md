# A View Block's Tabs Live in Its Block

Date: 2026-11-29
Last reviewed: 2026-12-11
Status: accepted

## Context

Notion shows a database in a page in two ways. An inline database is the database itself: its tabs are the database's views, and a view added, renamed or deleted there is the database's. A linked view is a window of the page's own on a database: its tabs are its own, each a view with its own layout, filter, sort and grouping, and each can show another database. Its title's icon carries a ↗, which tells the two apart. Notion dashboards lean on linked views, and a real import held thousands of tabs beyond the first.

The form needs to:

- tell the two kinds apart at a glance, for a person, an agent and the app
- keep a block that only names its database as short as it can be
- read well as YAML and diff by tab
- let each tab of a linked view name another database
- keep which tab of a linked view is shown off the file, as [personal state](personal-state-stays-on-the-device.md)

## Options Considered

### One block per tab

The importer writes a block for each tab, one under the other. Needs no new form, but a dashboard of three linked views becomes a page of twenty views, and switching between them is scrolling.

### Saved views in the database, named by the block

Each tab becomes a saved view in `database.yaml` and the block lists their names. Keeps blocks short, but fills databases with views that belong to one page, and a tab of another database needs a view there too.

### A key that says the kind

`kind: linked` beside the settings. Says what a list of views already says, and the two could disagree.

### A list of views in the block

`tabs:` holds a list, each item the keys of a view and a `name:`. The block's `database:` is the default for tabs that don't name one. A block with the list is a linked view; one without it is the database.

This is the current fit.

## Decision

A ` ```kioku.view ` block is one of two kinds, never a mix:

- **An inline database** has no `tabs:`. It names its database, and by `view:` the saved view it shows. Its tabs are the database's saved views, and adding, renaming, duplicating or deleting one changes `database.yaml`.
- **A linked view** has `tabs:`, a list of its own views, see [view blocks](../../crates/kioku-markdown/SPEC.md#104-view). Adding, renaming, duplicating or deleting one changes the block alone, and its title carries the ↗.

Either shows no tab row while it has one view. `/` makes an inline database with a new database, and a linked view with one there is: a plain table, or a copy of one of its saved views. A copy isn't connected to the view it came from, since a linked view is the page's own. The Notion importer writes every tab of a linked view, also a single one, and `kioku mcp` checks each as it checks a block.

## Consequences

- A page's own views never show in its database, and a database's never change from a linked view.
- A linked view is longer than an inline database, and its YAML nests a level deeper; each tab still reads like a block.
- A saved view changed later leaves the copies of it in linked views as they are.
- Other keys at the top of a linked view apply to no tab, so a filter for every tab is written in each.
- A rename of a database follows `database:` at the top and in each tab, not in filters.
