# Checks, suggestions and simulation

Analysis is a pure function of the project and the packs. The app, the CLI and these tools give the same answer, with the same explanation.

## A finding

| Field | Means |
| --- | --- |
| `severity` | `error`, `warning`, `not-verified` or `info` |
| `title`, `explanation` | The plain answer |
| `working` | `inputs`, `method`, `numbers`, the `deciding` number and a `formulaId` |
| `source` | Where the rule comes from, with its access level |
| `placementIds`, `runIds` | What it's about |
| `fix` | Ordinary commands, to pass to `run_command` |
| `instanceKey` | Stable across edits. `finding.dismiss` takes it; a dismissed finding stays listed as dismissed. |

`get_guide` with `article` set to a `formulaId` or a rule ID gives the Guide article explaining it, when a pack has one.

## Not verified

A check that's missing an input answers `not-verified`. It's not a pass and not a failure. Tell the person what's unknown and what would settle it: confirm a length, or add a part's rating with its source. Don't fill the gap with an assumption to make the check go away.

Length-based checks stay not verified until a length is confirmed, even though the drawn length feeds the materials plan. A dashed box isn't true scale, and a measurement touching it isn't verified. A kind of connection with no analysis module draws and counts normally, and its checks answer not verified.

## What to say about safety

The app never says a system is safe, and neither do you. No findings mean no check found a problem in what it could read. The checks don't cover everything, and they don't replace a qualified person. Every reply from `check`, `suggest` and `simulate` carries this notice; keep it when you report.

When a source and a maker disagree, the findings show both. Don't pick silently.

## Suggestions

`suggest` gives proposed values, such as wire sizes and fuse ratings, with their working. A value a person picked by hand is never overwritten: `isHandPicked` says one exists, and you show the suggestion beside it and ask.

## Simulate

`simulate` works out what flows for a scenario: current or flow per connection, the value at each port, and each device's state. `on`, `off` and `isAllOn` try a scenario without changing the project, which `scenario.isTrial` confirms. To keep one, use the command `scenario.setOn`.
