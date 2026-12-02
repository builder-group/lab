---
title: Imported from Notion
---
Imported from Notion's API on DATE.

| | |
| --- | --- |
| Pages | 4 |
| Databases | 8 |
| Rows | 12 |
| Relation links | 3 resolved, 0 to pages not imported |
| Links to pages and databases | 10 resolved, 1 to what wasn't imported, kept as links to Notion |
| Embedded views | 4 |
| Files | 7 |
| Files that couldn't be downloaded | 0 |
| Pages and databases the integration couldn't read | 1 |

## Left out or changed

- Buttons, whose label and actions Notion's API doesn't give: 1
- Files that couldn't be downloaded: 1
- Links to pages the API doesn't name, which it calls alias blocks: 1
- Mentions of pages the integration can't read, kept as their text: 1
- Synced blocks whose original isn't shared with the integration: 1
- Synced blocks' copies, each written as its own text, so an edit changes only that copy: 1
- Tabs, imported as a toggle for each tab: 1
- Templates titled @Today that don't repeat, since their database has no date property or its name says no period: New names their pages by the day: 1
- Views Kioku has no layout for: form views: 1
- Views' filters, sorts and groupings Kioku can't say, each named in a comment above its view: 6

## Repeating templates

Notion's API doesn't say when templates repeat. These are templates titled @Today, the default or only one of a database with a date property, whose name says the period, so Kioku makes their page each day or period. A database a repeating one relates to whose name says a longer period, such as the weekly reviews a daily links to and the monthly reviews a week links to, repeats too, from its default or only template. Each page then links to the other's page of the same or the longer period, as an automation in Notion would, also where the template linked a fixed one, such as the month it was made in, and new pages are named like most of the database's latest rows where they share a shape, such as 23.11 - 29.11. Change or remove `repeat:` in the database's `database.yaml`, or use the template's ⋯ › Repeat next to New.

- `life-hub/daily-tracking`: @Today every day
- `life-hub/journal`: @Today every day
- `life-hub/weekly-reviews`: New week every week, for the pages of `life-hub/journal` to link to
- `life-hub/monthly-reviews`: New month every month, for the pages of `life-hub/weekly-reviews` to link to
- `life-hub/monthly-reviews`: new pages are named like its rows, `{{start:MMMM YYYY}}`
- `life-hub/weekly-reviews`: new pages are named like its rows, `{{start:DD.MM}} - {{end:DD.MM}}`
- `life-hub/journal`: @Today links each page to the day's page in `life-hub/daily-tracking` through Tracking
- `life-hub/journal`: @Today links each page to the week's page in `life-hub/weekly-reviews` through Week
- `life-hub/weekly-reviews`: New week links each page to the month's page in `life-hub/monthly-reviews` through Month
- `life-hub/weekly-reviews`: New week links each page to the quarter's page in `life-hub/quarter-goals` through Quarter

## Properties

- `life-hub/projects`: Median is kept as its values, since Kioku's rollups have no `median`
- `life-hub/tasks`: Click is left out, since buttons have no value
- `life-hub/tasks`: Created is kept as its values, since Kioku's created and edited times come from versions, so Notion's are kept as dates

## Not shared with the integration

Share these with the integration in Notion, then import again into a new folder.

### Page: 1

- [90000000000000000000000000000001](https://www.notion.so/90000000000000000000000000000001) in `life-hub/weekly-review`
