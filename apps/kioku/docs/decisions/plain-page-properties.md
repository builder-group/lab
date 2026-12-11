# Pages Outside a Database Have Properties, Typed by Name

Date: 2026-11-30
Last reviewed: 2026-11-30
Status: accepted

## Context

In Notion only a database's rows have properties. A Kioku page is a Markdown file, and its frontmatter can hold any keys: people write `Due:` or `tags:` by hand, Obsidian and other tools write them, and agents do. Kioku showed them in the page panel, typed by each value's YAML form, and added one by typing a name and then a value, which people found confusing.

Three questions follow:

- whether a page outside a database should have properties at all
- where a property's type lives, since such a page has no `database.yaml` to name it
- where its properties show, and whether a row's file may hold properties its database doesn't name

The answer needs to keep the file the truth and readable by other tools, give a property the same editors as a database's, and stay simple enough that nothing needs configuring.

## Options Considered

### No properties outside a database, as in Notion

Simplest, and Notion's model. Not chosen because the frontmatter is there anyway: hiding it loses what other tools and agents write, and a property on a plain page costs one line of YAML. It is a real plus over Notion for people coming from Markdown tools.

### Types inferred from the value only

What Kioku did. Not chosen alone: an empty property has no type, so a new Date property would be text until it has a value, and a select can't be told from text.

### A type map in each page's frontmatter

Such as `types: { Due: date }` next to the values. Self-contained, but every page repeats it, it clutters files other tools read, and two pages' `Due` can disagree, so pickers and options differ from page to page.

### One type per name for the workspace, in `kioku.yaml`

Obsidian's model, which keeps one type per property name for a vault. Every page's `Due` is a date, a select's options are the same on every page, and the pages hold only their values. A page copied elsewhere loses nothing but its types, which then come from its values.

This is the current fit.

### Where properties show: a choice per database or page

Notion lets a database's layout put properties in a side panel. A control to move them between the title and the panel, remembered per database, was considered. Not chosen: one place per kind, with nothing to configure, is easier to learn and to reason about.

## Decision

- A page outside a database has properties: its frontmatter keys, values in the page. A property with no value is written `Name:`, as Obsidian writes one.
- Their types are the workspace's, one per name in `properties:` of `kioku.yaml`, a list as a database's, so a property is written and read one way everywhere. A name without an entry is typed by its value. Kioku writes an entry when a type is picked in Add a property or in the property's menu, and an option when one is made in a select's picker. These aren't global properties: each page adds its own, and typing a name another page uses suggests it with its type.
- Such a page can have the types that need no database: text, number, select, multi-select, date, checkbox, url, email and phone. Relations, rollups, formulas and status stay with databases.
- A database row's properties show under its title, as in Notion. A page outside a database shows its properties in its page panel's Properties section and none under its title. Neither moves.
- A row has only its database's properties. Keys in its file that `database.yaml` doesn't name are kept as written but don't show, so a view, a filter and a row page always agree.
- Add a property is the same popover for both: a type, then a name, as in Notion.

How the types are read and written is in the spec's [frontmatter](../../crates/kioku-format/SPEC.md#5-frontmatter) and [settings](../../crates/kioku-format/SPEC.md#11-settings).

## Consequences

- Changing a property's type in one page changes it for every page outside a database with that name, as in Obsidian; the menu says so.
- Adding a property of a new name writes two files, the page and `kioku.yaml`, so it can make two changes in a version.
- `kioku.yaml` grows by an entry per property name. Sync merges it by entries, like the favorites.
- A page moved into a database keeps its other keys in its file, hidden while it is a row, and shows them again in its panel when it moves out.
- Revisit this when people want plain pages' properties under the title, or a per-database layout like Notion's.
