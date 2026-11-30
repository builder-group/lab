# Testing

Kioku has four kinds of tests: unit tests of the window's code, Rust tests of the commands and the Markdown engine, e2e tests of the app in WebKit, and checks over real pages that stay outside the repository.

```sh
pnpm --filter @repo/kioku test                               # unit tests, Vitest
pnpm --filter @repo/kioku test:rust                          # cargo test --workspace
pnpm --filter @repo/kioku e2e                                # every e2e suite
pnpm --filter @repo/kioku e2e tabs versions                  # some suites, by file name
```

## Unit tests

Vitest runs `src/**/*.test.ts` in Node, beside the code they test. They cover core logic that can be worked out without a window: tabs, search ranking, History's days and folded runs, rendered diffs and page marks, database filters and schema edits, the menus' search, and the editor's model, saving, outside changes and block operations. `npx vitest run --maxWorkers=2` keeps the machine responsive.

What a person sees and does belongs in the e2e tests. A unit test states a rule in the terms its callers use, so a refactor that keeps the behaviour keeps the test as it is: no pixel sizes, popover coordinates, wording, timings or the arguments passed to a fake.

The editor's tests ask the Markdown crate itself, through its `json` example (`src/modules/editor/testing/crate-host.ts`), one process per test file. Vitest's global setup builds the example first, which takes under a second when the crate didn't change and about 20 s on a fresh checkout. So a change to the crate or to what the editor sends needs nothing recorded.

Block tests open a page in the editor as the app does (`testing/test-editor.ts`) and act as a person would: through the commands a block's React parts get, such as an image part's `setAttrs({ width })` or a database view's `setSource`, typing, and picking in the `/` menu. Then they read what the editor saved. They don't edit editor nodes directly, so a block can change how it keeps its settings without its tests changing.

## Rust tests

`cargo test --workspace` runs the app's tests and the crate's.

- **Commands.** A command's tests sit beside it and call it as a plain function on a temporary workspace. `modules/testing.rs` holds the shared helpers, such as writing a file the way the app does or as an agent's edit.
- **Bindings.** `export_bindings` writes `src/environment/host/bindings.gen.ts` from the command table and fails when the file it found was stale, so a binding that wasn't committed fails the run. Run it again after it rewrote the file, and commit the file.
- **Database files.** `src-tauri/src/modules/database/corpus/` holds `database.yaml` files the reader must take tolerantly, such as unknown keys, a bad view or a newer format tag; the tests in `definition.rs` read each and check its diagnostics.
- **LifeOS.** The queries in `src-tauri/src/modules/database/query.rs` run over `e2e/fixtures/lifeos` for relations, rollups, formulas and grouped queries.
- **The Markdown crate.** Its corpus, writing rules and write guard are tested in `crates/kioku-markdown/tests/`, see [its README](../crates/kioku-markdown/README.md#tests).

## e2e tests

The e2e tests in `e2e/` run in WebKit, like the app's WKWebView, against the real Rust commands through the dev bridge. Playwright builds the debug binary and starts the bridge and Vite, on ports 1462 and 1463 by default; `KIOKU_E2E_PORT=1472` moves them to 1472 and 1473, so parallel checkouts don't collide. The first build takes a few minutes. Results and traces of failed tests go to `.local/e2e/results`.

Each test gets a fresh workspace from `test` in `e2e/test.ts`: a temporary copy of a fixture, made a git repository with one version. A test plays another app by writing files in the folder directly, and an agent through the real `kioku mcp`. `invoke` calls a Rust command through the bridge as the web build does.

| Fixture                      | What it is                                                                                                                                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `e2e/fixtures/basic`         | a few pages, a reading list database and a daily template, for most suites                                                                                                    |
| `e2e/fixtures/lifeos`        | a made-up LifeOS in Notion's pillars, pipelines and vaults style: pillars, goals, projects, notes, people, 60 days of daily pages and tracking, reviews, habits and templates |
| `e2e/fixtures/notion-export` | a small made-up export in Notion's format, for the importer's Rust and e2e tests                                                                                              |
| `e2e/fixtures/notion-api`    | a made-up workspace as Notion's API answers it, for the API import's Rust tests, whose output is `notion_api/golden/`, and its e2e test                                       |
| `e2e/fixtures/visual`        | a page with one of each block and a database with a table, board, list and gallery, for the screenshots                                                                       |
| `e2e/fixtures/paste`         | made-up text in the HTML a browser copies from a Wikipedia article and a GitHub README, for pasting from other apps, in the e2e and unit tests                                |

Each suite holds one surface, such as `tabs`, `versions`, `review`, `agents`, `watcher`, `database` or `templates`. [Behaviour](behaviour.md) lists the editor's Notion behaviours and the surfaces' with the test holding each.

### The editor

`e2e/editor-feel.e2e.ts` holds Notion's editor behaviour, one test per item of the checklist. `e2e/keyboard.e2e.ts` holds the keys as a table: one case per block, key and caret position, each the page's text before, the keys, and the text after with `X` typed where the caret ended, or the block left selected, the title or the page that opened. A new key behaviour is a row there. Tests that write toggles use `toggle()` in `e2e/test.ts`, which writes `:::toggle Title` … `:::`. The editor behaviour checklist runs with:

```sh
pnpm e2e keyboard editor-feel blocks page-content content tables links-and-paste
```

### Screenshots

`e2e/visual.e2e.ts` keeps the look from drifting: 18 screenshots of the surfaces that share the scales in `src/styles.css`, a page with each block, a table, Settings, each in light and dark, the other layouts, the page, `/` and block menus, the filter menu and a rule, the side peek, ⌘K, Trash and Versions. They are the one exception to "no pixel sizes" in tests: what they hold is the look itself, and a behaviour belongs in the other suites.

Each shot is compared with its image in `e2e/visual.e2e.ts-snapshots/` at 1440 × 900 and a device scale of 1. A window may differ in 150 pixels and a menu or dialog in 1% of its own, enough for font rendering and too little for a row 2px taller or a menu 4px wider. The window's clock is fixed so pages read "Edited just now", and History's times are masked.

The images belong to macOS and WebKit, `-webkit-darwin.png`. After a change to the look that is meant, run the suite, look at the diffs in `.local/e2e/results`, then write the new images and commit them with the change, saying in the commit what changed:

```sh
pnpm --filter @repo/kioku e2e visual                     # compare
pnpm --filter @repo/kioku e2e visual --update-snapshots  # write the images again
```

A failure that isn't a change you made is drift: find the surface that no longer takes its size from the scales.

## The dry run

The dry run saves every page of a folder through the editor's `KernelEditorCx` with the crate's real answers: untouched, one character at the deepest line, a block moved, a list moved out of its item, a to-do checked and two Turn intos, each read back. An untouched page must save byte for byte, and each edit change only its own lines. It prints counts, failures by cause and timings. The pages stay outside the repository:

```sh
cargo build --release --example json -p kioku-markdown
KIOKU_PAGES=/path/to/workspace pnpm vitest run src/modules/editor/testing/dry-run.test.ts
```

The crate has the same checks for its parse and serializer, `tests/lifeos.rs` and `tests/lifeos_serialize.rs`, see [its README](../crates/kioku-markdown/README.md#tests).

## Performance

Budgets for a long page are tests run on demand, since timings are noisy while other work runs:

```sh
KIOKU_PERF=1 pnpm e2e perf                                                     # open, type in and save 5,000 blocks
cargo test --release -p kioku-markdown --test budgets -- --ignored --nocapture # the engine on the same page
```

`e2e/perf.e2e.ts` prints what it measured and fails above a budget: the slowest of three runs with about 1.5× headroom. On the Vite dev build in WebKit, with the engine in the debug build behind the dev bridge, a 5,000-block page measured:

| Check                                                                          | Measured         | Budget             |
| ------------------------------------------------------------------------------ | ---------------- | ------------------ |
| Open to the first block, and to editable (the same: the page is made at once)  | 1.2 s            | 1.8 s              |
| Key to the next frame, p50                                                     | 11 to 12 ms      | 18 ms              |
| Key to the next frame, p95                                                     | 13 ms            | 20 ms              |
| Save, from the edit tree to the answer placed                                  | 0.29 s           | 0.6 s              |
| Save, the editor's part without the engine                                     | 29 to 30 ms      | 45 ms              |
| Engine, release: parse and extract / serialize one changed block / write guard | 4 / 5.3 / 9.5 ms | 22.5 / 7.5 / 15 ms |

On Vite's production build (`vite preview`) with the same engine, the page opens in 0.75 s, and keys take 16 ms at p50 and 19 ms at p95. Why keys are slower there than on the dev build isn't known yet.

What keeps them there:

- **Keys.** The editor saves once typing pauses for 300 ms, and the page view writes the answer at once. Placing an answer redraws every block below the edit, whose spans moved, about 12 ms on this page, so saves between keys would hold up the keys. While typing, a key costs ProseMirror's walk over the page's blocks (about 4 ms) and code colours' scan (about 1 ms).
- **No styles that follow focus into the editor.** A rule that matches every element under a focused one, such as Tailwind's `group-focus-visible/…` (`:where(.group):focus-visible *`), makes WebKit restyle the whole editor on every key, 8 ms of each on this page. The window uses none; a variable the row sets on `:focus-visible` does the same for one element.
- **React parts render near the screen.** The editor's `BlockPortals` is lazy: a code block's toolbar, a date or an equation renders once its element is within a screen of the visible part of the page, all that arrive together in one update, and stays rendered. Until then a date or an equation shows its text. Rendering all 525 parts of this page at once takes about 350 ms of the open.
- A save's answer and an outside change set spans in one `AttrsStep`; lines, rows and cells ignore bookkeeping in their views; block decorations are kept and made again only for the blocks a change touched (`view/decorations.ts`); and code colours are reused by text, so a block that only became a new node isn't coloured again.

Where the open goes, on this page in the dev build: about 200 ms for the debug engine's parse behind the bridge (a few ms in release), 90 ms to read the tree and make the view (20 ms reading, 70 ms making the DOM of 37,000 nodes), then WebKit's style and layout of that DOM, about 450 ms each, before the first frame shows. Making the DOM smaller is what would take it further; each inline piece of a line is a `<span>` of its `origin` mark.

`content-visibility: auto` on the top-level blocks isn't used: in WebKit it makes every selection change cost about 130 ms on this page, as WebKit works out again which blocks are on screen.

### Big tables

A table renders only the rows near the visible part (`use-virtual-rows.ts`), and of each row only the cells of the columns near the visible part, plus the selected cell; the rest are one empty cell each side (`useShownColumns` in `TableView.tsx`). An imported tracker has 25 columns or more, and rendering all of each row as it scrolled in took most of a frame. Frames while scrolling a 1,427-row, 26-column table by 40 and by 300 px a frame, dev build in headless WebKit, three runs each:

| Scroll         | Before: p50 / p95 / worst, frames over 50 ms | After                    |
| -------------- | -------------------------------------------- | ------------------------ |
| 40 px a frame  | 21 / 31 / 72–85 ms, 4                        | 17 / 19–22 / 35–39 ms, 0 |
| 300 px a frame | 53 / 94–97 / 102–105 ms, 74–79               | 17 / 22 / 30–43 ms, 0    |

A cell's fading edge is a CSS mask, a costly paint in WebKit: with every column rendered, dropping the masks took the 40 px p50 from 21 to 17 ms. With the columns windowed, frames hold 60 fps with them, so they stay.

### Search

⌘K has budgets of its own on a workspace the size of a real Notion import, 7,000 pages:

```sh
KIOKU_PERF=1 pnpm e2e search-perf                                                    # ⌘K in the window
cargo test --release -p kioku --lib search_seven_thousand -- --ignored --nocapture   # the index's query
```

`KIOKU_SEARCH_WORKSPACE=<folder>` before the second runs its queries on a copy of a real workspace instead. It writes the index into that folder's local records, so point it at a copy, never the original.

| Check                                                                                | Measured      | Budget |
| ------------------------------------------------------------------------------------ | ------------- | ------ |
| Longest frame gap while a key's results are worked out, dev build in WebKit          | 21 to 36 ms   | 60 ms  |
| Key to the text matches, after the 80 ms pause and the debug index behind the bridge | 137 to 193 ms | 300 ms |
| Ranking 7,000 titles for one key, in WebKit, slowest of three                        | 1 ms          | 10 ms  |
| The index's query in release, two letters or more: generated pages / a real import   | 3–7 / 3–11 ms | 30 ms  |

What keeps it there: the window works out the list of pages once per file list, ranks titles over it (about 2 ms for 7,000 in WebKit), and makes rows with their breadcrumbs only for the results it shows, so a key never walks the tree for every page. `findNode` indexes each tree by path on its first lookup. The field shows each key at once, and the results follow through `useDeferredValue`.

### Opening a big workspace

The first open of a workspace builds its index from every page, which is most of the wait on a big one. The search bench above prints how long that takes, `indexing:`, for the generated pages or, with `KIOKU_SEARCH_WORKSPACE`, a copy of a real workspace; run it without `--release` for the debug build the app runs from source.

On a copy of a real 3 GB Notion import, 7,539 pages and rows, with the debug engine behind the dev bridge, Vite's dev build in headless WebKit and other work loading the machine (load average 5 to 8), from loading the window to the sidebar:

| Step                                                                  | First open | Index build |
| --------------------------------------------------------------------- | ---------- | ----------- |
| Before: pages read and parsed one at a time, dependencies unoptimised | 40.9 s     | 39.5 s      |
| Pages read and parsed on four threads                                 | 20.0 s     | 19.0 s      |
| Dependencies and the Markdown crate optimised in debug builds         | 7.3 s      | 6.1 s       |
| The next batch read while one is written                              | 6.4 s      | 5.2 s       |

The index build alone, in the bench without the bridge, takes 3.5 s; opening the same workspace again takes 1.4 s. Before, the screen said "Git may be waiting for permission" from 8 s on; now it says "Reading 7,539 pages…" with how many are done from the first second.

What keeps it there: parsing a page and writing it are split (`PageEntry::read` and `write_page` in `modules/index`), so the parsing of 256 pages runs on four threads while the batch before is written in the one transaction; the writes, mostly SQLite's full-text index, are what is left.
