# Design language

How Yadori looks and behaves. Exact values live in [design-tokens.css](design-tokens.css), and words follow [words.md](words.md).

Yadori should feel like a native Mac design tool: easy and uncluttered, with depth for anyone who wants to read further. The mood is a proof room, where a printer checks a white proof on a grey bench with a blue pencil: quiet grey tools around a white canvas with millimetre rulers. Colour belongs to connections and rolls, so the drawing is the loudest thing on screen, and the fun comes from rolls and motion rather than decoration. Type is the system font, with the system mono for every number and unit, so it reads as a Mac app and works offline.

## Principles

1. **Quiet by default.** Show nothing when things are fine. Never show the word OK on a safety matter.
2. **One place per action.** No duplicate buttons, no tab bars in panels, no stacks of accordions.
3. **Depth on request.** A problem always shows, in one short plain line that says what's wrong. Descriptions, sums, sources and working are one press away. Nothing is removed, and no problem is hidden behind a hover.
4. **Sizes are true.** One true-scale canvas shows what fits and gives a length from the drawing. A dashed box is the only thing that may look unlike its real size, and it never passes as real scale.
5. **Say it once.** No permanent disclaimers. The advice to have a qualified person check the installation appears once, at the foot of the checks list and in the Guide.
6. **General, not electrical.** Nothing in the tools names electricity or water. Packs bring every kind.

## Tokens

### Colour

Values in light.

| Token | Value | Use |
| --- | --- | --- |
| `--color-canvas` | `#FFFFFF` | Canvas, table, Guide |
| `--color-bench` | `#F3F3F2` | Title bar, rulers |
| `--color-sidebar` / `--color-window` | grey at 80% / `#DFDFDE` | The translucent sidebar, and what shows through it |
| `--color-panel` | `#F7F7F6` | Right panels |
| `--color-control` | `#FFFFFF` | Raised control faces, popovers |
| `--color-line` / `--color-line-strong` | black at 10% / 20% | Hairlines / control outlines |
| `--color-frame-fill` / `-line` / `-tag` | warm grey at 6% / 26% / `#F1ECDC` | A frame's tint, hairline and title tag |
| `--color-ink` / `-2` / `-3` | `#1D1D1F` / `#4F4F53` / `#656569` | Text. Ink 3 is for rulers, placeholders, quiet numbers and disabled text, and still meets AA. |
| `--color-accent` / `-strong` / `-tint` | `#FFCC00` / `#8A6600` / `#FFF6D1` | Filled controls / accent as text, focus ring, hover and marquee lines / selected row. Never a status or a kind. |
| `--color-selection` / `-casing` / `-halo` | `#FFCC00` / `#1D1D1F` / yellow at 42% | A selected thing on the canvas |
| `--color-guide` | `#C2188B` | Alignment guides and spacing marks |
| `--color-error` | `#D70015` | Error dot |
| `--color-warning` | `#B25000` | Warning square |
| `--color-ok` | `#248A3D` | Only the agent-connected dot. Never a safety verdict. |

Severity uses shape as well as colour: error is a round dot, warning a square, and not verified a dashed ink ring.

**Light and dark.** Grey materials and the system colours of macOS, following the system, set on the root as `data-scheme`. The accent is `#FFD60A` in dark, and a selected row in dark is neutral grey, as yellow over dark grey turns olive. In dark a drawing's colours below mid grey lift, the darkest most, so a black housing stays at least 2:1 off the canvas. In light a drawing shows its true colours.

**Contrast.** Text meets AA on every surface it sits on, and wires, ports, check marks, the dashed box and focus rings meet 3:1, in both schemes. `contrast.test.ts` holds them to it and fails on a colour written anywhere but the tokens. Two things stay under 3:1 on purpose: hairlines and frame outlines, which are structure, and a mark on something that only follows from a fault, which is quiet at 40% so the fault's own mark stands out.

**Selection on any colour.** Selecting never hides what's being looked at. A selected part has a thin ring 2 px off it: a yellow core on a near-black casing, since yellow alone is about 1.3:1 on brass. Core and casing differ by at least 9:1, so one of them stands at least 3:1 off whatever lies under. Handles use the same two colours. A selected connection keeps its own colour, with a strong-accent hairline a pixel off each side. Several things selected get a hairline each (a line around a part, a soft tint under a connection) and one outline around them all, and a group has that outline alone. Selecting many only selects: no note opens, no port says its name, and from four things on no price or check says its words.

### Connection kinds

A pack gives each kind `{ id, name, hue | neutral, pattern, icon }`. The app derives every colour, so any pack keeps its contrast and looks like one family.

| Derived | Formula |
| --- | --- |
| Line | `oklch(0.56 0.15 hue)` in light, `oklch(0.68 0.15 hue)` in dark, chroma reduced until in gamut |
| Tint | `oklch(0.955 0.025 hue)` in light, `oklch(0.32 0.05 hue)` in dark |
| Neutral | `#292929` for a dark line such as a negative, `#747474` for a mid one; `#C6C6CA` and `#8E8E93` in dark |

`pattern` is `solid`, `dash` (signals), `hollow` (a thick line with a white bore, for what flows through a hose) or `multi` (a cable's conductor colours as stripes, so a two-core cable reads as one connection). Colour is never the only signal: pattern, icon and port name carry the same fact. The base pack's hues: positive 28, AC 55, gas 85, diesel 125, air 190, fresh water 235, data 300.

**Line widths.** Lines grow to the material's real outer diameter close up, and otherwise keep a width that can be followed: 2 px from 60 % zoom, 2.5 px down to 35 %, 2.75 px further out, and a hollow line 3.5, 4.25 and 4.5 px. An undecided connection is a thin plain line in its kind's colour, 1.25 px at every zoom, with a small open ring on its longest stretch where others show their size, so it can't pass for a finished thin one.

**Distance.** Below 35 % the drawing reads like a map: heavier lines, dashed boxes at 40 % strength with a finer dash, small joints. From 35 % to 60 % dashed boxes are at 60 %. A dashed box and an undecided line stay unlike solid ones at every zoom.

**Flow.** A connection whose ports state a direction shows one small arrowhead in its colour, mid longest stretch, when that stretch is at least 72 px and zoom is at least 20 %.

**Joints.** Ports joined where they touch show a small dot in their kind's colour. Parts joined while drawn apart have a dashed line between them that follows either part. Only ports that touch part company when one is moved.

**Lanes.** A person's bends never move, so two connections can share a line. At draw time, stretches running together spread into lanes 4.5 px apart, 3.5 px below 20 % zoom, or wider for real widths. A line leaves its port straight for 14 px before stepping into its lane. The route in the file is unchanged, and pressing, hovering and selecting follow the line as drawn.

### Type

| Token | Size / line | Weight | Use |
| --- | --- | --- | --- |
| micro | 10 / 12 | 400 mono | Rulers, roll lengths |
| label | 11 / 14 | 500 | Column heads, tips on the canvas |
| ui | 12 / 16 | 400 to 600 | Panels, controls, part names on the canvas |
| body | 13 / 18 | 400 to 500 | Table rows, popovers |
| read | 14 / 22 | 400 | Guide articles |
| title | 16 / 20 | 600, -0.01em | Panel titles |
| head | 24 / 30 | 600, -0.015em | Guide article titles |
| value | 32 / 36 | 600, -0.02em | The one value at the top of a right panel |
| display | 44 / 46 | 600, -0.025em | Empty states only |

Numbers and units are always the system mono, right aligned in columns. Sentence case everywhere. No text below 10 px.

### Spacing, radius, elevation

- Spacing is `4, 8, 12, 16, 20, 24, 32`. Controls and panel rows are 26 px, table rows 34 px, tools 36 px.
- Radius is `3` for badges, `5` for segments and rows, `7` for controls, `11` for popovers. Parts use their own real corners.
- Elevation has five steps: `control`, `segment`, `float`, `popover`, `lifted`. Panels have no shadow, only a hairline. Only things that float get a real shadow.

### Motion

| Token | Value | Use |
| --- | --- | --- |
| `--duration-instant` | 70 ms | Hover |
| `--duration-dim` | 90 ms | Dimming on drag start |
| `--duration-fast` | 120 ms | Popovers, segments |
| `--duration-base` | 180 ms | Panels |
| `--duration-settle` | 220 ms with `--ease-settle` | Snap to a port, part drop |
| `--duration-slow` | 280 ms | Canvas switch |
| `--duration-pan` | 320 ms with `--ease-standard` | Pan to a check |
| `--duration-land` | 420 ms | A new roll landing |

What comes and goes over the work fades in rather than swapping: a mark's words, an opened note, a hint or a notice over `--duration-fast` with a small scale, a tip and a part's rings over `--duration-instant`, and the right column's content over `--duration-fast`. Selection marks and drawn lines change at once, as they answer a press. Under Reduce Motion everything is an immediate change and all state stays visible. Sound is off by default, with one soft tick on a snap.

## Layout

Native Mac density, like Finder and Logic, with a full-height translucent sidebar like Photos. From the left: the sidebar with what's in the project (224, hideable, resized by its edge and remembered), then the tool rail (44), so tools stay beside what they act on. The title bar is 38, with the document's name and edited state centred whatever either side holds. Rulers are 18. The window has the system's glass material where macOS offers it, and the sidebar shows it through its translucency.

**One steady right column.** Beside a canvas the right column is always there, 296 by default and resized by its edge: what's selected, Checks, Guide, Simulate or Agent. With nothing selected it shows the project in brief. While another panel holds it, what's selected stands at its foot as one quiet line with its worst problem's mark, and a press opens its detail there, up to half the column. A floating panel would have to cover what's selected or pan the view on each click, so selecting or opening Checks or the Guide never moves the view. Only Cmd+\\, the sidebar toggle or dragging an edge changes the canvas's size, and then the view moves just far enough to keep the selection in view. Beside the parts list the column opens only when asked for, so the table has the room.

## Components

- **Canvas switch.** Tabs in the title bar: `Parts list`, then one per canvas. A `+` appears only once more than one canvas kind exists. Cmd+1 is the Parts list, Cmd+2 onward are canvases.
- **Tool rail.** `+`, a hairline, then Select, Hand, Frame, Note. A selected tool is a raised control.
- **Add panel.** The one way to add, 340 wide, beside the rail with search focused. A line at its foot says what a press does. See [Adding a part](#adding-a-part).
- **Material picker.** Search is focused; Enter, or Down then Enter, takes the best match. The list comes best fit first: the smallest that meets the suggestion, then larger, then what can only carry it, then what's under it, marked `Too small`. With no suggestion it sorts by real size, so `18 AWG` comes before `1/0 AWG`. On a connection with a problem and no suggestion, what takes the problem off, found by running the checks, stands in for one. What can't carry what's at the connection's ends isn't a choice: one line says so, and searching for it lists it under `Doesn't carry DC power`. The command has the same guard, so an agent gets the same answer.
- **Cables and hoses.** The top, foldable section of the sidebar. Each row is a 20 px spool, a short name and how much to buy, or its metres left while held or with nothing drawn. A press on the row selects every connection drawn with it, which is where one material is changed for all of them. A press on the spool holds it (`Pick up` shows on approach), and Esc or another press lets go. R, or dragging one to the canvas, also brings it to hand. `Add a cable or hose` opens the add panel on that shelf.
- **Roll.** A 32 px flanged spool. The wound part thins as it empties, in the material's colour, and a mark on the hub turns as it unspools. Under it, its short name (from the first word starting with a digit, such as `2/0 AWG`) and the metres left. The undecided roll is a dashed ring, a hollow material shows a white bore, and a multi-core one shows its conductors as rings. A material cut to any length shows the metres drawn.
- **What a roll has left.** One number everywhere, from the roll plan: the most left on any planned roll of the size that's on. With nothing drawn it's the shortest size sold. While drawing, it's what the plan will say once the connection is added, as a roll grows to a longer size before another is opened. It's marked `~` while lengths come from the drawing.
- **Left panel.** Cables and hoses, then Not placed, Placed and List only. A hollow ring is not placed, a dot placed, a half dot partly placed, a dash list only. The count reads `placed/needed`.
- **Tooltip and hint.** Ink pills. One hint at a time, only during a gesture. A part's tip lies over its name; a port's stands past the part's name on that side. Floating words fade out as the pointer comes within 64 px and return when it leaves. A tip moves just enough to stay whole inside the canvas.
- **Frame.** A tinted section with a hairline and rounded corners, its name in a solid title tag at the top-left corner, inside, or just above when something is there. It leaves the corner only when both spots hold words, and a note's mark gives way to it. Below 35 % the outermost frames' titles read at title size, like a map's regions. The tint builds up where frames nest. A real-size frame shows `1:1` after its name. Groups have no visible box until selected.

### Check marks

A quiet mark with the severity's shape sits on what it concerns: on a part's own edge, at a corner where it can, or on a stretch of a connection no part covers, so it never reads as a stray dot. Marks are placed after labels and keep off text, lines, other parts and names, so a check appearing never moves a name.

- **Size.** 4 px below 20 % zoom, 5 px below 40 %, 8 px below 70 %, then 9 px. Below 35 % a mark loses its canvas hairline and a warning is a pixel smaller at 60 % strength, so errors stand out at a glance. A mark on something that only follows from a fault elsewhere is at 40 % strength.
- **Words.** On hover, and on selection for a problem, up to three things at once. A finding says itself once, on the first of its places in view, with how many places, and the others keep a thin accent ring. Two findings never say themselves on top of each other, and words that would pass the canvas edge read to the left.
- **Clusters.** Marks closer than 22 px, 34 px below 35 %, collapse into one, with a count from 40 % zoom, and a press zooms in.
- **Not verified** is a question, not a problem, so its ring shows only once someone asks: by opening that line or chip, or on the thing under the pointer or selected.
- Marks hide while dragging and simulating. What couldn't run is the panel's to say.

### Right panel

One calm scrolling column with no tabs, accordions or coloured status cards. Facts read in their pack's words through one formatter, and what a pack marks as for the checks stays out. Nothing shows a raw key, unit or note from data.

- **Part:** name and brand. Its drawing beside its reference photo, equal in size. Its problems, one line each, with repeats as one line with a count. The pack's line on what's typical, such as what a fuse's rating goes by. Where it sits (X, Y, rotation). `Buying`, with quantity and price. Size and facts with sources. Ports, closed, with their count. A fact a pack marks as stated, such as a load's rated current, stands near the top as a field while it's unknown.
- **Several:** a count, then the connections' material and total length with `Confirm 12` for those still drawn, as one Undo step, then align, distribute from three, and X and Y for the selection as one box. A group counts as one thing to line up.
- **Connection:** where it runs, then the value alone, such as `6 mm²`. Below it length, roll and fuse. Nothing else until asked.

### Layers of explanation

| Layer | What appears | Rule |
| --- | --- | --- |
| 1 Value | `6 mm²` and a small question mark, with a suggestion's reason in a few words | A fuse that sets a size says so. A proposed or assumed value is paler, dashed under and marked `Suggested`, and one resting on assumed conditions says so. |
| 2 Question mark | One plain sentence and the deciding number, `2.6%` with `limit 3%`, then "Show working" | A popover beside the column |
| 3 Show working | What each test asks, which decided, the formula with this project's numbers, the inputs and the source | Inline in the panel. Every working names its source. |
| 4 Guide | The article beside the canvas, with this project's numbers highlighted | The formula name in the working opens it |

### Guide

A calm reference, never a support desk. An article opens beside the canvas at 456 px with a breadcrumb. The formula is set large in mono, then a framed "In your project" block with real numbers, a plain explanation and its sources, and the formula, rule and pack IDs in small mono at the foot. A worked example uses this project's numbers only when every one is known, and otherwise says its numbers are an example. `Guide` in the title bar opens it from anywhere.

### Checks

The count in the title bar shows the three severities and opens a quiet list in the right column, never a modal. Errors and warnings come first, and the rest sits behind one closed line, `6 not verified, 2 notes`, which is open when there's no error or warning. Severity chips filter it. A row pans to the problem and opens its mark in words.

- **A row.** Its line says what's wrong. Opened, it says what to do: one press when there's a fix, the choices when a person has to judge, and otherwise a sentence. A problem on one connection that a larger material takes off offers it by name, `Use H07V-K 25 mm²`, found by running the checks, keeping to the family drawn with where one of its sizes does it. `Why` opens the explanation, deciding number, sum, source and what other rules say about the same problem, with Dismiss beside it. A press says what it did with Undo beside it, until the next edit. A dismissed check stays visible as dismissed. Once a part's check is open, its words on the canvas let presses through.
- **Grouping.** Findings gather per rule under one row whose count opens to the places, each named by its connection or parts. Rules a pack marks as one family, such as a voltage drop over its target and over its limit, fold together per place: the worst speaks and the others stay under it, each with its own source and Dismiss. A fault that makes a network's readings unreliable, such as a crossed feed, comes first in its severity, and what follows from it folds under it as "9 more follow from this". With that fault dismissed or filtered away they stand on their own.
- **Stability.** While the list is open, rows stay put: what changes settles in place, and what's new comes last in its section. Figures from the core are rounded to what they can mean, `53 A` not `53.117 A`, with volts, percents and pressures keeping a decimal. A part's own figures stay as printed, and the working keeps two decimals.
- **Not verified** reads as "tell me more". It counts by questions, on the chip and in the title bar, as one answer can settle many checks. Each row is one thing that stops the checks, with a count: connections left to answer where it's per connection, otherwise checks it answers. What a person can answer here comes first, and what needs a data sheet folds after it. A check waiting on two things goes under the one more checks wait on. Answers sit in the row: chips for project-wide conditions, a confirm per length, a chip per connection for what differs, or the suggestion's button. A connection with no material opens the chooser in one press. A row can dismiss all it holds. The section says once that nothing wrong was found, with no total to alarm anyone on a half-drawn system. Above it, one closed line says what isn't connected yet. At the foot, one closed line says what the checks don't cover, then the advice to have a qualified person check the installation.
- **What an agent did.** One quiet line where it applies, with details a press away. An error an agent wants closed stays in place, never folded, with "Agent proposes dismissing", the reason, and Accept and Reject; Dismiss steps aside since Accept is the same press. What an agent closed says "Dismissed by agent" in Dismissed. A wire's length says "stated by agent" where it would say "confirmed". A part or wire says "Stated by agent: Temperature 25 °C" and "1 check dismissed by agent". Checks says "4 values stated by agent" once, closed, above what the checks don't cover. A person's own dismissal shows none of this.

**Conditions.** A pack's domain describes what can be stated about its connections, with options and what's assumed meanwhile. One marked project-wide is stated once and read on every connection that doesn't say otherwise. They appear in one place per screen: a row in Not verified while checks wait on them, otherwise at the foot of the list; under a connection's value while it rests on an assumption, with the assumed value dashed; and in full in the connection's panel.

### Parts list

The project's overview, a dense, quiet table with 34 px rows and one hairline between them.

- **Columns:** small drawing, name, status, quantity, each, total, placed. Everything rare lives in the peek panel.
- **Status:** a glyph and a word: hollow Needed, half Ordered, filled tick Bought.
- **Placed:** `Connections`, `3 of 4 placed`, `Not placed` in medium weight, or `List only` in ink 3. Parts with no ports, such as insulation, are ordinary rows, with their unit in the quantity, such as `12 m²`.
- **Missing facts:** a missing price shows `Add price` and its total `?`. The budget strip above the table shows the known total, bought so far, and how many lines have no price, and never calls a total final while one is missing.
- **What was paid:** a total is quantity times price until the line is bought. Then it takes what was paid, and until that's entered it stays dotted and the budget counts it as not entered.
- **Group, filter, sort:** three plain words above the header, also Option+G, `/` and Option+S. Grouping is by category, status or canvas, each with a subtotal. What the table has to say stands beside them, never over a row.
- **Roll plan:** a section under the list, one bar per roll with each run as a segment, so it shows how many rolls to buy and why.
- **Fast entry:** each group's last row is `Type a part name to add`, and Enter adds it with the group's status and category. `Add a part` sits at the right of the toolbar. Empty, it says "Nothing on the list yet." with the name field focused.
- **Peek panel:** Enter or a click opens it beside the table at 440 px, with the table still usable: drawing and reference photo, status, quantity and price, datasheet and shop, facts with sources, price history when there is any, and where it's used.
- **Keyboard:** the grid holds focus and the cursor is state. Arrows move, passing over an open group's head; Tab goes to the next value and wraps. Left from the first cell folds the group and rests on its head, and Right opens it. On a number a digit replaces the value. A stray key never writes a value or replaces a name: letters jump to the part starting with them, a digit on a name goes to the quantity, and F2 or a double click renames. Enter keeps a value and goes down, Esc cancels. Outside an edit, Enter opens the peek, which then follows the cursor, and Esc steps back through selection, peek and cursor. On the status cell 1, 2, 3 or a first letter set it and Space opens the menu; Option+1, 2, 3 set it from any cell for the whole selection as one Undo step. Shift+arrows and Cmd+click select, Backspace removes what isn't placed, `+` goes to the name field. The cell ring shows only for keyboard use.

## Labels on the canvas

`layoutBoard` places part names, prices, sizes on connections and what's beneath a part in one pass, described in [architecture.md](architecture.md#canvas).

- **A label stays where it is.** It keeps its spot unless its own part or line moved, and then comes along, or something really lies there now: a part, other words, or a new line. Check marks have no say. Only then does it look for the nearest new spot. A label keeps one place across zoom and undo: what another zoom can't hold says less of itself or fades, and comes back in the same place. Opening a project reads it afresh, and lines are laid out before they're painted, so nothing settles after the first look.
- **Names.** Above the part, or below if all its ports face up, past any rings on that edge. A name keeps off lines, parts, words and notes, and 3 px from other words. Spots are tried along that side, a little further out, then the next side: a line through a name costs more than shortening it, and standing outside the part's frame or past the board's edge costs more again. A line it can't avoid passes under it on a matching ground, and with more than two lines there it stays out and a hover says it. Bigger parts choose first. Selected, a name makes way for its ports' names.
- **Text never overprints text.** A name says as much as it can, in this order: one line, two lines, the next side, a shorter form, then cut off. The shorter form drops what's in brackets and what names on the board share at their start, so `Pex-A 1/2" -> 1/2" NPT Male` beside `Pex-A 1/2" -> 3/4" NPT Female` says `1/2" NPT Male`. A hover says the whole name. Below 30 % zoom only parts 40 px across keep a name, on one line, and a name doesn't repeat within 260 px for parts under 40 px, or within 120 px for parts under 120 px.
- **Prices.** From 75 % zoom a priced part says it beneath, in ink 3, where nothing else is. Further out the parts list says it better.
- **Sizes on connections.** A small tag over the line, like a gauge printed on a cable: the material's short name, `2/0 AWG`, on a straight stretch long enough, off parts, names and other lines. Beside its line where others run with it, and not said with no room. It stays at its point on the line, or the nearest point if the line moves. None below 18 % zoom; below 30 % only on long stretches and not within 150 px of itself; above that not within 48 px; and with the length beside it from 150 %. Hover or selection gives the full name and length. An undecided connection has no size.

## Part looks

A part's look comes from what's known: see the table in [architecture.md](architecture.md#unknowns). A dashed box must be obviously not to scale, without shouting.

- It's 120 px along its longest side at true size, in its drawing's proportions, never under 64 px, square with no drawing, with an 8 px radius, a one pixel dashed ink 3 line and a `--art-unknown-fill` ground. Its drawing fills it, with ports on the drawing's terminals, and its name sits outside like any part's.
- Zoomed in past true size it keeps its size while real parts grow; zoomed out it shrinks with millimetres, so many still fit on screen.
- It has no size badge or measurement. From true size it says `size unknown` beneath it, and the panel always does. Any length touching it is not verified.
- In the parts table it's a small dashed thumbnail. It rotates like any part.

## Interaction

### Focus and keys

A press on a button doesn't take focus, as on a Mac, so the next shortcut goes to the work. A field being typed in loses focus so it keeps what's written. Keyboard focus shows as a thin strong-accent line, by `:focus-visible` only.

Familiar shortcuts follow common design tools, so nothing needs learning:

| Keys | Action |
| --- | --- |
| V | Select |
| H, or hold Space and drag | Pan |
| F, T | Frame tool, Note |
| Shift+1 | Zoom to fit |
| Shift+2 | Zoom to selection, up to 400 %, or 200 % for something under 200 mm |
| Cmd+0, Shift+0 | 100%, one screen pixel per millimetre |
| Cmd+Plus, Cmd+Minus, pinch, Cmd+scroll | Zoom |
| Cmd+G, Cmd+Shift+G | Group, ungroup |
| Cmd+Alt+G | Frame the selection |
| Cmd+D, Alt+drag | Duplicate |
| Cmd+Z, Cmd+Shift+Z | Undo, redo |
| Arrows, Shift+arrows | Nudge 1 mm, 10 mm |
| Option+A, H, D / Option+W, V, S | Align left, centres, right / top, centres, bottom |
| Control+Option+H, V | Distribute horizontally, vertically |
| Option+R | Rulers, show and hide |
| Shift+R, Shift+Cmd+R | Rotate a quarter turn clockwise, anticlockwise |
| Cmd+], Cmd+[ | Forward, back, one overlapping part at a time; with Option, to front and back. Parts only. |
| Enter, Shift+Enter | Into a group or frame, out of it |
| Cmd+click | Select through a group |
| Cmd+\ | Hide panels |
| Backspace, Delete | Delete. A part takes its connections along, and says so with Undo. |
| Esc | Close or cancel what's on top, then deselect |

Yadori's own keys:

| Keys | Action |
| --- | --- |
| A | Add a part |
| R | Pick up the last roll |
| M | Choose a material for what's selected |
| C | Checks list, open and close |
| S | Simulate, start and stop |
| ? | Shortcuts and the Guide |
| Cmd+1, Cmd+2 | Parts list, first canvas |
| Cmd+K | Find a part or an action: anything the app can do, what's in this project, and the Catalog |

A bare letter acts only on the canvas with nothing being typed, never on a key repeat. It waits 140 ms, and a letter within 250 ms of the one before is typing, so typing "Solar" on the canvas does nothing. Any other press or key makes a waiting letter act at once. A menu item whose key would type a character is disabled while a field has the keyboard. A right click, or Ctrl+click, offers what can be done with what's under the pointer, on the canvas and in the parts list.

**Esc** closes or cancels the topmost thing, one press at a time, and leaves focus on the work:

1. In a field: a popover's or the add panel's search closes with it, letting go of a connection waiting on it. A note or label keeps what's written. A table cell or frame name goes back. A search clears.
2. A menu, a popover or the search-everything field closes.
3. A gesture in progress cancels.
4. The shortcuts list closes.
5. A roll in hand goes down, and a tool goes back to Select.
6. The right column's panel closes: the Guide back to the check it came from, Checks over a simulation back to its switches, Simulate stops.
7. The selection clears.

### Selection, frames and zoom

- Dragging empty canvas draws a marquee. Shift+click adds. Several selected move as one.
- Dragging inside the outline of what's selected moves it, from a blank spot or an unselected connection, and for one selected frame from anywhere clear inside it. A click there without dragging acts as with nothing selected. A double-click on a selected group takes the member under the pointer or the nearest one, and on a frame goes to what it holds.
- A part dropped inside a frame belongs to it. Frames and groups nest.
- Parts snap to alignment guides on a whole millimetre, to equal spacing with the space marked, and otherwise to a 10 mm grid. Ports line up exactly with their wires' far ends. Cmd while dragging frees it to 1 mm, Shift keeps one axis, and modifiers act mid-drag.
- Labels and ports stay one size on screen over a world in millimetres. Fine details hide when a part is below 40 px wide.
- A tiny part stays tiny and easy to press: under 16 px on screen it takes a press as if 16 px, ahead of wires ending on it, with a quiet hairline ring around it down to 20 % zoom, which selection and hover also mark.
- A note reads at the zoom a person works at: its text shrinks to 10 px and stays there. Where its words would cover parts or another note it's a small mark with its first words, or the mark alone. Below 20 % a longer note is only the mark and a short one shows nothing. Pointing at or selecting a mark opens it, and a double-click edits it. A note opens on its own only when it's the one thing selected.
- Finding something from the Parts panel or Cmd+K pans to it and selects it, zooming in if it would be under 72 px, to about 160 px, between 40 % and 125 %. A check pans at the working zoom, unless the thing would be under 12 px. What's found comes into the view clear of the rulers and the floats at its foot.
- Dragging at the canvas edge slides it after 120 ms, picking up over 300 ms to 420 px a second at the edge.
- A float at the bottom left shows a scale bar in real millimetres and the zoom level, which opens presets.

### Connections

Neither way of drawing needs a size first.

**Where a press takes.** A part's body moves it, and a ring wires it, at every zoom: at least 60 % of a part always means "move it". Every port has a ring, shown on hover, and a press on one starts a connection, ahead of moving the part.

- **Rings fit on the part:** each sits on its port and takes a press within 9 px, or no further than it's drawn on a part under 120 px, less where a neighbour is closer. A press on the port counts as one on its ring.
- **Some crowd:** those spread along their side 11 px apart, each with a hairline to its port.
- **They'd cover the part** (under 60 % free) or the part is under 24 px: all rings step outside it, a row per side, 13 px apart, joined by hairlines, and take a press within 6.5 px with no hover. Over another part, what's visibly there comes first until its own part is hovered.

A connection ending on a part doesn't take a press from that part's body. One passing over a part still takes a direct press on its line.

**Port to port, the default.** Press on a port. Within 90 ms only ports that can connect stay lit; the rest dim to 42% with a small grey cross. The route draws as a thin dotted line in the kind's colour. Release on a lit port, or over a part to take its nearest lit port; rings that don't fit show within 56 px. The connection starts undecided and stays selected, with the material chip where it landed. Released on empty canvas, the add panel opens there listing what connects, and the picked part lands connected by its fitting port, as one Undo step. A small undecided spool and the live length ride beside the pointer.

**What can't connect says why.** Over a port or part it can't take, the cross grows and one ink line says why in the pack's words: `Water doesn't connect to DC power.` When the part has a port that can take it, the line names it, `Use +.`, and that ring lights up. Letting go there leaves the reason for 3 seconds while the line fades. A roll in hand says the same over a port it can't carry.

**Material on the connection.** With one undecided connection selected, a chip stands beside it, moved along or across the line just enough to cover no part, port or word: its length, up to three materials to take in one press, then `More`, or `Choose` with nothing to offer. It offers what meets the suggestion, smallest first, or with no suggestion what this project already draws with, and otherwise nothing, as the app never guesses a size. `More` and `M` open the same chooser as the panel. The chip blocks nothing. Several connections selected share one Material row, applied as one Undo step.

**Roll it out.** Pick up a roll in the sidebar or with R, which takes the last roll, the first listed, or with none opens the add panel on what's drawn with. The roll rides just below the pointer. Press on a port and drag: the roll spins one turn per 200 mm, the line grows in the material's real width, the chip shows drawn length and what's left, and the sidebar spool empties in step. The line snaps within 12 px and settles with a 1.5 px overshoot over 220 ms. Roll-out stays on for the next connection until Esc.

**Routes** are square with draggable bends, and only the segment at a moved port stretches. A new route goes around parts, names and notes when its plain shape would cross one or run along one for long, with few bends. It keeps 32 mm clear on a long run where there's room, 14 mm where there's less, and as close as 4 mm where that's the only way through, since a gap between two parts beats going around a whole row. A name costs something to cross but isn't a wall. A route leaves its own part directly, and crosses as little as it can of a part covering its port. It never shifts by itself, so a person's bends stay; Reroute asks for a fresh one.

### Adding a part

`+` on the rail, or `A`, opens the add panel with search focused: arrows walk the results, Enter takes one, Backspace in an empty field goes up, Esc closes. It opens at the top on what's recent, then shelves with a real drawing on each, under the heads packs give, in the order a system is thought of: power and storage, charging, protection and switching, cables and hoses, loads, water, heating. One shelf per category, however many packs bring it. Versions fold by family, so a tile unfolds into its ratings. Inside a shelf a breadcrumb, `All parts / Fuse / MEGA fuse 32 V`, steps back, and one line from the pack says what's typical. A version the checks suggest for this project says `Suggested here`, with why on hover; the app never picks one without a suggestion behind it. Parts are tiles with their drawing at about 138 by 64, name and key measure beneath. Cables and hoses are 30 px rows with a spool, name and size.

- **Search** finds everyday words packs give, such as "main switch", and ranks what a thing is first, so `solar` is a panel before a solar cable; among equals the most common kind comes first. A part with no size isn't listed beside the same part with one. Names wrap to two lines, and anything cut off says itself in full after 250 ms.
- **Enter** takes only what can't be wrong unseen: a part matching every word searched for, whole or by the start of the word being typed. A word many materials match, such as `hose`, doesn't say which, so Enter points at the first match for a second Enter. Arrows always choose.
- **A press or Enter** places the part at once, selected, where a careful person would put it: beside what's selected or was placed last, along the way the system runs as its pack's `flowOrder` says. What comes after goes right along the row, what comes before goes left, and the same sort stacks underneath. Another system starts its own row. With no room it goes under the row's end, then a new row, and finally past the rest with the view taking them all in. It lands whole in view, clear of everything, and nothing there moves. Shift goes straight on to the next part with the search selected. Otherwise the panel stays closed, as the next thing is usually to connect.
- **Dragging a tile out** chooses the spot first: the part rides the pointer at true size, pale with a dashed edge, with `Let go to place`, and can land on a connection to splice into it if it has a compatible in and out. The connection opens a gap and closes it around the part.
- **`List only`** on a hovered tile, or Cmd+Enter, adds to the parts list without placing.
- A right click on the canvas offers `Add part…`, landing where the click was. `Add a part` over the parts list adds to the list. Cmd+K finds parts too and places them the same way. From the Parts panel or the table a part drags onto a canvas, and holding over a canvas tab for 450 ms opens it with the part in hand.
- **Nothing found** offers one quiet step: add what was typed as a person's own part by what it connects with, from what packs offer, such as `DC load  + and −`. It lands like any part. A prompt for an agent to copy and a plain box with nothing to connect are one press further. A selected plain box offers the same choices.

### Feedback

| Action | Feedback |
| --- | --- |
| At rest | A port named with a trailing `+` or `-` draws that sign on its ring until something is on it |
| Resize or move a frame | Its size, or X and Y, stays beside it as a small ink pill, and the panel follows |
| Hover a port | Grows from 8 to 9 px; a tip on its outward side gives name, kind and how many connections are on it. A canvas-coloured keyline keeps it readable on any drawing. |
| Select a part | Its ports say their names down to 20 % zoom, in a further row where they'd collide |
| Land on a port in use | The length chip says it joins what's there. A port takes as many connections as drawn. |
| Drag starts on a port | Others dim in 90 ms, compatible stay lit |
| Snap to a port | Halo in the kind's tint, settle, and the optional tick |
| Roll runs out | The ring empties, the sidebar row lands afresh over 420 ms, and a popover says whether a new roll opens or the size grows; the pointer chip says it as it happens: `now a 10 m roll`. One Undo step. |
| Part lands | 220 ms settle, the row moves from Not placed to Placed |
| Suggestion accepted | The line takes the material's width and colour over 180 ms |
| Check appears | Its mark fades in and the count ticks. No toast. |
| Fix applied | The mark leaves; ordinary Undo |

### Simulate

A mode in the title bar, with Stop in its place while running. Other tools still work, but a roll in hand goes down and R does nothing. Trying switches doesn't mark the project edited; what's on saves with the next save, and undo steps through it. The right column lists the loads and sources that can be switched on and the switches that can be opened; what water only passes through, such as a tank, has none. With no readings, one line says what's needed: `All on` when everything is off, otherwise the checks. A load on with no supply says what stands open on the way. Networks with no readings say so in one gathered line per reason at the top. Marks hide. Dots flow along lines at a speed tied to current or flow, and values appear in the pack's unit, `10 A` or `6.2 L/min`, where something moves and on the connection under the pointer or selected. Values keep off drawings, names and each other. A part's switch sits beside its top corner, or wherever is clear of names and values on that side or the next.

### Opening a project

No wizard, tour or checklist. A control shows when it can do something, and nothing is removed, only unfolded. Everything is in Cmd+K and on its shortcut from the first second, and `Show every control` unfolds the lot.

| When | What shows |
| --- | --- |
| A new project | The canvas, `+`, `Add a part` in the middle, `Start from an example`, the name, and a sidebar with only `Add a cable or hose`. The right column keeps its place empty, with the canvas dots running under it. |
| First part | The right column's content, rulers, tabs, `Cables and hoses`, `?`, Guide and Agent. Ports show on every part, and one line, once ever, says to drag from one. After the first connection, ports show on what's selected and on parts with nothing on them yet. |
| First connection | The material chip and Checks |
| A network with a supply | Simulate |

What follows the first part arrives in order over about half a second: the panel, the rulers, the hint. Every control's place is held from the start, so nothing shifts when it fades in over `--duration-base`, and they stay for that project. A project that opens with something in it shows everything at once, framed whole.

**Nothing a person made goes without their saying so.** `Start from an example` is offered only on a blank project with nothing to undo or redo. New, Open, Open Recent, a file from Finder, Revert, Close and Quit ask first when there's unsaved work, and an agent is refused unless it says it asked. A right click outside a field never shows the web view's menu, with its Reload, and a file dropped on the window does nothing.

## Art guide

Part drawings are detailed, clean 2D product illustrations, flat in tone with no heavy outlines, so materials read at once and the product is recognisable: its real colours, housing, terminals, vents, screws, display and label areas. Outlines clog at fit zoom and compete with connections, and stencils hide materials. Each drawing is made from a reference image and the real dimensions, with this guide as the only style reference.

### The file

- One SVG per part, in the pack's `art/` folder, with `viewBox="0 0 W H"` in the body's millimetres, origin at its top-left.
- No `width`, `height` or `transform` on the root, and no scale wrappers. No text, logos, trademarks, filters, images or external references. Subtle linear gradients and clip paths are allowed where they make a form read. Printed text is suggested with thin bars.
- No port positions; ports live in the part's data. Brand and model are drawn by the app from data, never in the SVG.
- Named layer groups by `id`, in drawing order: `body`, part-specific ones such as `head`, `bowl`, `motor`, `vents`, then `plate`, `terminals`, `barbs`, `lever`, then `detail`. The canvas hides `detail` when the part is small on screen.

### Materials

Common materials come from this table, so parts look related, alongside a part's own real colours from its photo, a little calmer than the photo. Each has a base and a shade, and a highlight or third tone is fine where it adds form.

| Material | Base | Shade | For |
| --- | --- | --- | --- |
| Steel | `#D6D6D2` | `#B4B4AE` | Bolts, brackets, nuts, stems |
| Brass | `#D9B45B` | `#B8923E` | Fittings, barbs, valve bodies |
| Plastic | `#ECECE8` | `#CFCFCA` | Light housings, bowls, tanks |
| Black housing | `#4A4A47` | `#2F2F2D` | Dark housings, motors, terminal bars, caps |
| Label plate | `#F7F7F5` | `#E2E2DE` | Displays, label areas |
| Accent | `#E9BE2A` | `#C79F16` | The one thing that makes a part recognisable, such as a yellow lever |

### Shape kit

| Shape | Recipe |
| --- | --- |
| Body | Rectangle with 2 to 8 mm radius, in the main material |
| Edge band | A shade rectangle along one edge, the only shading most parts need |
| Vent or fin | A row of 8 mm bars with 12 mm gaps in the shade tone |
| Terminal bar | Black housing bar with steel circles at the real spacing |
| Bolt or stud | Steel circles with a darker ring and a small highlight, with a nut or hex where visible |
| Screw | A small dark circle with a slot, at the real corners |
| Label or display | A plate with thin bars for text, a darker inset for a screen |
| LED | A small coloured circle where the product has one |
| Barb | A brass or steel stub with 2 to 3 shade ribs |
| Thread | A stub with 3 thin shade lines |
| Cylinder | A rectangle with a shade band on one side, not a gradient |
| Lever | A 16 mm rounded bar in accent, with a steel pivot circle |

Use `rect`, `circle`, `ellipse`, `line` and `path`, and `<use>` for repeats. Aim for 40 to 200 shapes on a device such as an inverter, and 15 to 50 on a small part such as a brass tee. At about 120 px wide a person who knows the product should name it; zoomed in, housing edges, terminals with bolts, cable entries, vents, screws, displays, LEDs, buttons and mounting ears sit at their real positions, with details down to about 1 mm in `detail`. Leave out readable text, logos, reflections, textures and perspective.

| Part | Features |
| --- | --- |
| Inverter | Real housing colour with bevels, corner caps and screws, display inset, label bars, LEDs, vents, terminal strip with studs and cable entries |
| DC-DC converter | Finned housing with slots, label bars, terminal block with screws, mounting ears |
| Pump on bracket | Steel bracket with slots, motor with fins and cable, head with screws, port stubs |
| Busbar | Base in its real colour, bar with evenly spaced bolts, nuts and rings, mounting holes |
| Battery | Case with ribs, lid, terminal posts in red and black, label plate and handles where present |
| Brass tee | Brass arms with hex flats, highlight, shade ribs for barbs |
| Spin-down filter | Head with brass ports, clear bowl with mesh lines, spin disc, drain valve |
| Three-way ball valve | Brass body with flats, steel stem and nut, yellow lever |

### From a photo to a finished SVG

1. Read width and height from the datasheet or dimension drawing and record the source. With no confirmed size, keep it unknown and draw in the photo's proportions; it shows as a dashed box.
2. Use the face with the connections, flat on, correcting an angled photo.
3. Set the view box to the real width and height. Validation rejects a drawing that doesn't match the body.
4. Block in the silhouette with `rect` shapes in the main material. Don't auto-trace. The outline alone should be recognisable.
5. Add every identifying feature from the shape kit at real positions, large forms to small.
6. Assign the product's real colours and the table's materials, with shade and highlight where they give form.
7. Add fine details to `detail`, name the layers and remove anything unused.
8. Compare beside the photo at 100% and at 120 px wide. Add what's missing; move detail that's noise at small size into `detail`.
9. Run `yadori pack validate`, which checks the view box, allowed elements and that no text is present.
10. Record `referenceImage`, the dimension source and date, and who drew it in the part's data. Anything unconfirmed stays unknown.
