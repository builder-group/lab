# A Linked View's Tabs Live in Its Block

Date: 2026-11-29
Last reviewed: 2026-11-29
Status: accepted

## Context

A Notion linked view has tabs: each tab is a view with its own layout, filter, sort and grouping, and each can show another database. Notion dashboards lean on them, and a real import held thousands of tabs beyond the first. Kioku's ` ```kioku-view ` block showed one view, with the database's saved views as its tabs.

The form needs to:

- keep every block of one view valid and unchanged
- read well as YAML and diff by tab
- let each tab name another database
- keep which tab is shown off the file, as [personal state](personal-state-stays-on-the-device.md)

## Options Considered

### One block per tab

The importer writes a block for each tab, one under the other. Needs no new form, but a dashboard of three linked views becomes a page of twenty views, and switching between them is scrolling.

### Saved views in the database, named by the block

Each tab becomes a saved view in `database.yaml` and the block lists their names. Keeps blocks short, but fills databases with views that belong to one page, and a tab of another database needs a view there too.

### A list of views in the block

`tabs:` holds a list, each item the keys a block of one view takes and a `name:`. The block's `database:` is the default for tabs that don't name one.

This is the current fit.

## Decision

A ` ```kioku-view ` block with tabs has `tabs:`, a list of views written with a one-view block's keys and `name:`, its label, see [embedded views](../../crates/kioku-markdown/SPEC.md#104-view). A tab without `database:` shows the block's. A block without `tabs:` is a block of one view as before. The app shows the block's tabs where a one-view block shows the database's saved views, and remembers the shown tab on the device. The Notion importer writes every tab of a linked view, and `kioku mcp` checks each tab as it checks a block.

## Consequences

- Blocks of one view need nothing; no file changes form.
- A block with tabs is longer, and its YAML nests a level deeper; each tab still reads like a block.
- Other keys at the top of a block with tabs apply to no tab, so a filter for every tab is written in each.
- A rename of a database follows `database:` at the top and in each tab, not in filters.
- Tabs are added, renamed and removed in the block's YAML; the app switches them and edits the shown one.
