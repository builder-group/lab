---
title: Imported from Notion
---
Imported from Notion's API on DATE.

| | |
| --- | --- |
| Pages | 4 |
| Databases | 8 |
| Rows | 12 |
| Relation links | 5 resolved, 0 to pages not imported |
| Links to pages and databases | 10 resolved, 3 to what wasn't imported, kept as links to Notion |
| View blocks | 5 |
| Files | 7 |
| Files that couldn't be downloaded | 2 |
| Pages and databases the integration couldn't read | 2 |

## Changed or left out

### Pages

- Buttons, left out, since Notion's API doesn't give their label and actions: 1
- Empty lines, left out: 1
- Google Drive files, left out, since Notion's API doesn't give their name and link: add them again as bookmarks: 1
- Links to pages Notion's API doesn't name, left out: 1
- Synced blocks whose original isn't shared with the integration, left out: 1
- Synced blocks whose original's page wasn't imported, now in the first page showing them, which the other copies embed: 1
- Tabs, now a toggle for each: 1

### Databases

- People properties, now a multi-select of their names: 1

### Views

- Calendars, which Kioku shows as tables: 1
- Filters on a status named as its group, read as the group: 1
- Full-page databases in a page, a link in Notion and now their first view: 1
- Groups by a date's week, month or year, a text's first letter or a status's group, now by each value: 1
- Quick filters, now filters of the view itself: 1
- Timelines, which Kioku shows as tables: 1
- Views of a kind Kioku doesn't have, left out: form views: 1

A comment above a view, in its database's `database.yaml` or in its block's source, says what it had in Notion.

## Repeating templates

Notion's API doesn't say which templates repeat, so none of the imported ones does. To make one repeat, open the menu next to New in its database, then the template's ⋯ › Repeat.

## Properties

- `life-hub/projects`: Median is kept as its values, since Kioku's rollups have no `median`
- `life-hub/tasks`: Click is left out, since buttons have no value
- `life-hub/tasks`: Created is kept as its values, since Kioku's created and edited times come from versions, so Notion's are kept as dates

## Files that couldn't be downloaded

Notion still has these on its pages, and importing again into a new folder tries them again.

- lost.png in `life-hub`: Notion answered 403 download_failed: the file answered 403
- cover in `life-hub/weekly-review`: images.example.com refused the connection

## Not shared with the integration

Share these with the integration in Notion, then import again into a new folder. A synced block's original is on another page, which is the one to share.

### Page: 1

- [90000000000000000000000000000001](https://www.notion.so/90000000000000000000000000000001) in `life-hub/weekly-review`

### Synced block's original: 1

- [72000000000000000000000000000001](https://www.notion.so/72000000000000000000000000000001) in `life-hub/weekly-review`
