---
title: Life Hub
icon: 🧭
cover: life-hub/cover-gradients-8.png
order:
  - weekly-review
  - projects
  - archive
  - tasks
  - daily-tracking
  - journal
  - monthly-reviews
  - quarter-goals
  - weekly-reviews
created: 2026-01-01T10:00
---
# Dashboard {color=blue}

Plan with **focus** and [*care*]{color=red}, see [[life-hub/weekly-review]] on @2026-12-02 and @2026-12-02T09:30 over @2026-11-23/2026-11-29, [[life-hub/weekly-review|the review]], [Kioku](https://example.com), `x`, $E=mc^2$, [marked]{background=yellow} and [Untitled](https://www.notion.so/90000000000000000000000000000001).

> [!note] {background=green icon=🌱}
> Grow daily
>
> Small steps

> [!warning]
> Careful

> [!note] {background=default icon=none}
> Plain note

:::toggle More {color=purple}

- One
- Two {color=red}

:::

:::toggle Plans {heading=2}

- [x] Pack
- [ ] Book

:::

::::columns
:::column {ratio=0.5}

Left

:::

:::column {ratio=1.5}

```kioku.view@1
views:
  # From Notion: In progress is a status and a status group in Notion; the filter on Status reads it as the group
  # From Notion: grouped by status group, here by each status
  - name: High first
    database: life-hub/tasks
    type: table
    filter:
      - property: Priority
        is: High
      - any:
          - property: Status
            is: Not started
          - property: Status
            in_group: doing
    sort:
      - property: Due
        direction: descending
    group_by:
      property: Status
      hide_empty: false
  - name: Second tab
    database: life-hub/tasks
    type: table
```

:::
::::

> Be kind {color=gray}

```python
print(1)
print(2)
```

$$
\int x\,dx
$$

---

![Sunrise](life-hub/sunrise.png "Sunrise")

[Image not imported](https://www.notion.so/10000000000000000000000000000001#70000000000000000000000000000060) {color=gray}

[[life-hub/tasks/2026-11-30|Week plan]], [[life-hub/tasks|Tasks]], [[life-hub/archive|the archive]], [[life-hub/daily-tracking]] and [an old plan](https://www.notion.so/Old-plan-99999999999999999999999999999999)

[Plan.pdf](life-hub/plan.pdf)

https://example.com/article {show=card caption=Article}

https://www.youtube.com/watch?v=abc {show=embed}

![Itinerary.pdf](life-hub/itinerary.pdf "Day by day")

![Birdsong.m4a](life-hub/birdsong.m4a)

https://youtu.be/QEcGImetsBc?t=42 {show=embed caption="The talk"}

![surf.mp4](https://example.com/clips/surf.mp4)

https://github.com/example/repo/pull/1 {show=card}

[notes.zip](https://example.com/files/notes.zip "Notes: all of them")

:::synced ^synced-text

Synced text

:::

| Item | Qty |
| --- | --- |
| **Tent** | 1<br>spare |

[[life-hub/weekly-review]]

[[life-hub/projects]]

```kioku.view@1
database: life-hub/archive
```

```kioku.view@1
database: life-hub/tasks
```

[[life-hub/weekly-review]]

1. First
2. Second

```kioku.contents@1
```

#### Small print

:::toggle Overview

Tab one

:::

:::toggle Details

Tab two

:::

:::synced ^shared-commitment

Shared commitment

:::

:::synced ^inbox

```kioku.view@1
views:
  - name: Inbox
    database: life-hub/tasks
    type: list
```

Below the view

:::

:::::synced ^packing-list-for
::::columns
:::column

---

Packing list for the trip

:::

:::column

Second column

:::
::::
:::::
