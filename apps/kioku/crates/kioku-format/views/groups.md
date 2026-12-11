---
title: Groups
---

## By status

In the order of its options, and no status last.

```kioku.view@1
views:
  - name: Books
    database: books
    group_by:
      property: Status
      hide_empty: true
```

- Want to read
  - [[books/the-last-man]]
- Reading
  - [[books/moon]]
- Read
  - [[books/frankenstein]]
  - [[books/mysterious-island]]
  - [[books/the-castle]]
- (none)
  - [[books/essais]]

## By name, with the sort inside

```kioku.view@1
views:
  - name: Books
    database: books
    group_by:
      property: Status
      hide_empty: true
      sort: ascending
    sort:
      - property: Pages
        direction: ascending
```

- Read
  - [[books/frankenstein]]
  - [[books/the-castle]]
  - [[books/mysterious-island]]
- Reading
  - [[books/moon]]
- Want to read
  - [[books/the-last-man]]
- (none)
  - [[books/essais]]

## A list, in the group of each of its items

```kioku.view@1
views:
  - name: Books
    database: books
    group_by:
      property: Kind
      hide_empty: true
```

- Novel
  - [[books/frankenstein]]
  - [[books/the-last-man]]
  - [[books/mysterious-island]]
  - [[books/the-castle]]
- Fantasy
  - [[books/mysterious-island]]
  - [[books/moon]]
- Essays
  - [[books/essais]]

## Hidden groups

```kioku.view@1
views:
  - name: Books
    database: books
    group_by:
      property: Status
      hide_empty: true
      hide: [Read, null]
```

- Want to read
  - [[books/the-last-man]]
- Reading
  - [[books/moon]]
