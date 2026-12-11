---
title: Embedded views
icon: 🪟
---
A saved view of one database:

```kioku.view@1
database: Recipes
view: Gallery
```

A view with its own filter, sort and columns:

```kioku.view@1
database: inventory
view: All items
filter:
  - property: Status
    in_group: todo
sort:
  - property: Quantity
    direction: ascending
columns: [Category, Quantity, Price]
limit: 25
```

A board laid out here, keeping the column without a value:

```kioku.view@1
database: property-types
type: board
group_by:
  property: Stage
columns: []
```

A table with columns dragged to a width in this block only:

```kioku.view@1
database: Ingredients
widths:
  title: 220
  Kind: 120
```

Tabs over several databases:

```kioku.view@1
database: Recipes
tabs:
  - name: Quick
    filter:
      - property: Minutes
        at_most: 20
  - name: By cuisine
    type: board
    group_by: Cuisine
  - name: Pantry
    database: Ingredients
    filter:
      - property: In pantry
        is: true
  - name: Low stock
    database: inventory
    view: Low stock
```

A view without grouping:

```kioku.view@1
database: inventory
view: By category
group_by: none
limit: 10
```
