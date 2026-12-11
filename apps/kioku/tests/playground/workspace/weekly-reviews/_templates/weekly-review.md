---
title: Weekly review
Month: "[[monthly-reviews/2026-11]]"
Quarter: "[[quarter-reviews/2026-q4]]"
Year: "[[annual-reviews/2026]]"
---
## Wins

## Lessons

```kioku.view@1
views:
  - name: Days
    database: daily-tracking
    filter:
      - property: Week
        contains: $this
```

```kioku.view@1
views:
  - name: Open
    database: actions
    filter:
      - property: Week
        contains: $this
      - any:
          - property: Status
            in_group: todo
          - property: Status
            in_group: doing
    sort:
      - property: Due
        direction: ascending
```
