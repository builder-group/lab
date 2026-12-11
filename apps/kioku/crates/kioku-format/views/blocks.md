---
title: The two kinds of block
---

## An inline database

Its own views, the first one before anyone picks another.

```kioku.view@1
database: books
```

- [[books/mysterious-island]]
- [[books/the-castle]]
- [[books/frankenstein]]

## A linked view

The database's own views stay out of it.

```kioku.view@1
views:
  - name: Every book
    database: books
```

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## Both

The views count.

```kioku.view@1
database: authors
views:
  - name: Best
    database: books
    filter:
      - property: Rating
        is: 5
```

Says: the block's own `database` isn't used.

- [[books/frankenstein]]
- [[books/the-castle]]
