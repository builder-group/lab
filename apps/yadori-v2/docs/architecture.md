# Architecture

Yadori is a local desktop app for designing a van's wiring and plumbing. You drag real parts onto a canvas, draw connections with cable and hose rolls, and keep a parts list and budget. Checks and suggestions come from deterministic analysis. Agents connect from outside over MCP and a CLI; there is no chat in the app.

## Layers

| Layer | Lives in | Owns |
| --- | --- | --- |
| Core | `crates/core` (Rust, no Tauri, no I/O) | Project and pack types, validation, analysis, suggestions, simulation, materials plan |
| Core in the browser | `crates/core-wasm` | A thin JSON boundary over the core, compiled to WebAssembly |
| Host | `src-tauri` | Files, packs on disk, CLI, MCP server, native menus |
| App | `src` (React) | Canvas, editing, undo, selection, panels |
| Catalog | `packs/` plus the user's pack folder | Parts, drawings, port kinds, tables and rules, all as data |

The app calls the core through WebAssembly, and the CLI links the same crate natively. **Why WebAssembly over Tauri commands:** the calls are synchronous, there is one code path, and the real app can run and be tested in a plain browser. File access goes through a small host interface with a browser implementation for tests.

## Project file

A project is one JSON file, `*.yadori`, with `format: "yadori.project/1"`. Rust types in `crates/core` are the source of truth, and TypeScript types are generated from them.

- `parts`: everything in this project, keyed by ID. Each holds a pinned copy of its definition, so a project opens without its pack, plus `origin` (pack and version), `extraQuantity`, and purchase facts: status `needed | ordered | bought`, and price paid. A part with no placement, such as insulation, appears only in the parts list.
- `canvases`: the project's editors, each `{ id, name, kind }`. The first kind is `connections`, for anything wired or piped. The parts list belongs to the project and spans all canvases, so a later kind, such as an extrusion editor, adds a canvas and not a new parts list.
- `placements`: a part on a canvas, in millimetres. `canvasId`, `partId`, `x`, `y`, `rotation` (quarter turns), `frameId`, `groupId`, `label`, and `order`, back to front. `x` and `y` are canvas coordinates, also inside a frame. A part's quantity counts its placements across all canvases.
- `frames`: named rectangles on a canvas that contain placements. `canvasId`, `name`, `x`, `y`, `width`, `height`, `groupId`, and `parentId` for the frame it sits in. `isRealSize` says drawn distances inside it mean real distances.
- `groups`: named sets of placements and frames, with `parentId` for the group it sits in. Membership is the `groupId` on each member.
- `runs`: one physical cable or hose on a canvas. `canvasId`, `materialId` (a part, or null for undecided), `route` points in millimetres, `length` as `{ metres, status: "drawn" | "confirmed", by }`, `extraMetres`, `conductors` (pairs of port references, so a two-core cable is one run with two conductors), and optional installation `conditions`.
- `joints`: two ports joined with no cable, such as a fuse bolted to a battery terminal.
- `notes`: text on a canvas, with its `canvasId`.
- `scenario`: simulation inputs: `on` for loads, chargers and available sources, and `open` for opened switches and breakers.
- `dismissed`: by finding instance key, `{ by: "person" | "agent", reason, against }`. A dismissed finding stays visible as dismissed, and reopens when it no longer reads as it did: see [checks.md](checks.md#dismissed-checks-reopen). An agent's dismissal of an error is only a proposal: see [agents.md](agents.md#who-did-it).
- `conditions`: installation conditions stated for the whole project, as facts. The checks read them as if stated on every run, and a run's own win.

Everything but `canvases` is keyed by ID in a sorted map, so saved files diff cleanly. Coordinates are millimetres everywhere. One canvas unit is one millimetre. A run's or joint's ports must be on its canvas, so a connection doesn't cross canvases.

### Unknowns

Every fact can be unknown, and unknown is never a default number. A part's look says how much is known, derived from its data:

| Known | Canvas shows | Scale |
| --- | --- | --- |
| Drawing and size | The SVG at true size | True |
| Size, no drawing | A plain box at true size with the name, plus the image inside if there is one | True |
| Drawing, no size | The SVG inside a dashed box of a fixed marked size, with "size unknown" | Not real |
| Image, no size | A dashed box of a fixed marked size with the image inside and "size unknown" | Not real |
| Neither | A dashed box of a fixed marked size with the name and "size unknown" | Not real |

A dashed box never passes as real scale, and any measurement touching it is not verified. A part can keep a `referenceImage`, the photo its drawing was made from, shown beside the drawing in the right panel so it can be compared. Images are stored with the part: a person's own images are embedded in the project file, and a pack's parts store a link. Totals say when they are incomplete. A drawn length is always an estimate, measured from the route anywhere on the canvas. Length-based checks answer "not verified" until a length is confirmed, even though the drawn length is used for the materials estimate.

## Part definitions

A part is a record with optional sections. This gives a part features by composition without a game-style entity component system: a pump has a body, power ports, water ports and two behaviours; insulation has only a unit and a price.

- Identity: `id`, `name`, `brand`, `model`, `category`, `links`.
- `unit`: `piece | m | m2 | kg`.
- `body`: width, height and depth in millimetres, or null.
- `artSvg`: the drawing's text, embedded when a part is pinned to a project. The canvas uses it when the pack isn't loaded.
- `art`: path to an SVG in the pack, or null. A simplified, flat drawing that makes the product recognisable and doesn't imitate a photo. Its view box is in millimetres and matches the body when the size is known. It holds no port positions and no logos. Agents draw these from a product image, so nearly every part can have one.
- `ports`: `id`, `name`, `kind` (from the pack's port kinds), `x`, `y` in millimetres from the body's top-left, and optional facts such as a stud size.
- `behaviours`: a list of `{ type, facts }` such as `battery`, `load`, `fuse`, `breaker`, `switch`, `busbar`, `converter`, `inverter-charger`, `solar-panel`, `mppt`, `shunt`, `pump`, `tank`, `valve`, `filter`, `outlet`, `boiler`, `manifold`, `fitting`. A behaviour type the core does not know survives loading and saving but is not analysed, and is reported as not verified.
- `material`: for what you draw with: `kind` (`cable | hose | ...`), roll lengths, and facts such as cross-section or inner diameter.
- `price`: amount, currency, date, link.
- `priceHistory`: dated observations of `{ amount, currency, date, seller, link, recordedBy }`, where `recordedBy` is `person`, `agent`, or `research` in a pack. It holds only what was recorded. Agents and people add to it through a normal command, and the app itself never fetches prices, so it stays offline.
- `facts` hold `{ value, unit, source, by }`, or `null` when unknown. `by` is `person` or `agent` on what was stated in this project, and left out on what came with the part. `sources` holds each source's title, link, date and access level.

## Packs

A pack is a versioned folder, described in [packs.md](packs.md): `pack.json` (`id`, `version`, `name`, licence, the packs it `requires`), `port-kinds.json` (domains, each naming the analysis module that checks it, and kinds), `parts/*.json`, `art/*.svg`, `tables/*.json`, `rules/*.json`. Packs load at runtime from the app's bundled `packs/` and from the user's pack folder, and `yadori pack validate` checks one.

**Any kind of connection.** Port kinds and domains are pack data, not core enums. A pack can add communication (VE.Direct, VE.Can), diesel for a heater, gas, exhaust or anything else, and the canvas, ports, compatibility, rolls, parts list and budget all work for it at once. A domain without an analysis module draws and counts normally, and its checks answer "not verified". Nothing in the canvas, the project file or the materials plan names electricity or water.

**How much the core knows.** The core knows generic structure: graphs of ports, stock allocation, findings and units. It also has two analysis modules, `electrical` and `fluid`, because physics is code. They live in `analysis/electrical.rs` with its folder, and `analysis/fluid.rs`. Rules are data on top of a fixed set of check types: a rule picks a type and gives it parameters, a table, a severity, a source and its wording. A pack can add any rule of an existing type without an app update; a new type of check needs a new core version. There is no scripting language in packs, because a check people trust has to be inspectable and testable.

Every rule has an `id`, a `source` and a `severity`. A rule whose input is missing gives "not verified", not a pass.

## Analysis

`analyze(project, packs) -> analysis` is a pure function. It runs after each finished edit, not during a drag. It returns:

- `looks`: each part's look and `isTrueScale`, so the canvas, the panels and agents share one answer. `partLook` gives the same answer for a catalog part.
- `findings`: `ruleId`, `instanceKey`, `severity` (`error | warning | info | not-verified`), `title`, `summary`, the `working`, `source`, `fix`, `choices`, `toDo`, `guideId`, and the placements and runs it concerns. A `fix` is ordinary edit commands. A fix is a description, so applying it is a normal edit with Undo. See [checks.md](checks.md).
- `rows`: the open findings once per problem, in their order, with what repeats folded into one row.
- `suggestions`: wire sizes and fuse ratings with their working. A value a person picked by hand is never overwritten.
- `flows`: per run, current or water flow for the current scenario, voltage at each port, the state of each device, and how each network solved.
- `notCovered`: what the checks don't look at, and which standard does.
- `notConnected`: what nothing is on yet, in every domain. A person may still be drawing it, so it's no fault and no question.
- `statedByAgent`: each fact, condition or confirmed length an agent stated, as stated and not as a part's own sourced fact.
- `fixParts`: by part ID, what a fix's `part.add` brings, once however many fixes bring it.
- `materials`: parts-list lines and the roll plan.
- `budget`: known total, what is bought, and whether the total is complete.

The wording never says a system is safe. The app says to have a qualified person check the installation.

**Open, in layers.** Every number can be explained, and nothing explains itself until asked. A value on the canvas or panel is the first layer. Its question mark gives one plain sentence and the deciding number. "Show working" gives the inputs, the formula with this project's numbers, which test decided, and the source. The Guide is the last layer: articles on each formula and method with links to sources, stored as Markdown in packs under `guide/` and referenced by stable formula and rule IDs, so they work offline and a pack can add them. Opening one from a working shows that article beside the canvas with this project's numbers. Analysis results carry all of this as data, so the app, the CLI and agents give the same explanation. The checks view also lists what the checks do not cover and which standard does.

**Rolls.** One run cannot be made from leftovers. Runs are assigned to rolls of their material by first-fit decreasing, so three 6 m runs on 10 m rolls take three rolls. A run longer than any roll is a finding.

**Check accuracy.** `crates/core/tests/accuracy` holds known-good and known-bad systems with expected findings, written from the sources by someone other than the rule's author. It reports missed problems, false alarms and "not verified" separately, per rule. The target is at least 95% correct with zero missed `error` rules.

## Editing

All edits are named commands applied by pure functions in `src/modules/project`. Undo keeps immutable snapshots. People and agents use the same commands, so anything an agent does appears live and undoes in one step. `ProjectCx` owns the document, following the `Cx` pattern. Selection, tool and camera state live outside the document, so they never enter Undo. Adding a part to the parts list (`part.add`) and placing a part already on it (`placement.add`) are separate commands; adding from the catalog, by pressing a part or dragging it out, runs both as one edit. A part added to the list alone asks for one with `extraQuantity`, and placing it takes one from there, so the quantity doesn't grow. `part.edit` changes what's known about a part in this project, such as its name, price or size, and `part.setFact` states a behaviour's fact, such as the rating of the fuse fitted. A drag is a gesture: its commands make one Undo step, and analysis waits for the end. Esc, or the system taking the pointer away, puts it back with no edit.

## Canvas

SVG in the DOM, with one transformed world group in millimetres. **Why SVG:** the scene is hundreds of parts, not tens of thousands, and text and drawings stay crisp at any zoom. Target: 60 fps panning with 500 placements and 1,000 runs, with real drawings.

- **Three layers, one camera.** The drawing, an overlay for selection, ports and guides, and an HTML layer for labels and pins. The last two work in millimetres times zoom, so they keep one size on screen and panning never renders them.
- **Pointer events land on the stage** and are hit tested by geometry, with ports first. The browser never hit tests the drawing.
- **Drawings are rasters** per zoom bucket, one per drawing and made when idle, because a drawing has up to a few hundred shapes. Below 40 px wide the raster leaves out `detail`. Parts over 220 px wide on screen and in view also draw the live SVG.
- **A heavy view moves as one composited layer.** Above 240 things to redraw, panning and zooming move the layer, which extends past the viewport, and it is redrawn when the camera rests or runs past what it covers. Fewer than that, it redraws every frame and stays crisp.
- **A drag updates only what moved** directly in the DOM, and commits as one Undo step at the end.

**One pass places what the board says.** `layoutBoard` in `board-layout.ts` works in screen pixels: frame titles, part names, what's beneath a part, sizes on connections, against grids of parts and of lines. A `LayoutMemory` holds where each label stood. A pass first gives each label its spot back if nothing new lies there, which is a lookup per label, and only searches for those left over, so one after an edit costs about what one label costs. There's one layout per board, in `BoardLayouts` on the canvas's context. It runs when the scene, the zoom or the lanes change, so not during a drag, which moves the DOM directly, and panning only asks which sizes are near the screen. Marks of checks come after it and keep off what it placed. `e2e/layout.e2e.ts` counts what labels lie on, on `fixtures/large-van.yadori` and a system built with `a`, a word and Enter.

Connections are drawn directly from port to port, or with a roll held from the sidebar. Drawn with none, a connection is undecided until its material is chosen. Routes are square with draggable bends, and only the segment at a moved port stretches. A new route goes around the parts and notes when its plain shape would cross one, searching the lines along the edges of what's near its ends (`route-around.ts`). Only 4 mm around a part is a wall: the rest of its clearance and other parts' names cost more per millimetre, so a narrow gap isn't closed off and a route doesn't go around a whole row for it. It only runs when a route is made or Reroute is asked for, so a route never shifts by itself and a person's bends stay. Everything is in `src/modules/canvas`, and `src/modules/shell` owns the window and the part drag contract.

## The Mac window

The front end owns the project, and says what's true through the host's window bridge. `src-tauri/src/app/document.rs` and `menu.rs` turn that into what the system expects of a document app.

- **Files from Finder.** `fileAssociations` declares `.yadori`. A double click reaches `RunEvent::Opened`, at launch or while running. A file asked for before the front end listens waits for it. `yadori van.yadori` opens the same way.
- **Title and edited state.** The system's title and the dot in the close button follow the document, and the title bar shows the name, as the window's own title is hidden behind it.
- **Menu.** Keys are real accelerators. The web view hears a key first and takes it when it acts on it, and a field keeps what's typed, so a key runs one thing. Enabled states and the names on Undo and Redo follow the front end. Open Recent lives in the app's data folder.
- **Unsaved work.** Closing, Quit, New, Open, a file from Finder and Revert ask first. Quit from the Dock and a system shutdown ask too: AppKit asks the app first, through `applicationShouldTerminate`, which `crates/macos` adds to the window framework's delegate.
- **Copies of unsaved work.** While a project has unsaved changes, `RecoveryCx` keeps a copy in the app's data folder every 5 s, if something changed, so a crash or a killed process costs at most that. Each running app holds a lock on its own copy's name, which the system lets go of however the app ends, so a copy whose lock is free is one nobody is working on. The next launch offers each of those, one at a time: Restore brings it back as unsaved changes to its own file, and Discard removes it. Saving or discarding the work removes the window's own copy. A copy never writes to the person's file: that stays theirs to ask for, with Save. `YADORI_RECOVERY_DIR` overrides the folder, for tests.
- **Saving.** A save goes to a uniquely named file in the same folder, reaches the disk, moves over the old name in one step, and the folder reaches the disk too, so power going at any moment leaves the old file or the whole new one. Saves run one at a time, in the order asked for.
- **Material.** The window has a glass material on macOS 26 and later, and the sidebar shows it through its translucency. Without it, the sidebar is its plain colour.

## What a file can do

A `.yadori` file can come from a stranger, so everything in it is input and nothing in it runs.

- **Drawings.** `crates/core/src/validate/drawing-vocabulary.json` lists the elements and attributes a drawing may hold, and `validate/art.rs` refuses anything else when a project or pack loads, along with processing instructions, comments, a doctype, and any link or `url()` leaving the drawing. These read differently to an XML parser and an HTML one, which is why they can't just pass through.
- **Drawing it.** The canvas reads the same list and builds a new tree from what's on it, node by node, so no markup is parsed again. Elsewhere a drawing is only ever an image, which can't run anything.
- **Strings.** Names, notes and labels reach the page as text. A link opens only as `http` or `https`, in the person's browser, and anything else shows as words.
- **The window's policy.** `tauri.conf.json` sets a content security policy: no inline scripts or handlers, nothing fetched from outside, no frames or objects. Images may come from links, as a pack's parts store them. `e2e/mcp-tauri.e2e.ts` holds the built app to this.
- **The host.** The page can only reach `.yadori` files by path, and only those a person chose or named or an agent named over its socket (`modules/project/access.rs`). So even a page that runs something can't read or overwrite anything else.

## Agents

`yadori` is one binary. With no arguments it opens the app. `yadori check <file> --json`, `suggest`, `simulate`, `materials`, `yadori pack validate <dir>`, `yadori part validate <file>` and `yadori part import <dir>` run headless, and exit with 0 when fine, 1 when the file has problems (an open `error` finding, or an invalid pack or part) and 2 when they couldn't run. `yadori mcp` is a local stdio MCP server that talks to the open app over a user-only Unix socket, so edits appear live and undo. It has a small fixed set of tools; a new command needs no new tool. `get_guide` serves built-in guides, including how to add a part from a pasted link: read the page and datasheet, draw the SVG to the art guide, set dimensions and ports, mark anything unconfirmed as unknown, and submit it to the user's pack. Validation rejects a part whose drawing does not match its body. [agents.md](agents.md) has the details.

## Layout of the repository

```txt
apps/yadori-v2/
├── crates/core/        analysis, types, tests/accuracy
├── crates/core-wasm/   WebAssembly boundary
├── crates/macos/       from the desktop template
├── src-tauri/          host, CLI, MCP
├── src/                app, following the React project structure
├── packs/              bundled catalog
├── fixtures/           the example project behind "start from an example"
└── docs/
```

The Rust side of `src-tauri` follows the Rust project structure convention, and `src` follows the React one.
