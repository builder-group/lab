# A View Block Is the Database or Its Own Views

Date: 2026-11-29
Last reviewed: 2026-12-11
Status: accepted

## Context

Notion shows a database in a page in two ways. An inline database is the database itself: its tabs are the database's views, and a view added, renamed or deleted there is the database's, as is a filter set there. A linked view is the page's own window on databases: its tabs are its own views, each with its own layout, filter, sort and grouping, and each can show another database. Its title's icon carries a ↗, which tells the two apart. Notion dashboards lean on linked views, and a real import held thousands of their tabs.

The form needs to:

- tell the two kinds apart at a glance, for a person, an agent and the app
- leave no doubt which file a change made in the block goes to
- write a view one way, wherever it is
- read well as YAML and diff by view

## Options Considered

### A database, a saved view's name and settings over it

The block names a database and one of its views, and what it sets replaces or adds to the view's. One form does everything, but it mixes the two kinds: the same key means something else under a saved view, turning a saved setting off needs words of its own, and whether a filter hides rows is read in two files.

### Saved views in the database, named by the block

Each view becomes one in `database.yaml` and the block lists their names. Keeps blocks short, but fills databases with views that belong to one page, and a view of another database needs an entry there too.

### A key that says the kind

`kind: linked` beside the settings. Says what a list of views already says, and the two could disagree.

### One of two keys

`database:` makes the block that database, and `views:` makes it a linked view, whose views are written as a database's are, each with the `database:` it shows.

This is the current fit.

## Decision

A ` ```kioku.view ` block is one of two things, see [its spec](../../crates/kioku-markdown/SPEC.md#104-view):

- **An inline database**, `database:`, is the database in the page. It shows the database's views, live, and everything changed in it changes the database: the filter, sort and columns of a view, and a view added, renamed, reordered, duplicated or deleted. Which view it shows is the person's own, as on the database's page, see [personal state](personal-state-stays-on-the-device.md).
- **A linked view**, `views:`, holds views of the page's own. Everything changed in it changes the block alone, and its title carries the ↗.

Rust reads a block as one or the other, and a view of either through the code that reads `database.yaml`, which also writes it and checks it. `/` makes an inline database of a new database and a linked view of one there is. A view copied from a database into a linked view isn't connected to it.

## Consequences

- A page's own views never show in its database, and a linked view never changes one.
- Changing a saved view in an inline database changes it on every page that shows it, as in Notion. A page that needs its own filter needs a linked view.
- A saved view changed later leaves the copies of it in linked views as they are.
- Neither key leaves a choice open: a block with both shows its views and says so, and one with neither, or a view without its database, says what is missing.
