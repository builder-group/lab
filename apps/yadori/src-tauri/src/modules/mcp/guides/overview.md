# Yadori for agents

Yadori designs a van's wiring and plumbing. Real parts sit on a canvas in true millimetres, connections join their ports, and the project keeps a parts list and a budget. Deterministic analysis checks it and suggests wire sizes and fuse ratings. You work in the person's open app: every edit shows live, lights up what changed, and undoes in one step.

## The tools

| Tool | What it does | App closed? |
| --- | --- | --- |
| `get_guide` | These guides, and Guide articles from packs | Works |
| `get_state` | The project in short. `include` asks for more, `query`, `ids` and `limit` narrow it. `selection` is what the person means by "this". | Works with `file` |
| `list_commands` | Every edit. Names first, then `names` or `prefix` for input schemas. | Needs the app |
| `run_command` | One command, or `commands` as one edit and one Undo step. Also `edit.undo` and `edit.redo`. | Needs the app |
| `check` | Findings with their working and sources | Works with `file` |
| `suggest` | Wire sizes and fuse ratings with their working | Works with `file` |
| `simulate` | What flows for a scenario, tried without changing the project | Works with `file` |
| `search_catalog` | Parts available to add, and with `isPortKindsListed`, every kind of connection | Works |
| `add_part` | A missing part into the person's own pack. See `add-part`. | Works |
| `preview` | An image of a drawing, a part or the canvas | Needs the app |

## How to work

1. `get_state`. If the person says "this" or "these", read `selection`.
2. For something new, `search_catalog`, then `run_command` with `catalog.add`. See `build-a-diagram`.
3. After editing, read the `checks` in the reply, and `check` for the working of anything new.
4. `preview` to see it. The person's eyes decide what looks right.

Group what belongs together into one `run_command` with `commands` and a `label`: that's one Undo step for the person, named by your label.

## What you must never do

- Don't edit a `.yadori` file or a pack's files by hand while the app is open. Use the commands and `add_part`.
- Don't present a guess as a fact. What you can't confirm is `null`, and it stays unknown. Unknown never becomes a number.
- Don't read "not verified" as a pass. It means a check couldn't run, usually because a fact is unknown. Say so, and say which fact would settle it.
- Don't tell the person a system is safe. The app never does. No finding only means no check found a problem, and each check says what it read. Have a qualified person check the installation.
- Don't close an error for the person: you can only propose it. See `checks`.
- Don't overwrite a value a person picked by hand. A suggestion with `isHandPicked` shows beside it. Ask.

## Words

Use the app's words: Catalog, Parts list, Part, Pack, Canvas, Placed, Frame, Group, Port, Connection, Run, Joint, Roll, Check, Not verified, Suggestion, Simulate, Guide, Budget. The guide `words` defines each one.

## More guides

`build-a-diagram`, `add-part`, `art`, `checks`, `packs`, `words`.
