# Packs

A pack is a versioned folder of catalog parts, drawings, port kinds, tables, rules and Guide articles. Everything in it is data, so a pack adds parts, kinds of connection and rules without a code change. This page is for people and agents writing one.

`yadori pack validate <folder>` checks a pack. It reports every problem at once, each with a named code and a path. `packs/water-eu` is a small working example. To add one part to your own pack, use `yadori part import` or an agent's `add_part`: see [agents.md](agents.md).

```txt
my-pack/
├── pack.json
├── port-kinds.json
├── parts/*.json     one part per file
├── art/*.svg        drawings
├── tables/*.json    one table per file
├── rules/*.json     one rule per file
└── guide/*.md       articles, named after the formula or rule ID they explain
```

Packs load from the app's bundled `packs/` and from the user's pack folder, `packs` in the app's data folder. A broken pack is rejected by itself and the others still load.

## `pack.json`

```json
{
	"format": "yadori.pack/1",
	"id": "my-pack",
	"version": "1.0.0",
	"name": "My pack",
	"licence": "CC-BY-4.0",
	"requires": []
}
```

`id` uses lowercase letters, digits and hyphens. `version` looks like `1.2.3`. `requires` lists packs whose port kinds this pack refers to; without it, every kind and domain a pack uses must be in its own `port-kinds.json`.

## `port-kinds.json`

Port kinds and domains are data. Nothing in the core or the canvas knows a particular one.

```json
{
	"domains": [{ "id": "can-bus", "name": "CAN bus", "analysis": null }],
	"kinds": [
		{ "id": "can-rj45", "name": "CAN RJ45", "domain": "can-bus", "connectsTo": ["can-rj45"] }
	]
}
```

- A domain is a family of connections. `analysis` names the analysis module that checks it, currently `electrical` or `fluid`. With `null`, or a module the core doesn't have, its parts and connections draw, connect, plan rolls and cost as usual, and the project gets a `not-verified` finding saying the domain isn't analysed.
- Two ports connect when either kind lists the other in `connectsTo`. A kind connects to itself only if it lists itself. Compatibility means they physically join: DC power with DC power, never water with a battery. Polarity and voltage problems are found by analysis, as series batteries join positive to negative.
- `facts` says how a part's facts read to a person, by their name in its data. A fact that's a list or a record says how a row reads with `item`, such as `"{current} A at {voltage} V"`: `{ "name": "Rated current", "asks": "whether it needs a filter before it", "values": { "lfp": "LiFePO₄" }, "isHidden": false }`. All optional. With none a fact reads as its name in words. `isHidden` keeps it for the checks and agents only, such as a note on where a number came from. `asks` is how a check names it when it isn't known.
- `tests` names what decides a result, by its ID: `{ "short": "A short circuit" }`.
- `searchWords` gives everyday words a person might search for, by category or part ID: `{ "switch": ["main switch", "disconnect"] }`.
- `passiveBehaviours` lists behaviours that something only passes through, which get no switch in Simulate: `["diesel-tank"]`.
- `catalogGroups` gathers categories for the add panel, in an order that follows how a person thinks of the system: `{ "name": "Charging", "order": 20, "categories": ["solar", "MPPT"] }`. Packs that use one group name share it, the lowest `order` comes first, and a category shows in the order listed. What no group takes goes under `Other`, by name, so a pack with no groups still shows everything.
- `flowOrder` lists categories in the order things lie along the way a system runs, from where it starts to where it ends: `["tank", "pump", "tap"]`. A part the app gives a spot lands in that order beside what's there. A category not listed, or a pack with none, reads along the row.
- `catalogNotes` gives one quiet line of what's typical, by a family's name or a category: `{ "fuse": "Go by the cable it protects." }`. It says what the pack has a source for, and never picks a rating.
- `materialKinds` says what each `material.kind` is called, so the app speaks of what's drawn with in the pack's words, on the shelf, in the roll plan and on a joint: `{ "cable": { "one": "cable", "many": "cables", "conductorsFact": "cores" } }`. `article` gives what comes before `one` when it isn't `a`. `conductorsFact` names the fact that says how many connections one length holds, so one with another number isn't offered first. A kind no pack names reads as its own name.
- `ownPartStarts` says what a person's own part can be when what they want isn't in the catalog: `{ "part": "my-pack/generic-dc-load", "label": "DC load", "connects": "+ and −" }`. The part gives its ports and facts, and the person gives its name. It's a part like any other with unknowns stated.
- A fact's `statedIn` lets a person state it on the part when it's unknown, in that unit: `{ "name": "Rated current", "statedIn": "A" }`. Their number stands with no source.
- IDs are shared across all loaded packs. The same ID in two packs is fine when both say the same thing. A later pack that differs is rejected with `catalog-conflict`.

## Parts

A part is a record with optional sections. Insulation has only a `unit` and a `price`; a pump has a `body`, `ports` and `behaviours`.

| Field | Meaning |
| --- | --- |
| `id`, `name` | Required |
| `brand`, `model`, `category`, `links` | Identity. `links` is a list of `{ title, url }`. |
| `unit` | `piece`, `m`, `m2` or `kg`. `price` is per this unit. |
| `body` | `{ width, height, depth }` as facts in `mm`, or null |
| `art` | `art/name.svg`, or null |
| `image`, `referenceImage` | A link to a photo, or null. A pack stores a link; only a person's project and their own pack folder embed images. |
| `ports` | `{ id, name, kind, x, y, facts }`. `x` and `y` are millimetres from the body's top-left and must be inside the body when its size is known. |
| `behaviours` | `{ type, facts }`, such as `battery` or `tank`. A type the core doesn't know is kept and reported as `not-verified`. |
| `material` | For what you draw with: `{ kind, rollLengths, facts }`. `kind` is open, such as `cable` or `hose`. Empty `rollLengths` means cut to any length. |
| `price` | `{ amount, currency, date, link }`, with a three-letter currency and a `YYYY-MM-DD` date, or null |
| `priceHistory` | Dated observations: `{ amount, currency, date, seller, link, recordedBy }` |
| `sources` | By ID: `{ title, link, date, access, reading, kind }`, with `access` being `public`, `registration`, `paid` or `private`, `reading` being `read`, `read-part`, `second-hand` or `not-read`, and `kind` being `maker`, `standard`, `law`, `physics` or `derived` |

A material sold by the roll has `unit: "piece"` and its price per roll. A material sold by the metre has `unit: "m"`. When it has `rollLengths`, you buy whole rolls, so its quantity is the metres in the planned rolls. Give the lengths a van build would buy, since a longest roll of 100 m never runs out on a canvas, and say where they come from in the fact `rollLengthsBasis`, marking them as assumed when no seller's length was confirmed.

### Facts

A fact is `{ "value": 12, "unit": "V", "source": "datasheet" }`, or `null` when unknown. A missing key reads as unknown. Unknown never becomes a number: a part with no known size draws as a dashed box and isn't true scale, a total with an unknown price says it's incomplete, and a check that needs an unknown fact answers `not-verified`. Mark anything you haven't confirmed as `null`.

`source` is an ID from the part's `sources`, or null. `value` is a number, text, a flag, a list or a record, so facts can hold more than one number. Ports and materials take any facts, for example:

```json
{
	"sizeBasis": { "value": "inner-diameter", "unit": null, "source": "sheet" },
	"bore": { "value": 10, "unit": "mm", "source": "sheet" },
	"heightAboveReference": { "value": 350, "unit": "mm", "source": null },
	"ratings": {
		"value": [
			{ "pressureBar": 10, "temperatureC": 20 },
			{ "pressureBar": 3, "temperatureC": 60 }
		],
		"unit": null,
		"source": "sheet"
	}
}
```

A thing sold in several versions, such as a fuse by its rating, is one part per version, each with its own facts, sharing one drawing. To keep the Catalog short, give each a fact on a behaviour, `catalogGroup`, as `{ "name": "MEGA fuse 32 V", "option": "150 A", "order": 150 }`. Parts with the same `name` fold into one row that unfolds into their `option`s, sorted by `order`. Search still finds each one. The analysis doesn't read this fact.

Spell units as the core does: `mm`, `m`, `mm2`, `A`, `V`, `W`, `Ah`, `L`, `L/min`, `bar`, `degC`. A behaviour's facts that a module reads must use its unit, or validation answers `fact-unit-mismatch`.

### Drawings

An SVG in `art/`, simplified and flat, that makes the product recognisable and doesn't imitate a photo. Its view box is in millimetres, starts at `0 0`, and matches the body when the size is known; otherwise validation answers `art-view-box-mismatch`. It holds no port positions and no logos. It can't hold scripts, event handlers, or links and references that leave the drawing. `yadori pack validate` also holds it to the art guide in [design-language.md](design-language.md): allowed elements only, no text, no named logos, and shapes inside the view box and filling it.

A size comes from a maker's sheet or product page, or a seller's listing when the maker publishes none, and the source says which. A part of unknown brand in a format makers share, such as a MEGA fuse, takes the format's size from one maker's sheet, and its source says so. Where sizes differ by maker, as with a tap or a breaker of unknown brand, the size stays unknown and the drawing sits in its dashed box.

## Tables

```json
{
	"id": "ampacity",
	"name": "Current rating",
	"source": { "title": "A standard", "link": null, "date": "2026-01-01", "access": "paid" },
	"columns": [{ "id": "crossSection", "unit": "mm2" }, { "id": "current", "unit": "A" }],
	"rows": [[1.5, 16], [2.5, null]]
}
```

Each row has one cell per column, and an unknown cell is `null`.

## Rules

A rule is data on top of a fixed set of check types. A pack adds any rule of an existing type; a new type needs a new core version.

```json
{
	"id": "my-pack.port-kinds",
	"type": "port-kind-compatibility",
	"severity": "error",
	"danger": "failure",
	"source": { "title": "Where this comes from", "link": null, "date": null, "access": "public" },
	"table": null,
	"params": {},
	"wording": {
		"title": "These ports don't connect",
		"explanation": "{portA} and {portB} have port kinds that don't fit each other.",
		"notVerified": "The port kind of {portA} or {portB} isn't in any loaded pack, so this connection can't be compared.",
		"toDo": "Delete this connection, and connect ports of the same kind."
	}
}
```

- Every rule has an `id`, a `source` and a `severity`: `error`, `warning` or `info`. `not-verified` isn't a severity a rule picks: it's what a check answers when an input is missing, using `notVerified`.
- `danger` says what the problem it finds can lead to, which orders the list: `harm`, `damage`, `failure`, `wear` or `advice`. See [checks.md](checks.md#the-order). With none it counts as `failure`.
- The wording never says a system is safe.

[checks.md](checks.md) lists every check type with its parameters and placeholders, the facts the analysis reads from parts, and how to add a rule. Before a rule becomes `error`, its source must say must.

## Guide

Markdown articles on formulas and methods. A file's name is the stable formula or rule ID it explains, so `guide/voltage-drop.md` explains the formula ID `voltage-drop`. An article that explains no formula, such as `not-verified`, still has a stable ID of its own. IDs are unique across packs, because the first pack loaded wins. They work offline.

Each article starts with front matter and a heading that matches its title:

```md
---
id: fuse-margin
title: Fuse margin
summary: One sentence that says what the article is about.
group: Fuses
related:
  - fuse-coordination
placeholders:
  designCurrent:
    label: Design current
    value: 30
    unit: A
    working: design current
sources:
  - title: Crafter body builder guideline
    publisher: Volkswagen
    link: https://example.com/guideline.pdf
    date: 2024-11
    access: public
    reading: read-part
---

# Fuse margin
```

- `related` and `[text](guide:id)` links name other articles.
- `{{designCurrent}}` in the body takes this project's number from the check's `Working` value named by `working`. It's all or nothing: if any value in the article is missing, the whole article stays on its example values, so an example never mixes real and made-up figures.
- `access` is `public`, `registration`, `paid` or `private`. `reading` says how much of the source was read: `read`, `read-part`, `second-hand` or `not-read`. `link` and `date` can be `null`, and an unknown stays unknown.
- Web links in the body must also be declared under `sources`. Articles in the group `About the app` may have no sources, and every other article needs at least one.
- The wording never says a system is safe. The size a sizing result offers below the suggestion is the "minimum size".

`guide-packs.test.ts` holds every bundled article to these rules, and checks that each formula and each rule's `guideId` has an article.

## In a project

Adding a part to a project pins a copy of its definition with its `origin` (pack and version), and its drawing's text in `artSvg`, so the project opens without the pack. If the pack is gone, its port kinds and rules are too, and the affected checks answer `not-verified`.

## How a kind and a material look

A port kind can say how its connections are drawn, and the app derives every colour, so any pack looks like one family: `hue` in degrees, or `neutral` as `dark` or `mid`, `pattern` as `solid`, `dash`, `hollow` or `multi`, and `icon`. A kind with none of these draws in a mid grey.

A kind whose connections differ by a fact on the port gives `looksByFact`: `{ "fact": "polarity", "looks": { "positive": { "hue": 28 }, "negative": { "neutral": "dark" } } }`. Those colours come from the pack, and any fact and values will do: `water` colours by `medium`. A port that doesn't state the fact, such as a fuse's, takes the value the analysis works out for its connection. The electrical module does this for polarity, through whatever conducts.

A material can name its own look with the facts `hue`, `neutral`, `pattern`, and `hues` for the conductors of a multi-core cable. With none of them it takes the look of the first kind in its `carries` fact, and on the canvas the look of what it joins. `carries` also says which ports light up with the roll in hand. `outerDiameter` in millimetres sets its width close up. A port's `polarity` fact colours it and its connection when the kind has no colour of its own.
