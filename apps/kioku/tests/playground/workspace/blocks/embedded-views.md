---
title: Embedded views
icon: 🪟
---
A database in the page, with its own views:

```kioku.view@1
database: recipes
```

A linked view, with a filter, sort and columns of its own:

```kioku.view@1
views:
  - name: To order
    database: inventory
    filter:
      - property: Status
        in_group: todo
    sort:
      - property: Quantity
        direction: ascending
    columns: [Category, Quantity, Price]
    limit: 25
```

A board, keeping the column without a value:

```kioku.view@1
views:
  - name: By stage
    database: property-types
    type: board
    group_by:
      property: Stage
    columns: []
```

A table with columns dragged to a width:

```kioku.view@1
views:
  - name: Table
    database: ingredients
    widths:
      title: 220
      Kind: 120
```

Views of several databases:

```kioku.view@1
views:
  - name: Quick
    database: recipes
    filter:
      - property: Minutes
        at_most: 20
  - name: By cuisine
    database: recipes
    type: board
    group_by: Cuisine
  - name: Pantry
    database: ingredients
    filter:
      - property: In pantry
        is: true
  - name: Low stock
    database: inventory
    filter:
      - property: Quantity
        below: 10
```
