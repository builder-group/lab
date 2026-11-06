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
| `fix` | Both | `{ label, commands: [{ name, input }] }`, ordinary edit commands applied as one Undo step |
| `ruleId`, `instanceKey`, `severity`, `title`, `placementIds`, `runIds`, `isDismissed` | Finding | `instanceKey` stays with the same problem across edits, so a dismissal does too |
| `kind`, `runId`, `placementId`, `value`, `isHandPicked`, `sizing` | Suggestion | `kind` is `cable-size` or `fuse-rating`. `isHandPicked` says a value exists: the suggestion stands beside it and never replaces it. |

`Analysis.notCovered` lists `{ id, what, standard, domain, source }`: what the checks don't look at and which standard does, for the domains the project uses.

`flows` holds, per run, `current`, `voltageDrop`, `worstPressure` and `flow`; per port, `voltage`; per device, `state`; per network, `status` and what its readings rest on. A reading has `isEstimate` when it rests on something unknown. A network that doesn't settle has `status: "not-converged"` and gives no readings.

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
| `domain-notice` | `domains` | `{domains}` |
| `not-covered` | `what`, `standard`, `domain` | None. Gives no finding, only a `notCovered` line. |

### Electrical

| Type | Params | Placeholders |
| --- | --- | --- |
| `cable-sizing` | `ampacity`, `resistance`, `grouping`, `voltageDrop`, `fuseFamilies`, `cableTypes`, `settings`: table IDs | `{size}`, `{fuse}`, `{test}`. Gives suggestions. |
| `source-short` | None | `{device}` |
| `reversed-polarity` | None | `{device}`, `{voltage}` |
| `device-voltage` | None | `{device}`, `{supply}`, `{range}` |
| `bank-voltage-mismatch` | None | `{device}`, `{a}`, `{b}` |
| `series-limit` | None | `{device}`, `{series}`, `{limit}` |
| `midpoint-tap` | `onlyWhenForbidden` | `{device}`, `{bank}` |
| `string-fuse` | None | `{device}`, `{bank}` |
| `main-cable-area` | None | `{run}`, `{needed}`, `{area}` |
| `unfused-branch` | None | `{device}` |
| `shared-inverter-fuse` | None | `{device}`, `{count}` |
| `interrupt-rating` | `chemistry`, `otherChemistry` | `{device}`, `{rating}`, `{isc}` |
| `fuse-voltage` | None | `{device}`, `{rated}`, `{highest}` |
| `short-circuit-only` | None | `{device}`, `{rating}` |
| `device-fuse-range` | None | `{device}`, `{rating}`, `{limit}` |
| `fuse-distance` | `openMillimetres`, `sheathedMillimetres`, `sheathedOnBatteryMillimetres` | `{run}`, `{distance}`, `{limit}` |
| `cable-current` | None | `{run}`, `{current}`, `{capacity}`, `{area}` |
| `voltage-drop` | `level`: `target`, `hard`, `advisory` | `{run}`, `{drop}`, `{limit}`, `{percent}` |
| `fuse-coordination` | `test`: `rating`, `overload`, `margin` | `{run}`, `{device}`, `{rating}`, `{capacity}`, `{needed}`, `{area}`, `{current}` |
| `short-circuit-withstand` | None | `{run}`, `{device}`, `{area}`, `{needed}` |
| `far-end-fault` | None | `{run}`, `{fault}`, `{needed}` |
| `device-cable-minimum` | None | `{run}`, `{device}`, `{area}`, `{needed}` |
| `terminal-limit` | None | `{device}`, `{area}`, `{limit}` |
| `cable-voltage` | None | `{run}`, `{voltage}`, `{limit}` |
| `cable-temperature` | None | `{run}`, `{ambient}`, `{limit}` |
| `cable-insulation` | None | `{run}`, `{device}`, `{limit}`, `{required}` |
| `cable-installation` | `test`: `cable`, `closed-conduit` | `{run}` |
| `device-minimum-voltage` | None | `{device}`, `{voltage}`, `{minimum}` |
| `device-limit` | `limit`: `pv-voc`, `pv-isc`, `pv-power`, `pv-hot-vmp`, `pv-high-voltage`, `discharge`, `charge`, `battery-capacity`, `ac-input-protection`, `system-dc-voltage`, `system-ac-voltage`, `system-12v-note`, `load-consistency`. `thresholdVolts`, `marginVolts`. | `{device}`, `{value}`, `{limit}` |
| `required-in-path` | `from`, `to`, `through`, `side`, `whenFlag`, `chemistry`, `aboveVolts` | `{device}`, `{required}` |
| `required-earth` | `behaviours` | `{device}` |
| `device-flag` | `behaviour`, `fact`, `chemistry` | `{device}` |
| `alternator-direct` | `chemistry` | `{device}` |
| `mixed-voltage-run` | None | `{run}` |
| `material-standard` | `standard` | `{run}`, `{standard}` |

### Fluid

| Type | Params | Placeholders |
| --- | --- | --- |
| `fluid-port-match` | `test`: `size`, `system` | `{port}`, `{size}`, `{other}`, `{a}`, `{b}` |
| `pressure-limit` | `scope`: `boiler`, `all` | `{device}`, `{pressure}`, `{limit}`, `{source}` |
| `valve-requirement` | `flag`, `pumpType`, `mode`: `require`, `forbid` | `{device}`, `{pump}` |
| `drain-valve-required` | `flag` | `{device}` |
| `mains-needs` | `valveTypes` | `{device}`, `{target}` |
| `pump-inlet-limit` | None | `{device}`, `{pressure}`, `{limit}` |
| `pump-liquid-temperature` | None | `{device}`, `{temperature}`, `{limit}` |
| `pump-min-bore` | None | `{device}`, `{bore}`, `{minimum}` |
| `prime-height` | None | `{device}`, `{lift}`, `{limit}` |
| `pump-installation` | `test`: `strainer`, `flexible` | `{device}`, `{minimum}` |
| `accumulator-precharge` | None | `{device}`, `{charge}`, `{restart}` |
| `potable-separation` | None | `{port}`, `{other}`, `{medium}` |
| `potable-hose` | `test`: `certificate`, `garden` | `{device}` |
| `drain-fall` | None | `{fall}` |
| `grey-inlet-height` | None | `{device}`, `{height}`, `{full}` |
| `tank-vent`, `grey-outlet`, `heated-volume-relief`, `fixture-trap` | None | `{device}` |
| `low-point-drain` | None | `{device}`, `{lowest}` |
| `switched-taps` | None | `{device}`, `{boiler}` |
| `dead-end` | None | `{device}`, `{port}` |
| `tank-mass` | None | `{device}`, `{mass}` |

Every type also takes `guideId`, the Guide article for it. Wording for `notVerified` takes `{count}` and `{reason}`, since a check gathers what it couldn't verify into one finding per rule.

## Add a rule

Your own value goes in your own pack: you can buy a standard, read it and write the rule yourself, without any agent reading the PDF. Purchased standards aren't handed to agents, as DIN's and VDE's terms restrict machine processing.

1. Pick a check type above.
2. Add `rules/<id>.json` to a pack in your pack folder:

```json
{
	"id": "my-pack.my-fuse-limit",
	"type": "device-fuse-range",
	"severity": "warning",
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

A rule is `error` only when its source says must, in words such as must, shall, mandatory or do not. A source's advice stays `warning`, and so does a printed maximum on its own, unless the maker says must or states that going over it means damage or danger. A second-hand or unread source can't make an `error`. Physics, such as a dead short, is the exception. Never write that something is safe. Keep rule IDs stable, since dismissals and the accuracy suite refer to them.

A new check type needs a new core version: implement `CheckType` in the owning module, list it in `CHECK_TYPES`, and add it here.

## Facts the analysis reads

Part data lives in `facts` on a port, a behaviour or a material. Each is optional: unknown answers `not-verified`, never a number. A fact on a port wins over the same fact on the behaviour, so a two-sided part can differ per side. Facts here use the units shown, or none where marked.

### Ports

`polarity`: `positive`, `negative`, `line`, `neutral` or `earth`. Compatibility is about what physically joins, so all DC ports share the kind `dc-power`, and polarity is what the analysis reads. `side`: `input`, `output`, `dc`, `ac-input`, `ac-output`. `pole`: ports of a pass-through part that share a pole conduct, for a two-pole breaker.

| Behaviour | Facts |
| --- | --- |
| `battery` | `nominalVoltage` V, `capacity` Ah, `chemistry` (`lfp`, `agm`, `gel`, `lead-acid`), `chargeVoltage` V, `lowVoltage` V, `maxDischargeCurrent` A, `maxChargeCurrent` A, `shortCircuitCurrent` A (only a published value, never a BMS limit or a pack's "up to" resistance), `internalResistance` mohm (measured), `maxSeries` count, `forbidsMidpointTap`, `requiresExternalBms`, `lowTemperatureChargeProtection` flags |
| `load` | `nominalVoltage`, `minVoltage`, `maxVoltage`, `cutOutVoltage`, `cutInVoltage` V, `ratedCurrent` A or `ratedPower` W, `efficiency` %, `isSafetyCritical`, `hasEmcApproval` flags |
| `fuse`, `breaker` | `rating` A, `family` (see the fuse families table), `maxVoltage` V, `interruptRating` A, `i2t` A2s, `resistance` mohm, `k2` number, `isShortCircuitOnly`, `servesAsSwitch` flags |
| `switch`, `shunt`, `rcd`, `bms` | `rating` A, `resistance` mohm |
| `busbar`, `chassis`, `balancer`, `monitor` | None read |
| `converter` | `inputNominalVoltage`, `inputVoltageMin`, `inputVoltageMax`, `outputVoltage`, `outputNominalVoltage` V, `maxPower` W, `efficiency` %, `maxInputCurrent` A, `outputCurrent` A, `hasInternalFuse` flag |
| `inverter-charger` | `nominalVoltage`, `acVoltage`, `inputVoltageMin`, `inputVoltageMax` V, `continuousPower`, `continuousApparentPower`, `peakPower` W, `efficiency` %, `chargeCurrent` A, `minBatteryCapacity` Ah, `maxAcInputProtection` A, `forbidsClosedConduit` flag |
| `mppt` | `nominalVoltage` V, `outputCurrent` A, `maxPvVoltage` V, `maxPvCurrent` A, `maxPvPower` W, `designMinTemperature` degC |
| `solar-panel` | `ratedPower` W, `openCircuitVoltage`, `maxPowerVoltage` V, `shortCircuitCurrent`, `maxPowerCurrent` A, `vocTemperatureCoefficient` % |
| `shore-inlet` | `nominalVoltage` V, `ratedCurrent` A |
| `alternator` | `nominalVoltage` V, `ratedCurrent` A |

On a device, for the cable that reaches it: `fuseMin`, `fuseMax`, `recommendedFuse` A, `terminalMaxArea` mm2, `requiredCableTemperature` degC, `maxVoltageDrop` V, `cableTable` as a list of `{ maxLength, area, parallel }`, `makerPair` as `{ fuse, area, parallel }`.

On a cable material: `crossSection` mm2 (required for checks), `cableType` (see the cable types table), `maxTemperature`, `shortCircuitTemperature` degC, `ratedVoltage`, `nominalVoltageLimit` V, `currentRating` A (with its stated conditions), `standard` text.

On a run's `conditions`: `ambient` degC, `installation` (`free-air`, `on-surface`, `enclosed`, `in-insulation`), `circuitsInRoute` count, `circuitClass` (`main`, `charge`, `dcdc-input`, `critical`, `general`, `pv`, `ac`), `connections` count, `isVehicleSide`, `isSheathed`, `isExterior` flags, `fuseDistance` mm.

### Water

On a port: `flowDirection` (`in`, `out`), `family` (`barb`, `push-fit`, `socket`, `thread`), `sizeBasis` (`inner-diameter`, `outer-diameter`), `size`, `bore` mm, `system` text, `medium` (`potable-cold`, `potable-hot`, `grey`, `black`), `heightAboveReference` mm, `purpose` (`inlet`, `drain`, `vent`, `capped`), `ratings` as `[{ pressureBar, temperatureC }]`, `maxPressure` bar.

| Behaviour | Facts |
| --- | --- |
| `pump` | `pumpType` (`pressure`, `submersible`), `shutOffPressure`, `shutOffTolerance`, `restartPressure`, `inletMaxPressure`, `maxPressure` bar, `maxLiquidTemperature` degC, `minPipeBore` mm, `primeHeight`, `minFlexibleHose` m, `maxFlow` L/min, `hasBuiltInCheckValve`, `requiresStrainer`, `isShutOffUnresolved` flags |
| `tank` | `capacity` L, `contents` (`fresh`, `grey`, `black`), `fullLevelHeight` mm, `hasVent` flag |
| `boiler` | `capacity` L, `maxPressure` bar, `maxTemperature` degC, `ratings`, flags `requiresCheckValveWithSubmersible`, `forbidsCheckValveWithSubmersible`, `recommendsCheckValveWithPressurePump`, `requiresDrainValve`, `requiresSwitchedTaps`, `hasRelief` |
| `valve` | `valveType` (`check`, `reducer`, `safety-drain`, `drain`, `shutoff`, `relief`, `backflow-preventer`, `pipe-interrupter`, `mixer`), `outletPressure` bar, `maxPressure` bar |
| `outlet` | `hasSwitch` flag, `maxPressure` bar |
| `mains-inlet` | `supplyPressure`, `maxPressure` bar |
| `accumulator` | `preCharge`, `maxPressure` bar |
| `filter`, `manifold`, `fitting`, `trap`, `drain-outlet` | `maxPressure` bar where it applies |

On a hose material: `innerDiameter`, `outerDiameter`, `bore` mm, `system` text, `ratings`, `maxPressure` bar, `isFlexible`, `isGardenOrClearHose` flags, `potableCertificate` text, or `none`.

Limits stay on the part because they differ by device: one boiler requires a check valve from a submersible pump, another forbids it.

### Drawing

`artSvg` on a part definition holds the drawing's SVG text once pinned to a project, so a project opens without its pack. It's null in a pack.

## Scenario

`project.scenario` is the simulation's input: `on` lists loads and chargers switched on, plus sources available, such as a shore inlet, an alternator or a panel in sun. `open` lists switches and breakers opened. Batteries are always connected, everything else that conducts stays closed, and a fuse over its opening current blows and the network solves again.

## How the network solves

Ports join through joints, busbars and a device's same-polarity ports. Runs and pass-through devices have resistance. Batteries are a voltage with their internal resistance, or a small fixed one when it's unknown, and the readings say so. Constant-power loads iterate on the voltage, bounded at 200 rounds. Converters link networks by power and efficiency, and a charger feeding a battery is a current. Battery banks are recognised by collapsing series and parallel pairs, so 2S2P and 2P2S read alike. A layout that doesn't collapse answers `not-verified`.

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
