# Checks, suggestions and simulation

Analysis is a pure function of the project and the packs. The app, the CLI and these tools give the same answer, with the same explanation.

## A finding

| Field | Means |
| --- | --- |
| `severity` | `error`, `warning`, `not-verified` or `info` |
| `title`, `summary` | The plain answer |
| `working` | `inputs`, `method`, `numbers`, the `deciding` number and a `formulaId` |
| `source` | Where the rule comes from, with its access level |
| `placementIds`, `runIds` | What it's about |
| `fix` | Ordinary commands, to pass to `run_command` |
| `instanceKey` | Stable across edits. `finding.dismiss` takes it, with your `reason`; a dismissed finding stays listed as dismissed. |
| `isDismissed`, `dismissal` | Closed, and who dismissed it and why |

`get_guide` with `article` set to a `formulaId` or a rule ID gives the Guide article explaining it, when a pack has one.

## Dismissing

The person owns the result, so what you do stays marked as yours.

- You can't close an error. `finding.dismiss` on one is a proposal, shown on the check with your `reason`. `isDismissed` stays false and the error stays open until the person accepts or rejects it. Tell them why. If the proposal is gone and the error is still open, they said no.
- A warning or a not-verified line you dismiss closes, shows as dismissed by an agent, and the person can restore it in one press. Dismiss one only when you can say why, and don't dismiss to make a list shorter.
- What you state, confirm or dismiss is recorded as an agent's. `check` lists it under `statedByAgent`. Confirm a length or state a fact only when the person told you or a source says so.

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
