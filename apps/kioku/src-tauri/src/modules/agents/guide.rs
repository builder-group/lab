//! What `kioku mcp`'s get_guide tells agents: how to work in any workspace, and at its end how this one is laid out,
//! from the workspace's own `AGENTS.md`.

use crate::common::format_words;
use crate::modules::database::filter_input;
use serde::Deserialize;
use std::path::Path;

const RULES: &str = "# Working in Kioku

- Read with list_pages, read_page, search and query_database.
- A folder with a database.yaml is a database: each `.md` file in it is a row, with its properties in YAML frontmatter under the names and types the database.yaml declares. Any other `.md` file is a page, and folders group pages. The workspace's AGENTS.md, at the end of this guide when it has one, says how this one is laid out.
- Change pages with edit_page, create_page, create_from_template, rename_page, move_page and delete_page. Each writes the workspace's files at once. Kioku shows the change in its Changes list under your name until it is in a version, and the person can discard it there or revert the version later.
- A page's title is `title:` in its frontmatter, and a database row's Name; its file name is a slug of the title: `garden-plan.md` for \"Garden plan\". A title holds date mentions and page links as text does, such as `title: \"Notes for @2026-12-02\"` or `title: Review of [[van/wiring]]`, as the `title:` of a database's database.yaml does, and its file name is a slug of its words, the day as written and a link as its page's title. create_page with a title names the file and writes `title:` for you, and an edit that changes a title renames the page or database. A page without `title:` takes its title from its file name.
- rename_page and move_page work as a rename in the app does: a page's folder of subpages and images (`trip/` beside `trip.md`), favorites and a database's templates in its `_templates/` folder move with it, and links, relative image paths and database names follow. rename_property does the same for a database's property or option: its rows' values follow.
- Link to a page by its path from the workspace's root without `.md`: `[[ideas/garden-plan]]`, also in properties. A link names the page at that path. Links other tools wrote by a file name, a path's end, a title or an alias still name their page, but write the full path. A view's `database:` names a database by its folder's path.
- Pass the base_id from read_page to edit_page. When the page changed since you read it, your edit is merged with those changes; where both change the same or neighboring lines it is refused, and you read the page again. An edit that leaves a page as it was changes nothing.
- create_page makes pages, and also the YAML files Kioku reads: `kioku.yaml` and a database's `database.yaml`, with their text as body. A path without an extension becomes a page.
- Views you add or change in a database.yaml or a ```kioku.view block are checked like query_database's filters: unknown properties in filter, sort, group_by and columns, unknown views and databases are errors listing what exists.
- An embed you add, `![[page]]` or `![[page#^id]]` on a line of its own, must show something, and an anchor `^id` may be on one block of a page only; edit_page refuses either with what to fix.
- read_page of a database.yaml, or of a page with a ```kioku.view block, adds `diagnostics`: what Kioku reads differently from what the file says, such as keys it doesn't know, which stay as written, or a view naming a property the database doesn't have. kioku.yaml starts with the version of the workspace's format, `format: 1`; keep that line.
- Prefer small find/replace edits over full text, and keep the page's wording and formatting where you weren't asked to change it.
- A page write that breaks its Markdown is refused with the line: a `:::` container left open, a `:::` line that closes nothing, a code fence left open, or frontmatter that doesn't read as YAML. Problems the page already had don't count.
- A whole text for edit_page that would remove half or more of the page's text is refused unless you pass `allow_removing: true`. Pass it only when the person asked for that removal; otherwise change the page with edits.
- Set database properties with `properties`, such as {\"Status\": \"Done\"}; null removes one. Each value must fit its property, see Databases below; one that doesn't is refused with how to write it.
- A page's icon and cover are `icon` (an emoji) and `cover` in its frontmatter, set like properties: {\"icon\": \"🧭\"}. A database's are top-level keys of its database.yaml.
- Give every write a short reason, written for the person: what changes and why. Name your whole work once with `summary`, such as \"Bring over the Notion views\"; Kioku saves your changes as a version of their own under that name, else under your first reason.
- Editing files directly also shows in Kioku, but credited to Outside Kioku, without your name or reasons. Use the tools.
- Don't commit: Kioku makes the versions.

# Dates

A date in text is a mention, like Notion's @Today: `@` and an ISO date. A day `@2026-12-02`, a day and time `@2026-12-02T09:30`, or a range `@2026-11-23/2026-11-29`, each end with or without a time. The app shows it as Today, Tomorrow, Yesterday or the day, so write the date, never the words. Dates are in the person's time zone. The `@` starts a word: `me@2026-12-02.com` stays text, as does anything in code. A page mention is a page link, `[[Page]]`. A text property holds both too, such as `Note: Call [[people/ana]] on @2026-12-02`.

# Databases

A database is a folder with a database.yaml, which read_page reads at `<folder>/database.yaml`: its `title`, `icon`, `properties`, `views` and `templates`. Each property is a `name` and a `type`: {property_types}. A row holds the values of every type but created, edited, rollup and formula, which Kioku works out, and a relation's `reverse`, which shows on the other database. How a row writes each, as `properties` of a write:

- number: 7 or 0.5, not \"7\"; `format:` is {number_formats}, with `currency: EUR` for a currency
- checkbox: true or false
- date: \"2026-12-14\", \"2026-12-14T09:30\", or a range {\"start\": \"2026-12-14T09:30\", \"end\": \"2026-12-16T17:00\"}
- select and status: one option's name; multi_select: a list of them
- relation: page links to rows of its `database:`, by path: [\"[[people/ana]]\", \"[[people/ben]]\"]
- files: a path beside the row or a web address, or a list of them
- text, url, email and phone: a string

```yaml
title: Projects
icon: 🚀
properties:
  - name: Stage
    type: status
    options:
      - { name: Idea, group: todo } # group: {status_groups}
      - { name: Building, group: doing, color: blue }
      - { name: Shipped, group: done }
  - name: Priority
    type: select
    options: # their order is the order views sort and group by
      - { name: High, color: red }
      - Low # a color picked from its name
  - name: Owner
    type: relation
    database: people # the folder of the database it links
    reverse: Projects # the property the other database shows, listing these rows
  - name: Open tasks
    type: rollup
    relation: Tasks
    property: title
    function: count # count, count_values, sum, average, min, max, checked, unchecked, percent_checked or show
  - name: Score
    type: formula
    formula: prop(\"Hours\") * 2 # Notion's formulas 2.0
```

Option colors: {option_colors}. Add a property, an option or a color by editing database.yaml; reorder options by moving their lines. Rename a property or an option, or remove an option, with rename_property, never in database.yaml: a name changed there leaves every row's value behind.

A new database is its database.yaml, made with create_page at `<folder>/database.yaml`. A database in a page, Notion's inline database, lives in the page's folder of subpages: for `trip.md`, make `trip/packing/database.yaml` first, then add a ```kioku.view block with `database: trip/packing` to the page. A full-page database inside a page is the same folder, linked from the page on a line of its own: `[[trip/packing]]`. Moving or renaming the page takes its databases along, and the blocks naming them follow.

# Templates

A database's templates are pages in its `_templates/` folder, such as `meetings/_templates/standup.md`, made with create_page. A template's frontmatter presets a new row's properties and its body becomes the row's body. `templates:` in the database's database.yaml names the default one and the ones that repeat:

```yaml
templates:
  default: standup # New starts from <database>/_templates/standup.md
  repeat:
    - template: standup
      every: day # day, week, month, quarter or year
    - template: planning
      every: week
      on: [monday] # days of the week; for a month, the day of the month: on: 1
      at: \"08:00\" # optional: due from this time of day
```

Kioku makes each repeat's page for today or the current period when it is due, titled by the template, and sets the database's first date property to the day or period, while the app is open and before your tool calls. create_from_template makes a row from a template the way New in the app does: {\"database\": \"Meetings\"} makes a row from the default template; for a template that repeats and no `title`, it makes today's page, or the current period's, as the repeat would, such as today's standup, or says it is there already; `at` names another day. With a `title`, it makes a row of that name. `{{date}}` in a template, in frontmatter and body, fills in as the day a page is made for, such as 2026-11-27, and `@{{date}}` is a mention of that day, Notion's @Today, so each page mentions its own day; a page made without a `title` takes its template's, with that day's mention where the template's has it. A ```kioku.view block in a template that filters on `$this` means the new page.

# Block links, embeds and synced blocks

A block is named by an anchor, ` ^id` at the end of the line its attributes go on: `The fuse list is behind the seat. ^fuses`, `## Fuses ^fuses`, `- An item ^item`, `> [!tip] Title ^tip`, `:::toggle Plan ^plan`, a fence's first line ```` ```bash ^setup ````. Add one only to a block you link to or embed, never change one, and make it from the block's first three words, lowercased ASCII joined by `-`, with `-2` when the page has it. A table, divider or equation takes none: wrap it in a synced block.

- `[[van/wiring#^fuses]]` links to that block. `![[van/wiring#^fuses]]` on a line of its own shows the block there, as it is now, and `![[van/wiring]]` the whole page. The page holding an embed holds none of what it shows, so change the original, never the embed. read_page lists what each embed of a page shows under `embeds`.
- A synced block, as Notion's, is the original wrapped in `:::synced ^id` … `:::`, and each copy an embed of it: `![[life/commitment#^read-my-commitment]]`.
- A view inside a synced block keeps its settings in the original's fence, and its `$this` is the page holding the original.

# Apps

An app adds blocks to pages and layouts to databases' views, made of HTML and JavaScript in the workspace's `.kioku/apps/<id>/` with its manifest `app.yaml`. An app's block is a fence named by the app, such as ```` ```example.weather.today@1 ````, with YAML data as body; keep one as it is unless you build that app. To build or change an app, call get_app_guide first, then use create_app, read_app_file, write_app_file, delete_app_file, check_app and app_logs, and delete_app for one no longer wanted. An app that asks for permissions runs only once the person allows it in its block; you never allow one.

# Blocks

One blank line parts two blocks, and each blank line more is an empty line the page shows, as room. Write each block as its example shows, never as HTML such as `<details>`, which pages show as raw HTML. A container, `:::name Title` on a line, its blocks, then `:::`, holds Markdown; the outer of nested containers takes the longer fence: `::::toggle Outer` around `:::toggle Inner`, and one holding a line of colons, as in a code sample, takes more colons than that line. A fence whose name starts with `kioku.`, such as ```kioku.view, holds data a block draws, as YAML. Keep a block you don't know, such as another app's `:::acme.quiz` or ```acme.chart, which reads as code here, as it is.

{blocks}

# Colors and attributes

Notion's colors and a callout's emoji are Pandoc attributes, `{key=value}`:

- Text: `[some text]{color=red}` or `[some text]{background=yellow}`, and `==text==` for a plain highlight.
- A block: `{color=blue}` or `{background=gray}` after a space at the end of its first line: `A line {color=blue}`, `## Plans {background=gray}`, `- Item {color=green}`, `> Quoted {color=gray}`, `:::toggle More {color=purple}`.
- A callout: `> [!note] Title {background=red icon=🌱}`, or `> [!tip] {icon=🌱}` without a title, then its body on `> ` lines. The kind (note, tip, important, warning, caution) stays in `[!…]` and sets its emoji; `icon` gives it another. Its background is Notion's gray unless it has one.

Colors: {colors}. A block or text has a color or a background, not both. Quote values with spaces: `icon=\"a b\"`. Keep attributes you don't know as they are written.

# Views

Views live in a database's database.yaml under `views:`, and a page shows them, or views of its own, with a ```kioku.view block. A view is written alike in both:

```yaml
views:
  - name: Upcoming
    type: gallery # {layouts}
    filter:
      - property: Date
        on_or_after: today
      - any:
          - property: Stage
            in_group: doing
          - property: title
            contains: draft
    sort:
      - property: Date
        direction: ascending
    group_by:
      property: Status
      hide_empty: false # a table, list or gallery hides empty groups without it, a board shows them
    columns: [Status, Date] # shown properties in order
  - name: By status
    type: board # a column per group_by value; hide lists the groups left out, null for no value
    group_by: { property: Status, hide: [Archived] }
    sub_group_by: Area # a row of columns per value; a table or list nests it in each group
```

A ```kioku.view block is one of two things. With `database:` it is the database itself, its own views as tabs, live:

```kioku.view@1
database: work/projects
```

With `views:` it is a linked view, as Notion's: a list of views of its own, each written as in database.yaml plus `database:`, the folder of the database it shows:

```kioku.view@1
views:
  - name: This week
    database: daily-tracking
    filter:
      - property: Week
        contains: $this # the page showing the block
    limit: 25 # rows before Load more; 10 without it
```

Write one or the other: no view keys beside `database:`. `show_title: false` beside either hides the database's name over the block. read_page lists what each view block of a page shows under `views`; query_database with `view` answers a database's saved view, and a linked view's rows are query_database with that view's filters, sorts and grouping.

A view's other settings, which every view has: `columns`, the properties it shows in order, so a property left out is hidden; `open`, how a row opens, {open_pages}; `order`, rows' file names in a dragged order; `limit`, in a view block; and `date` and `end_date`, the dates a calendar or timeline from Notion goes by, which Kioku shows as a table. `group_by` also takes `sort`, {group_sorts}, `colors: false` and `hide`. A table also takes `wrap`, the columns whose text wraps, or true for all; `widths`, a column's width in px by name, `title` for the title; `frozen_columns`, how many columns from the title stay in place while the rest scroll, 1 without it; `calculate`, a function by property, such as `Hours: sum`; and `show_vertical_lines` and `show_page_icon`, false to hide them. A gallery takes `preview`, cover, content, none or a files property's name, and `card_size`, {card_sizes}. An app's layout takes `settings`, its settings by the keys its app.yaml declares, see get_app_guide. These are the view's, shared by everyone who opens it, as Notion's are; which view a person has open is theirs and isn't in the files.

Filter operators: {operators}. above, below, at_least and at_most take numbers; after, before, on_or_after and on_or_before take dates: YYYY-MM-DD, {days}; between takes dates as { start, end }; within takes {windows}; in_group takes a status group, {groups}; is_empty takes true or false. is, is_not, contains and does_not_contain take a list for any or none of several values. `title` is the title. query_database takes the same filters.
";

/// The window's blocks as its registry describes them, written by `src/modules/editor/blocks/registry-data.test.ts`
/// as the bindings are, so the guide teaches each block as the editor reads it
const BLOCKS: &str = include_str!("blocks.gen.json");

/// What the guide takes of a block of `BLOCKS`
#[derive(Deserialize)]
struct GuideBlock {
    id: String,
    label: String,
    description: String,
    /// Markdown as a page holds it, each ending with a line ending
    examples: Vec<String>,
}

/// The blocks of `BLOCKS` as the guide's section: each block's name, what it is for and its examples
fn guide_blocks() -> String {
    let blocks: Vec<GuideBlock> = serde_json::from_str(BLOCKS).unwrap_or_default();
    let mut out = String::new();
    let mut seen: Vec<String> = Vec::new();
    for block in blocks {
        // Two blocks of one name, such as a synced block's original and its copies, are told apart by their id
        let heading = if seen.contains(&block.label) {
            format!("{} ({})", block.label, block.id)
        } else {
            block.label.clone()
        };
        seen.push(block.label.clone());
        out.push_str(&format!("## {heading}\n\n{}\n\n", block.description));
        for example in &block.examples {
            // A fence longer than any run of backticks inside, so an example holding a fence stays whole
            let longest = example.split(|c| c != '`').map(str::len).max().unwrap_or(0);
            let fence = "`".repeat((longest + 1).max(3));
            out.push_str(&format!("{fence}md\n{example}{fence}\n\n"));
        }
    }
    return out.trim_end().to_string();
}

/// `RULES` with Rust's own lists filled in, so what the guide teaches is what the reader takes: the layouts
/// (`ViewType`), the filter operators, relative days and windows, the status groups, the attributes' colors and the
/// window's blocks
fn guide_rules() -> String {
    use crate::modules::database::dates::{RELATIVE_DAYS, WINDOWS};
    use kioku_format::database::StatusGroup;
    let operators: Vec<&str> = filter_input::OPERATORS
        .iter()
        .map(|(name, _)| *name)
        .collect();
    let days: Vec<&str> = RELATIVE_DAYS.iter().map(|day| day.name).collect();
    let groups: Vec<&str> = StatusGroup::ALL.iter().map(|group| group.name()).collect();
    let words = |names: Vec<&str>, and: &str| format_words::listed(&names, and);
    use kioku_format::database::{
        CardSize, GroupSort, NumberFormat, OpenPagesIn, OptionColor, PropertyType,
    };
    return RULES
        .replace(
            "{property_types}",
            &words(PropertyType::ALL.iter().map(|t| t.name()).collect(), "and"),
        )
        .replace(
            "{number_formats}",
            &words(NumberFormat::ALL.iter().map(|f| f.name()).collect(), "or"),
        )
        .replace("{status_groups}", &words(groups.clone(), "or"))
        .replace(
            "{option_colors}",
            &words(OptionColor::ALL.iter().map(|c| c.name()).collect(), "and"),
        )
        .replace(
            "{open_pages}",
            &words(OpenPagesIn::ALL.iter().map(|o| o.name()).collect(), "or"),
        )
        .replace(
            "{group_sorts}",
            &words(GroupSort::ALL.iter().map(|g| g.name()).collect(), "or"),
        )
        .replace(
            "{card_sizes}",
            &words(CardSize::ALL.iter().map(|c| c.name()).collect(), "or"),
        )
        .replace("{layouts}", &format_words::view_types())
        .replace("{operators}", &format_words::listed(&operators, "and"))
        .replace("{days}", &format_words::listed(&days, "or"))
        .replace("{windows}", &format_words::listed(WINDOWS, "or"))
        .replace("{groups}", &format_words::listed(&groups, "or"))
        .replace(
            "{colors}",
            &format_words::listed(kioku_markdown::COLORS, "or"),
        )
        .replace("{blocks}", &guide_blocks());
}

/// The guide to the workspace, `read_only` saying why nothing can be changed, `None` where everything can
pub fn get_guide(root: &Path, read_only: Option<&str>) -> Result<String, String> {
    let agents = std::fs::read_to_string(root.join("AGENTS.md")).unwrap_or_default();
    let read_only = read_only
        .map(|why| format!("{why}\n\n"))
        .unwrap_or_default();
    let rules = guide_rules();
    return Ok(format!(
        "{read_only}{rules}\nWorkspace: {}\n\n{agents}",
        root.display()
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guide_includes_the_workspace_agents_file() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("AGENTS.md"), "# Guide\n\nBe kind.\n").unwrap();
        let guide = get_guide(dir.path(), None).unwrap();
        assert!(guide.contains("edit_page"));
        assert!(guide.contains("Be kind."));
        for taught in [
            "templates:",
            "@2026-12-02T09:30",
            "@{{date}}",
            "{icon=🌱}",
            "get_app_guide",
        ] {
            assert!(guide.contains(taught), "{taught}");
        }
        let layouts = format!("type: gallery # {}", format_words::view_types());
        assert!(guide.contains(&layouts), "{layouts}");
        // Rust's own lists, so an operator, window or color added there reaches agents too
        let operators = filter_input::OPERATORS.iter().map(|(name, _)| *name);
        let windows = crate::modules::database::dates::WINDOWS.iter().copied();
        for word in operators
            .chain(windows)
            .chain(kioku_markdown::COLORS.iter().copied())
        {
            assert!(guide.contains(&format!(" {word}")), "{word}");
        }
        assert!(!guide.contains("{colors}") && !guide.contains("{operators}"));
        // The format's words for a database.yaml, from its own lists, and every view key a layout reads
        use kioku_format::database::{OptionColor, PropertyType, VIEW_KEYS};
        use kioku_format::views::ViewType;
        let types = PropertyType::ALL.iter().map(|t| t.name());
        let colors = OptionColor::ALL.iter().map(|c| c.name());
        for word in types.chain(colors) {
            assert!(guide.contains(&format!(" {word}")), "{word}");
        }
        let layout_keys = ViewType::ALL.iter().flat_map(|kind| kind.keys().iter());
        for key in VIEW_KEYS.iter().chain(layout_keys) {
            let taught = guide.contains(&format!("`{key}`")) || guide.contains(&format!(" {key}:"));
            assert!(taught, "{key}");
        }
        assert!(!guide.contains("{property_types}") && !guide.contains("{card_sizes}"));
        // Every block the window has, with its examples, from the registry's data, two of a name told apart
        let blocks: Vec<GuideBlock> = serde_json::from_str(BLOCKS).expect("blocks.gen.json reads");
        assert!(blocks.len() > 10);
        assert!(
            guide.contains("## Synced block\n") && guide.contains("## Synced block (embedded)\n")
        );
        for block in blocks {
            assert!(
                guide.contains(&format!("## {}", block.label)),
                "{}",
                block.label
            );
            for example in block.examples {
                assert!(guide.contains(&example), "{example}");
            }
        }
    }
}
