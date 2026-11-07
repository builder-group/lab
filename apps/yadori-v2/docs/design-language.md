# Design language

Exact values live in [design-tokens.css](design-tokens.css). Words follow [words.md](words.md).

## Design brief

- **Goal:** Figma or Paper with good UX and a little FigJam. Easy and uncluttered, with depth for anyone who wants to read further.
- **Mood candidates:** drafting table, tool crib, proof room, chalk, hangar.
- **Mood chosen:** proof room, where a printer checks a white proof on a grey bench with a blue pencil. A drafting table was the first instinct, and it pulls towards blueprint cliches.
- **Type:** the system font for interface and reading, and the system mono for every number and unit, so it reads as a Mac app and works offline.
- **Direction:** quiet grey tools around a white canvas with millimetre rulers. Colour belongs to connections and rolls, so the drawing is the loudest thing on screen. The fun comes from rolls and motion, not decoration.

### Directions considered

| Direction | Character | Outcome |
| --- | --- | --- |
| A Proof | Quiet tool grey, white canvas, rulers, flat parts | Chosen |
| B Toybox | Stickers, hard shadows, fat lines, big rolls | Fun, but loud over hundreds of parts and far from the Paper look. Its rolls and motion carry over into A. |
| C Night bench | Dark, mono, thin lines, numbers on every part | Reads as an expert instrument and hides the drawings. Dark now comes from the same token names. |

## Principles

1. **Quiet by default.** Show nothing when things are fine. Never show the word OK on a safety matter.
2. **One place per action.** No duplicate buttons, no tab bars in panels, no stacks of accordions.
3. **Depth on request.** A problem always shows, in one short plain line that says what's wrong. Long descriptions, sums, sources and working are one press away and nothing is removed. Every number can be explained, and nothing explains itself until asked. No problem is hidden behind a hover.
4. **Sizes are true.** A dashed box is the only thing that may look unlike its real size, and it never passes as real scale.
5. **Say it once.** No permanent disclaimers or marketing. The advice to have a qualified person check the installation appears once, at the foot of the checks list and in the Guide.
6. **General, not electrical.** Nothing in the tools names electricity or water. Packs bring every kind.

## Tokens

### Colour

Values in light. See [Light and dark](#light-and-dark) for dark.

| Token | Value | Use |
| --- | --- | --- |
| `--color-canvas` | `#FFFFFF` | Canvas, table, Guide |
| `--color-bench` | `#F3F3F2` | Title bar, rulers |
| `--color-sidebar` / `--color-window` | grey at 80% / `#DFDFDE` | The translucent sidebar, and what shows through it |
| `--color-panel` | `#F7F7F6` | Right panels |
| `--color-control` | `#FFFFFF` | Raised control faces, popovers |
| `--color-line` / `--color-line-strong` | black at 10% / 20% | Hairlines / control outlines |
| `--color-frame-fill` / `-line` / `-tag` | warm grey at 6% / 26% / `#F1ECDC` | What makes a frame a section: its tint, its hairline and its title tag |
| `--color-ink` / `-2` / `-3` | `#1D1D1F` / `#4F4F53` / `#656569` | Text. Ink 3 is for rulers, placeholders, quiet numbers and disabled text, and still meets AA. |
| `--color-accent` / `-strong` / `-tint` | `#FFCC00` / `#8A6600` / `#FFF6D1` | Filled controls / accent as text, focus ring, hover and marquee lines / selected row. Never a status or a kind. |
| `--color-selection` / `-casing` / `-halo` | `#FFCC00` / `#1D1D1F` / yellow at 42% | What marks a selected thing on the canvas: see below. |
| `--color-guide` | `#C2188B` | Alignment guides and spacing marks |
| `--color-error` | `#D70015` | Error dot |
| `--color-warning` | `#B25000` | Warning square |
| `--color-ok` | `#248A3D` | Only the agent-connected dot. Never a safety verdict. |

Severity uses shape as well as colour: error is a round dot, warning a square, and not verified a dashed ink ring. In dark a drawing's colours below mid grey lift, the darkest most, so a black housing stays at least 2:1 off the canvas and keeps its edge. In light a drawing shows its true colours.

**Selection on any colour.** Selecting never hides what's being looked at. A selected part has a thin ring standing 2 px off it, a core stroke on a casing. Yellow alone can't work: on the brass of a stud or fitting it is about 1.3:1. The core and casing differ by at least 9:1 in light and in dark, so whatever lies under them, one of the two stands at least 3:1 off it. A square or round handle on a selection uses the same two colours.

A selected connection stays its own colour. A hairline in the strong accent runs along each side of it, a pixel off, with the canvas colour between, so it can be told from what's around it on any colour.

Several things selected are one thing with a hairline for each of them: a one pixel line in the strong accent around a part, a narrow soft tint under a connection, and one outline around them all. A group has that one outline alone, not a mark on every member. Selecting many only selects: no note opens, nothing that shows nothing at this distance appears, no port says its name, and from four things on no price or check says its words. A note opens when it's pointed at, or when it's the one thing selected.

### Light and dark

Grey materials and the system colours of macOS, like Photos and Finder, in light and dark. It follows the system, set on the root as `data-scheme`. The accent is yellow, `#FFCC00` and `#FFD60A` in dark, and a selected row in dark is neutral grey, as yellow over dark grey turns olive. Selection is yellow on near-black.

Text meets AA on every surface it sits on, and wires, ports, check marks, the dashed box and focus rings meet 3:1, in both. `contrast.test.ts` holds them to it and fails on a colour written anywhere but the tokens. Two things stay under 3:1 on purpose: hairlines and frame outlines, which are structure and carry a label where they mean something, and a mark on something that only follows from a fault, which is quiet at 40% so the fault's own mark stands out.

### Connection kinds come from packs

A pack gives each kind `{ id, name, hue | neutral, pattern, icon }`. The app derives every colour, so any pack keeps its contrast and looks like one family.

| Derived | Formula |
| --- | --- |
| Line | `oklch(0.56 0.15 hue)` in light, `oklch(0.68 0.15 hue)` in dark, chroma reduced until in gamut |
| Tint | `oklch(0.955 0.025 hue)` in light, `oklch(0.32 0.05 hue)` in dark |
| Neutral kind | `#292929` for a dark line such as a negative, `#747474` for a mid one, and `#C6C6CA` and `#8E8E93` in dark, so a negative stays clear on the dark canvas without being the loudest thing on it |

`pattern` is one of `solid`, `dash`, `hollow` or `multi`. Hollow is a thick line with a white bore, for things that flow through a hose. Dash is for signals. Multi stripes a cable's conductor colours, so a two-core cable reads as one connection. Colour is never the only signal: pattern, icon and port name carry the same fact.

The base pack's hues: positive 28, AC 55, gas 85, diesel 125, air 190, fresh water 235, data 300. A kind the app has never seen behaves the same. A domain with no analysis module draws and counts normally, and its checks answer "not verified".

Lines grow to the material's real outer diameter close up, and otherwise keep a width on screen that lets them be followed: 2 px at 60 % zoom and closer, 2.5 px down to 35 %, 2.75 px further out, and a hollow line 3.5, 4.25 and 4.5 px. An undecided connection is a thin plain line in its kind's colour, 1.25 px at every zoom, with no size on it and a small open ring on its longest stretch where others have their gauge. So it can't pass for a finished thin one, and the parts list says how many metres are undecided and Checks says what waits on it.

**How far out.** A drawing changes its marks with distance, not just its scale. Far out, below 35 %, it's read like a map: heavier lines, dashed boxes at 40 % strength with a finer dash, joints small. From 35 % to 60 % is where work happens, with dashed boxes at 60 %. Nothing about the drawing's meaning changes: a dashed box and an undecided line are still not solid.

**Which way things flow.** A connection whose ports state a flow direction shows it with one small arrowhead in its own colour, on the middle of its longest stretch when that's at least 72 px on screen, from 20 % zoom. Any kind whose ports state a direction gets it.

**Joints.** Two ports joined where they touch show a small dot in their kind's colour. Two parts joined while drawn apart have a dashed line between them in that colour, which follows either part as it moves and stays joined wherever they go. Only ports that touch part company when one is moved.

**Lines that share a way.** A person's bends never move, so two connections can be drawn along one line. They're spread at draw time: stretches running together take lanes side by side, 4.5 px apart on screen, 3.5 px below 20 % zoom, or wider when real widths need it. A line leaves its port straight for 14 px before stepping into its lane. The route in the file stays as it is, and pressing, hovering and selecting all follow the line as drawn.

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

- Spacing is `4, 8, 12, 16, 20, 24, 32`. Controls are 26 px, panel rows 26 px, table rows 34 px, tools 36 px.
- Radius is `3` for badges, `5` for segments and rows, `7` for controls, `11` for popovers. Parts on the canvas use their own real corners.
- Elevation has five steps: `control`, `segment`, `float`, `popover`, `lifted`. Panels have no shadow, only a hairline. Only things that float get a real shadow.

### Layout

The app feels like a native Mac app: system font, native menus, compact density like Finder and Logic, a full-height translucent sidebar like Photos, light and dark. From the left: sidebar with what's in the project, 224 wide, there from the first second, hideable, and resized by its edge, which it remembers, then the tool rail, 44, between sidebar and canvas, so tools stay beside the thing they act on. Title bar 38, with the document's name and whether it's edited, in the middle of the bar, where it stays whatever either side holds. Rulers are 18 px.

**One steady right column.** Beside a canvas the right column is always there, at one width, 296 by default and resized by its edge: what's selected, Checks, Guide, Simulate, Agent. With nothing selected it shows the project in brief. While Checks, Guide, Simulate or Agent holds it, what's selected stands at its foot as one quiet line with its name, with the mark of its worst problem if it has one, and a press opens its whole detail there, up to half the column, leaving the list above in place. It stays open or closed as a person leaves it. A floating panel would keep the canvas wide, but it would have to cover what's selected or pan the view on each click. So selecting something, opening Checks or the Guide never moves what floats on the canvas or the view. Only the person's own Cmd+\\, sidebar toggle or drag of an edge changes the canvas's size, and then the view moves just far enough to keep what's selected in view. Beside the parts list the column opens only when asked for, so the table has the room.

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

Whatever comes and goes over the work arrives softly rather than swapping: a mark's words, an opened note, a hint or a notice fade in over `--duration-fast` with a small scale, a tip and a part's rings over `--duration-instant`, and the right column's content settles over `--duration-fast` as it changes. Selection marks and drawn lines change at once, as they answer a press.

Under Reduce Motion everything becomes an immediate change, with no spin, settle or landing. All state stays visible. Sound is optional and off by default, with one soft tick on a snap.

## Components

- **Canvas switch.** Tabs in the title bar: `Parts list`, then one tab per canvas. No menu and no sidebar. A `+` appears only once more than one canvas kind exists. Cmd+1 is the Parts list, Cmd+2 onward are canvases.
- **Tool rail.** `+`, then a hairline, then Select, Hand, Frame, Note. A selected tool is a raised control.
- **Add panel.** The one way to add, 340 wide, floating beside the rail with search focused. A line at its foot says what a press does. See [Adding a part](#adding-a-part).
- **Material picker.** Search has focus on opening, Enter takes the best match, Down then Enter does too, and the list comes best fit first: the smallest that meets the suggestion, then larger, then what can only carry it, then what's under the suggestion, marked `Too small`. With no suggestion it goes by real size and not by name, so `18 AWG` comes before `1/0 AWG`. On a connection with a problem and no suggestion, what takes the problem off stands in for one, found by trying it with the checks themselves. What doesn't carry what's at the connection's ends isn't a choice: one line says so, and a search for it by name lists it under `Doesn't carry DC power`. The same guard is in the command, so an agent gets the same answer.
- **Cables and hoses.** The top section of the sidebar, which folds. Each row is a 20 px spool, its short name and how much to buy, or with nothing drawn or while held, its metres left. A row means what every row in the sidebar means: a press goes to what's drawn in it, selecting all those connections, which is where one material can be changed for all of them, and with nothing drawn it says what the material is. Press its spool to hold it, which says `Pick up` as the pointer comes onto it, the cursor carries it and every connection takes it, Esc or a press on the row or spool lets go. R and dragging one to the canvas also bring it to hand. `Add a cable or hose` opens the add panel on that shelf.
- **Roll.** A 32 px flanged spool. The wound part thins as it empties, in the material's colour, and a mark on the hub turns as it unspools. Under it, what it is in a few characters, its name from the first word starting with a digit, such as `2/0 AWG`, then the metres left. The undecided roll is a dashed ring. Hollow materials show a white bore. A multi-core roll shows its conductors as concentric rings. A material cut to any length shows the metres drawn so far instead.
- **What a roll has left.** One number everywhere, from the roll plan: the most left on any roll the plan holds, on the size of roll that's on. With nothing drawn it's the shortest size sold, since that's where the plan starts. While drawing, it's what the plan will say once the connection is added: a roll grows to a longer size before another is opened. The sidebar, the panel and the card when a new roll opens all read it, marked `~` while lengths come from the drawing.
- **Left panel.** Cables and hoses, then Not placed, Placed and List only. A hollow ring means not placed, a dot means placed, a half dot means partly placed and a dash means list only. The count reads `placed/needed`.
- **Check pin.** A quiet mark on the thing it concerns, on connections as well as parts, with the severity's shape, sitting on a part's own edge, at a corner where it can, or on a stretch of a connection that no part covers, so it reads as that thing's and never as a stray dot. A part's mark keeps off the lines passing it, other parts and names. Marks are placed last and keep off text, so a check appearing never moves a name. It grows with attention: 4 px below 20 % zoom, 5 px below 40 %, 8 px below 70 %, then 9 px. Across a whole board, below 35 %, names and frames carry the reading: a mark loses its hairline of canvas, and a warning stands a pixel smaller at 60 % strength, so errors are what can still be found at a glance. A mark on something that only follows from a fault elsewhere keeps its shape and colour at 40 % strength, so the fault's own mark is the one that stands out. Its words appear on hover, and on selection for a problem found, up to three things at once. A finding says itself once, however many places it covers: on the first of them in view, with how many places, while the others stay marks with a thin accent ring. Two different findings don't say themselves on top of each other. What couldn't run is the panel's to say on selection. Words that would run past the canvas's edge read to the left of the mark. Marks closer than 22 px on screen, 34 px below 35 % zoom, collapse into one, with a count from 40 % zoom, and a press zooms in on them. A problem found always marks its thing. Not verified is a question and not a problem, so its ring shows only once someone has asked what's waiting, by opening that line or its chip, or on the thing under the pointer or selected. Pins hide while dragging and simulating.
- **Tooltip and hint.** Ink pills. One hint at a time, only during a gesture. A tip on a part whose name shows lies over that name, whole, and doesn't sit just off it. A port's tip stands past the part's name on that side. Words floating over the work fade out of the way as the pointer comes within 64 px, as what's under them is what it's about to touch, and come back when it leaves. A tip moves just far enough to stay whole inside the canvas.
- **Frame.** A tinted section with a hairline and rounded corners, with its name in a solid title tag at its top-left corner: inside it, or just above the frame when a part, a note or a line is there. So titles are found in one place, never along the frame's top or in its middle. It only leaves the corner when words are already on both, and a note's mark gives way to it. Across a whole board, below 35 % zoom, the outermost frames' titles read at the title size, like a map's regions. The tint builds up where frames nest, so a section inside a section reads at any zoom. A real-size frame shows `1:1` after its name. Groups have no visible box until selected.

### Right panel

One calm scrolling column. No tabs, no accordions, no coloured status cards. The top is what you most need. Facts read in their pack's words and through one formatter, and what a pack marks as for the checks stays out of it. Nothing shows a raw key, unit or note from data.

- **Part:** name, brand. Then drawing beside reference photo when there is one. Then its problems, one line each, the same words several times as one line with a count that opens to which connections, and a pack's one line of what's typical for this sort of thing, such as what to go by for a fuse's rating. Then where it sits, X, Y and rotation. Then what buying it stands at, `Buying`, which is about the shop and says nothing of the canvas, with quantity and price. Then size and facts with a source, then ports, closed with their count.
- **Several:** a count, then for connections their material and total length, with `Confirm 12` for those still drawn, all as one Undo step, then align, and distribute from three, with X and Y for the selection as one box. A group counts as one thing to line up. A frame takes X and Y too.
- **Connection:** where it runs, then the value alone, such as `6 mm²`. Below it length, roll and fuse. Nothing else until asked.

### Layers of explanation

| Layer | What appears | Rule |
| --- | --- | --- |
| 1 Value | `6 mm²` and a small question mark, and with a suggestion why it comes to that in a few words | Nothing else. A fuse that sets a size says so, with what a fuse of its own would come to, and its button steps back. A value that's proposed or assumed is paler and dashed under, and says `Suggested` beside it, so it can't be read as the thing's own. One that goes by assumed conditions says that too. |
| 2 Question mark | One plain sentence and the deciding number, `2.6%` with `limit 3%`, then "Show working" | A popover beside the column, one screen glance, so what's in the column stays in view |
| 3 Show working | What each test asks for, which test decided, the formula with this project's numbers, the inputs and the source | Inline in the panel. Every working names its source. |
| 4 Guide | The article, beside the canvas, with this project's numbers highlighted | The formula name in the working opens it |

### Guide

A calm reference, never a support desk. The article opens beside the canvas at 456 px and leaves the canvas visible. A breadcrumb says where you are. The formula is set large in mono, followed by a framed "In your project" block with real numbers, then a plain explanation and its sources, with the formula, rule and pack IDs in small mono at the foot. An article's worked example uses this project's numbers only when every one of them is known, and otherwise says its numbers are an example. It is stored offline. `Guide` in the title bar opens it from anywhere.

### Checks

The count in the title bar shows the three severities. It opens a quiet list in the right slot, never a modal, so the canvas stays visible. Errors and warnings come first, and the rest is behind one closed line under them, `6 not verified, 2 notes`, which a press opens. With no error or warning there's nothing to fold it under, so it's open. Severity chips filter it. Clicking a row pans to the problem and opens its pin in words. A row's own line says what's wrong. Opening it says what to do: one press when there's a fix, the choices when a person has to judge, and otherwise a sentence. A problem on one connection that a larger material takes off offers that material by name, `Use H07V-K 25 mm²`, found by trying sizes with the checks themselves, so it never names what they wouldn't pass, and keeps to the family drawn with when one of its sizes does it. `Why` then opens the rest: the explanation, the deciding number, the sum, the source and what other rules say about the same problem. Dismiss is beside it. A press says what it did with Undo beside it, until the next edit. A dismissed check stays visible as dismissed. Once a part's check is open, its words on the canvas are for reading and a press goes through them to what's under them.

**What an agent did.** Only where it applies, in one quiet line, with the details a press away. An error an agent wants closed stays in its place, never folded, with "Agent proposes dismissing" under it and Accept and Reject beside that. The row holds the reason, and Dismiss steps aside as Accept is the same press. What an agent closed says "Dismissed by agent" under its row in Dismissed. A wire's length says "stated by agent" where it would say "confirmed". A part or wire says "Stated by agent: Temperature 25 °C" in one line, and "1 check dismissed by agent", which goes to it. Checks says "4 values stated by agent" once, closed, above what the checks don't cover. Each one opens to what was said and where. A person's own dismissal shows none of this and takes the same press as ever.

What's listed stays where it is while the list is open: what changes settles in place, and what's new comes last in its section. Figures from the core are rounded to what they can mean, `53 A` and not `53.117 A`, with volts, percents and pressures keeping a decimal. A part's own figures stay as printed, and the working keeps two decimals.

What a check found gathers per rule, under one row with a count that opens to the places, each named by its connection or its parts. Rules a pack marks as one family, such as a voltage drop above its target and above its limit, fold together in each place: the worst and highest ranked speaks and the others stay under it, each with its own source and Dismiss. Filtering to one severity shows that severity on its own.

A fault that makes a network's readings unreliable, such as a crossed feed, is where to start. It comes first in its severity, and what follows from it folds under it as "9 more follow from this", each keeping its own severity, working and Dismiss. With that fault dismissed or filtered away, they stand on their own.

Not verified reads as "tell me more". It counts by questions, on the chip and in the title bar, as one answer can settle many checks. Each row is one line with a count beside it: how many connections are left to answer where it's answered per connection, so one chosen is one fewer, and otherwise how many checks it answers. It says what it comes down to when opened. The section says once that nothing wrong was found and what can be answered here, with no total to alarm anyone on a half-drawn system. It asks for what it needs as one row per thing that stops the checks, however many checks wait on it, with what a person can answer here first and what comes from a data sheet folded after it. Above the list, one quiet closed line says what isn't connected yet, so a system being drawn reads as being drawn. The foot says once to have a qualified person check the installation, and what the checks don't cover is one closed line above that. A row that gathers several names each thing it comes down to. A check waiting on two things goes under the one more checks wait on. Where a person can answer, the answer is there: chips for conditions that hold for the whole project, a confirm per length, a chip per connection for what differs, or the suggestion's button. A connection with no material goes to it and opens the chooser in one press. The rows open to the places and to the checks waiting, and a row can dismiss all it holds.

**Conditions.** A pack's domain describes what can be stated about its connections, with options and with what's assumed meanwhile. One marked project-wide is stated once for the project and read as if stated on every connection, unless that connection says otherwise. They appear in three places, one at a time per screen: a row in Not verified while checks wait on them, otherwise at the foot of the list; right under a connection's value while it rests on an assumption, with the assumed value dashed; and in full in the connection's panel. 

A connection shows its size at rest, as a small tag lying over its line, like a gauge printed on a cable: `2/0 AWG`. It's the material's short name, on a straight stretch long enough to hold it, off the parts, names and every other line. Where others run with it, it stands beside its line, and with no room at all it isn't said. It stays at its point on the line, and if the line moves it stays at the nearest point to that. They thin out with zoom: none below 18 %, only on long stretches and not repeating within 150 px below 30 %, not repeating within 48 px above that, and with the length beside the size from 150 %. On hover or selection the one label says the material's full name and length. An undecided connection has no size to show.

### Parts list

The project's overview, a table in the spirit of Notion and Linear. Rows are quiet and dense at 34 px with one hairline between them.

- **Columns:** small drawing, name, status, quantity, each, total, placed. Everything rare lives in the peek panel.
- **Status:** a glyph plus a word: hollow Needed, half Ordered, filled tick Bought.
- **Placed:** `Connections`, `3 of 4 placed`, `Not placed` in medium weight, or `List only` in ink 3. Rows for parts with no ports, such as insulation, look like any other row. Quantity shows their unit, such as `12 m²`.
- **Missing facts:** a missing price shows `Add price` and its total shows `?`. Totals never hide this.
- **Budget:** a calm strip above the table: the known total large, bought so far, and how many lines have no price. It never says a total is final while a line has no price.
- **Group, filter, sort:** three plain words above the header. Grouping can be by category, status or canvas, each with a subtotal in its group row.
- **Roll plan:** one section under the list. Each material shows one bar per roll, with each run as a segment. Reading it answers how many rolls to buy and why.
- **Fast entry:** the last row of each group is `Type a part name to add`. Enter adds the line, with the group's status and category. `Add a part` sits at the right of the toolbar.
- **Peek panel:** Enter or a click opens it beside the table at 440 px, and the table stays usable. Drawing and reference photo, status, quantity and price, datasheet and shop, facts with sources, price history only when history exists, and where it is used.
- **Empty:** "Nothing on the list yet." with the name field already focused, `Add a part`, and a pointer to the canvas.
- **Group, Filter and Sort by keyboard:** Option+G opens Group, `/` opens Filter, Option+S opens Sort, all three are in Cmd+K and on the shortcuts, which `?` opens from the list too.
- **Keyboard:** the grid holds focus and the cursor is state, so nothing waits on focus moving between cells. Arrows move, passing over the head of an open group, and Tab goes to the next value and wraps to the next row. Left from the first cell folds the group and waits on its head, which is the one head arrows stop on, and Right opens it. On a number, a digit replaces the value under the cursor. A value is never written by a stray letter and a name is never replaced by a stray key: letters jump to the part that starts with them from any cell, keeping to the column, a digit on a name goes to the quantity, and F2 or a double click renames. Enter keeps the value and goes down, as in a spreadsheet, and Esc cancels. Outside an edit, Enter opens the peek, which then follows the cursor, and Esc steps back through selection, peek and cursor. On the status cell, 1, 2, 3 or the first letter set it and Space opens the menu. Option+1, 2, 3 set the status from any cell, for the whole selection as one Undo step. Shift+arrows and Cmd+click select, Backspace removes what isn't placed, `/` filters and `+` goes to the name field. The ring around a cell shows only for someone using the keyboard. What the table has to say stands beside Group, Filter and Sort, and never over a row.
- **What was paid:** the total is quantity times price until a line is bought. Then the total cell takes what was paid in all, and until it does the total stays dotted and the budget counts it as not entered.

## Part looks

A part's look comes from what is known. It must be obvious at a glance that a dashed box is not to scale, without shouting.

| Known | Canvas shows | Scale |
| --- | --- | --- |
| Drawing and size | The SVG at true size | True |
| Size, no drawing | A plain box with a hairline at true size, plus the image inside if there is one | True |
| Drawing, no size | The SVG inside a dashed box in its proportions | Not real |
| Image, no size | A photo inside a dashed box | Not real |
| Neither | An empty dashed box | Not real |

**A label stays where it is.** Part names, prices, sizes on connections and what's beneath a part are placed by one pass that remembers where each one stood. Whatever can stand where it stood takes that spot first, so a change elsewhere can't move it. A label moves only when its own part or line has, and then it comes along, or when something really lies there now: a part, other words, or a line that wasn't there before. Marks of checks have no say in this. Only then does it look for a new spot, as near as it can.

A label has one place on its part, kept across zoom and across undo. What another zoom can't hold there says less of itself or fades, and comes back in the same place, and it never goes looking elsewhere for another zoom's sake. Undo and redo bring back what stood there. Opening a project reads it afresh, so opening it twice reads the same, and its lines are laid out before they're painted, so nothing settles after the first look.

A name sits above the part, or below if all its ports face up, where its connections leave, past any rings on that edge. It keeps off lines as well as parts, words and notes, and keeps 3 px from other words so two names don't read as one. Each spot is tried along that side, then a little further out, then on the next side: a line through a name costs more than saying less of it, and standing outside the part's frame or past the edge of the board costs more again. A line it can't avoid passes under it, on a ground matching what's around it. With more than two lines there it stays out, and a hover says it. Bigger parts choose first. Selected, a part's name makes way for its ports' names.

Text never overprints text. A name says as much of itself as it can, in this order: all of it on one line, on two lines, all of it on the next side, then a shorter form, then cut off. The shorter form drops what's in brackets, and among names on the board that start the same, what they share: `Pex-A 1/2" -> 1/2" NPT Male` beside `Pex-A 1/2" -> 3/4" NPT Female` says `1/2" NPT Male`, so fittings can be told apart. A hover says the whole name. Below 30 % zoom only parts 40 px across keep a name, on one line. As on a map, a name doesn't repeat right beside itself: within 260 px for parts under 40 px, within 120 px for parts under 120 px.

From 75 % zoom a part with a price says it beneath it, quietly in ink 3, where nothing else is. Further out, across a whole board, it would be a field of numbers, and the parts list says it better.

A dashed box is 120 px along its longest side at true size, with the proportions of its drawing, never under 64 px, and square with no drawing. It has an 8 px radius, a one pixel dashed ink 3 line that steps back further out, and a `--art-unknown-fill` ground. Its drawing fills it, with its ports on the drawing's terminals, and its name sits outside like any part's. What marks it out:

- Zoomed in past true size it keeps its size, while real parts grow around it. Zoomed out it takes millimetres and shrinks with them, so a project with many of them still fits on screen.
- It has no size badge and shows no measurement when selected. From true size it says `size unknown` beneath it, and the panel always does.
- Any length that touches it is not verified.
- In the parts table it is a small dashed thumbnail.
- It turns with Shift+R like any part, its drawing and ports with it.

The right panel shows the drawing beside its reference photo, equal in size, so the two can be compared.

## Interaction

### Focus

A press on a button doesn't take focus, as on a Mac, so a shortcut next goes on to the work and no ring appears. The exception is a field being typed in, which loses focus so it keeps what's written. Keyboard focus shows as a thin line in the strong accent, by `:focus-visible` only.

### Familiar shortcuts

These follow Figma and Paper, so nothing needs learning.

| Keys | Action |
| --- | --- |
| V | Select |
| H, or hold Space and drag | Pan |
| F | Frame tool |
| T | Note |
| Shift+1 | Zoom to fit |
| Shift+2 | Zoom to selection, up to 400 %, or 200 % for something under 200 mm |
| Cmd+0, Shift+0 | 100%, one screen pixel per millimetre |
| Cmd+Plus, Cmd+Minus, pinch, Cmd+scroll | Zoom |
| Cmd+G, Cmd+Shift+G | Group, ungroup |
| Cmd+Alt+G | Frame the selection |
| Cmd+D, Alt+drag | Duplicate |
| Cmd+Z, Cmd+Shift+Z | Undo, redo |
| Arrows, Shift+arrows | Nudge 1 mm, 10 mm |
| Option+A, H, D | Align left, horizontal centres, right |
| Option+W, V, S | Align top, vertical centres, bottom |
| Control+Option+H, V | Distribute horizontally, vertically |
| Option+R | Rulers, show and hide |
| Shift+R, Shift+Cmd+R | Rotate a quarter turn clockwise, anticlockwise |
| Cmd+] and Cmd+[ | Bring forward, send back, one overlapping part at a time. With Option, to the front and back. Parts only: a frame or a note keeps its place. |
| Enter, Shift+Enter | Into a group or frame, out of it |
| Cmd+click | Select through a group |
| Cmd+\ | Hide panels |
| Backspace, Delete | Delete. A part takes the connections on it along, and says so with Undo beside it. |
| Esc | Close or cancel what's on top, then deselect: see [Esc](#esc) |

**Letters and typing.** A bare letter only acts on the canvas, with nothing being typed, and never on a key repeat. It waits 140 ms, and a letter within 250 ms of the one before is someone typing, so typing a word on the canvas does nothing at all: "Solar" neither starts Simulate nor picks up a roll. Anything else that follows, a press or another key, makes a waiting letter act at once, so working fast never feels the wait.

A right click, or Ctrl+click, takes what's under the pointer and offers what can be done with it: on the canvas, on a part or connection, and on a row of the parts list.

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
| Cmd+K | Find a part or an action: anything the app can do, what's on this project, and what's in the Catalog, from one field |

A menu item whose key would also type a character, such as `C` or Shift+R, is disabled while a field has the keyboard, so nothing typed can go to the menu.

### Esc

One rule everywhere: Esc closes or cancels the topmost thing, one press at a time, and leaves focus on the work, so every shortcut works next.

1. In a field: a popover's search closes with its popover, and so does the add panel's, which lets go of a connection waiting on it. A note keeps what's written, and so does a label. A table cell and a frame's name go back to what they were. A search clears. Either way focus leaves the field.
2. A menu, a popover or the search-everything field closes.
3. A gesture in progress cancels.
4. The shortcuts list closes. A press anywhere else closes it too.
5. A roll in hand goes down, and a tool goes back to Select.
6. The right column's panel closes: the Guide back to the check it came from, or to what it covered; Checks over a simulation back to its switches; Simulate stops.
7. The selection clears.

### Selection, frames and zoom

- Dragging empty canvas draws a marquee. Space or H pans. Shift+click adds to a selection. Multi-drag moves the group as one.
- Dragging inside the outline of what's selected moves it, from a blank spot or a connection that isn't selected, and for one selected frame from anywhere clear inside it. A click there without dragging does what it would have done with nothing selected. A double-click on a selected group takes the member under the pointer, or from a blank spot the nearest one, and on a selected frame goes to what it holds.
- A dropped part inside a frame belongs to it. Frames nest and groups nest, as in Figma.
- Parts snap to alignment guides, landing on a whole millimetre, to equal spacing with the space marked, and otherwise to a 10 mm grid. Ports also line up exactly with the far ends of their wires. Cmd held while dragging frees it to 1 mm, and Shift keeps it to one axis. Modifiers act at once, also in the middle of a drag.
- Labels and ports stay one size on screen at every zoom, over a world in millimetres. Fine details hide when a part is below 40 px wide.
- Real size is the design, so a tiny part stays tiny, and stays easy to find and press. Under 16 px on screen it takes a press as if it were 16 px, ahead of the wires that end on it, and gets a quiet hairline ring of one size around its drawing, down to 20% zoom. Selection and hover mark that same box. The tip names it on hover.
- A note is the exception, as it should read at the zoom a person works at. Its text shrinks with the canvas down to 10 px, the smallest text anywhere, and stays that size. Where all its words would cover parts or another note at this zoom, it's a small mark with its first words, or the mark alone if it's short or there's no room for them. Below 20 % zoom a longer note is only the mark and a short one shows nothing, so many notes never bury a project, and a mark gives way to a frame's title. Pointing at a mark or selecting it opens the note, and a double-click edits it.
- Finding something, from the Parts panel or Cmd+K, pans to it and selects it, and zooms in if it would be under 72 px on screen: far enough for about 160 px, between 40 % and 125 %, so it's in its surroundings and close enough to work on. A check pans and selects at the zoom a person is working at, as they're going down a list and not looking for one thing, unless the thing would be under 12 px. All of what's found comes into the part of the view clear of the rulers and what floats at its foot, further out if it has to. Shift+2 on something under 200 mm stops at 200 %.
- Dragging at the canvas's edge slides the canvas. It waits 120 ms, so passing near the edge moves nothing, picks up over 300 ms, and goes at up to 420 px a second at the edge, more only past it.
- A small float at the bottom left of the canvas shows a scale bar in real millimetres beside the zoom level, which opens a menu of presets.

### Connections

There are two ways to draw, and neither needs a size first.

**Where a press takes.** The body of a part moves it, and a ring wires it. No mode, no selecting first, no guessing from the direction of a drag. It holds at every zoom, because the rings get out of the way as the part gets small: at least 60 % of a part always means "move it". Every port has a ring, shown on hover with a crosshair over it. A press on one starts a connection with no hover before it, ahead of moving the part:

- **They fit on the part:** each ring sits on its real port, and takes a press within 9 px on a part with room, or no further than it's drawn on a part under 120 px, less where a neighbour is closer so each has its own area. A press on the port itself counts as one on its ring.
- **Some crowd:** those spread along their side to 11 px apart, a hairline joining each to its real port.
- **They'd cover the part,** leaving under 60 % of it free, or the part is under 24 px on screen: all of its rings step outside it, in a row per side, 13 px apart, each joined to its port by a hairline. The whole part is then free to move, and a ring takes a press within 6.5 px, no hover needed. Where such a ring stands over another part, what's visibly there comes first until its own part is hovered and its rings show.

A connection ending on a part doesn't take a press from that part's body either. One passing over a part still takes a direct press on its line.

**Drag port to port, the default.** With nothing picked up, press on a port. Within 90 ms only ports that can connect stay lit and the rest dim to 42%, with a small grey cross on those that cannot. A water outlet never lights up for a battery. The route draws as a thin dotted line in the kind's colour, and release on a lit port, or anywhere over a part to take its nearest lit port. A part whose rings don't fit shows them as the pointer comes within 56 px. The connection starts undecided and stays selected, with the [material chip](#material-on-the-connection) beside where it landed. Release on empty canvas opens the add panel there, listing what connects to that port, and picking a part places it with the port that fits at that point, connected, as one Undo step. Esc lets the line go. While drawing, a small undecided spool and the live length ride beside the pointer, and the spool turns as the line pays out.

**What can't connect says why.** Over a port or a part it can't take, the cross grows and one ink line appears where the pointer is, in the pack's own words: `Water doesn't connect to DC power.` or `Hose 12 mm doesn't carry DC power.` When that same part has a port that can take it, the line names it, `Use +.`, with a label printed in capitals read as a word, and its ring lights up with the snap's halo. The length chip gives way to it. Letting go there leaves the reason for 3 seconds while the line fades, so a connection never just vanishes. A roll in hand says the same over a port it can't carry, before and on a press.

**Material on the connection.** With one undecided connection selected, a small chip stands beside it, at the point it was let go of if it's just been drawn, moved along or across the line as far as it takes to cover no part, port or word: its length, then up to three materials to take in one press, then `More`, or `Choose` when there's nothing to offer. It offers what meets the suggestion, smallest first, and with no suggestion what this project already draws with. With neither it offers nothing, as the app never guesses a size. The chooser behind `More` is the same one the panel has, with the same guard. The chip blocks nothing: a port under it still takes a press, and anything else carries on and leaves the connection undecided. `M` opens the chooser for what's selected. Several connections selected have one Material row in the panel, and the choice goes on all of them as one Undo step.

**Roll it out.** Pick up a roll with a press in the sidebar or R. R takes the last roll, the first on the list if there's been none, and with none on the list opens the add panel on what's drawn with. The roll rides just below the pointer, so the port stays in view, and ports light as above. Press on a port and drag. As you drag:

- the roll spins and unspools, one turn for every 200 mm of drawn length,
- the line grows from the roll in the material's real width,
- the chip beside the cursor shows drawn length and what is left, and its numbers tick,
- the spool in the sidebar empties in step.

On reaching a port the line snaps within 12 px and settles with a small overshoot of 1.5 px over 220 ms. Roll-out stays active for the next connection until Esc.

Routes are square with draggable bends and keep their shape when a part moves: only the segment that touches the moved port stretches. A new route goes around the parts, their names and the notes when its plain shape would cross one or run along one for a long way, with few bends. It keeps 32 mm clear on a long run where there's room, 14 mm where there's less, and may pass as close as 4 mm where that's the only way through, as a gap between two parts beats going around a whole row. A name is something to go around when that costs little, not a wall. It leaves its own part directly, and doesn't go around that part's own name. A port covered by another part can't be reached without crossing it, so the route crosses as little of it as it can. It doesn't shift by itself afterwards, so the person's bends are always kept. Reroute asks for a fresh one.

### Adding a part

`+` at the top of the rail, or `A`, opens the add panel. Search has focus and everything can be reached from there: arrows walk the results, Enter takes one, Backspace in an empty field goes back up, Esc closes. It always opens at the top with an empty search, on what's recent, then shelves with a real drawing on each, gathered under the heads packs give them, in the order a system is thought of: power and storage, charging, protection and switching, cables and hoses, loads, water, heating. One shelf per category in a group, however many packs bring it. Fuses and the like fold by family, so a tile unfolds into its ratings. Inside a shelf, a line at the top says where you are, `All parts / Fuse / MEGA fuse 32 V`, and each step back is a press. Below it one quiet line from the pack says what's typical, and a version the checks already suggest for this project says `Suggested here`, with why on hover. The app never picks one without a suggestion behind it. A search finds everyday words too and ranks what a thing is first. Parts are tiles with their drawing at about 138 by 64, so a person who knows the product can name it, with their name and key measure beneath.

- A press or Enter on a part: the panel closes and the part is on the canvas at once, selected, where a careful person would put it. That's beside what's selected or was placed last, along the way the system runs, as its pack's `flowOrder` says: what comes after goes to the right along the row, what comes before to the left, and the same sort of thing stacks underneath. Another system starts its own row. With no room left along a row it goes under the row's end, then to a new row from where the row starts. It's whole in view with its name, clear of parts, names, notes and connections, and what's there never moves. With no room left at all it lands past the rest and the view takes them all in. There's no moment when it looks placed and isn't. Undo takes it back, a drag moves it and the arrows nudge it.
- Enter only takes what it can't be wrong about unseen: a part that goes by every word searched for, whole, or by the start of the word still being typed. What's drawn with is told apart by its size, so a word many of those go by, such as `hose`, doesn't say which. That, and anything else that merely holds those letters, is listed, and Enter points at it, for a second Enter to take. Arrows always choose.
- Holding Shift on the press or the Enter goes straight on to the next part, with the search selected and the list where it was, and the part lands clear of the panel. On its own the panel stays closed, as the next thing is usually to connect.
- Dragging a tile out chooses the spot first: the part rides the pointer at true size, pale with a dashed edge, its ports, its size chip and a label `Let go to place`, and can land on a connection to splice into it.
- A cable or hose comes to hand, and joins the parts list if it's new. They read as a list of rows 30 px high, about 15 to a screen, with a small spool, a name and a size, as what tells them apart is words and not an outline.
- `List only` on a tile as the pointer rests on it, or Cmd+Enter: the part joins the parts list and is not placed.
- Right click on the canvas: `Add part…` opens it there, and the part lands where the click was.
- Over the parts list, `Add a part` opens it beside the button, and what's picked joins the list.
- Cmd+K stays a launcher. A part found there lands the same way.

- From the Parts panel or the table onto a canvas: the part is placed. From the table, hold over a canvas tab for 450 ms and it opens with the part still in hand.
- Onto an existing connection: if the part has a compatible in and out, the connection highlights, opens a gap, and the part splices in on release.

### Feedback for each action

| Action | Feedback |
| --- | --- |
| At rest | A port whose name ends in `+` or `-` draws that sign on its ring until something is on it, so which is which reads without a hover. |
| Resize a frame | Its size stays beside its foot as a small ink pill while it's dragged, and the panel's figures follow. X and Y follow a move the same way. |
| Hover a port | Grows from 8 to 9 px, name and kind in a tip on the ring's outward side, past the part, so it covers no other port and not the part's name, and how many connections are on it, which it says takes more. A port keeps a keyline in the canvas colour, so it reads on any drawing. |
| Select a part | Its ports say their names beside their rings, down to 20 % zoom, and in a further row where they'd run into each other, with a hairline back to the ring. A port that's only a sign has it on its ring. |
| Land on a port in use | The length chip says it joins what's there. A port takes as many connections as a person draws to it. |
| Drag starts on a port | Others dim in 90 ms, compatible stay lit |
| Snap to a port | Halo of the kind's tint, settle, optional tick, off by default and set in the shortcuts list |
| Roll draws | Roll spins, length ticks, ring empties |
| Roll runs out | The ring empties fully, the row in the sidebar lands afresh over 420 ms and highlights, and a popover explains why, whether it opens a new roll or moves up to the next size, which the chip beside the pointer says as it happens: `now a 10 m roll`. Undo is one step. |
| Part lands | 220 ms settle, row moves from Not placed to Placed |
| Fuse splices | The gap closes around the fuse |
| Suggestion accepted | The line changes to the material's width and colour in 180 ms |
| Check appears | Pin fades in where the problem is, the count ticks. No toast. |
| Fix applied | Pin leaves, ordinary Undo |
| Simulate | Dots flow along lines at a speed tied to current or flow, and values appear on connections. Values keep off parts, names and each other, the smallest gives way when there's no room, and the same value doesn't repeat right beside itself. The connection being looked at always shows its own. |
| Reduce Motion | All of the above without motion. The values and end state stay. |

### Simulate

A mode in the title bar, with Stop in its place while running. Other tools still work. A roll in hand goes down when it starts, R does nothing during it, and picking a roll in the sidebar ends it. Trying switches leaves the design as it was, so it doesn't mark the project Edited. What's switched on saves with the next save, and undo steps through it. The right column lists what can be switched on, loads and sources alike, and switches that can be opened. With no readings anywhere, one line says what's needed and has the way to it: `All on` when everything is off, and otherwise the checks, where what's missing is listed. What water only passes through, such as a tank or a valve, has no switch. A load switched on with no supply says what stands open on the way. Networks with no readings say so in one line per reason at the top, gathered, and open to where and what, so the controls stay on top. Pins hide. Values appear on connections in the pack's unit, such as `10 A` or `6.2 L/min`, only where something is moving, and on a connection under the pointer or selected even when nothing is. A value keeps off the drawings. A part's switch sits beside its top corner, or further down that side, or the next side that's clear of names and values.

### Opening a project

No wizard, no tour, no checklist. **A control shows when it can do something now. Nothing is removed, only unfolded.** Everything is in Cmd+K and on its shortcut from the first second, and `Show every control` in Cmd+K unfolds the lot.

| When | What shows |
| --- | --- |
| A new project | The canvas, the sidebar with nothing but `Add a cable or hose`, `+`, `Add a part` in the middle, `Start from an example`, and the name. The sidebar is empty, with nothing to list yet. Tools and zoom stay quiet, and `?` comes with the first part. The right column keeps its place and shows nothing: the canvas's dots run on under it to the window's edge and `Add a part` stands under the name, so it reads as one surface. |
| First part | The right column's content, whose ground fades in over the dots, the rulers, the tabs, `Cables and hoses`, `?`, Guide and Agent. Ports are out on every part, and one quiet line says to drag from one, once ever. After the first connection, ports stay out on what's selected and on any part with nothing on it yet, which is what's waiting to be wired. |
| First connection | The material chip and Checks. |
| A network with a supply | Simulate. |

The part lands first and the rest follows in the order it's useful, over about half a second: the panel, then the rulers, then the hint. Everything has its place from the first second: the sidebar and the rail stand where they will stay, the right column's width is held, and controls fade in over `--duration-base` in places kept for them. So nothing shifts when a part lands, and they stay for that project. A project that opens with something in it shows everything at once, framed whole. Rulers come with the first part, and `Option+R` or Cmd+K hides them.

Information follows the same rule. On the canvas a part says its name, and a price only on hover or selection. A part's panel says what it is and what's wrong with it first, with facts one press away.

**Nothing a person made goes without their saying so.** `Start from an example` is offered only on a blank project, with nothing in it and nothing to undo or redo, so it can't replace work: an empty canvas in a project with something in it offers `Add a part` alone. New, Open, Open Recent, a file from Finder, Revert, Close and Quit ask first when there's unsaved work. An agent is refused unless it says it asked. A right click anywhere but a field never shows the web view's own menu, with its Reload. A file dropped on the window does nothing.

### Catalog

What the add panel shows. A search also finds the everyday words packs give, such as "main switch". What it says a part is comes first, by its category and those words, so `solar` is a panel before a solar cable, and among equals the most common kind in the results comes first. A name wraps to two lines, and anything cut off in the window says itself in full 250 ms after the pointer rests on it. A part with no size isn't listed beside the same part of known size. An empty result offers one quiet step: add what was typed as a person's own part by saying what it connects with, from what packs offer, such as `DC load  + and −`. It lands like any part, and can be wired. The agent's prompt to copy is one press further, and so is a plain box with nothing to connect, which stays on the list. A plain box that's selected says it has nothing to connect to yet and offers the same choices. A fact a pack marks as stated, such as a load's rated current, stands as a field near the top of a part's panel while it's unknown.

## Art guide

Part drawings are detailed, clean 2D product illustrations. You should recognise the actual product at a glance: its real colours, housing shape, terminals, vents, screws, display and label areas. They are stylised and not photographs, but they are rich rather than minimal. Each one is drawn from a reference image and the real dimensions, by a person or an agent working alone, with this guide as the only style reference. Style A, flat tone, is the base, raised to this detail level.

### The file

- One SVG per part, in the pack's `art/` folder.
- `viewBox="0 0 W H"` where W and H are the part's body width and height in millimetres. One unit is one millimetre, with the origin at the body's top-left.
- No `width`, `height`, `transform` on the root, or scale wrappers. No text, logos, trademarks, filters, images or external references. Subtle linear gradients and clip paths are allowed where they make a form read, such as a cylinder or a rounded housing. Printed text on a label is suggested with thin bars.
- No port positions. Ports live in the part's data.
- Named layer groups, in drawing order, using `id`: `body`, then part-specific ones such as `head`, `bowl`, `motor`, `vents`, then `plate`, `terminals`, `barbs`, `lever`, then `detail`. The `detail` group holds the finest shapes, and the canvas hides it when the part is very small on screen.
- Brand and model are never in the SVG. The app draws them as live text from the part's data.

### Materials

Common materials come from this table so parts look related. Each material has a base tone and a shade, and a highlight or a third tone is fine where it adds form. A part's own real colours, read from its photo, are used as well: a blue inverter housing is blue, a red busbar base is red.

| Material | Base | Shade | For |
| --- | --- | --- | --- |
| Steel | `#D6D6D2` | `#B4B4AE` | Bolts, brackets, nuts, stems |
| Brass | `#D9B45B` | `#B8923E` | Fittings, barbs, valve bodies |
| Plastic | `#ECECE8` | `#CFCFCA` | Light housings, bowls, tanks |
| Black housing | `#4A4A47` | `#2F2F2D` | Dark housings, motors, terminal bars, caps |
| Label plate | `#F7F7F5` | `#E2E2DE` | Displays, label areas |
| Accent | `#E9BE2A` | `#C79F16` | One thing that makes the part recognisable, such as a yellow lever |

Colours must be true to the product and slightly calmer than the photo, so the canvas stays composed. Connection colours are still the loudest thing where they run.

### Shape kit

Build with these shapes, sized in real millimetres, so that all parts look related.

| Shape | Recipe |
| --- | --- |
| Body | Rectangle with 2 to 8 mm radius, in the main material |
| Edge band | A shade rectangle along one edge, the only shading most parts need |
| Vent or fin | A row of 8 mm bars with 12 mm gaps in the shade tone |
| Terminal bar | Black housing bar with steel circles at the real terminal spacing |
| Bolt or stud | Steel circles with a darker ring and a small highlight, with a nut or hex where visible |
| Screw | A small dark circle with a slot, at the real corners |
| Label or display | A plate with thin bars for text, and a darker inset for a screen |
| LED | A small coloured circle where the product has one |
| Barb | A brass or steel stub with 2 to 3 shade ribs across it |
| Thread | A stub with 3 thin shade lines |
| Cylinder | A rectangle with a shade band on one side, not a gradient |
| Lever | A 16 mm rounded bar in accent, with a steel pivot circle |

Use `rect`, `circle`, `ellipse`, `line` and `path`. Aim for 40 to 200 shapes on a device such as an inverter or charger, and 15 to 50 on a small part such as a brass tee. Reuse repeated shapes with `<use>` inside the file.

### Detail level

Viewed at about 120 px wide, a person who knows the product should name it. Zoomed in, it should reward looking: housing edges and bevels, terminals with their bolts, cable entries, vents and fins, screws, display, label areas, LEDs, buttons and mounting ears, each at its real position. Details down to about 1 mm belong, placed in the `detail` group. Leave out readable printed text, logos, photographic reflections and textures. Stay flat on: no perspective.

### From one photo to a finished SVG

1. **Find the dimensions.** Read width and height from the datasheet or dimension drawing, and record the source. If there is no confirmed size, keep it as unknown and draw in proportion to the photo. It then shows in a dashed box.
2. **Choose the view.** Use the face with the connections, flat on, with no perspective. Correct for perspective if the photo is angled.
3. **Set the view box.** Set it to the real width and height. Validation rejects a drawing that does not match the body.
4. **Trace the silhouette.** Block in the outer shape with `rect` shapes in the main material. Do not auto-trace. Check that the outline alone is recognisable.
5. **Add every feature that identifies the product.** Use the shape kit, at real positions measured from the photo against the known size. Work from large forms to small.
6. **Assign colours.** Read the product's real colours, then use materials from the table for steel, brass and the like. Add shade and highlight where they give form.
7. **Add the fine details** to the `detail` group.
8. **Name the layers** and remove anything unused.
9. **Compare.** View it beside the photo at 100% and at 120 px wide. If you can't tell which product it is, add what's missing. If a detail just makes noise at the small size, move it to `detail`.
10. **Run the pack check.** `yadori pack validate` checks view box against body, allowed elements and that no text is present.
11. **Record the sidecar facts** in the part's data: `referenceImage`, the dimension source and date, and who drew it. Anything unconfirmed stays unknown.

### Examples of what a part needs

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

### Styles considered

- **A Flat tone, chosen and raised in detail:** real colours and materials with no heavy outlines. Materials read at once, and products are recognisable at a glance.
- **B Outline:** crisp when zoomed in, but outlines clog at fit zoom and compete with connections.
- **C Stencil:** clear silhouettes, but heavy across hundreds of parts, and it hides materials.

## Alternatives to revisit

| Choice | Alternative | Why not now |
| --- | --- | --- |
| Tabs in the title bar for canvases | A canvas menu, a left sidebar | Both add chrome for what is two tabs today |
| Checks list in the right slot | Under the left panel | Checks point at the canvas, so the right slot keeps them beside it without changing the left panel |
| One true-scale canvas | Schematic first, simplified until placed in a real-size frame | An open decision for the owner. True scale is recommended because it is one drawing, shows what fits and gives a length from the drawing. It has not yet been tested with connections. |
