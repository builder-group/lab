# Build a diagram

Everything is a named command, the same ones a person's gestures run. `list_commands` has them all; a new command needs no new tool.

## Coordinates

Millimetres everywhere, with one canvas unit being one millimetre. `x` and `y` are a part's top-left. Ports sit in millimetres from that top-left, and a part's real size decides how much room it takes, so leave real gaps. `get_state` with `include: ["placements"]` shows where things are, and `search_catalog` shows each part's `widthMm` and `heightMm`. A part of unknown size is a dashed box, 120 by 120 millimetres until the person zooms in past true size, and isn't true scale. Leave room for it.

## Add and place a part

`catalog.add` takes a Catalog part's ID, joins it to the parts list when it isn't on it yet, and places it when you give `place`.

```json
{
	"label": "Add the battery and its fuse",
	"commands": [
		{ "name": "catalog.add", "input": { "partId": "electrical-eu/victron-lifepo4-12-100-smart", "id": "battery", "place": { "id": "battery-1", "x": 100, "y": 100 } } },
		{ "name": "catalog.add", "input": { "partId": "electrical-eu/h07v-k-16", "id": "cable" } }
	]
}
```

`id` is what the part is called in this project and defaults to the Catalog's ID. Without `canvasId`, `place` uses the canvas in front of the person. To place a part already on the list, use `placement.add`. A part with no placement, such as insulation, sits on the parts list only.

## Connect two ports

A connection is a run: one physical cable or hose, with one conductor per core. A two-core cable is one run with two conductors. `materialId` is a part on the parts list with a `material` section, or null for undecided, which is fine: choosing later is normal. Ask `list_commands` with `prefix: "run."` for the input.

Two ports joined with no cable, such as a fuse bolted to a battery terminal, are a joint: `joint.add`.

Ports connect when their kinds allow it. `search_catalog` with `isPortKindsListed` lists every kind and what it `connectsTo`.

## Lengths

A drawn length is an estimate: it feeds the materials plan, but length-based checks answer not verified until a length is confirmed. Set a real length with `run.confirmLength` when the person has measured one. Don't confirm a length you only inferred from the drawing.

## Read the reply

Each `run_command` answers with `changed`, the IDs that were added, removed or changed, `undo`, what `edit.undo` would take back, and `checks`, the counts afterwards, with what's new. A command that left the project as it was answers `changed: null` and makes no Undo step. A failure names the command, the problem and its input shape, and nothing changes, so you can correct it and send the whole list again.

## Selection

When the person says "this", `get_state` gives `selection` resolved: each selected part with its ports and what they connect to, each connection with its material, length, conductors and suggestions, and the checks on each. `selection.set` selects things for them to look at.

## Files

`project.save` saves to the current file, `project.saveAs` takes a `path`, `project.open` takes a `path`, and `project.new` starts empty. `project.open` and `project.new` refuse to drop unsaved edits unless you pass `discardChanges: true`. Ask the person first.

## Apply a fix

A finding's `fix` lists ordinary commands. Pass them to `run_command` as `commands`, with the fix's label.

## See your work

`preview` with no arguments shows the canvas; with `ids`, it frames those. Look before you tell the person it's done.
