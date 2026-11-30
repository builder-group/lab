Imported from Notion's API on DATE.

| | |
| --- | --- |
| Pages | 4 |
| Databases | 6 |
| Rows | 10 |
| Relation links | 3 resolved, 0 to pages not imported |
| Links between pages | 7 resolved, 2 to pages not imported |
| Embedded views | 4 |
| Files | 4 |
| Files that couldn't be downloaded | 0 |
| Pages and databases the integration couldn't read | 1 |

## Left out or changed

- Blocks the API doesn't read: button: 1
- Files that couldn't be downloaded: 1
- Links to pages the API doesn't name, which it calls alias blocks: 1
- Mentions of pages the integration can't read, kept as their text: 1
- Synced blocks whose original isn't shared with the integration: 1
- Tabs, imported as a toggle for each tab: 1
- Templates titled @Today that don't repeat, since their database has no date property or its name says no period: New names their pages by the day: 1
- Views Kioku has no layout for: form views: 1

## Repeating templates

Notion's API doesn't say when templates repeat. These are templates titled @Today, the default or only one of a database with a date property, whose name says the period, so Kioku makes their page each day or period. A database such a one relates to whose name says a longer period, such as the weekly reviews a daily links to, repeats too, from its default or only template. Each page then links to the other's page of the same or the longer period, as an automation in Notion would, and new pages are named like most of the database's latest rows where they share a shape, such as 23.11 - 29.11. Change or remove `repeat:` in the database's `database.yaml`, or use the template's ⋯ › Repeat next to New.

- `LifeOS/Daily tracking`: @Today every day
- `LifeOS/Journal`: @Today every day
- `LifeOS/Weekly reviews`: New week every week, for the pages of `LifeOS/Journal` to link to
- `LifeOS/Weekly reviews`: new pages are named like its rows, `{{start:DD.MM}} - {{end:DD.MM}}`
- `LifeOS/Journal`: @Today links each page to the day's page in `LifeOS/Daily tracking` through Tracking
- `LifeOS/Journal`: @Today links each page to the week's page in `LifeOS/Weekly reviews` through Week

## Properties

- `LifeOS/Projects`: Median is kept as its values, since Kioku's rollups have no `median`
- `LifeOS/Tasks`: Click is left out, since buttons have no value
- `LifeOS/Tasks`: Created is kept as its values, since Kioku's created and edited times come from versions, so Notion's are kept as dates

## Not shared with the integration

Share these with the integration in Notion, then import again into a new folder.

### Page: 1

- [90000000000000000000000000000001](https://www.notion.so/90000000000000000000000000000001) in `LifeOS/Weekly review`
