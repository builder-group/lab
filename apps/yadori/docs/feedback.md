# Feedback: building a van with today's tools

A living doc. Notes from planning a real van build (Renault Master L2H3, full-time, all year) with **wireframed** (web, localhost:3000), **Yadori** (desktop + MCP) and **Notion** (as the parts list / budget workaround). Written by Claude while doing the work, for the next Yadori (or whatever it gets called).

Scale: ✅ must · 🟡 nice · 🔵 later · ❌ don't

---

## The vision in one line

**The parts list is the core.** Everything else is a view on it: wiring diagram, plumbing, layout in the van, 3D, budget, buying, invoices. Today that core lives in Notion, and the diagram tools each keep their own disconnected list.

---

## What each tool taught us

### Notion (the workaround that worked best for planning)
- ✅ **Variants / bundles (A/B/C) per system** with totals, one "picked". Trimming moves a part to a higher variant instead of deleting it. That made every budget talk easy.
- ✅ **Two levels:** main components as single rows (link, price, status), cables and consumables as **kits** (one row, breakdown and sources in the note). 35 → 30 rows, same total.
- ✅ **Price with source:** every price has an idealo/Amazon/shop link and a date; estimates are marked "est.".
- ✅ Status flow: Idea → Planned → Ordered → Received → Installed / Dropped. Merged rows become Dropped with "merged into …", nothing is deleted.
- ❌ No diagram, no checks, no units, rollups unreadable via API, totals calculated by hand.

### wireframed
- ✅ **"Generate entire system"** from a few inputs (voltage, bank Ah, inverter W, solar W, loads, standard). A full schematic with fuses, isolators, cable sizes in one click.
- ✅ **Tools → Auto layout (template style):** zones (engine charging | solar | shore → DC distribution + grounding → DC loads | monitoring | AC → batteries). Very readable. Should be the default after generating.
- ✅ **"Compare all parts"** per role (battery, inverter, DC-DC, panels, MPPT, busbar) with fit bars. The best part picker I saw, but hidden in a collapsed section.
- ✅ BOM with consumables (lugs, ferrules, heat shrink, MC4) and CSV export; "Fix it for me" on checks; Cable runs panel.
- ❌ Wrong defaults: UK socket at IEC/230 V, £ prices, 800 Ah when asked for 628 Ah (brand filter forced Victron), BMV + SmartShunt both added, Lynx Power In always added.
- ❌ Battery brand filter is global, not per role. EasyPlus exists but filed under "AC-DC chargers", so the inverter picker never offers it.
- ❌ Loads are presets, not a real load list → no energy budget (Wh/day vs. battery and solar).
- ❌ Ratings: USB-C "rated current" read as 12 V input current; heater has no startup current; one generic USB part, no USB-C PD.
- ❌ Doesn't know Lynx modules bolt together (let a switch sit between them). Combi units' built-in RCD/MCBs not modelled → false "no AC protection".
- ❌ Storage only in IndexedDB, no export that lands where you expect, no API. As an agent I edited IndexedDB directly; that was faster than the canvas, which says a lot.
- ❌ Canvas at fit zoom: ports 3 px apart, clicking a part starts a wire.

### Yadori (current)
- ✅ **Agent-first:** MCP with guide → state → commands → checks → preview. Every batch is one Undo step, live in the window. I built a whole system without touching the canvas.
- ✅ **Facts carry sources** (datasheet, manual, revision, date). Unknown stays `null`. "Not verified" is never a pass. Checks show their working (inputs, method, deciding value) and suggestions name the deciding test.
- ✅ Guardrails: agent statements are marked "stated by agent"; an agent can only *propose* dismissing an error; `part.add` from an agent refuses sourced facts.
- ✅ True-mm canvas, real drawings, `layout.check`, `preview` as an image. Packs for electrical-eu, water-eu, gas-diesel (the heater has fuel/air/exhaust ports).
- ✅ It caught real things: a 24 V pump on a 12 V system, the Orion XS 60–70 A fuse range (verified against the Victron manual).
- ❌ Suggestion fix commands fail validation (`part.add {id}` without `definition`); `catalog.add` works.
- ❌ Catalog gaps for a normal van: EasyPlus, SmartSolar 100/50, 280–314 Ah LiFePO4, Class-T, RCBO, Schuko socket. Most parts have no price.
- ❌ "Same part, other capacity/price" (WattCycle 314 Ah ≈ a battery) has no light path: either full `add_part` with SVG, or start from another part and inherit its drawing and wrong facts.
- ❌ Can't set the MEGA fuse per Lynx slot → false 400 A errors. Blade fuse block has one rating for all 12 ways.
- ❌ Unit conversion as a hard limit: "4 AWG (21.2 mm²)" blocks metric 25 mm² cable that Victron's own table lists for that terminal.
- ❌ 230 V runs suggested at 10 mm² for 16 A (derating with unknown conditions?). 3 parallel panels have no combiner part.
- ❌ 65+ "not verified" items are a wall. Needed: "these 5 facts would clear 50 checks".
- ✅ Real insight from the ampacity check: 2 batteries in parallel, each with a 200 A fuse, feed one shared cable (main switch → Lynx). Yadori flags 50 mm² H07V-K (175 A in free air at 30 °C) as too thin for a 200 A fuse. Nobody had raised that in planning.
- 🟡 Verified: Yadori's capacity table (YDT-1) is "lowest public value, rounded down": 175 A for 50 mm² in free air, vs. 198 A in the DIN VDE 0298-4 table 11 excerpt (Bayka). Cautious on purpose and documented in the guide, but the error message doesn't say "cautious table". Show the public range (175–198 A) and the derating in the message.
- ❌ Unset Lynx MEGA slots count as 400 A and raise "fuse larger than cable" on every Lynx output. Noise that hides the real findings.
- ❌ No cable prices in the catalog, so the materials plan gives metres but no cable budget. The budget showed €3,200 "known" with 20+ gaps.
- ❌ No MC4 Y-branch / combiner part: 3 parallel panels became 3 separate pairs down from the roof (~39 m solar cable instead of ~15 m).
- 🟡 Estimating lengths without a van layout means "extra metres" per run. A rough van outline (cabinet, roof, front, bed) with real-size frames would give lengths for free.

---

## Principles for the next app

1. ✅ **Parts list = source of truth.** Diagrams, layout, 3D, BOM, budget are views. Drag a part from the list into any view.
2. ✅ **Facts with sources and dates; unknown stays unknown** (Yadori). Same for prices: dated observations with seller and link, never overwritten.
3. ✅ **Variants are first class:** A/B/C per system, one picked, totals and deltas ("C vs. B: +€467 = Cerbo +210, Touch +149, …"). Cutting moves things, never deletes.
4. ✅ **Two levels of detail:** components individually; cables and consumables as kits **derived from the diagram's cut list**, so the kit price updates when wiring changes.
5. ✅ **Agent-first API:** commands, one Undo step per batch, preview, layout check, checks with working. Docs for agents in the app (`get_guide`).
6. ✅ **Start fast, then be right:** a generator (wireframed) + template auto-layout, then Yadori-grade checks.
7. ✅ **Region:** socket type, currency, suppliers, standards in one setting.
8. ✅ **Unknown-facts triage:** rank missing facts by how many checks they unlock.
9. 🟡 **Cross-system view:** energy budget from the load list (W × h → Wh/day vs. battery and solar by season), weight and axle/roof load, one project for electrical + water + gas + structure.
10. 🟡 **Easy "variant of a catalog part":** override capacity/price/brand with a source per changed fact, keep the rest, mark the drawing as "borrowed".
11. 🟡 **Buying flow:** status, price paid, invoice/receipt file, supplier link; budget = planned vs. paid.
12. 🔵 Import/export (CSV, Notion sync), share link, versions to compare directions.
13. ❌ Don't: hard limits from unit conversions, global brand filters, presets instead of real loads, storage only reachable by digging into the browser.

---

## Feature ideas (from real moments)

| Idea | Why (what happened) | |
|---|---|---|
| Per-role brand and model picker as the main path | wireframed forced Victron batteries; "Compare all parts" was the fix but hidden | ✅ |
| Combi units in every role they fill | EasyPlus missing from the inverter picker | ✅ |
| Kits from cut list, with price per metre and lug packs | Notion kits were hand-calculated from idealo | ✅ |
| Price observations from idealo/shops with date, Black Friday flag | Renogy 2-pack €397.99 vs. €250 estimate; WattCycle BF 2-pack | 🟡 |
| "What would clear the most checks" | 67 not-verified in Yadori | ✅ |
| Lynx/modular busbars with per-slot fuses | false 400 A errors | ✅ |
| Main-switch placement rules (between bank and bus, not between bolted modules) | both apps got it wrong or allowed it | 🟡 |
| Dashboard/monitoring as a choice with trade-offs (SmartShunt BT vs. Cerbo) | took 5 messages to explain | 🔵 |
| Requirements → system sizing (2.2 kWh/day, 5–7 days, winter) | we kept recomputing by hand | 🟡 |
| Vehicle geometry from the maker's body-builder guide (roof flat width/length, cutout zones) + a roof planner for panels/skylight/fan | the 600 W plan didn't fit: H3 roof flat top is only ≈1270 mm wide (measured from Opel Aufbaurichtlinie p. 121); found by a separate agent, not by any tool | ✅ |
| Panel catalog with real dimensions, filtered by "fits this roof" | Renogy 200 W flex is 1605 × 748 mm, two don't fit side by side | 🟡 |

---

## Open questions

- One app for planning and buying, or planning app + export to the person's own tracker?
- How much of the catalog should be curated vs. added by agents from links (with the add-part flow)?
- Physical layout in the van (lengths from real positions) in v1, or later?

---

## Log

- **2026-11-12** · Diesel heater in Yadori: the gas-diesel pack has the Air 2D with real ports (fuel, combustion air, exhaust, warm air, 12 V, pump drive), but diesel isn't checked, only drawn and counted; the rules live in a guide article. The real finding came from the vehicle maker's PDF, not a tool: Opel forbids drilling the tank and requires a return-line T, while Autoterm's manual forbids the return line. The new app should hold vehicle-maker rules next to device-maker rules and flag conflicts. Kit contents ("is the display included?", "is a T included?") decided the price; a part should be able to list what's in the box, so the parts list knows what's covered.
- **2026-11-12** · Water in Yadori (same project/canvas as electrical, pump shared): caught a missing pump inlet strainer and a missing shower odour trap, and its guides warn that John Guest and Reich Uni-Quick "12 mm" aren't confirmed compatible and that Shurflo ports are 1/2" NPSM (not BSP). Every port needing a connection exposed Notion gaps: filler hose, tank vent, waste hoses, grey drain valve. Friction: no John Guest in the catalog (only Reich Uni-Quick / PEX-A), one generic "water" port kind (no cold/hot/waste, so checks can't tell potable from grey), a custom hose without `carries` silently gets quantity 0, no valve/fitting kits as list items with counts derived from bends/tees in the routing.
- **2026-11-12** · Finishes as their own bundle: cosmetic layers (vinyl, cushions, panels, slats) moved to "Finishes B – later", A = bare (€0). Picked build €13,491 → finishes are a €556 decision for later. Pattern for the new app: a "defer" bundle per system so unknown choices don't block the plan. Notion friction: rollup totals can't be read via SQL, so verifying a total means re-summing parts by hand; the new app needs queryable totals per bundle/version.
- **2026-11-12** · Solar wiring: I suggested 2S2P for the 28.8 V ShadowFlux panels; Yadori flagged 67.2 V > 60 V (TÜV Merkblatt 769, extra-low-voltage limit). Switched to 4P (33.6 V), which is also better in partial shade. A real catch an agent missed. Also: Notion Requirements/Decisions pages drift from the parts list (still said 600 W / 3×200 W / no Cerbo); the new app should derive key figures and "direction" rows from the picked parts, not hold copies.
- **2026-11-11** · Priced the Yadori parts list from Notion/idealo (28 prices via `part.edit`, 15 custom items via `add_part` with `svg: null`: lug packs, heat shrink, MC4 Y-branch, fuse set, crimper, campsite cable, dimmers, mounting, small parts, 230 V side). Result: Yadori electrical €4,544 vs Notion B €4,550, within €6. Friction: roll lengths can't be changed by command (`part.edit` has no `material`), so 50/70 mm² round up to assumed 5/10 m rolls although shops sell them by the metre; `materials --json` has no line totals; budget can't be split by system/bundle (fridge, Maxxfan etc. sit in the same total); no lug/heat-shrink/MC4 parts in the catalog and no automatic count of cable ends. A "consumables from cable ends" feature would replace the hand-made lug packs.
- **2026-11-11** · Fix A (150 A MRBF per battery, 70 mm² shared runs) cleared the battery errors; the shared run still flagged 300 A > 225 A until a 200 A main fuse was inserted. Then: Yadori counts chargers back-feeding through the Lynx (270 A) and asks for 100 mm² "strings together". Very strict; useful to see, but needs a "strict vs. common practice" toggle. `run.insertPart` to model Lynx MEGAs leaves fake cable stubs inside the Lynx.
- **2026-11-11** · Yadori cable estimate: set cable types + estimated van lengths (+25 %, unconfirmed) on 47 runs → ~145 m. Found the parallel-fuse / shared-cable issue and the missing cable prices / combiner part.
- **2026-11-11** · First notes from the electrical plan: wireframed generator + v2/v3 diagrams, Yadori MCP build, Notion bundles and kits, Orion XS manual check.
