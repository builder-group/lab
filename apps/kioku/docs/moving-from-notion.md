# Moving from Notion

Kioku imports a Notion workspace from Notion's own export. Notion's export leaves some things out, and an agent connected to both apps can bring those over afterwards.

## 1. Export from Notion

In Notion, open Settings → Export. Choose Markdown & CSV, include subpages and files, and download the zip. Big workspaces export as one zip that contains part zips. Kioku reads either kind without unpacking.

## 2. Import

In Kioku, choose Import from Notion… from the workspace menu, from ⌘K, or on the Welcome screen for a new folder, then pick the zip. You can also run `kioku import-notion <workspace folder> <zip or folder>` in a terminal, which also takes an extracted folder.

The import runs in the background with its progress in a toast. Files are written to a staging folder among Kioku's [local records](versions-and-sync.md#local-records) and move into the workspace only once all of them are written, so a failed import leaves the workspace as it was and can be tried again without ` 2` copies. An 865 MB export with about 7,000 pages, 200 databases and 1,600 attachments imports in under a minute with under 60 MB of memory. The conventions the importer writes are in [imports](workspace-format.md#imports), and its code is `src-tauri/src/modules/import/`.

The import:

- **Pages:** keeps the page tree. A page with subpages becomes `Name.md` next to a `Name/` folder, and the sidebar shows them as one row.
- **Databases:** turns each database into a folder with `database.yaml`, with one `.md` row per page. Property types are inferred from all values, with numbers only where every value writes back as the same text, so zip codes like `01067` stay text. Relations become `[[links]]`, and the two sides Notion exports of a two-way relation become one stored side and a `reverse:`.
- **Callouts and links:** turns `<aside>` callouts into callouts with their emoji, and links between pages into `[[links]]`. Images and files are copied next to their pages.
- **Dates:** turns @ mentions of dates into Kioku's, `@2026-12-02`, and names daily pages titled `@December 30, 2023` by their day, `2023-12-30`.
- **Linked views:** brings Notion's linked database views in as ` ```kioku-view ` blocks.
- **Report and version:** writes a report, `Imported from Notion.md`, listing the inferred types, pages renamed because their title started with a dot, and what was left out, and saves everything as one version, "Import from Notion".

## 3. What the export leaves out

Notion's export has no:

- view filters
- view layouts, so whether a view was a board or a gallery, and what a board grouped by
- option order or colours
- status groups
- formula or rollup definitions
- toggles, which it writes as bulleted list items; the importer restores those holding a list first
- text and block colours

So after an import:

- **Embedded views** show all rows until they get filters.
- **Boards** arrive as tables. Setting `type: board` in a view, with `group_by: Status`, brings one back.
- **Status properties** arrive as selects. The report lists the likely ones.
- **Options** are in alphabetical order.
- **Formulas and rollups** arrive as their last values, as plain text or numbers.
- **Toggles** whose first block is text, an image or a callout, and toggle headings, are bullets and headings until turned into toggles, and colours are gone. An agent with access to Notion can bring both back, as `:::toggle` toggles and `{color=…}` attributes.

## 4. Bring the rest over with an agent

Connect Claude Code, or another MCP-capable agent, to both Notion (with Notion's connector) and Kioku (with Connect an agent… in Kioku). Then ask it something like:

> Read my Notion LifeOS dashboard and the views of my main databases. In Kioku, set the same filters, sorts, layouts and grouping for the matching kioku-view blocks and database views. Also restore status groups and option order where Notion has them, turn bullets that are toggles in Notion into toggles, and bring back text and block colours. Don't change anything in Notion.

The agent reads Notion and changes your pages through Kioku's MCP tools. Its edits show in Changes under its name with its reasons, until they are a version of their own. Discard what you don't want there, per change, per page or all at once, or revert the version later.

## Known gaps

- Formulas and rollups need to be declared again in `database.yaml`, see [rollups and formulas](workspace-format.md#rollups-and-formulas). An agent can do this from Notion's definitions.
- Notion's "title contains `<<`" style markers lose the `<`, because file names can't hold it everywhere. Date filters such as `within: this_week` replace them.
- Timeline, board and calendar layouts import as tables.
