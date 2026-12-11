---
title: New recipe
Servings: 2
---
## Ingredients

```kioku.view@1
views:
  - name: Ingredients
    database: ingredients
    filter:
      - property: Recipes
        contains: $this
    sort:
      - property: Kind
        direction: ascending
```

## Steps

1.
