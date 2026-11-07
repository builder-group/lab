# Checks

`analyze(project, packs)` answers with findings, suggestions, flows and a list of what it doesn't cover. Physics is Rust in `crates/core/src/analysis/electrical*` and `fluid.rs`. Tables, limits, severities, sources and wording are pack data. This page is for people and agents adding rules or part data.

The answer is never "safe". A check that can't run answers `not-verified`, and the sizing's best answer is that the tests it could run were met.

## What a result carries

The same fields reach the app, the CLI and agents.

| Field | On | Meaning |
| --- | --- | --- |
| `summary` | Finding, Suggestion | One plain sentence, quoting the deciding number when there is one |
| `working.deciding` | Both | The number the summary quotes: `{ name, value, unit }` |
| `working.inputs`, `working.numbers` | Both | What went in, and what came out along the way. A null `value` means unknown. |
| `working.method` | Both | How it's worked out, in a sentence |
| `working.formula` | Both | The formula with this project's numbers |
| `working.formulaId` | Both | The stable ID of the formula |
| `working.decidingTest` | Both | Which test decided, when several were compared |
| `working.assumptions` | Both | What was assumed because it isn't known |
| `source` | Both | `{ title, link, date, access, reading, kind }`. `reading` is `read`, `read-part`, `second-hand` or `not-read`. `kind` is `maker`, `standard`, `law`, `physics` or `derived`. |
| `guideId` | Both | The Guide article, `guide/<guideId>.md` |
| `fix` | Both | `{ label, commands: [{ name, input }] }`, ordinary edit commands applied as one Undo step. On a finding, the one press that does what the rule asks. On a suggestion, it takes that suggestion, and `isHandPicked` says it would replace a person's choice. |
| `choices` | Finding | Several fixes of the same shape, where a person has to judge: a thicker cable or a smaller fuse, or which rating when nothing says which. |
| `toDo` | Finding | What to do about it in a sentence, from the rule's `wording.toDo`, for a person with no press to take. |
| `ruleId`, `instanceKey`, `severity`, `title`, `placementIds`, `runIds`, `isDismissed` | Finding | `instanceKey` stays with the same problem across edits, so a dismissal does too |
| `danger` | Finding | What the problem can lead to, from its rule unless it's where a network's fault starts: `harm`, `damage`, `failure`, `wear` or `advice`. See [The order](#the-order). |
| `dismissal` | Finding | `{ by, reason, against }`, who dismissed it, why, and what it read then. On an error by an agent, `isDismissed` stays false: that's a proposal, and it's open until the person accepts it. See [agents.md](agents.md#who-did-it). |
| `reopened` | Finding | `{ by, reason, wasSummary, why }`, a dismissal that no longer holds. See [Dismissed checks reopen](#dismissed-checks-reopen). `dismissal` is then null, so it reads as open and not as a proposal. |
| `consequenceOf` | Finding | The `instanceKey` of the finding that makes this one's reading unreliable, such as a reversal further up. It keeps its own severity and stays in the list, and that one comes first. Null otherwise. |
| `missing` | Finding | What stopped a check that couldn't run: `{ reason, question, ask, runIds, placementIds }`. `question` is what one answer settles, in a sentence, and reasons that one look at a sheet answers share it. `ask` is `length`, `material` or `condition:<id>` when a person can answer it here, and null when only part data can. |
| `kind`, `runId`, `placementId`, `value`, `isHandPicked`, `sizing` | Suggestion | `kind` is `cable-size` or `fuse-rating`. `isHandPicked` says a value exists: the suggestion stands beside it and never replaces it. |

`Analysis.rows` holds the open findings once per problem, in their order: `{ ruleId, severity, danger, title, summary, instanceKeys, runIds, placementIds }`. See [The order](#the-order).

`Analysis.fixParts` holds, by part ID, the `{ definition, origin }` a fix's `part.add` command brings. It's there once, however many fixes bring that part, and the app's core wrapper hands it to each command.

`Analysis.notCovered` lists `{ id, what, standard, domain, guideId, source }`: what the checks don't look at and which standard does, for the domains the project uses. A `not-covered` rule's `guideId` param links its Guide article, and without one the app says there is none yet.

`Analysis.statedByAgent` lists `{ partId, runId, name, value, unit }`: each fact, condition or confirmed `length` an agent stated, with neither ID on what holds for the whole project.

`Analysis.notConnected` lists `{ placementId, partName, isWholePart, ports: [{ portId, name }] }`: what nothing is on yet, in every domain. A person may still be drawing it, so it's no fault and no question, and the Checks panel keeps it closed and apart. A part with nothing on it is listed whole. A part in use lists the terminals nothing is on: a module's `connection_role` says which ports are one terminal and how many it takes, so a fuse needs both its sides, a busbar's spare studs aren't missing, and a capped port or a tank's vent is meant to stay free. On a part with an analysed side, a data port stays out of it. It hides nothing: what's on what's connected is checked as it stands, so a cable with no fuse is the same fault before its return is drawn, and a fuse too large for its cable reads with nothing at the far end.

The Checks panel asks by `question`, so one answer clears every check waiting on it. Rules of one `family` say one thing they can't answer once, the highest rank speaking, and answering it brings the rest back with their own answers. A domain whose `not-covered` line has `wholeDomain`, such as signal and data cables that no check's answer can rest on, is that line and no finding. A domain a `domain-notice` speaks for isn't also said to be unanalysed. A vehicle's own battery isn't asked for a current limit.

A fuse with no rating, as an empty holder is, stops only what hangs on the rating. Everything about the cable's current, drop, distance and what it's on still answers, and nothing reads as bare. What waits says so under one question, `a fuse's rating isn't known`, and the fuse check's `working.inputs` say per cable what's known already of the fuse that fits: what the cable takes, what's on it asks for, and what its device's maker gives.

What can run in more than one way is held to each. The design counts every load at once for discharge and every charger at once for charge, and assumes no duty cycle, since nobody knows one. Where that passes a limit, the finding says which it is: one thing alone is above it, or each alone fits and it's all at once that doesn't, so a person can tell a wrong part from a rule about what runs together. A battery's limits, a shared cable or fuse, and an output's `supply-limit` all say this. A shore inlet counts a charger on it and what that charger passes through to its own output.

A finding about a fuse or a cable that rests on an assumption ends by saying it, as in `Assumed: only the devices with a stated current.`, up to three of them, and the rest are in `working.assumptions`. What's stated adds nothing.

**How a cable is laid.** With nothing stated, a cable's capacity is worked out for the worst: in insulation, at 50 °C, with 5 others. That's what a suggestion has to hold under, so a suggested size is one that fits however it's laid. It decides no fault on its own. A failure counts as found only if it still fails with every unstated condition at its kindest, in free air, at 30 °C and on its own, and with what's drawn at the working voltage rather than the moment at a device's lowest. Otherwise it answers not verified and asks how the cables run. A failure that does hold reads by that kindest figure, and says so. Conditions a person stated count as they are, and then the design current at the lowest voltage is the test.

An efficiency nobody states is held to both ends. No loss is the least a device draws, so what's too much at that stands, and says so in `working.assumptions`. What only fits at no loss and not at the pack's `assumedEfficiency` answers not verified, and what fits either way says nothing.

A length or a height is only asked for where the answer hangs on it. A cable with nothing on it has no drop at any length, a fuse ahead that's too large for a cable as well gives the same answer however far along it sits, a maker's table answers below its smallest size and at its largest, and a section with no drain has none at its lowest point. What does wait says in its `working.inputs` how long the cable can be and still meet the limit, or still open its fuse within 5 s.

### Dismissed checks reopen

A dismissal holds for what was dismissed and no longer. `dismissed[key].against` records what the finding read at that moment: its `severity`, `summary`, the numbers in its working as `figures`, and what it's `about`. `analyze` holds the finding to that, by one test for every rule in every domain, and it counts as materially changed when:

- its severity is different,
- it now concerns a connection or part it didn't, or
- a figure has moved by more than a tenth, in either direction, and by more than the 0.1 readings are rounded to. Figures are the numbers in its working, by name, and the numbers in its summary, by position.

A reopened finding is open again in the counts, the rows, the pins and `yadori check`'s exit code, and says what changed. Comparing against what was recorded, not the last reading, means small steps can't add up unnoticed, and going back closes it again. A dismissal with no `against`, as in a hand-written file, closes nothing, since nothing says what it was about. The app records it as part of the edit that dismisses, and `analysis::dismissal::record` does the same for anything else writing files.

### The order

`Analysis.findings` comes in the order a person should meet it. What's found comes first, then what couldn't be checked, then what's only said. Within each, the most dangerous comes first, and within one danger an error before a warning, so a fire a source only advises against stays ahead of a port that doesn't fit. A fault that makes a network's readings unreliable, such as a crossed feed, takes the `danger` of the worst found on that network and comes ahead of it, since all of that rests on it and fixing it first is what a person should do. Something worse on another network still comes ahead of it.

A rule's `danger` says what its problem can lead to, and nothing else decides it, so an invented domain ranks the same way. `harm` is someone or the vehicle coming to harm: fire, shock, scalding, poison. `damage` is a part destroyed. `failure` is something that stops working or doesn't do its job, and a rule that doesn't say counts as that. `wear` is what ages faster or loses performance. `advice` is what a source advises or what's good to know.

`Analysis.rows` folds repeats into one row. One rule's finding in several places is one row, what a lower rank of a `family` says about a place folds under the higher one, and what follows from a fault folds under the fault. `yadori check` prints these rows, and `get_state` lists the first of them. The Checks panel keeps its sections by severity, and each section reads in this order.

### Fixes

A fix is a description of ordinary edits, so an agent can read and run it as the app does, and it undoes in one step. The analysis says what's wanted and where, and the packs say which parts exist. It says what it does and no more: the checks run again on the result, and what they find then stands. No fix is ever said to make anything safe.

| Kind | Commands | When |
| --- | --- | --- |
| Take the suggested cable | `part.add` when it isn't on the list yet, `run.setMaterial` | A cable that fails on current, voltage drop, its maker's table or a fault, with a size that would pass and a part of it in the packs: the same type first, then the smallest of any type. |
| Another fuse | `part.add`, `placement.setPart` | A fuse outside its device maker's range, or above what its cable holds: the same family, at the nearest rating that fits. |
| Put a part in | `part.add`, `run.insertPart` | What a check says is missing on the way, on the connection it belongs on. A fuse goes on the battery's or a branch's positive at its start, at the rating the sizing gives, or otherwise the smallest that gives what it carries its family's margin. A main switch goes past the first fuse. A trap, a fuel pump or a regulator goes on the way from what it serves. |
| A choice | `choices` | A thicker cable or a smaller fuse. A smaller fuse with nothing known about what it carries, even alone. A fuse with no size or current to rate it by offers ratings up to what the cable holds. |
| Back to undecided | `run.setMaterial` | A material that doesn't carry what it joins. |
| A sentence | `toDo` | Everything with no safe press: a part a pack doesn't have, one that takes more than one connection such as a two-pole RCD, a BMS, a disconnect on a solar array, a reversal. |

A finding that couldn't run, with severity `not-verified`, has its rule's title after "Not checked whether", since the title names the problem and the problem wasn't found, so every rule that can answer this has a title that reads as a sentence. One that only hangs on how a cable is laid says so in that line. A rule says one reason once: every cable or part it holds for is on that one finding, and where the reason is a failure that rests on an assumption, each case's numbers are in its `working.inputs`, its `fix` takes every case's cable in one press, and where the assumption is about conditions its `missing` asks for them.

`flows` holds, per run, `current`, `voltageDrop`, `worstPressure`, `flow` and `polarity`, with `isMoving` on what travels along the connection; per port, `voltage`; per device, `state`, `control` (`on` through `scenario.on`, `open` through `scenario.open`, or null when it can't be operated) and `hasActed` when it opened by itself, as a blown fuse does; per network, `status` and what its readings rest on. A reading has `isEstimate` when it rests on something unknown, and the network's `assumptions` say what: a device with no stated efficiency uses the pack's `assumedEfficiency`, a load's rated power is taken as what it draws, and where a fuse opens comes from its own `k2`, its family or the pack's `assumedK2`, said only for a fuse past its rating, as below that it makes no difference. A network that doesn't settle has `status: "not-converged"` and gives no readings. A charger holding a network with no battery marks its readings as estimates, as what it holds then isn't on its sheet.

### Sizing

`suggestion.sizing` is the whole answer for one cable, from the method's tests:

- `status`: `suggested-verified-tests-only`, `suggested-with-assumptions`, `not-verified`, `conflict` or `no-suggestion`, with `reason`.
- `suggested`, `minimumSize`, `parallel`, `fuse: { family, familyName, rating, isShortCircuitOnly }`.
- `deciding` and `perTest: [{ test, size, answer }]`, with tests `current`, `voltage-drop-target`, `voltage-drop-hard`, `voltage-drop-advisory`, `coordination`, `short-circuit`, `far-end-fault`, `device-minimum`.
- `values`: `ib`, `ivd`, `iz`, `fT`, `fG`, `voltageDrop`, `voltageDropPercent`, `conductorTemperature`, `voltageDropAtMinimumSize`, `iPeak`.
- `statuses`: `interrupt`, `voltage`, `temperature`, `surge`, `mainCable`, each `met`, `not-met`, `not-verified` or `not-applicable`.
- `assumptions`, `alternatives`, `flags`, `options`, `guidance`, `notice`.

`suggest(project, packs)` returns the suggestions alone. `sizing::size_circuit` takes one circuit's inputs directly.

`suggested` meets every test at its target. `minimumSize` meets the protection tests at the hard voltage drop limit. A 2.5 % advice line stays beside them as `voltage-drop-advisory`. General wiring and DC-DC inputs target 0.8 V, because makers' own tables work at that figure. Current capacity and protection use the stricter of the Yadori table and a maker's rating, and always count.

## Check types

Pick one in a rule's `type`. Generic types live in `structure`, the rest in their module.

| Type | Params | Placeholders in wording |
| --- | --- | --- |
| `port-kind-compatibility` | None | `{portA}`, `{portB}` |
| `material-carries` | None. A material's `carries` against what's at a connection's ends. The app and its commands refuse this, so it reads only on a file written some other way. | `{material}`, `{kind}` |
| `domain-notice` | `domains` | `{domains}` |
| `not-covered` | `what`, `standard`, `domain`, `wholeDomain`: this line says all there is to say of that domain | None. Gives no finding, only a `notCovered` line. |
| `required-between` | `from`, `through`: behaviours. `portKind`: which connections to follow. `reads`: more behaviours it knows. Following that kind out from a `from` part, whatever it ends in has to come through a `through` part. Needs no analysis module. | `{device}`, `{source}` |

### Electrical

| Type | Params | Placeholders |
| --- | --- | --- |
| `cable-sizing` | `ampacity`, `resistance`, `grouping`, `voltageDrop`, `fuseFamilies`, `cableTypes`, `settings`: table IDs | `{size}`, `{fuse}`, `{test}`. Gives suggestions. |
| `source-short` | None | `{device}` |
| `reversed-polarity` | `pvInput`: looks at a controller's solar input alone. `originExplanation`: wording for the finding on the connection where a network's polarity turns over, with `{run}` and `{count}`. `unknownVoltageExplanation`: wording where no voltage is known, since which way round it's wired doesn't wait for one | `{device}`, `{voltage}` |
| `device-voltage` | None | `{device}`, `{supply}`, `{range}` |
| `bank-voltage-mismatch` | None. Nominal voltages of one system, such as 12.8 V and 12 V, aren't different voltages: what's wrong with joining those is `bank-chemistry`'s. Between systems it's the physics exception to the severity rule. | `{device}`, `{a}`, `{b}` |
| `bank-chemistry` | None. Compares the stated chemistry of the batteries in one bank, however it's wired. One that states none answers not verified. | `{device}`, `{chemistries}` |
| `series-limit` | `test: bank` holds the whole bank to `maxInBank`, where a part states one | `{device}`, `{series}`, `{limit}` |
| `series-match` | None. Compares capacity, and brand and model where a part states them, along a series string. | `{device}` |
| `midpoint-tap` | `onlyWhenForbidden` | `{device}`, `{bank}` |
| `string-fuse` | None | `{device}`, `{bank}` |
| `bank-take-off` | `lengthTolerancePercent`. Each string's cable, both poles together, to where the bank is taken off. Diagonal connection or equal cables to busbars pass. | `{bank}`, `{shortest}`, `{longest}` |
| `main-cable-area` | None | `{run}`, `{needed}`, `{area}` |
| `unfused-branch` | Whatever draws from a battery with no fuse or breaker on either pole, a monitor too. `test`: `negative-only` asks for a device whose return has a fuse smaller than anything on its positive, a main fuse included, since a fault from the positive to the chassis passes that fuse by. A device stating `hasInternalFuse` and `internalFuseMaxCable` passes up to that length of cable from the battery. | `{device}` |
| `unprotected-cable` | `test`: says outright what nothing protects, where no other rule names it. `output` is a charger's output reaching a battery with no fuse on either pole. `pv` is a solar cable with no fuse on the way that can't carry the array's short-circuit current. | `{device}`, `{battery}`, or `{run}`, `{device}`, `{current}`, `{capacity}` for `pv` |
| `main-fuse` | None. A battery's positive shared out at a point past its terminal to several fuses, or reaching a busbar, with no fuse before it. A vehicle's own battery is left out. | `{device}` |
| `ground-cable` | None. Cables bonding one negative to the chassis, added up, against what the system's fuses let through: first fuses that meet add up, unless everything goes on through a smaller one further along, and never less than the largest of them. Continuous capacity, since a fuse carries its rating without opening. | `{run}`, `{area}`, `{capacity}`, `{rating}` |
| `neutral-earth-link` | None. An RCD on an inverter's output needs neutral joined to earth on the drawing, or `hasNeutralEarthLink` on the part. Unstated answers not verified. | `{device}`, `{rcd}` |
| `pv-grounded` | None. A solar pole that reaches the chassis, through whatever is on the way. | `{device}` |
| `shunt-bypass` | `branchExplanation`: what's said at `info` of a shunt that measures one branch. A load or charger on the side of a shunt its battery is on. A shunt with more on its battery side than past it, or with another shunt nearer the bank, measures a branch and isn't the bank's monitor. | `{device}`, `{shunt}` |
| `supply-limit` | None. What's on an output in each way it can run, against what it gives: an inverter's mains output, a shore inlet with what it feeds and what chargers take from it, and what's on the output of a converter with no battery there. All of it at once counts, and the finding says whether each alone fits. It assumes nothing about how often they run together. | `{device}`, `{value}`, `{limit}`, `{alone}` |
| `alternator-capacity` | None. What DC-DC chargers draw against an alternator's rating. Unstated answers not verified. | `{device}`, `{value}`, `{limit}` |
| `rcd-residual` | `maxMilliamps` | `{device}`, `{value}`, `{limit}` |
| `shared-inverter-fuse` | None | `{device}`, `{count}` |
| `interrupt-rating` | `chemistry`, `otherChemistry` | `{device}`, `{rating}`, `{isc}` |
| `fuse-voltage` | None | `{device}`, `{rated}`, `{highest}` |
| `short-circuit-only` | None | `{device}`, `{rating}` |
| `device-fuse-range` | `test`: `range` for a printed range, `value` for a single fuse, `required` for `requiredFuse`, the one fuse a maker says not to change | `{device}`, `{rating}`, `{limit}` |
| `fuse-distance` | `openMillimetres`, `sheathedMillimetres`, `sheathedOnBatteryMillimetres`. From each battery terminal to each first fuse: a `fuseDistance` on the way decides, and otherwise the cables' confirmed lengths. Only a stated `isSheathed` gives the sheathed limit. | `{run}`, `{distance}`, `{limit}` |
| `cable-current` | None | `{run}`, `{current}`, `{capacity}`, `{area}` |
| `voltage-drop` | `level`: `target`, `hard`, `advisory` | `{run}`, `{drop}`, `{limit}`, `{percent}` |
| `fuse-coordination` | `test`: `rating`, `overload`, `margin` | `{run}`, `{device}`, `{rating}`, `{capacity}`, `{needed}`, `{area}`, `{current}` |
| `short-circuit-withstand` | None | `{run}`, `{device}`, `{area}`, `{needed}` |
| `far-end-fault` | None | `{run}`, `{fault}`, `{needed}` |
| `device-cable-minimum` | None | `{run}`, `{device}`, `{area}`, `{needed}` |
| `terminal-limit` | None | `{device}`, `{area}`, `{limit}` |
| `cable-voltage` | None | `{run}`, `{voltage}`, `{limit}` |
| `cable-temperature` | None | `{run}`, `{ambient}`, `{limit}` |
| `cable-insulation` | `basisExplanation`: wording at `info` for a cable below a class the maker's table is only worked out for | `{run}`, `{device}`, `{limit}`, `{required}` |
| `cable-installation` | `test`: `closed-conduit`, or `cable` for a type its maker means for protected laying. That reads `isSheathed` and not `installation`, which is about heat. Once per cable type, and not on a bond to the chassis or an earth. Unstated answers not verified once. | `{run}`, or `{cable}`, `{count}` for `cable` |
| `device-minimum-voltage` | None | `{device}`, `{voltage}`, `{minimum}` |
| `device-limit` | `limit`: `pv-voc`, `pv-isc`, `pv-power`, `pv-hot-vmp`, `pv-high-voltage`, `discharge`, `charge`, `battery-capacity`, `battery-capacity-largest`, `ac-input-protection`, `system-dc-voltage`, `system-ac-voltage`, `system-12v-note`, `load-consistency`. `thresholdVolts`, `marginVolts`. `ac-input-protection` holds the first fuse or breaker on each way from the input, and not what protects another branch. A controller that sets itself to its battery is read at the voltage it's wired to. | `{device}`, `{value}`, `{limit}` |
| `note-figures` | None. A figure with its unit in a note on the board (`24 V`, `200 Ah`, `2 in series`, `2S2P`, `35 mm²`, `2 AWG`) against the same kind of figure on the drawing. Amps and watts mean too many things alone, so they count only with a word right beside them: `150 A fuse` against the fuses, unless one has no rating yet, `400 Wp` or `400 W solar` against each panel or all of them, `3000 W inverter` against the inverters. It reads no other prose, and takes a figure with a sign before it (`< 24 V`) or one of several (`12/24 V`) for a limit or a choice. It only asks, at `info`, and only where the drawing has something of that kind to compare. | `{figures}`, `{note}` |
| `required-in-path` | `from`, `to`, `through`, `side`, `whenFlag`, `chemistry`, `aboveVolts`. `signalAnswers`: a device of that kind wired by signal cable counts as there. What it reaches by signal cable is under it. Where it's in the power line, what the drawing shows before it isn't. Otherwise it answers not verified on whether it controls anything. `exceptVehicleBattery`: leaves out the vehicle's own battery. `countChargers`: what charges a battery counts as well as what it feeds. | `{device}`, `{required}` |
| `required-earth` | `behaviours` | `{device}` |
| `device-flag` | `behaviour`, `fact`, `chemistry` | `{device}` |
| `alternator-direct` | `chemistry` | `{device}` |
| `mixed-voltage-run` | None | `{run}` |
| `parallel-conductors` | `lengthTolerancePercent` | `{shortest}`, `{longest}`, `{smallest}`, `{largest}` |
| `material-standard` | `standard`, `cableTypes`: types that are that standard. On a run stated `isExterior`, a named type outside them isn't it. | `{run}`, `{standard}` |

### Fluid

| Type | Params | Placeholders |
| --- | --- | --- |
| `fluid-port-match` | `test`: `size`, `system` | `{port}`, `{size}`, `{other}`, `{a}`, `{b}` |
| `pressure-limit` | `scope`: `boiler`, or `others` for every other part and hose | `{device}`, `{pressure}`, `{limit}`, `{source}` |
| `hose-temperature` | None. A hose whose rating pairs stop below the water that reaches it. | `{device}`, `{temperature}`, `{limit}` |
| `valve-requirement` | `flag`, `pumpType`, `mode`: `require`, `forbid`, `beforeFirstBranch`: the valve has to come before the pump's line first branches | `{device}`, `{pump}` |
| `drain-valve-required` | `flag` | `{device}` |
| `mains-needs` | `valveTypes`, `targets`: `boiler`, `outlet` | `{device}`, `{target}` |
| `pump-inlet-limit` | None | `{device}`, `{pressure}`, `{limit}` |
| `pump-liquid-temperature` | None | `{device}`, `{temperature}`, `{limit}` |
| `pump-min-bore` | None | `{device}`, `{bore}`, `{minimum}` |
| `prime-height` | None | `{device}`, `{lift}`, `{limit}` |
| `pump-installation` | `test`: `strainer`, `flexible`. A filter counts against the flow from the inlet, and a way from the tank or inlet that goes round it isn't filtered. | `{device}`, `{minimum}` |
| `accumulator-precharge` | None | `{device}`, `{charge}`, `{restart}` |
| `accumulator-side` | None. An accumulator on what a pump draws from, with no pump's outlet reaching it. A pump that doesn't mark its flow direction answers not verified. | `{device}`, `{pump}` |
| `safety-drain-route` | None. A `safety-drain` valve's `purpose: drain` port reaching a tank, boiler, pump, tap or trap and not only a way outside. | `{device}`, `{end}` |
| `potable-separation` | None. Starts from drinking water that's held or used, on a tank, boiler, tap or mains inlet. On what water only passes through, a valve, filter, fitting, manifold, pump or accumulator, `medium` says what it's made for and not what it carries. One finding where the two meet, with the parts and hoses on the way. | `{port}`, `{other}`, `{medium}` |
| `potable-hose` | `test`: `certificate`, `garden`. On hoses drinking water reaches. A rigid pipe is no garden hose. | `{device}` |
| `drain-fall` | None. Which way a drain runs comes from the network, and across a part that states no height the last one known counts. | `{fall}` |
| `grey-inlet-height` | None | `{device}`, `{height}`, `{full}` |
| `grey-outlet` | None. The port with `purpose: drain`, or else the one water leaves by, with `flowDirection: out`. | `{device}` |
| `tank-vent`, `heated-volume-relief` | None | `{device}` |
| `fixture-trap` | None. Follows the water from what lets grey or black water out: a trap only counts on that fixture's own way to its tank, the right way round. A dump point takes water in and isn't a fixture. A tap's spout into a sink is a feed, so the sink is. | `{device}` |
| `low-point-drain` | `anyHeightExplanation`: wording at `info` for a section with no drain anywhere and heights not stated, which needs no height to say. Stated heights give the rule's severity. | `{device}`, `{lowest}` |
| `switched-taps` | None | `{device}`, `{boiler}` |
| `dead-end` | None | `{device}`, `{port}` |
| `tank-mass` | None | `{device}`, `{mass}` |
| `note-capacity` | None. Litres in a note on the board (`100 L`) against what the tanks and boilers hold, with every one's capacity known. It reads no prose, and doesn't take `10 L/min` for a volume. It only asks, at `info`. | `{figures}`, `{note}` |
| `flow-direction` | None. A one-way valve whose `out` port faces what feeds it. | `{device}` |

A rule's `wording` also takes `toDo`: what to do about the problem it found, in a sentence a person can follow. A test holds every rule that can find a problem to having one. Every type also takes `guideId`, the Guide article for it, and `family` and `rank` for rules that describe one problem: where several of a family fire on one place, the app shows the highest rank and keeps the others under it. It changes only how they're listed. Wording for `notVerified` takes `{count}` and `{reason}`, since a check gathers what it couldn't verify into one finding per rule.

## Add a rule

Your own value goes in your own pack: you can buy a standard, read it and write the rule yourself, without any agent reading the PDF. Purchased standards aren't handed to agents, as DIN's and VDE's terms restrict machine processing.

1. Pick a check type above.
2. Add `rules/<id>.json` to a pack in your pack folder:

```json
{
	"id": "my-pack.my-fuse-limit",
	"type": "device-fuse-range",
	"severity": "warning",
	"danger": "harm",
	"source": { "title": "EN 1648-2:2018, clause you read", "link": null, "date": "2018-01-01", "access": "paid", "reading": "read", "kind": "standard" },
	"table": null,
	"params": { "guideId": "fuse-coordination" },
	"wording": {
		"title": "The fuse is outside the range",
		"explanation": "{device} has a {rating} A fuse where the limit is {limit} A.",
		"notVerified": "Not verified for {count}: {reason}."
	}
}
```

3. `yadori pack validate <folder>`.

**Main switch:** `elec-std-main` is a `warning`, and says the clause wasn't read. Its source is a publisher's summary of DIN VDE 0100-721, whose reach for a 12 V DC battery is unknown, and Wiring Unlimited 4.7 says an isolator may not be needed. It stands until someone reads the clause.

A rule is `error` only when its source says must, in words such as must, shall, mandatory or do not. A maker's imperative with a hard number counts as must, such as "Connect a maximum of four 12.8V batteries". A source's advice, such as "should", stays `warning`, and so does a printed maximum on its own, unless the maker says must or states that going over it means damage or danger. A second-hand or unread source can't make an `error`. Physics, such as a dead short, is the exception. Never write that something is safe. Keep rule IDs stable, since dismissals and the accuracy suite refer to them.

A new check type needs a new core version: implement `CheckType` in the owning module, list it in `CHECK_TYPES`, and add it here.

## Facts the analysis reads

Part data lives in `facts` on a port, a behaviour or a material. Each is optional: unknown answers `not-verified`, never a number. A fact on a port wins over the same fact on the behaviour, so a two-sided part can differ per side. Facts here use the units shown, or none where marked.

### Ports

`fuseSlot` flag: the port is reached through a fuse the part holds, as on a holder or a fuse block's circuit. The holder's other ports on that pole feed it. That fuse has the rating the part states, or none, and a fuse stating its rating right against the slot or a one-slot holder's other side is what's fitted there, so the slot is only the way through to it.

`role` text: what a port does in a maker's words, for a person reading the part. The analysis doesn't read it.

`polarity`: `positive`, `negative`, `line`, `neutral` or `earth`. Compatibility is about what physically joins, so all DC ports share the kind `dc-power`, and polarity is what the analysis reads. `side`: `input`, `output`, `dc`, `ac-input`, `ac-output`. `pole`: ports of a pass-through part that share a pole conduct, for a two-pole breaker.

| Behaviour | Facts |
| --- | --- |
| `battery` | `nominalVoltage` V, `capacity` Ah, `chemistry` (`lfp`, `agm`, `gel`, `lead-acid`), `chargeVoltage` V, `lowVoltage` V, `maxDischargeCurrent` A, `maxChargeCurrent` A, `shortCircuitCurrent` A (only a published value, never a BMS limit or a pack's "up to" resistance), `internalResistance` mohm, `isResistanceMeasured` flag (a person measured that resistance, the only way it gives a short-circuit current), `maxSeries`, `maxInBank` count, `forbidsMidpointTap`, `requiresExternalBms`, `lowTemperatureChargeProtection` flags, `coldCranking` text or `isVehicleBattery` flag: this is the vehicle's own battery, which rules on the living installation leave out, as does a run stated `isVehicleSide` on it |
| `load` | `nominalVoltage`, `minVoltage`, `maxVoltage`, `cutOutVoltage`, `cutInVoltage` V, `ratedCurrent` A or `ratedPower` W, or `currentByVoltage` as a list of `{ voltage, current }` for a part that runs on several: the row for the supply it's on is read, none fits is its `device-voltage` finding, and no supply gives no current. `efficiency` %, `isSafetyCritical`, `hasEmcApproval` flags |
| `fuse`, `breaker` | `rating` A, `family` (see the fuse families table), `maxVoltage` V, `interruptRating` A, `i2t` A2s, `resistance` mohm, `k2` number, `m5` number (the multiple of its rating that opens it within 5 s), `isShortCircuitOnly`, `servesAsSwitch` flags. A breaker with `servesAsSwitch` answers for a main switch, and one that doesn't say answers not verified. |
| `switch`, `shunt`, `rcd`, `bms` | `rating` A, `resistance` mohm. On a `bms`, `limitsAlternatorCurrent` flag: its maker says it limits what an alternator delivers. On an `rcd`, `residualCurrent` mA, and `hasContentsUnstated` flag: a panel that doesn't say what's in it answers not verified for what it might hold. |
| `busbar`, `chassis`, `balancer`, `monitor` | None read, but `busbar` on a holder also takes the `fuse` facts, and its port `fuseSlot` |
| `converter` | `inputNominalVoltage`, `inputVoltageMin`, `inputVoltageMax`, `outputVoltage`, `outputNominalVoltage` V, `maxPower` W, `efficiency` %, `maxInputCurrent` A, `outputCurrent` A, `minBatteryCapacity`, `maxBatteryCapacity` Ah, `hasInternalFuse` flag |
| `inverter-charger` | `nominalVoltage`, `acVoltage`, `inputVoltageMin`, `inputVoltageMax` V, `continuousPower`, `continuousApparentPower`, `peakPower` W, `efficiency` %, `chargeCurrent` A, `minBatteryCapacity`, `maxBatteryCapacity` Ah, `maxAcInputProtection` A, `internalFuseMaxCable` m, `hasInternalFuse`, `hasNeutralEarthLink` flags, `forbidsClosedConduit` flag, a line of a maker's cable table, so asked only of a device with a table |
| `mppt` | `nominalVoltage` V, `outputCurrent` A, `maxPvVoltage` V, `maxPvCurrent` A, `maxPvPower` W, or `maxPvPowerByVoltage` as a list of `{ voltage, power }`, `minBatteryCapacity`, `maxBatteryCapacity` Ah, `designMinTemperature` degC |
| `solar-panel` | `ratedPower` W, `openCircuitVoltage`, `maxPowerVoltage` V, `shortCircuitCurrent`, `maxPowerCurrent` A, `vocTemperatureCoefficient` % |
| `shore-inlet` | `nominalVoltage` V, `ratedCurrent` A |
| `alternator` | `nominalVoltage` V, `ratedCurrent` A |

On a device, for the cable that reaches it: `fuseMin`, `fuseMax`, `recommendedFuse`, `requiredFuse` A, `terminalMaxArea` mm2, `requiredCableTemperature` degC, asked only of a device with a cable table, `cableTableTemperature` degC, what a maker works out its table for while leaving the class to the installation, which is said at `info` and isn't a fault, `maxVoltageDrop` V, `cableTable` as a list of `{ maxLength, area, parallel }`, `minCableArea` mm2 for one size at any length, `makerPair` as `{ fuse, area, parallel }`. Stated on a behaviour, the fuse, table and voltage facts describe the side facing the battery: an inverter's DC side, a controller's output and a converter's input. Any other side counts only what's stated on its port, so a small output to a starter battery says what it gives by `outputCurrent` on that port. An earth port is never how a device is fed, so its bond gets none of this.

On a cable material: `crossSection` mm2 (required for checks), `cableType` (see the cable types table), `maxTemperature`, `shortCircuitTemperature` degC, `ratedVoltage`, `nominalVoltageLimit` V, `currentRating` A (with its stated conditions), `standard` text.

A domain in `port-kinds.json` lists its `conditions`, so the app asks in the domain's words: `{ id, name, unit, assumed, input: choice | number | flag, isProjectWide, options: [{ value, label }] }`. `project.conditions` holds what's stated for the whole project, and a run's own win.

On a run's `conditions`: `ambient` degC, `installation` (`free-air`, `on-surface`, `enclosed`, `in-insulation`), `circuitsInRoute` count, `circuitClass` (`main`, `charge`, `dcdc-input`, `critical`, `general`, `pv`, `ac`), `connections` count, `isVehicleSide`, `isSheathed` (it's protected along its way, by a sheath, conduit or closed locker), `isExterior` flags, `fuseDistance` mm.

### Water

On a port: `flowDirection` (`in`, `out`), `family` (`barb`, `push-fit`, `socket`, `thread`), `sizeBasis` (`inner-diameter`, `outer-diameter`), `size`, `bore` mm, `system` text, `nominalSize` (inside one `system`, what mates), `medium` (`potable-cold`, `potable-hot`, `grey`, `black`), `heightAboveReference` mm, `purpose` (`inlet`, `drain`, `vent`, `capped`), `ratings` as `[{ pressureBar, temperatureC }]`, `maxPressure` bar.

| Behaviour | Facts |
| --- | --- |
| `pump` | `pumpType` (`pressure`, `submersible`), `shutOffPressure`, `shutOffTolerance`, `restartPressure`, `inletMaxPressure`, `maxPressure` bar, `maxLiquidTemperature` degC, `minPipeBore` mm, `primeHeight`, `minFlexibleHose` m, `maxFlow` L/min, `hasBuiltInCheckValve`, `requiresStrainer`, `isShutOffUnresolved` flags |
| `tank` | `capacity` L, `contents` (`fresh`, `grey`, `black`), `fullLevelHeight` mm, `hasVent` flag. A vent stops pressure and backflow, and one nobody states leaves what's past it unknown. |
| `boiler` | `capacity` L, `maxPressure` bar (what may feed it), `reliefPressure` bar (what heating can raise the lines closed in with it to), `maxTemperature` degC, `ratings`, flags `requiresCheckValveWithSubmersible`, `forbidsCheckValveWithSubmersible`, `recommendsCheckValveWithPressurePump`, `requiresDrainValve`, `requiresSwitchedTaps`, `hasRelief` |
| `valve` | `valveType` (`check`, `reducer`, `safety-drain`, `drain`, `shutoff`, `relief`, `backflow-preventer`, `pipe-interrupter`, `mixer`), `outletPressure` bar, `maxPressure` bar |
| `outlet` | `hasSwitch` flag, `maxPressure` bar |
| `mains-inlet` | `supplyPressure`, `maxPressure` bar, `isSupplyUnstated` flag: water from somewhere nobody says isn't taken for the mains |
| `accumulator` | `preCharge`, `maxPressure` bar |
| `filter`, `manifold`, `fitting`, `trap`, `drain-outlet` | `maxPressure` bar where it applies |

On a hose material: `innerDiameter`, `outerDiameter`, `bore` mm, `system` text, `ratings`, `maxPressure` bar, `isFlexible`, `isGardenOrClearHose` flags, `potableCertificate` text, or `none`.

Limits stay on the part because they differ by device: one boiler requires a check valve from a submersible pump, another forbids it. A boiler stating none of those flags answers `not-verified`, as the same line can be right on one and wrong on another. Where a part states `ratings` and `maxPressure`, the stricter applies.

### Drawing

`artSvg` on a part definition holds the drawing's SVG text once pinned to a project, so a project opens without its pack. It's null in a pack.

## Scenario

`project.scenario` is the simulation's input: `on` lists loads and chargers switched on, plus sources available, such as a shore inlet, an alternator or a panel in sun. `open` lists switches and breakers opened. Batteries are always connected, everything else that conducts stays closed, and a fuse over its opening current blows and the network solves again.

## How the network solves

Ports join through joints, busbars and a device's same-polarity ports. Runs and pass-through devices have resistance. A network's voltage is what its batteries, panels and shore inlet set. A charger, a converter's output, an alternator or an inverter's DC side takes that voltage, so a wrong one is that device's own `device-voltage` finding, and they only set a voltage where nothing else does. Batteries that share only a negative, as a starter and a house battery do on a common ground, are each a bank. A network that gets two voltages gets one `bank-voltage-mismatch` naming what's in it, and no voltage readings inside it. Batteries are a voltage with their internal resistance, or a small fixed one when it's unknown, and the readings say so. Constant-power loads iterate on the voltage, bounded at 200 rounds. Converters link networks by power and efficiency, and a charger feeding a battery is a current. Battery banks are recognised by collapsing series and parallel pairs, so 2S2P and 2P2S read alike. A layout that doesn't collapse answers `not-verified` on what rests on the whole bank, and what follows the cables out from its terminals is still checked.

A cable size between the table's rows, as AWG sizes are, reads between them for current and scales from the row below for resistance, and says so in `assumptions`. A failure there has to hold on the row above to be an answer. The main cable of a parallel bank is the one that carries everything the bank feeds: a device's own cable counts only when nothing else is on the bank. A cable carrying nothing has no direction, so both its ends count.

A cable's design current is what's solved on it. With nothing solved, the device at its end says what it will carry, for that side only. Where something with no stated current shares a cable, what's known of it is a floor: more only makes things worse, so a failure at that much is a finding, and a pass answers not verified. A cable's fuse needs no current to be held against its capacity, so a cable nothing is known to flow on keeps its fuse: what's wired before it, with a source behind it. A fuse whose own feed comes through another isn't added to that one. Too much on a cable also has to go on through the next fuse along its line, when nothing branches off first, it's within `overloadFuseMaxDistance` of the cable's start, and the fuses behind the cable open on a short along it. Current capacity and overload are then held to that fuse, and short circuits still to the ones behind. A cable from a shore inlet carries the lesser of the inlet's rating and such a breaker. A device wired backwards draws through its terminals as they're wired, so nothing else's current reads as if it fed it. An inverter's mains input takes its inlet breaker's rating, and its mains output its continuous power over its AC voltage. An earth conductor carries nothing in normal use, gets no size suggestion and skips current, voltage drop and cable voltage. A charger's cable is protected by the fuse on its way to the battery, since that's what feeds a fault. A return over the chassis answers `not-verified` on voltage drop, as its resistance can't be known. A bond beside a copper return doesn't count.

A run stated as `isVehicleSide` answers `not-verified` on current and on fuse coordination, naming the general table's figures, because the vehicle's own guide governs it. A run that only touches an alternator isn't stated, and those tests still count. A coordination failure that rests only on an assumed `k2` also answers `not-verified`.

A value that reaches a check through the fuse family table, and not from the part, is an assumption that names its source, such as "typical for MEGA 32 V, from Littelfuse's MEGA sheet". That covers `k2`, `i2t`, the 5 s opening multiple, the interrupt rating, the voltage rating and whether a rating is for short circuits only. A failure resting on one alone answers `not-verified`. A sizing suggestion may use them, and says so in `guidance`. The margin isn't one of these: it's the method's own figure for the kind of fuse.

The margin is held against the current at the working voltage, `Ivd`, since a fuse runs for hours at that and only briefly at the current at shut-off. A battery's discharge limit is held against the same current. Where a device's maker stops the fuse below the margin, as on the Orion-Tr's 60 A, `fuse-coordination` with `test: margin` answers at `info` and says the maker's figure stands, the same as `margin_not_met` in the method. A fuse inside a range its maker prints for this current answers the same way. That holds on a cable carrying that device's current through its fuse, such as its return. A fuse in series on a return is what protects that return.

Where a fuse fails against its cable and the device's maker gives that fuse with that cable, by `makerPair` or its fuse and cable table, the finding keeps the method's severity and says the two differ.

## What holds for every system

`crates/core/tests/properties.rs` tests these over every system in both suites and on systems built from the catalog, and `crates/core/tests/fault_pairs.rs` holds one system with a fault and the same system without it. A failure means a check rests on the wrong thing, not that a case changed. `YADORI_PROPERTY_FULL=1` removes every fact of every part in every system, which takes a minute or two.

| Property | How it's tested |
| --- | --- |
| An assumption can't produce a found problem. What isn't known answers `not-verified`. | Removing any one fact never adds an error or a warning. The few exceptions are listed with why: a family's figure taking over is a fact too. Stating every condition at its kindest takes away no error. |
| A finding resting on an assumption names it. | A number that moves when a fact goes missing has to name more in `working.assumptions`. |
| Nothing rests on how a project is written down. | Reversing a part's ports, renaming placements and turning a cable round change no answer. |
| A check follows the real topology. | A closed part in a cable changes no answer about how things are joined. A neutral bond changes none about the DC side. A bridged fuse protects nothing, and a string is held to its own fuse. |
| A part's sides are separate. | Per side across the catalog: a device's voltage, shore power at a charger's mains input, and no question about a side a part doesn't have. |
| One fault says where it starts. | A crossed feed gets one finding on the connection, and the parts past it point to it with `consequenceOf`, at their own severity. |
| A correct real system has no errors. | Known-good holdout systems, with the few true errors listed with why. |
| A fact going missing never leaves silence. | Removing any one fact, a finding that rested on it still answers on the same thing, or the rule says what it's now waiting for. The few exceptions are listed with why. |
| A press brings no new kind of problem. | Every fix pressed on every system in the suites: what the checks then find that they didn't before, the few exceptions listed with why. A larger cable never reads a suggestion of several cables as one smaller one, a fuse or switch doesn't go into one of several cables side by side, and a smaller fuse keeps its margin and stays inside its maker's range. |
| Fixing one fault leaves the others' findings. | Faults on separate branches, on and off in every pair: what's said about one doesn't change with the other. |
| Something being drawn is no fault. | A catalog part with nothing on it reads as no design error, only what's about the part itself. Spare parts beside a system change nothing about what's connected. |
| Each rule answers. | On real parts each rule answers somewhere, or has its reason written down. A rule whose fact is missing answers `not-verified`, never nothing. |
| One thing to answer reads once. | No rule says one not-verified sentence twice in a system. |

## Accuracy suite

`crates/core/tests/accuracy/` measures whether these checks can be trusted. Each case is one small system and what its answer must be, written from the sources and not from the rules. A person or agent changing a rule or a check runs it.

```sh
pnpm --filter @lab/yadori-v2 test:accuracy     # cargo test -p yadori-core --test accuracy
pnpm --filter @lab/yadori-v2 accuracy:report   # writes crates/core/tests/accuracy/accuracy-report.md
```

`YADORI_ACCURACY_EXPORT=<folder>` on the report also writes each system as a `.yadori` file to open in the app. `YADORI_ACCURACY_DUMP=<file>` writes the answers as JSON.

| File | Holds |
| --- | --- |
| `cases/*.json` | The systems and their `expected`: `flag` with a minimum severity, `noFlag`, `notVerified`, `notCovered`, `numbers`, `sizing`, `states`, and `tolerate` for true findings a case isn't about |
| `library.json` | The parts the cases are built from, with the sources' values |
| `topics.json` | What each topic means, and which rule IDs answer it |
| `ignored.json` | Failures known and kept, each with the reason and a fix |
| `background.json` | Rules small systems earn by leaving something out on purpose |
| `changes.md` | Every change since the first run, and why |
| `first-run/` | The first run, saved before any rule was read |

The test run is green only on purpose. A failure must be on `ignored.json`, and an entry that starts passing must come off it, so a fix shows up as a test to update. The report counts every ignored failure as a failure, and lists missed errors first.

After fixing a check, take its entries off `ignored.json` and run the report. If a check and an expectation disagree, go back to the source and judge. Change an expectation only with a reason from the source, and write it in `changes.md`.
