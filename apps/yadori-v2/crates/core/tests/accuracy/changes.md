# Changes after the first run

The expected answers and systems were committed in `ee25a6c5` before any run, and the first run is saved in `first-run/`, from commit `8aede64b`. Neither rules nor analysis code were read before that. This file records every change since, and why. A changed case stays honest only if the reason traces to a source or to a mistake in the fixture. No expectation was changed because the app disagreed with it.

First run: 58 of 206 systems fully correct, 46.4 % of expectations. Most of that gap was the first four items below, not the app.

## Runner

1. **Topics mapped to rule IDs.** Before the run, topics matched by keywords in a finding's words, which over- and under-matched. `topics.json` now names rule IDs. This changed no expectation.
2. **Main switch set apart.** `elec-std-main` is right about these small systems, which leave a main switch out on purpose, as the research's test systems do. `background.json` keeps it out of the unexpected count, and `A-MAIN-NONE`, `A-MAIN-SW` and `A-MAIN-BRK` judge it.
3. **Voltage drop summed.** `flows` gives a two-core run one `voltageDrop` per conductor. The runner took the first, reading half the loop. It now adds them. Anyone else reading flows needs to do the same, because the docs say per run.
4. **Topic mapping fixes.** `statuses.voltage` is the cable's voltage, not the fuse's. A sizing status of `no-suggestion` counts as not verified for vehicle-side circuits.

## All systems

5. **H07V2-K replaced with tri-rated cable, about 95 systems.** `size-c2` was right: my fixtures laid a single-insulated cable on surfaces by accident. Same 90 C, so no other number moves. `A-C2-SURF` and `A-C2-ENC` keep the rule judged.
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

## Kept failing, on purpose

Everything in `ignored.json`, with why and a suggested fix. Those are the suite's findings. Nothing there was fitted away.
