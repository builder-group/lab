# Views and the rows they show

Tests for a reader of the [workspace format](../SPEC.md)'s views. This folder is a small workspace: two databases, `books/` and `authors/`, and pages with view blocks. After each block is a list of the rows it must show, in order, as links. A grouped view has its groups as the list's items, each with its rows; `(none)` is the group of rows without a value.

- Today is Wednesday, December 9, 2026, for a filter that compares with it.
- A line "Says: …" after a block means the reader must say that too, in its own words.
- [levels](#levels) says which page a reader of views alone can leave out.

Kioku's own tests run every one of them.

## Levels

- [filters](filters.md), [sorts](sorts.md) and [blocks](blocks.md), the two kinds of block: **Views**. So is the view on [an author's page](authors/jules-verne.md), which shows the rows related to it.
- [groups](groups.md): **Views**, for a reader that groups.
- [computed](computed.md): **Computed**.
- [unknown](unknown.md): every reader.
