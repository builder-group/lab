---
title: Sorts
---

## Numbers

Empty values come last.

```kioku.view
database: books
sort:
  - property: Pages
    order: ascending
```

- [[books/moon]]
- [[books/frankenstein]]
- [[books/the-castle]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/essais]]

## The other way

Empty values come last here too.

```kioku.view
database: books
sort:
  - property: Pages
    order: descending
```

- [[books/mysterious-island]]
- [[books/the-last-man]]
- [[books/the-castle]]
- [[books/frankenstein]]
- [[books/moon]]
- [[books/essais]]

## A status, by its options

Rows the sort ties come in the order they were made.

```kioku.view
database: books
sort:
  - property: Status
    order: ascending
```

- [[books/the-last-man]]
- [[books/moon]]
- [[books/frankenstein]]
- [[books/mysterious-island]]
- [[books/the-castle]]
- [[books/essais]]

## One after the other

```kioku.view
database: books
sort:
  - property: Rating
    order: descending
  - property: title
    order: descending
```

- [[books/the-castle]]
- [[books/frankenstein]]
- [[books/mysterious-island]]
- [[books/the-last-man]]
- [[books/moon]]
- [[books/essais]]

## Placed by hand

The rows `order` names come first.

```kioku.view
database: books
order: [the-castle, essais]
```

- [[books/the-castle]]
- [[books/essais]]
- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]

## Placed by hand where the sort ties

```kioku.view
database: books
sort:
  - property: Rating
    order: descending
order: [essais, the-castle]
```

- [[books/the-castle]]
- [[books/frankenstein]]
- [[books/mysterious-island]]
- [[books/essais]]
- [[books/the-last-man]]
- [[books/moon]]
