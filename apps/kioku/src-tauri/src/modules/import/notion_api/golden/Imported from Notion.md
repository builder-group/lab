Imported from Notion's API on DATE.

| | |
| --- | --- |
| Pages | 3 |
| Databases | 3 |
| Rows | 6 |
| Relation links | 3 resolved, 0 to pages not imported |
| Links between pages | 5 resolved, 2 to pages not imported |
| Embedded views | 4 |
| Files | 4 |
| Files that couldn't be downloaded | 0 |
| Pages and databases the integration couldn't read | 1 |

## Left out or changed

- Blocks the API doesn't read: button: 1
- Linked views' tabs after the first: 1
- Mentions of pages the integration can't read, kept as their text: 1
- Synced blocks whose original isn't shared with the integration: 1
- Tables of contents: 1
- Tabs, imported as a toggle for each tab: 1
- Templates titled @Today: Kioku names a new row by its day when the template repeats, so set `repeat:` in its database.yaml: 1
- Views Kioku has no layout for: form views: 1

## Properties

- `LifeOS/Projects`: Median is kept as its values, since Kioku's rollups have no `median`
- `LifeOS/Tasks`: Click is left out, since buttons have no value
- `LifeOS/Tasks`: Created is kept as its values, since Kioku's created and edited times come from versions, so Notion's are kept as dates
- `LifeOS/Tasks`: Label is kept as its values, since Kioku's formulas don't read `prop("Name").upper()`: Unexpected .

## Not shared with the integration

Share these with the integration in Notion, then import again into a new folder.

### Page: 1

- [90000000000000000000000000000001](https://www.notion.so/90000000000000000000000000000001) in `LifeOS/Weekly review`
