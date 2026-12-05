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
| Links to pages and databases | 10 resolved, 1 to what wasn't imported, kept as links to Notion |
| View blocks | 5 |
| Files | 7 |
| Files that couldn't be downloaded | 2 |
| Pages and databases the integration couldn't read | 2 |

## Left out or changed

- Buttons, whose label and actions Notion's API doesn't give: 1
- Google Drive files, whose name and link Notion's API doesn't give, to add again as bookmarks: 1
- Links to pages the API doesn't name, which it calls alias blocks: 1
- Mentions of pages the integration can't read, kept as their text: 1
- Synced blocks whose original isn't shared with the integration: 1
- Synced blocks whose original's page wasn't imported, kept in the first page showing them, which the other copies embed: 1
- Tabs, imported as a toggle for each tab: 1
- Views Kioku has no layout for: form views: 1
- Views' filters, sorts and groupings Kioku can't say, each named in a comment above its view: 6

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
