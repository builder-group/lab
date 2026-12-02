# Playground

A Kioku workspace with one of everything Kioku reads: every block and its variants, every property type, every layout with filters, sorts and groups, a database of 1,500 rows, relations, rollups, formulas, templates, daily and weekly pages, odd file names and frontmatter edge cases. It is for trying a change by hand, and it is the shared fixture of the e2e suites and the Rust query tests, see [testing](../../docs/testing.md). Its content is made up.

The tour a new workspace starts with is something else: it lives in `src-tauri/src/modules/workspace/seed/` and ships in the app.

## Open it

Open a copy, never `workspace/` itself: the folder is inside the repository, so Kioku would make its versions in the repository's own history. A copy in `.local/`, which the repository ignores, gets a history of its own:

```sh
cd apps/kioku
rm -rf .local/playground && cp -R tests/playground/workspace .local/playground
KIOKU_WORKSPACE="$PWD/.local/playground" pnpm dev:web
```

The first open saves every file as the copy's first version and makes today's daily page and this week's review.

## What's where

| Where                                                                                                                                       | What                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `playground.md`                                                                                                                             | the start page, linking every part                                                                                                                                                                                                                                                     |
| `blocks.md`, `blocks/`                                                                                                                      | a page per block family: text, headings, lists, to-dos, toggles, callouts in every kind and color, quotes, colors, columns, code in several languages, math and Mermaid, tables, images, PDFs, audio, files, bookmarks and embeds, links and mentions, embedded views, and a long page |
| `property-types/`                                                                                                                           | one property of every type, rows with full, empty, cleared and odd values, and views of every layout and option                                                                                                                                                                        |
| `recipes/`, `ingredients/`, `recipes/_templates/`                                                                                           | a relation both ways with rollups, galleries with covers, and templates with presets                                                                                                                                                                                                   |
| `inventory/`                                                                                                                                | the big database, 1,500 rows written by `generate.ts`                                                                                                                                                                                                                                  |
| `odd-file-names.md`, `odd-file-names/`                                                                                                      | accents, emoji, Japanese, punctuation, a `.MD` file, a hidden page, a very long name, and two names that fit one link                                                                                                                                                                  |
| `frontmatter-edge-cases.md`, `frontmatter-edge-cases/`                                                                                      | comments, YAML 1.1 words, both list styles, empty values, typed and untyped properties, page settings, CRLF, and frontmatter that can't be read                                                                                                                                        |
| `life-hub.md` and its databases, such as `pillars/`, `projects/` and `habits/`, with `daily/` and `weekly-reviews/` and their `_templates/` | a made-up life planner in Notion's pillars, pipelines and vaults style: relations, rollups, formulas, date matches, daily and weekly pages from repeating templates                                                                                                                    |
| `kioku.yaml`                                                                                                                                | favorites, the top level's order, and the types of plain pages' properties                                                                                                                                                                                                             |

Kioku has no calendar layout yet, so there is no calendar view. Video files aren't here either, to keep large files out of the repository; videos are embeds, with their posters beside the page.

## Changing it

- Pages and databases are edited by hand, in Kioku or as text. Keep the content made up.
- `inventory/` and `blocks/long-page.md` are generated: change `generate.ts`, then run `node tests/playground/generate.ts`. It also copies the tour's drawn pictures and its chime into `blocks/images-and-files/`, so after `node scripts/tour-media.ts` changes them, run it again. `generate.test.ts` fails when the files differ from what it writes.
- The Rust test `workspace::examples` reads every page and `database.yaml` as Kioku does, and fails on anything that doesn't read, save byte for byte or resolve. The few edge cases that fail on purpose, such as unreadable frontmatter or an ambiguous link, are listed in it; a new one goes there too.
- The tests use its pages by name and by path, the Life Hub part most. Keep the files they use as they are, and don't add a page whose title one of its pages or rows has, or that a test searches for, such as anything starting with "Pil" or "race", or "Today". The tests copy it without `inventory/`, so a change there touches only a test that asks for it.
