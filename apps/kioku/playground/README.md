# Playground

A Kioku workspace with one of everything Kioku reads: every block and its variants, every property type, every layout with filters, sorts and groups, a database of 1,500 rows, relations, rollups, formulas, templates, daily and weekly pages, odd file names and frontmatter edge cases. It is for trying a change by hand, and it is becoming the shared workspace of the tests. Its content is made up.

The tour a new workspace starts with is something else: it lives in `src-tauri/src/modules/workspace/seed/` and ships in the app.

## Open it

Open a copy, never `workspace/` itself: the folder is inside the repository, so Kioku would make its versions in the repository's own history. A copy in `.local/`, which the repository ignores, gets a history of its own:

```sh
cd apps/kioku
rm -rf .local/playground && cp -R playground/workspace .local/playground
KIOKU_WORKSPACE="$PWD/.local/playground" pnpm dev:web
```

The first open saves every file as the copy's first version and makes today's daily page and this week's review.

## What's where

| Where                                                     | What                                                                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `Playground.md`                                           | the start page, linking every part                                                                                    |
| `Blocks.md`, `Blocks/`                                    | a page per block family: text, headings, lists, to-dos, toggles, callouts in every kind and color, quotes, colors, columns, code in several languages, math and Mermaid, tables, images, PDFs, audio, files, bookmarks and embeds, links and mentions, embedded views, and a long page |
| `Property types/`                                         | one property of every type, rows with full, empty, cleared and odd values, and views of every layout and option       |
| `Recipes/`, `Ingredients/`, `Templates/Recipes/`          | a relation both ways with rollups, galleries with covers, and templates with presets                                  |
| `Inventory/`                                              | the big database, 1,500 rows written by `generate.ts`                                                                 |
| `Odd file names.md`, `Odd file names/`                    | accents, emoji, Japanese, punctuation, a `.MD` file, a hidden page, a very long name, and two names that fit one link  |
| `Frontmatter edge cases.md`, `Frontmatter edge cases/`    | comments, YAML 1.1 words, both list styles, empty values, typed and untyped properties, page settings, CRLF, and frontmatter that can't be read |
| `LifeOS.md` and its databases, `Templates/Daily/`, `Templates/Weekly reviews/` | a made-up LifeOS in Notion's pillars, pipelines and vaults style: relations, rollups, formulas, date matches, daily and weekly pages from repeating templates |
| `kioku.yaml`                                              | favorites, the top level's order, and the types of plain pages' properties                                            |

Kioku has no calendar layout yet, so there is no calendar view. Video files aren't here either, to keep large files out of the repository; videos are embeds, with their posters beside the page.

## Changing it

- Pages and databases are edited by hand, in Kioku or as text. Keep the content made up.
- `Inventory/` and `Blocks/Long page.md` are generated: change `generate.ts`, then run `node playground/generate.ts`. `generate.test.ts` fails when the files differ from what it writes.
- The Rust test `workspace::examples` reads every page and `database.yaml` as Kioku does, and fails on anything that doesn't read, save byte for byte or resolve. The few edge cases that fail on purpose, such as unreadable frontmatter or an ambiguous link, are listed in it; a new one goes there too.
- The tests use the LifeOS part by name and by path, see below. Keep its files as they are, and don't add a page whose title one of its pages or rows has, or that a test searches for, such as anything starting with "Pil" or "race", or "Today".

## Moving the tests from the LifeOS fixture

The playground holds every file of `e2e/fixtures/lifeos` at the same path, so the move is mechanical: the `lifeos` fixture in `e2e/test.ts` and `lifeos()` in `database/query.rs` copy `playground/workspace` in place of `e2e/fixtures/lifeos`, and the fixture folder goes. Every page and database each suite uses keeps its path:

| Tests                     | What they use of the LifeOS                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `blocks`                  | `LifeOS.md` and its views of Pillars, Goal Outcomes, Daily, Weekly reviews and Notes; Daily and its Today template     |
| `board`                   | Projects and its `database.yaml`                                                                                      |
| `context-menus`           | People (Bo Sample) and Projects (Balcony garden)                                                                      |
| `database-undo`           | People (Ada Example) and Projects (Balcony garden), with their `database.yaml`                                        |
| `database`                | Projects and People                                                                                                   |
| `dates`                   | Daily and today's page its repeat makes, Weekly reviews (2026-W45), Projects (Race plan)                              |
| `files-property`, `gallery`, `table-cells`, `view-search` | People                                                                                   |
| `lifeos`                  | `LifeOS.md`, Pillars, Goal Outcomes, Habits, Daily, Daily Tracking, Weekly reviews, Notes and Projects                 |
| `search`                  | Pillars and Notes (Progressive overload)                                                                              |
| `settings`                | Daily, through ⌘J                                                                                                     |
| `templates`               | Daily, Weekly reviews, Daily Tracking and Projects, and `Templates/Daily/` and `Templates/Weekly reviews/`            |
| `views`                   | Goal Outcomes, Pillars, People, Projects, Habits and Daily                                                            |
| `database/query.rs`       | Pillars, Goal Outcomes, the four review databases, Daily, Daily Tracking, Notes, Projects, Habits and People           |

Two things to check when moving:

- **Time.** Each test copies its workspace and saves it as a version, and the first open indexes every page. The 1,500 rows of `Inventory/` would add that work to every LifeOS test, so the fixture should copy the playground without `Inventory/`, and a test of the big database ask for it.
- **The rest of the workspace.** Tests that find a button by part of its name, such as `All` or `Date`, could also match a page of the playground once its row shows in the sidebar. The top-level names were picked to avoid that, and the pages below `Blocks/` stay folded until opened.
