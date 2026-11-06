# Changes after the first run

The expected answers and systems were committed in `ee25a6c5` before any run, and the first run is saved in `first-run/`, from commit `8aede64b`. Neither rules nor analysis code were read before that. This file records every change since, and why. A changed case stays honest only if the reason traces to a source or to a mistake in the fixture. No expectation was changed because the app disagreed with it.

First run: 58 of 206 systems fully correct, 46.4 % of expectations. Most of that gap was the first four items below, not the app.

## Runner

1. **Topics mapped to rule IDs.** Before the run, topics matched by keywords in a finding's words, which over- and under-matched. `topics.json` now names rule IDs. This changed no expectation.
2. **Main switch set apart.** `elec-std-main` is right about these small systems, which leave a main switch out on purpose, as the research's test systems do. `background.json` keeps it out of the unexpected count, and `A-MAIN-NONE`, `A-MAIN-SW` and `A-MAIN-BRK` judge it.
3. **Voltage drop summed.** `flows` gives a two-core run one `voltageDrop` per conductor. The runner took the first, reading half the loop. It now adds them. Anyone else reading flows needs to do the same, because the docs say per run.
4. **Topic mapping fixes.** `statuses.voltage` is the cable's voltage, not the fuse's. A sizing status of `no-suggestion` counts as not verified for vehicle-side circuits.

## All systems

5. **H07V2-K replaced with tri-rated cable, 87 systems.** `size-c2` was right: my fixtures laid a single-insulated cable on surfaces by accident. Same 90 C, so no other number moves. `A-C2-SURF` and `A-C2-ENC` keep the rule judged.
6. **MP-II cable facts moved to its DC ports.** The docs say a fact on a port wins, so a two-sided part can differ per side. `A-BOND-TABLE` keeps the whole-part form and fails, because a pack may write it that way.
7. **Combi's rating pair removed.** I put Truma's 4.5 bar line requirement on the boiler, which replaced its 2.8 bar limit, and made `W-A02` and `W-B02` look like misses. `W-A30` keeps both facts, and fails, because a part stating both should get the stricter.
8. **H07V-K given its standard, and a solar cable added.** Without a stated standard, `E-B18` could only answer not verified, which is correct for what it was told.

## Single expectations

| Case | Change | Why |
| --- | --- | --- |
| `E-B10`, `A-ISC-3P` | Interrupt on AGM: error to warning | Wiring Unlimited 4.6.1 says must only for "every lithium battery installation", read in the PDF. The research row had no such scope. |
| `E-B11` | Short-circuit-only: error to warning | The sheet's Note 2 reads "Short Circuit Protector only", with no must. |
| `W-B11` | Rising drain: error to warning | The row is derived with no document behind it, and `docs/packs.md` asks a must before an error. |
| `A-REV2` | Topic polarity to joined voltages | The app reports the same fault at error under the other name. Too narrow. |
| `W-A11` | Subject removed | The finding sits on the inlet and names the boiler in its text. Too strict. |
| `E-N05` | Assumption `k2` to `fuse-family` | sizing-method 6.4 chooses a family and names it, so k2 then comes from the family. |
| `W-G01`, `W-G04` | Not verified allowed | Shop data gives no tolerance, so not verified is honest. |
| `W-A15` | Not verified allowed | water-gas.md lists missing as not verified, and no drain port is unknown, not absent. |
| `A-CHGLOAD` | Network status to a voltage band and an estimate label | I asked for a status the source doesn't mention. It still fails. |
| `X-N04`, `X-N05` | Battery resistance given, range widened | With it unknown, everything was an estimate, so the flag tested nothing. |
| `A-V24`, `A-2S2P`, `A-2P2S` | Voltage across the load | The docs give port readings no reference. In a series bank a port alone reads about 12 V, so anyone showing a port's voltage should know. |
| `W-A19` | Pump ports 10 mm | My 13 mm ports met 10 mm hose. |
| `E-G13` | Solar cable, one more expectation | Follows item 8. |

True findings added to `tolerate`, as the system really earns them and the case isn't about them: `E-B19`, `E-C01`, `E-G03`, `E-G04`, `E-G07`, `E-G09`, `E-B21`, `A-CHGBAT`, `A-CHGLOAD`, `A-CONV`, `A-CHASSIS`, `A-OPEN`, `A-ACIN`, `A-P12-24`, `A-PV-CLIP`, `W-A07`.

## Added after the first run

`A-MAIN-NONE`, `A-MAIN-SW`, `A-MAIN-BRK`, `A-C2-SURF`, `A-C2-ENC`, `A-BOND-TABLE`, `W-A29`, `W-A30`, `W-A31`, `W-A32`. These were written after rules were read, so they're less independent. Each case's `notes` says so, and each still rests on a named source.

## After the fixes

Baseline after merging the newer analysis: 175 of 216 systems fully correct, 318 of 362 expectations, 7 missed errors. Every entry on `ignored.json` went away because its case now passes, so that file is empty. No existing expected answer, `tolerate` list or severity in a case changed.

### Fixtures and part data, with the source wording

| Where | Change | Source wording |
| --- | --- | --- |
| `library.json`, `combi` | `reliefPressure` 4.5 bar added. Its 2.8 bar limit stays. | Truma Combi (E) instructions, as in water-gas.md: lines to boiler and safety valve "pressure-proof to 4.5 bar", and "pressure can reach 4.5 bar before the valve opens". Item 7 above took this off the part as a rating pair, because the format had no way to say it. |
| `E-G07` | Its BMS states `limitsAlternatorCurrent`. | Smart BMS manual and van drawing, per citation check: limits to "about 90 %" of its fuse rating. The case's own note said the format couldn't say this. `A-BMS-OFF` keeps a BMS that says it doesn't limit flagged, and `A-BMS-PLAIN` keeps one that says nothing not verified. |
| `A-ISC-RI` | The battery states `isResistanceMeasured`. | sizing-method 5.3: "the user enters a measured internal resistance, shown as user data", and "Pack '≤ x mΩ' values ... are never used". The case's title already says measured. The flag is what tells it from a resistance that only shares current, which an existing core test keeps not verified. |
| `crates/core/tests/fluid.rs` | One assertion on `wat-m-03` from warning to error. | The severity decision below. No number changed. |

### Topic mapping, which changes no expected answer

`bank-mismatch` adds `elec-ser-03`, `fuse-device-range` adds `size-f4-value`, `polarity` adds `elec-reversed-polarity-pv`, `fuse-missing` adds `elec-fuse-04-neg`, `component-rating` adds `wat-m-03-t`, and `parallel-conductors` moves from no rule to `elec-par-03`.

### Severity decisions

| Rule | Severity | Source wording |
| --- | --- | --- |
| `elec-ser-01` | Error | "Connect a maximum of four 12.8V batteries". An imperative with a hard number. |
| `wat-m-03` | Error | Truma: lines "must be" rated up to 4.5 bar and +80 °C. It no longer repeats `wat-m-01` on the boiler itself. |
| `size-f4` | Error for a range | "must be protected by a fuse as per the below table". A single printed fuse stays a warning under `size-f4-value`. |
| `elec-pv-02` | Stays error | The maker says it "may damage the controller". |
| `elec-dis-01`, `elec-chg-01`, `size-t6`, `wat-m-17` | Stay warning | "Should", or specifications with no must or damage wording. |

### Judgement calls

- **`E-G09`.** Settled from sizing-method 6.4, Base vehicle row: vehicle-side circuits get "`not_verified`" and "Vehicle-side wiring needs that vehicle's body builder guide". So a stated `isVehicleSide` run answers not verified on T1 and T3, with the general table's figures in the reason. A run that only touches an alternator isn't stated, so T1 and T3 still count there. `A-VEH-OVER` keeps the overloaded one from passing in silence, and `E-B09` keeps the same cable flagged off the vehicle side.
- **`elec-par-02`.** Lithium Smart 4.5.4 speaks of the system cable. A fused branch to one ordinary load is that load's own cable. A cable to a busbar, or a main cable to an inverter, stays in. `A-MAIN-THIN` keeps it flagged.
- **`wat-p-07`.** A boiler that doesn't state `hasRelief`, closed in, now answers not verified rather than warning. `W-B16` states false and stays flagged.
- **T3 with an assumed k2.** sizing-method 6.4 uses 1.9 as a labelled assumption. A failure that only that assumption causes now answers not verified, as a guess can't decide a failure. The sizing itself still uses 1.9. `A-K2-UNPUB` and `A-K2-PUB` hold both sides.

### Cases added with the fixes

`A-BOND-THINDC`, `A-ACIN-THIN`, `A-MAIN-THIN`, `A-BMS-PLAIN`, `A-BMS-OFF`, `A-BMS-BYPASS`, `A-VEH-OVER`, `A-K2-UNPUB`, `A-K2-PUB`, `A-CHASSIS-CU`, `A-RANGE-PART`, `A-RANGE-PART-LO`, `A-CHG-THIN`, `A-2INV-MAINS`, `W-A33`, `W-A34`. These were written after the rules were read, so they're less independent. Each proves a fix doesn't hide its matching bad system, or covers a blind spot found while fixing, and each rests on a named source.

## A family's figure on a part that doesn't state it

A value that reaches a check through the family table is now an assumption, naming whose sheet it comes from, so a failure resting on it alone answers not verified. `fuse-midi` in `library.json` states `k2: 1.5` itself, the Littelfuse figure `A-K2-PUB` already cites, so that case still asks about a part stating its overload point. No case changed.

## Protected laying is stated, and no longer read from how a cable is laid thermally

`installation` is a thermal group, so it can't say whether a run is protected, and the Lapp sentence is about protection. `A-C2-SURF` and `A-C2-ENC` keep their expected answers. Their systems now state what the check reads: `isSheathed: false` on the one clipped to a surface outside conduit and `isSheathed: true` on the one in conduit, as their titles and notes describe. Stated by neither, the check answers not verified, once.

## Kept failing, on purpose

`ignored.json` is empty now. What the app doesn't look at is in the report's last section, listed as not covered: a base vehicle, where a battery sits, parking tilt, pump curves and target flow have no place in the format yet.
