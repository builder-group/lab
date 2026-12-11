---
title: Filters
---

## No filter

Rows nothing else orders come in the order they were made.

```kioku.view@1
views:
  - name: Books
    database: books
```

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## Is

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Status
        is: Read
```

- [[books/frankenstein]]
- [[books/mysterious-island]]
- [[books/the-castle]]

## Is one of

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Status
        is: [Reading, Want to read]
```

- [[books/the-last-man]]
- [[books/moon]]

## Is not matches an empty value too

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Status
        is_not: Read
```

- [[books/the-last-man]]
- [[books/moon]]
- [[books/essais]]

## Every condition has to match

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Status
        is: Read
      - property: Rating
        at_least: 5
```

- [[books/frankenstein]]
- [[books/the-castle]]

## Any of them, and all of them inside

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - any:
          - property: Pages
            above: 600
          - all:
              - property: Kind
                contains: Novel
              - property: Status
                is_not: Read
```

- [[books/the-last-man]]
- [[books/mysterious-island]]

## Text, without case or accents

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: title
        contains: thé
```

- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]

## A list holds an item

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Kind
        contains: [Fantasy, Essays]
```

- [[books/mysterious-island]]
- [[books/moon]]
- [[books/essais]]

## A list holds none of them

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Kind
        does_not_contain: Novel
```

- [[books/moon]]
- [[books/essais]]

## A number

An empty number is below nothing.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Pages
        below: 300
```

- [[books/frankenstein]]
- [[books/moon]]

## Empty

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Started
        is_empty: true
```

- [[books/the-last-man]]
- [[books/essais]]

## An unchecked box is empty

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Owned
        is_empty: true
```

- [[books/the-last-man]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]

## A status group

No status counts as to do.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Status
        in_group: todo
```

- [[books/the-last-man]]
- [[books/essais]]

## This week

Monday to Sunday. A range that overlaps it counts.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Started
        within: this_week
```

- [[books/moon]]
- [[books/the-castle]]

## Since a month ago

From November 9. A range compares by its first day.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Started
        on_or_after: one_month_ago
```

- [[books/moon]]
- [[books/the-castle]]

## Between two days

Both days count.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Started
        between: { start: 2026-11-02, end: 2026-12-01 }
```

- [[books/frankenstein]]
- [[books/moon]]

## A related page

By its title, its file name or its path.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Author
        contains: Mary Shelley
```

- [[books/frankenstein]]
- [[books/the-last-man]]

## A condition without a value yet

It hides nothing.

```kioku.view@1
views:
  - name: Books
    database: books
    filter:
      - property: Status
        is: null
```

- [[books/frankenstein]]
- [[books/the-last-man]]
- [[books/mysterious-island]]
- [[books/moon]]
- [[books/the-castle]]
- [[books/essais]]
