---
title: Computed
---

## Sorted by a formula

`Evenings` is the pages by 50, rounded up. Without pages it is 0.

```kioku.view@1
views:
  - name: Books
    database: books
    sort:
      - property: Evenings
        direction: descending
```

- [[books/mysterious-island]]
- [[books/the-last-man]]
- [[books/the-castle]]
- [[books/frankenstein]]
- [[books/moon]]
- [[books/essais]]

## Filtered by a formula

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Evenings
        at_most: 6
```

- [[books/frankenstein]]
- [[books/moon]]
- [[books/essais]]

## Filtered by a rollup

`Country` is the author's.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Country
        contains: France
```

- [[books/mysterious-island]]
- [[books/moon]]

## Filtered by a count

`Books read` counts the checked books of an author, from the other side of the relation.

```kioku.view@1
views:
  - name: Authors
    database: authors
    filter:
      - property: Books read
        at_least: 1
```

- [[authors/mary-shelley]]
- [[authors/jules-verne]]
