---
title: What a reader doesn't know
---

## An operator

The view shows without the condition, the others still holding.

```kioku.view@1
database: books
filter:
  - property: Pages
    above: 250
  - property: Status
    sounds_like: Red
```

Says: a condition of the filter isn't read.

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/the-castle]]

## An operator in a group

The group is left out whole, since its other half alone would hide rows this one may ask for.

```kioku.view@1
database: books
filter:
  - any:
      - property: Pages
        above: 600
      - property: Status
        sounds_like: Red
```

Says: a condition of the filter isn't read.

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## An operator in a saved view

```kioku.view@1
database: books
view: From a newer app
```

Says: a condition of the filter isn't read.

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## A layout

The view shows as a table.

```kioku.view@1
database: books
type: acme.map
```

Says: it doesn't have the layout.

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## A key

Kept as written, and nothing else.

```kioku.view@1
database: books
zoom: 3
```

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]
