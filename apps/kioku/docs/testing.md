# Testing

Kioku's tests come in a few kinds, each for one purpose, and run in three tiers: `check` after every change, `check:full` before a merge and `check:release` before a release. Each tier is one script that runs the tier below it first, prints each step's time and stops at the first failure. On an idle Mac `check` takes about a minute and `check:full` about eight.

| Kind                                         | What it holds                                                                                                                                                                                                 | When it runs                                                                                                     | Time on an idle Mac            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Typecheck, lint, format                      | types, module boundaries, the design tokens, and Prettier and rustfmt                                                                                                                                         | every tier                                                                                                       | well under a minute            |
| Doc links, `check:docs`                      | every relative link and anchor in the docs, specs and READMEs, the tests `behavior.md` cites by suite and title, `docs/` paths named in code, and no sentence stating a size token's px value beside its name | every tier                                                                                                       | a second                       |
| Unit tests, Vitest                           | core logic with a clear contract: parsing, merging, queries, filters, dates, ranking, tabs, diffs, and typing and block commands on the test editor                                                           | every tier                                                                                                       | well under a minute            |
| Rust tests, `cargo test --workspace`         | the commands on a temporary workspace, the Markdown engine, the bindings                                                                                                                                      | `check` when the branch changed something under `src-tauri/` or `crates/`, committed or not; `check:full` always | under a minute, plus compiling |
| Clippy, `-D warnings`                        | the whole Cargo workspace; the crates as idiomatic libraries, and the app with its explicit `return` allowed in its `[lints]`                                                                                 | with the Rust tests                                                                                              | seconds                        |
| The Markdown crate, `test:markdown`          | the engine alone: its corpus, writing rules and guard                                                                                                                                                         | when the crate changes; in a release build in `check:release`                                                    | seconds                        |
| e2e smoke, tagged `@smoke`                   | the core journeys, one test each, such as open, type and save, undo, the `/` menu, pages, databases, a board, versions, review, agents, search, Trash, the import                                             | `check`                                                                                                          | under a minute                 |
| e2e, the `app` project                       | every behavior a person sees and does, in WebKit against the real Rust commands                                                                                                                               | `check:full`                                                                                                     | about seven minutes            |
| Screenshots and budgets, `visual` and `perf` | the look, and timings on a quiet machine                                                                                                                                                                      | `check:release`                                                                                                  | a few minutes                  |
| The native checklist                         | what WebKit can't reach in the packaged app, by hand                                                                                                                                                          | `check:release`                                                                                                  | a quarter of an hour           |
| The dry run and real pages                   | the editor and the crate over a folder of real pages that stays outside the repository                                                                                                                        | by hand, after a change to saving                                                                                | minutes                        |

```sh
pnpm check                    # after every change
pnpm check:full               # before a merge
pnpm check:release            # before a release, then the native checklist

pnpm test                     # unit tests, Vitest
pnpm test:rust                # cargo test --workspace
pnpm test:markdown            # the Markdown crate's tests alone
pnpm e2e                      # every e2e suite
pnpm e2e tabs versions        # some suites, by file name
pnpm e2e database/            # the suites of one part of the app
pnpm e2e:smoke                # the core journeys
pnpm e2e:stress               # every e2e suite on a Mac kept busy on purpose
pnpm e2e:visual               # the look: screenshots and alignment
pnpm e2e:perf                 # the performance budgets
pnpm bench                    # what a person waits for on a big workspace, against budgets
pnpm notices                  # THIRD_PARTY_NOTICES.md written again, after a dependency changes
```

Run them in the app's folder. `scripts/check.ts` runs the tiers. There is no CI yet: it comes with Kioku's move to a repository of its own, where it runs `pnpm check:full` on macOS, since the e2e tests need WebKit. `KIOKU_E2E_WORKERS` sets how many WebKit windows the e2e tests run side by side, and `KIOKU_E2E_PORT` their ports: not 6000, which WebKit refuses, nor 7000, which macOS's AirPlay Receiver holds.

## What goes where

Cover the behavior that matters, not every line, component or combination. Core logic with a clear contract gets unit tests; behavior a person sees and does gets e2e tests, kept few and data-driven, such as one table of keys. Typing and editing that the test editor can drive, keys, Markdown shortcuts and the `/` menu, is a unit test; what needs the window, such as clicks, drags, block selection, menus and focus, is an e2e test. One behavior has one test: a second test of the same thing merges into the first.

A test is named by its observable behavior, `should …`, and says what it checks. A test of a Notion behavior says whether Kioku matches Notion, matches it as inferred, or differs from it on purpose, see [behavior](behavior.md#where-kioku-differs).

A test states a rule in the terms its callers use, so a refactor that keeps the behavior keeps the test as it is: no pixel sizes, popover coordinates, wording, timings or the arguments passed to a fake. A test that breaks in a refactor that keeps the behavior is a bad test. When better logic changes an expectation, update it and say why in the commit. Where something is on screen is checked only as a relation a person needs, such as a menu inside the window or the breadcrumb clear of the buttons, read again until it holds. The `visual` project is the one exception to "no pixel sizes", since the look is what it holds: its screenshots and its alignment checks, such as an icon centered on its text.

The smoke tests are ordinary e2e tests whose name ends in `@smoke`: one per core journey, such as saving typing, the `/` menu, dragging a block or backing up a version, so a suite whose surface holds several journeys, such as the blocks', has a few. Tag a test only when it covers a journey no other tagged test does; most tests stay untagged and run in `check:full`.

## The native checklist

WebKit in Playwright runs the window's code, not the packaged app. Before a release, build it (`pnpm build`), open a copy of a real workspace and check by hand what only the native app does:

- **Files from Finder.** Dragging images, a PDF and another file onto a page makes a block for each, saved beside the page, where the drop line showed.
- **A screenshot pasted.** ⌘V of a screenshot taken to the clipboard (⇧⌘⌃4) puts an image block at the caret, saved beside the page.
- **The menus.** Each item of the app's menus runs its command, and the shortcut it shows works. View's items say Show or Hide by what shows, Full Screen says Enter or Exit as the window goes in and out, Edit › Find opens Find in page and is off in text mode and outside a page, and Help's search finds menu items.
- **Autocorrect.** Typing "teh " in a page's text and title leaves it as typed while the Mac's Correct spelling automatically is on, and the word is underlined, as Notion's desktop app does.
- **YouTube.** An embedded video plays with sound and goes fullscreen.
- **PDFs.** A PDF block shows its pages in the viewer and scrolls through them.
- **Closing.** Closing the window, quitting with ⌘Q, Quit in the Dock and logging out leave the workspace as the app promises, its edits saved or made a version as the settings say, and the app opens it again as it was.

## Unit tests

Vitest runs `src/**/*.test.ts` in Node, beside the code they test: parsing, merging, queries, ranking, tabs, History's days, diffs, database filters and schema edits, and the editor's model, saving, outside changes and block operations. `npx vitest run --maxWorkers=2` keeps the machine responsive.

The editor's tests ask the Markdown crate itself, through its `json` example (`src/modules/editor/testing/crate-host.ts`), so a change to the crate or to what the editor sends needs nothing recorded. Vitest's global setup builds the example first, which is quick when the crate didn't change.

Block tests open a page in the editor as the app does (`testing/test-editor.ts`) and act as a person would: through the commands a block's React parts get, typing, and picking in the `/` menu. Then they read what the editor saved. They don't edit editor nodes directly, so a block can change how it keeps its settings without its tests changing.

## Rust tests

`cargo test --workspace` runs the app's tests and the crate's.

- **Commands.** A command's tests sit beside it and call it as a plain function on a temporary workspace. `modules/testing.rs` holds the shared helpers, such as writing a file the way the app does or as an agent's edit, and making a git call fail.
- **Bindings.** `export_bindings` keeps the generated bindings in step with the command table, and `export_bindings_of_the_engine` the editor's types of the Markdown crate's trees in step with the crate, see [commands](architecture/rust.md#commands). The other way, `registry-data.test.ts` keeps `kioku mcp`'s `blocks.gen.json` in step with the editor's blocks, see [blocks](blocks.md#the-fields).
- **Database files.** `src-tauri/src/modules/database/corpus/` holds `database.yaml` files the reader must take tolerantly, such as unknown keys or a bad view; the tests in `definition.rs` read each and check its diagnostics.
- **Queries** run over a copy of the [playground](../tests/playground/README.md) for relations, rollups, formulas and grouped queries, one copy shared by the tests that only read it.
- **Work counted.** Some tests count the work a change causes rather than time it, which holds under any load: a typing save runs at most a few git processes (`changes/commands.rs`), and `tests/e2e/database/database-signals.e2e.ts` and `tests/e2e/source-control/watcher.e2e.ts` record the window's calls to check that a write queries only the views and pages it touched.
- **The watcher on FSEvents.** `files::watcher::tests::watching` follows a real workspace through macOS's FSEvents, which a busy Mac delivers seconds late, so a test waits for what it expects rather than for a time, and one test stands in for a stalled FSEvents with a watcher that hears nothing, to prove the walk by stamps, see [the watcher checks that FSEvents keeps up](decisions/the-watcher-checks-it-keeps-up.md). They wait seconds for silence too, so the checks skip them in the suite and run them in a process of their own, one at a time, `check` only when the branch changed the `files` module.
- **Crashes and two writers.** `pages/apply/durability.rs` runs `apply` in processes of its own, as the app and `kioku mcp` run: two writers on one page lose nothing, in the normal run, and `cargo test -p kioku --lib crash_mid_write -- --ignored --nocapture` kills a writing process dozens of times and checks every file is whole and the workspace opens again with its index current.
- **Timings** in Rust tests hold only in a release build (`cargo test --release`), since a debug build beside other work takes several times as long; the default run checks the result and prints the time.
- **The Markdown crate.** Its corpus, writing rules and write guard are tested in `crates/kioku-markdown/tests/`, see [its README](../crates/kioku-markdown/README.md#tests).
- **The specs.** Each crate's `tests/spec.rs` checks every example of its `SPEC.md` and `COMPATIBILITY.md` by its anchor, so a spec and its crate can't drift apart. `src-tauri/src/modules/database/spec_views.rs` runs the format's [views](../crates/kioku-format/views/README.md), each with the rows it must show, through the database engine.

## e2e tests

The e2e tests in `tests/e2e/` run in WebKit, like the app's WKWebView, against the real Rust commands through the dev bridge. Playwright builds the debug binary and starts the bridge and Vite. `KIOKU_E2E_PORT` sets Vite's port, 1462 by default; the bridge takes the next one and the Notion API stand-in the one after, so parallel checkouts each pick a free base. The first build takes a few minutes. Results and traces of failed tests go to `.local/e2e/results`.

Each test gets a fresh workspace from `test` in `tests/e2e/test.ts`: a temporary copy of a fixture or the playground as a git repository with one version. Each worker makes that repository once per fixture and copies it, `.git` included, so no state passes between tests and none waits for git. A test plays another app by writing files in the folder directly, and an agent through the real `kioku mcp`. `invoke` calls a Rust command through the bridge as the web build does. Each test's browser context has its own settings file, which `deviceSettings` reads and `presetDeviceSetting` fills before the window opens, and the run's records go to a folder of its own, `KIOKU_STATE_DIR`, never the developer's Application Support. Vite serves the window under its development [content security policy](decisions/content-security-policy.md), and a test fails on anything the policy refuses, and on an error the window throws or a promise it leaves rejected that nothing catches, but for the few `HARMLESS` names with their reasons.

| Fixture                            | What it is                                                                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/e2e/fixtures/basic`         | a few pages, a reading list database and a daily template, for most suites                                                                                |
| `tests/e2e/fixtures/notion-export` | a small made-up export in Notion's format, for the importer's Rust and e2e tests                                                                          |
| `tests/e2e/fixtures/notion-api`    | a made-up workspace as Notion's API answers it, for the API import's Rust tests, whose output is `kioku-interop`'s `notion/api/golden/`, and its e2e test |
| `tests/e2e/fixtures/visual`        | a page with one of each block and a database with a table, board, list and gallery, for the screenshots                                                   |
| `tests/e2e/fixtures/paste`         | made-up text in the HTML a browser copies from a Wikipedia article and a GitHub README, for pasting from other apps                                       |

Fixtures are made up: no real notes, names, emails, secrets or recordings of a real Notion workspace. Checks over real pages, such as the dry run, read a folder outside the repository.

The [playground](../tests/playground/README.md) is a workspace with one of everything Kioku reads, every block, property type and layout, a database of 1,500 rows and the file and frontmatter edge cases, for trying a change by hand. It is also the shared fixture of the suites that need more than `basic`, through the `playground` fixture, and of the Rust query tests. Both copy it without `Inventory/`, its 1,500 rows, so each test stays fast; `createWorkspace('playground', { inventory: true })` includes them for a test of the big database. `workspace::examples` checks that it and the tour a new workspace starts with read as written, and `tour.e2e.ts` walks the tour in the app.

Each suite holds one surface, such as `tabs`, `versions` or `templates`, in the folder of the part of the app it belongs to: `editor/`, `database/`, `source-control/`, `pages/` or `shell/`, as in `src/modules`. `pnpm e2e <name>` runs the suites whose path holds the name, a folder or a suite. Suites import the shared fixtures and helpers from `tests/e2e/test.ts`, which gathers them from `tests/e2e/support/`, one file per concern, and the screenshots are in `tests/e2e/visual.e2e.ts`. [Behavior](behavior.md) lists the Notion behaviors the app keeps, with the test holding each.

### Projects

`playwright.config.ts` has three projects, all in WebKit:

- **`app`**, `pnpm e2e`: behavior. What it checks holds on a loaded machine.
- **`visual`**, `pnpm e2e:visual`: the look, tagged `@visual`: the screenshots, and tests of alignment and spacing kept beside the behavior they belong to.
- **`perf`**, `pnpm e2e:perf`: the budgets, tagged `@perf`, run on a quiet machine. A test tagged `@budget` runs in both: in `perf` its `expect` takes the budget through `budget(ms)` from `tests/e2e/test.ts`, in `app` the usual timeout, so the default run checks that the thing happens and `perf` how fast.

### Writing a sturdy e2e test

The suites share one debug build of the Rust side and Vite's unbundled dev build, several windows at a time, often beside other work. So:

- **Wait on what the person would see**, with Playwright's auto-waiting `expect`, and `expect.poll` for files and for where things are on screen, read again with `box()` on each try, since layout settles after a resize, an open or a scroll. The timeouts are generous in the config; a test that writes hundreds of files says so with `test.slow()`.
- **No fixed sleeps.** Lint refuses `waitForTimeout` and a sleep outside the `@perf` suites. To check that something was _not_ written, or to act after a write, wait first for a sign that it would have been by now: a later write that lands, the text the page shows once it has read the file, or `settled(page)` from `tests/e2e/test.ts`. It runs a timer in the window longer than the window's own short timers, then waits for the window's `whenIdle` (`src/lib/idle.ts`), which in a development build holds while a write, a save, a read of a file again, the change list or an editor's typing is on its way, or while an event Rust sent before answering a call hasn't arrived, so it never returns between two links of a chain. A sleep, or a check that is true from the start, passes early on a slow run.
- **No timing budgets in `app`.** A check of how fast belongs in `perf`, through `budget()` or a `@perf` suite.
- **Act after the redraw.** A control shown on hover is clicked through `clickOnHover`, which hovers again until the click lands (lint refuses a `click()` on a locator hovered earlier in the block, or right after any `hover()`), and a step that a write redraws waits for that write first, since a save's answer or a re-sorted list can hide a menu or a card under the pointer.
- **Point as a person does.** Playwright's WebKit reports every pointer move with no movement, which Base UI's menus and selects take for content moving under a still pointer and ignore, so their rows never highlight under `hover()` or `mouse.move()` alone. A test of a row under the pointer moves there with `pointAt`, which ends the move with a real pointer's movement.
- **Something brief**, such as the tint an agent's edit leaves for a moment, is recorded by the window as it happens (a `MutationObserver`, `recordAttribute`) and read afterwards, rather than caught in passing.
- **The shared steps hold under load.** ⌘K opens through `openPalette`, which presses it again until its field has the keys and types the query again until it stays; a pick from a popup a write can draw again goes through `pick`, which opens and picks again until the pick shows; a drag through `drag`, which lets go once the drop line shows. An order the app leaves to timing, such as an agent's edit before the save of typing, is pinned with `holdCalls`, which holds a command's calls until the test releases them.
- **Load shows what timing hides.** `pnpm e2e:stress` runs the `app` project with a thread spinning on every core and a window more than usual, and takes Playwright's arguments, such as suites by name or `--repeat-each 3`. Run it after changing a test's waits or the window's timing, and on a test that failed once in `check:full`: a test that fails there fails for a reason, in the test or the app.
- **Share setup only where cases can't touch each other.** The keyboard cases share one workspace and window per worker, each on a page of its own; the cases that rename the page get their own. A window a suite opens itself is watched by `guard(page)`, as the `page` fixture's is, and checked after each test.
- **Nothing moves.** A switch, a hover or an open that should leave the layout alone is checked with `expectStill` from `tests/e2e/support/layout.ts`, which reads the boxes of the parts around it before and after, and `expectStillWhile` for a sequence, such as hovers over a row of buttons: a moved edge fails with the part, the edge and the distance.
- **Sizes are asserted once.** How tall controls, fields and rows are in each place, at each Interface size and at each of the Mac's sidebar sizes, lives in `tests/e2e/shell/sizes.e2e.ts`, which compares parts with the tokens of their place rather than with pixels. Another test checks what a person does and leaves sizes to it.
- **Ask Rust for its rules.** A page's file comes from `workspace.pathOf(title)`, never a copy of how files are named, and a drag ends on its target's box from `box()`, which throws when the element isn't on screen, rather than a fixed distance from where it started.

### The editor

The editor's typing behavior that needs no window, Enter, Backspace and Tab at a line's edges, the Markdown shortcuts and the turn-into keys, is unit tests on the test editor in `src/modules/editor/ops/typing.test.ts`. `tests/e2e/editor/editor-feel.e2e.ts` holds the rest of Notion's editor behavior, what needs clicks, drags, block selection or menus, by the checklist's ids. `tests/e2e/editor/keyboard.e2e.ts` holds the keys as a table: one case per block, key and caret position, each the page's text before, the keys, and the text after with `X` typed where the caret ended, or the block left selected, the title or the page that opened. A new key behavior is a row there, not a test of its own. Tests that write toggles use `toggle()` in `tests/e2e/test.ts`, which writes `:::toggle Title` … `:::`. The editor behavior checklist runs with:

```sh
pnpm e2e editor/
pnpm vitest run src/modules/editor
```

### Screenshots

`tests/e2e/visual.e2e.ts` keeps the look from drifting: screenshots of the surfaces that share the library's tokens and page content's scale, such as a page with each block, top and end, a table and Settings in light and dark, the other layouts, the menus, the side peek, ⌘K, Trash and Versions. Each is compared with its image in `tests/e2e/visual.e2e.ts-snapshots/` at 1440 × 900 and a device scale of 1. A window may differ in a few pixels and a menu or dialog in a small share of its own, enough for font rendering and too little for a row 2px taller or a menu 4px wider. The window's clock is fixed so pages read "Edited just now", History's times are masked, and a shot waits for the parts that load after the page: KaTeX, code colors and images.

The images belong to macOS and WebKit, `-webkit-darwin.png`; emoji and fonts can change between macOS releases. After a change to the look that is meant, run the suite, look at the diffs in `.local/e2e/results`, then write the new images and commit them with the change, saying in the commit what changed:

```sh
pnpm e2e:visual                       # compare
pnpm e2e:visual --update-snapshots    # write the images again
```

A failure that isn't a change you made is drift: find the surface that no longer takes its size from the scales.

## The dry run

The dry run saves every page of a folder through the editor's `KernelEditorCx` with the crate's real answers: untouched, one character at the deepest line, a block moved, a list moved out of its item, a to-do checked and two Turn intos, each read back. An untouched page must save byte for byte, and each edit change only its own lines. It prints counts, failures by cause and timings. The pages stay outside the repository:

```sh
cargo build --release --example json -p kioku-markdown
KIOKU_PAGES=/path/to/workspace pnpm vitest run src/modules/editor/testing/dry-run.test.ts
```

`src/modules/editor/testing/edits-fuzz.test.ts` goes on from there: it makes random edits, seeded, on the repository's own pages, as a person does with typing, Enter, Backspace, Tab, Turn into, drags, pastes and deletes, and every one must save with every word on the page. `KIOKU_FUZZ_CASES=2500` runs more of them and `KIOKU_FUZZ_SEED` other ones.

The crate has the same checks for its parse and serializer, see [its README](../crates/kioku-markdown/README.md#tests).

## Performance

Budgets are tests run on demand, since timings are noisy while other work runs. Each prints what it measured and fails above its budget, which is set from the slowest of several runs with headroom. The budgets live in the tests themselves.

```sh
pnpm e2e:perf perf                                                             # open, type in and save a very long page
pnpm e2e:perf search-perf                                                      # ⌘K on a workspace the size of a real Notion import
pnpm e2e:perf watcher agents                                                   # a write outside showing in the window
cargo test --release -p kioku-markdown --test budgets -- --ignored --nocapture # the engine on the long page
cargo test --release -p kioku --lib twenty_thousand_pages -- --ignored --nocapture   # a 20,000-page workspace: first open, search and a 10,000-row database's queries
cargo test --release -p kioku --lib search_seven_thousand -- --ignored --nocapture   # the index's query and first build
```

`KIOKU_SEARCH_WORKSPACE=<folder>` before the last runs its queries on a copy of a real workspace instead. It writes the index into that folder's local records, so point it at a copy, never the original.

### The benchmark

`pnpm bench` times what a person waits for on a workspace the size of a real life planner, from the input event to the frame that shows the result: opening a short page and one of 2,000 blocks, switching tabs, opening databases of 1,000, 2,000 and 10,000 rows, scrolling, filtering and sorting the 2,000 and the 10,000, typing, ⌘K's first result, the menus, the side peek, a new row, a database made in a page and the window's start. It prints a table of each scenario's median of several runs beside its budget, or for a scroll the 95th percentile of its frames, and fails on one over it; `KIOKU_BENCH_ONLY=database,menus` runs some parts.

It is not in a check tier, since its timings need a quiet Mac. Run it, with nothing else at work, before merging a change to how pages, tables, ⌘K or menus render, or to Rust's index and queries, and compare with the last run's table, which `.local/bench/` keeps.

The budgets are what a person still feels as instant:

| Budget | For                                                     | Why                                                                                |
| ------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 16 ms  | a key in a page or a cell                               | one frame at 60 Hz: a key that misses it shows late under the next                 |
| 17 ms  | each frame of a scroll                                  | a frame on time; a dropped one reads as a stutter                                  |
| 50 ms  | a menu, a popup, a picker, ⌘K's results for a key       | it follows the hand, as a native menu does                                         |
| 100 ms | a click's result: a page, a tab, a filter, a sort, New  | under a tenth of a second a result reads as caused by the click, past it as a wait |
| 300 ms | opening something big: a long page, a database, a board | the most a screen may take before it needs to say it is working                    |
| 1 s    | the window's start to its last page                     | a launch, which a person expects to take a moment                                  |

- **The build is the shipped one.** `playwright.bench.config.ts` runs the window's release bundle, kept with `whenIdle` through `VITE_KIOKU_BENCH`, so each scenario starts on a quiet window, and the Rust side in the `bench-bridge` profile: the release build's optimizations with `debug_assertions`, since `kioku serve` exists only there. `KIOKU_TRACE_TIMING=1` prints `common::timing`'s laps in it.
- **The workspace is generated.** `tests/bench/workspace.ts` writes the same made-up workspace on every run: notes in folders, long journal pages, databases with relations, rollups, formulas and several views, and photos. It has a long history, thousands of versions after a first one of nearly everything, as a workspace used for years has, with pages made and renamed along the way, and its objects are loose, as Kioku's versions leave them until git's gc packs them, so what grows with a history and a repository's size shows: a page's history, a version opened from it and a version saved. A run works on a clone of it under `.local/bench/` and deletes the clone at the end.
- **What WebKit can't say.** Playwright's WebKit stands in for the app's WKWebView, and its calls go through the bridge over HTTP rather than Tauri's IPC: a call Rust answers at once takes 5 to 20 ms there, against about a millisecond in Chrome, and actions that wait on calls one after another, such as the side peek, read high by that much each; frame times follow WebKit's own timer rather than the display's. Playwright's WebKit also lacks `margin-trim`, by which Tailwind tells an older Safari, so its fallback rule that sets every `--tw-*` variable on every element applies there and not in the app: style for a large DOM change, such as a table's rows, costs about two thirds more than in the WKWebView, and the benchmark reads high on whatever renders much.

### Timing an action

`scripts/time-action.ts` times one action on a big workspace through the real Rust commands, as the window calls them, with what the window reads after it. It clones the workspace, a git repository, into `.local/`, runs the debug build's bridge on the clone with `KIOKU_TRACE_TIMING`, under which `common::timing`'s laps print each step's time, and deletes the clone at the end. The workspace is named only by its argument or `KIOKU_TIMING_WORKSPACE`, so no personal path or page lands in the repository. An action is an entry of its `ACTIONS`; a step worth timing gets a lap where it runs.

```sh
node scripts/time-action.ts <workspace> move <page> <folder> [--rounds 2] [--port 1470]
node scripts/time-action.ts <workspace>          # lists every action and what it takes
```

`--release` times the bridge built as the benchmark's is, with the release build's optimizations, rather than the debug build, which beside other work reads several times as long; `--binary <kioku>` runs a build kept from before a change, to time the two on the same workspace.

The actions are the day-to-day ones: launching cold and with the index, opening a page with its view blocks, a database's view and scrolling it, a sort and a filter, typing and its undo, search per key, a new page, a new row and Database - Inline, a rename that links follow, a delete with its undo and Trash, a version, a page's history with its versions opened, Home and a move. The clone's git index is refreshed after cloning, as a version leaves the person's, since a fresh clone's makes every `git status` read the files it wrote in the same second again, many times as long on a big workspace.

What the person waits for in the window, from the key or click until the screen shows the result, is timed in WebKit on the same clone through the dev bridge and Vite, as the e2e suites run: the time-action numbers are Rust's share of it. The targets: under 100 ms for a key or a click that changes what shows, under about 300 ms to open something, and feedback for anything longer, without blocking typing.

### What keeps the editor fast

- **Keys.** The editor saves once typing pauses, and the page writes the answer at once. Placing an answer redraws the blocks whose spans moved, so saves between keys would hold up the keys.
- **No styles that follow focus into the editor.** A rule that matches every element under a focused one, such as Tailwind's `group-focus-visible/…` (`:where(.group):focus-visible *`), makes WebKit restyle the whole editor on every key. The window uses none; a variable the row sets on `:focus-visible` does the same for one element.
- **React parts render near the screen.** The editor's `BlockPortals` is lazy: a code block's toolbar, a date or an equation renders once its element is within a screen of the visible part of the page, all that arrive together in one update, and stays rendered. Until then a date or an equation shows its text.
- **The outline follows headings, not keys.** The page's headings are read again only for the top-level blocks a change touched, and stay the same list while no heading's level, text or order changes, so a table of contents and the page panel's Contents redraw only for a heading, and only its row.
- **Small steps.** A save's answer and an outside change set spans in one `AttrsStep`; lines, rows and cells ignore bookkeeping in their views; block decorations are made again only for the blocks a change touched; and code colors are reused by text.
- **No `content-visibility: auto`** on the top-level blocks: in WebKit it makes every selection change cost as much as working out again which blocks are on screen.

Most of a long page's open is WebKit's style and layout of its DOM, so making the DOM smaller is what would take it further; each inline piece of a line is a `<span>` of its `origin` mark.

### What keeps big tables fast

A table renders only the rows near the visible part, and of each row only the cells of the columns near the visible part plus the selected cell, so an imported tracker with dozens of columns scrolls at 60 fps. A cell's fading edge is a CSS mask, a costly paint in WebKit, affordable only because the columns are windowed.

### What keeps search fast

The window works out the list of pages once per file list, ranks titles over it, and makes rows with their breadcrumbs only for the results it shows, so a key never walks the tree for every page. The field shows each key at once, and the results follow through `useDeferredValue`. Text matches come from the index once typing pauses.

### What keeps opening a big workspace fast

The first open builds the index from every page. Parsing and writing are split (`PageEntry::read` and `write_page` in `modules/index`), so a batch of pages is parsed on several threads while the batch before is written and committed, and the writes, mostly SQLite's full-text index, are what is left. Debug builds optimize the dependencies and the Markdown crate, so the app run from source opens a big workspace several times faster. The opening screen says how many pages it reads and how far it got.
