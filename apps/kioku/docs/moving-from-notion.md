# Moving from Notion

Kioku imports a Notion workspace in two ways:

- **Through Notion's API**, with an integration's secret. It brings what Notion has: icons and covers, toggles and toggle headings, callouts with their icons and colors, text and block colors, columns, property types with their options and colors, status groups, relations, rollups, formulas, templates, and linked views with their layout, filters, sorts and grouping.
- **From Notion's export**, a zip of Markdown and CSV files. It needs no integration, but the export leaves a lot out, see [what the export leaves out](#what-the-export-leaves-out).

Both write the [workspace format](workspace-format.md), stage every file among Kioku's [local records](versions-and-sync.md#local-records) and move them into the workspace as one version, "Import from Notion", so a failed import leaves the workspace as it was. Both write a report, `imported-from-notion.md` titled "Imported from Notion", with counts and what was left out.

## Through Notion's API

### 1. Make an integration

1. Open [Notion's integrations](https://www.notion.so/profile/integrations) and make a new internal integration for your workspace. Under Capabilities it needs "Read content", and "Read user information without email addresses" for people's names.
2. Copy its secret, which starts with `ntn_`.
3. Share your pages with it: on a top page, such as your home page, open ⋯ → Connections and add the integration. Its subpages and databases are shared with it too. A linked view shows only when the database it views is shared as well.

### 2. Import

In Kioku, choose Import… in Settings › Workspace, Import from Notion… in ⌘K, or Import from Notion… on Home for a new folder, then "From Notion (API)". When the workspace has pages of its own, beside the tour's, the dialog says so first, since Notion's pages go in beside them, and New workspace… imports into a new folder instead. Paste the secret and press Import. Kioku keeps the secret in the login Keychain, as "Kioku Notion import", and never shows it again; "Use another secret" replaces it.

The import runs in the background. "Continue in background" closes the dialog, and opening it again shows how far it is. When it finishes with its dialog closed, a toast says so, "Imported from Notion" with what it made, and its Open report opens the report. Stop keeps what was read, and Resume asks Notion only for the rest. Start over forgets a stopped import.

Notion answers about 3 requests a second, and an import needs about three for each page, so 7,000 pages take about two hours. Business and Enterprise plans allow 10 a second: start Kioku with `KIOKU_NOTION_RATE=10`.

In a terminal, `kioku import-notion-api <workspace folder>` imports with the secret from `NOTION_INTEGRATION_TOKEN`, or from the Keychain when the variable isn't set. With the variable set, Kioku doesn't read the Keychain, so no Keychain prompt waits on you; the app started from such a terminal uses it too, unless a secret is given in its dialog. `--root <page URL or id>` imports one page and everything under it instead of everything shared.

### 3. What comes over

- **Pages** keep their tree and their titles, as `title:`, each named by its title's slug: a page with subpages, databases or files is `garden-plan.md` with a `garden-plan/` folder beside it. Subpages and databases keep the order Notion's sidebar shows them in, the order of their parent's content, as the parent's `order:` where it isn't their order by title, see [the decision](decisions/order-in-the-parent.md). A template's subpages and databases go into a folder beside it in its database's `_templates/`, as Notion keeps them in the template, rather than at the top level. A page whose only child is a full-page database of the same title becomes that database's folder, with its own text as the page of the folder's name beside it; without text of its own, it has no page, and where Notion showed it as a subpage a link to the database is. A database of another title, such as "Daily (DB)" in the page "Daily", keeps it and stays in that page, `daily/daily-db/`. A page or database whose parent isn't shared comes in at the top. Pages titled with only a date mention are titled and named by the day, `2026-11-30`. Icons and covers are in the frontmatter: emoji as they are, and image icons, Notion's own icons and covers downloaded next to the page. Each page's `created:` holds when it was made in Notion, which its Info shows, see [the decision](decisions/created-from-the-source.md). A page locked in Notion has `locked: true`, Kioku's Lock page.
- **Blocks** become Kioku's Markdown: toggles and toggle headings as `:::toggle Title {heading=2}`, callouts as `> [!note] {background=green icon=🌱}` with the kind their emoji means, or `{icon=none}` without one, block colors as `{color=…}` and `{background=…}`, to-dos, quotes, code with its language, equations, dividers, tables, tables of contents as ` ```kioku.contents `, images and files downloaded next to the page, PDFs, audio and uploaded videos as `![name](page/file.pdf "caption")`, which shows them in the page, other files as a row, `[name](page/file.zip "caption")`, bookmarks and link previews as a link with `{show=card}` and embeds and videos on YouTube, Vimeo or another site as one with `{show=embed}`, see [links shown as a card or a frame](../crates/kioku-markdown/SPEC.md#41-links-shown-as-a-card-or-a-frame). The import fetches no previews, so a bookmark's card shows its link's host until Refresh preview in Kioku fetches its title and image. An image that couldn't be downloaded is a muted "Image not imported" line linking to its block in Notion.
- **Text** keeps bold, italic, strikethrough, code, inline equations and links. Colors and backgrounds become `[text]{color=red}`. Mentions of pages and databases and links to them in Notion become `[[links]]` by the page's full path or the database's folder, a link's text kept as its label, brackets included, and losing a leading emoji that is the page's own icon, which Kioku shows before the link. A link to or a mention of a page or database the import doesn't have is a link to Notion, which the report counts, in a title or a text property its text. A link to a block opens its page. Date mentions become `@2026-12-02`, `@2026-12-02T09:30` or `@2026-11-23/2026-11-29`, in your time zone, and @Today in a template `@{{date}}`. Titles, a database's too, and text properties keep mentions and links to pages as text does, so a Daily titled @Today keeps its day's mention as its title.
- **Columns** become `::::columns` with a `:::column` for each, laid out side by side as in Notion, each keeping its share of the row as `{ratio=…}`, see [columns](../crates/kioku-markdown/SPEC.md#103-columns).
- **Synced blocks** stay synced: the original becomes a `:::synced ^id` block where it is, its id from its first words, or the name of the view it starts with, and each copy, in templates too, an embed of it, `![[life-hub#^read-my-commitment]]`, which shows the original as it is now, see [synced block](../crates/kioku-markdown/SPEC.md#106-synced-block). When the original's page isn't imported but a copy's content can be read, the first page showing it, pages before templates, holds the original and the other copies embed it there, which the report counts. A copy whose content can't be read at all is left out and counted in the report. **Tabs** become a toggle for each tab.
- **Databases** become folders named by their title's slug, with `database.yaml`, which holds the title and icon Notion shows, and a row per page. The title column is called Name, whatever Notion's is, so another property Notion calls Name or Title becomes `Name (Notion)`. Properties keep their types, their options in Notion's order with their colors, status groups, number formats and currencies. A files property is a Files & media property, its files downloaded next to each row. Relations name their database, and a two-way relation is stored on the side with fewer links per row, with the other as `reverse:`. Rollups keep their relation, property and function. Formulas are kept as formulas, also where Notion's API writes a property by its id, `{{notion:block_property:…}}`. A database with several data sources is a folder holding a database for each.
- **Views** of a database are its saved views, with their layout, filters, sorts, grouping with its groups' order and shown properties, a table's column widths, wrapping and lines, and a gallery's card size and preview. A quick filter is a filter of the view itself. An inline database in a page is a ` ```kioku.view ` block naming it, which shows all of its views, and a full-page one a link to it, as in Notion. A linked view is one with `views:` of its own, with the same settings, each showing the database its view does. A filter on a relation to the page holding the view is `contains: $this`, on either side of the relation and through a rollup showing related pages, and to another row that row's full path. Relative dates, such as one week ago, keep moving with the day, and a past or next month is to the same day of that month. A status filter naming a group is `in_group`, or `is_not` with the group's statuses for "is not"; one naming both an option and a group, as Notion's default In progress does, reads as the group, noted in a comment. Board views are `type: board` with `group_by`. Calendar and timeline views keep their layout and the dates they go by, `type: calendar` with `date: Due`, and Kioku shows them as tables, saying so; a timeline's table shows the properties Notion's table beside it does, or only the Name when Notion hides that table or its API doesn't say, as for most timelines. A sort on a property Notion no longer has, which Notion ignores, is left out, and a sort by when rows were made or edited sorts by the database's property that keeps those times, where it has one. Each view keeps its manual order, the order its rows were dragged in, which Notion keeps per view and shows where the view has no sort and where its sorts tie rows: Notion's query of the view answers it, and the view's `order:` lists the rows Kioku's own order, by when they were made and then by title, wouldn't put there. A view with a sort Kioku can't say gets no `order:`.
- **Templates** of a database go to its `_templates/`, with their property presets, and the default one is the database's `templates: default`. New from a template titled @Today titles the page with its day's mention and names it by the day, as in Notion. Notion's API doesn't say whether a template repeats, so none does after the import: set a repeat with the template's ⋯ › Repeat in the menu next to New, see [templates](../crates/kioku-format/SPEC.md#77-templates-and-repeats).
- **The report** lists, with how often, everything that isn't as it was in Notion, for pages, databases and views, and the properties kept as values and why, the files that couldn't be downloaded, each with the page or database it belongs to and why: Notion's answer, or for an icon or cover on another site, what that site did, its HTTP status, a refused connection, a name with no address or no answer in time, and what the integration couldn't read by kind, each with its link in Notion and the page it was found in. A list longer than 30 shows the first 30 and how many more. A stopped import keeps why a file failed, so the report of the import it resumes still names it. It says that no template repeats until one is set to.

### 4. What the API can't give

Notion's API, version 2026-03-11, has no:

- repeating schedules of templates: set them again with a template's ⋯ › Duplicate every… or `repeat:` in `database.yaml`, see [templates](../crates/kioku-format/SPEC.md#77-templates-and-repeats)
- automations, such as one that adds a row to another database for each new page
- comments, page history, full-width and small-text settings, page fonts, and whether a toggle was open. A page shown full width in Notion, such as a dashboard, needs ⋯ › Full width again in Kioku, which writes `full_width: true` in its frontmatter
- your Favorites: star them again in Kioku, or drag their rows into Favorites once there is one
- the order of the pages at the top of your workspace, which lists by title until you drag them; pages inside them keep Notion's order
- the content of buttons, forms, AI blocks, Google Drive files and other blocks it calls `unsupported`, and of meeting notes: a Google Drive file comes without its name or link, so add it again as a bookmark; the report counts them. Links to pages it can't name, such as to a page in another workspace, are `unsupported` blocks of the type `alias`, Notion's own name for a link to page, without their target; the report counts them.
- a board's hidden groups; Kioku keeps them once they are hidden again in the app
- the calculations under a table's columns, and the number formats of formulas and rollups: set them again in Kioku

And Kioku has no place for:

- form, chart, map and dashboard views, also in a linked view; the report counts them
- grouping a date by week or month, grouping a status by its groups, and a gallery's sub-groups: views group by each value instead, or a gallery by its groups alone, and say so in a YAML comment above the view
- a board's card preview and a gallery's Fit image: a YAML comment above the view names each
- descriptions of databases, properties and options, and formatting and links to the web in a text property
- filters on people whose name no row shows or by when rows were made or edited, Notion's other conditions Kioku's filters don't have, and sorts by created or edited time in a database without a property keeping those times: a YAML comment above the view names each, and the report counts them. A condition of an "or" filter Kioku can't say is left out while the others stay, so such a view shows fewer rows than Notion's until the condition is set again
- formulas using what Kioku's formulas don't have, such as `formatNumber` or `id`, rollups with functions Kioku doesn't have, such as `median`, and created and edited times: they keep the values they had as plain properties, and the report names each
- people, which become a multi-select of names, created-by, ID and place properties, which become text, and buttons and verification, which are left out
- calendars and timelines, which show as tables until Kioku has them
- callout icons that are images, which show the callout's emoji, a table's header column, and captions of code blocks

## Through Notion's export

In Notion, open Settings → Export. Choose Markdown & CSV, include subpages and files, and download the zip. Big workspaces export as one zip that contains part zips. Kioku reads either kind without unpacking.

In Kioku, choose Import from Notion…, then "From an export", and pick the zip. `kioku import-notion <workspace folder> <zip or folder>` does the same in a terminal and also takes an extracted folder. An 865 MB export with about 7,000 pages, 200 databases and 1,600 attachments imports in under a minute with under 60 MB of memory.

The import keeps the page tree, turns each database into a folder with inferred property types, relations into `[[links]]` with one stored side and a `reverse:`, `<aside>` callouts into callouts with their emoji, @ mentions of dates into Kioku's, and linked views into ` ```kioku.view ` blocks. The conventions it writes are in [what an import writes](../crates/kioku-interop/README.md#what-an-import-writes).

### What the export leaves out

Notion's export has no view filters or layouts (whether a view was a board, and what it grouped by), option order or colors, status groups, formula or rollup definitions, toggles, which it writes as bulleted list items, or text and block colors. So after an import from the export:

- **View blocks** show all rows until they get filters.
- **Boards** arrive as tables. Setting `type: board` in a view, with `group_by: Status`, brings one back.
- **Status properties** arrive as selects. The report lists the likely ones.
- **Options** are in alphabetical order.
- **Formulas and rollups** arrive as their last values, as plain text or numbers.
- **Toggles** whose first block is text, an image or a callout, and toggle headings, are bullets and headings, and colors are gone.
- **Timeline, board and calendar** layouts import as tables.
- **Synced blocks** are each copy's own text, since the export doesn't mark them.

An agent connected to both Notion, with Notion's connector, and Kioku, with Connect an agent…, can bring these back. Ask it something like:

> Read my Notion home page and the views of my main databases. In Kioku, set the same filters, sorts, layouts and grouping for the matching kioku.view blocks and database views. Also restore status groups and option order where Notion has them, turn bullets that are toggles in Notion into toggles, and bring back text and block colors. Don't change anything in Notion.

Its edits show in Changes under its name with its reasons, until they are a version of their own.

## For maintainers

The API import is `kioku-interop`'s `notion::api`, behind its `notion-api` feature, see [its README](../crates/kioku-interop/README.md):

- `client.rs`: HTTPS with `ureq` and Notion's version 2026-03-11, the secret, a rate limit shared by the import's threads, and retries: 429 and 529 wait for `Retry-After` and hold every thread back, 5xx and network errors back off. The secret goes to the API's host only, never to file URLs, which are signed. It sends no `Notion-Beta` flag: Notion refuses every request with one whose revision it retired.
- `store.rs`: every answer by request, in `requests/`, and downloaded files by a stable key, in `files/`. A response is recorded once its files are, since Notion's file URLs expire after an hour. Requests match by method, path, query and body without `page_size`. `exchanges.json` holds hand-written answers the same way.
- `fetch.rs`: the walk from Notion's search, or from `--root`, over pages, blocks, databases, data sources, views, rows, templates and relation values longer than a page object holds, on three threads. A data source query answers 10,000 rows at most, so a bigger one is read in several queries by creation time. Each view's rows are read again by the view's own query, the only answer in its manual order.
- `build.rs`, `blocks.rs`, `schema.rs` and `views.rs`: the layout, blocks and rich text as `kioku-markdown`'s edit tree, written by its serializer and checked by its write guard, `database.yaml`'s properties and frontmatter values, and views.

The app keeps the rest in `src-tauri/src/modules/import/notion_api/`: `secret.rs` and `commands.rs`, the Keychain and the dialog's commands, and `Engine`, the `Rules` by Kioku's formulas. `src/modules/shell/import/ImportDialog.tsx` and `NotionApiImportCx.ts` are the window's side.

A running import records into `notion-api/` in the workspace's local folder, with `progress.json`, so a stop, a quit or a crash resumes from what was read. The dialog and `kioku import-notion-api` show the phase, "Reading pages", "Reading views and linked databases", "Downloading files", then "Writing" and "Saving a version", with the pages read of those found and the requests sent so far, which keep counting through a long step such as a database of thousands of rows. Writing reads only the record, into a staging folder, and the move into the workspace is the export's, `Staged::move_in`, which the app runs under the workspace's lock and saves as a version. The record is deleted once the import is a version.

### Recording answers

`kioku notion-record --out <folder> [--root <page URL or id>] [--max-pages N] [--rate N] [--fresh]` runs the walk alone and keeps Notion's answers and files in `<folder>`, as the store does, without writing a workspace. Another run into the same folder asks Notion again for what's shared and for each data source's rows, so pages shared since show up, and reuses the recorded pages, blocks, views and files. `--fresh` asks for everything again. It takes the secret from `NOTION_INTEGRATION_TOKEN` or the Keychain and never writes it. A recording holds the workspace's content: keep it under `.local/`, never in the repository. `kioku import-notion-api <workspace> --replay <folder>` imports a recording without Notion.

From the app's folder, with the secret in the environment:

```sh
NOTION_INTEGRATION_TOKEN=ntn_… cargo run --manifest-path src-tauri/Cargo.toml -- notion-record --out .local/notion-recording --max-pages 200
```

### Tests

- The crate's `notion/api/tests.rs` imports `tests/e2e/fixtures/notion-api/exchanges.json`, a made-up workspace with every block, mention and property type the import reads, linked views and two related databases, and compares the files with `notion/api/golden/`. After a deliberate change, `KIOKU_UPDATE_GOLDEN=1 cargo test -p kioku-interop --features notion-api` writes them again; review the diff. The app's `notion_api/tests.rs` imports the same fixture with Kioku's own database engine against those files, as one version the app reads without problems.
- The same tests stop an import halfway and check the resumed one asks for nothing twice, check `Retry-After` and retries against a local server, and check the secret reaches the API only and no recorded or written file holds it.
- A recording of a real workspace stays outside the repository. `KIOKU_NOTION_RECORDING=<folder> cargo test real_recording -- --ignored --nocapture` imports it and prints counts, the notes views carry and every `database.yaml` diagnostic, view block the app refuses and relation link naming no row. `KIOKU_NOTION_OUT=<folder>` keeps the workspace, for the app and for `kioku-markdown`'s checks over real pages.
- `tests/e2e/shell/notion-api.e2e.ts` serves the fixture as a stand-in for Notion and imports through the dialog, stopping and resuming. A debug build takes the API's address from `KIOKU_NOTION_API_URL` for a local address only, and keeps the secret in memory instead of the Keychain then; `playwright.config.ts` sets it for the bridge. The bridge, `kioku serve`, keeps the secret in memory however it is started, so a browser build never reads the person's Keychain.
