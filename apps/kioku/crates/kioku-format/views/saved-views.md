---
title: Saved views
---

## As it is saved

```kioku.view@1
database: books
view: Read
```

- [[books/mysterious-island]]
- [[books/the-castle]]
- [[books/frankenstein]]

## With a filter of the block

The block's filter is added to the view's.

```kioku.view@1
database: books
view: Read
filter:
  - property: Rating
    is: 5
```

- [[books/the-castle]]
- [[books/frankenstein]]

## With a sort of the block

The block's sort replaces the view's.

```kioku.view@1
database: books
view: Read
sort:
  - property: title
    direction: ascending
```

- [[books/frankenstein]]
- [[books/the-castle]]
- [[books/mysterious-island]]

## Without the view's grouping

```kioku.view@1
database: books
view: Shelf
group_by: none
```

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## Without a view

All rows.

```kioku.view@1
database: books
```

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]
