# Holdout classification

90 van systems built only from real catalog parts, with expected answers committed before any run (`40d79328`). The first run was committed unedited before any rule or analysis code was read (`ecbd1bf4`), on the merged code (`d2351e6c`). No rule, analysis code, part data or existing accuracy case was changed.

**The result is the first run: 27 of 90 systems fully correct, 169 of 230 expectations correct.**

## Numbers

| Measure | First run, the result | Rule IDs mapped, same expectations | My mistakes (c) removed |
| --- | --- | --- | --- |
| Systems fully correct | 27 of 90 | 30 of 90 | 58 of 90 |
| Expectations correct | 169 of 230 | 190 of 230 | 205 of 228 |
| Missed errors | 20 | 18 | 4 |
| Missed warnings | 11 | 5 | 5 |
| False alarms | 93 | 91 | 24 |
| Not verified where a real answer exists | 9 | 10 | 8 |
| Silent passes, where not verified was due | 14 | 3 | 3 |
| Known-good systems fully correct | 2 of 14 | 2 of 14 | 6 of 14 |
| Known-bad systems fully correct | 18 of 44 | 20 of 44 | 28 of 44 |
| Adversarial systems fully correct | 3 of 24 | 3 of 24 | 17 of 24 |
| Missing-data systems fully correct | 4 of 8 | 5 of 8 | 6 of 8 |

The files are `first-run.md`, `after-mapping.md` and `corrected-run.md`. `corrections.json` holds all 76 corrections, each with its reason and source wording. I wrote them after seeing the results, so they deserve a second reader. I re-read the failures, not every pass: `bad-dead-end-branch` passed for the wrong reason, and others may too.

## Class (c): my own mistakes, net 103 of 147 first-run failures

- **Topic keywords:** my words missed the rule's wording, for example "interrupt" against "A fuse can't stop the fault current". Mapping to rule IDs fixes these.
- **Main switch, 38 systems:** I left the switch out and forgot to tolerate it. VDE 0100-721 summary: each independent installation "needs its own main isolating switch".
- **H07V-K on a surface:** I set `on-surface`, and the pack's table reads the makers as requiring enclosed laying, so the warning is right. It fired 245 times.
- **Severity set too high, 15 expectations** (`lower` in `corrections.json`):
  - MultiPlus-II: "DC cables should be copper, with a 90ºC (194ºF) rating".
  - Lithium Smart: "Avoid short circuits, very deep discharges and excessive charge or discharge currents".
  - Maker tables are called "sizing recommendations".
  - MEGA 300 A: "short-circuit protector only", with no must.
  - A fuse in the negative: "not preferred, but allowed where required".
- **Real faults I built and did not list:** undersized feeds, and no main fuse in the whole van.
- **Fuse margin:** the Blue Sea 100 A on the Phoenix and the MEGA 150 A on the 24 V MultiPlus-II really have less than the method's 1.25.
- **Unused manifold outlets:** the research asks for a warning on a capped branch.
- **Wrong grouping factor:** six circuits touching on a surface is 0.72, and I used 0.57 for bunched.
- **Subjects too narrow or too broad:** `on` pointed at the wrong placement. I also tightened one the other way, which adds a failure (`bad-dead-end-branch`).

## The 44 failures that remain

### Missed errors (4)

| System | Class | Cause |
| --- | --- | --- |
| `bad-phoenix-on-24v` | (a) | A 12 V inverter on 25.6 V gets no device-voltage finding. The inverter is treated as a 12 V source and reported as a bank mismatch, naming the inverter. So an error does fire, with the wrong diagnosis. |
| `bad-mains-into-therme`, reducer | (a) | `mains_needs` starts from `ports.first()`. On the real `water-filler-inlet` that's `fill`, the outside port, so it never reaches the boiler. Nothing fires. |
| `bad-orion-xs-fuse-150`, fuse range | (b) | The part's `power-1/2/3` carry no polarity or side, so a 150 A fuse against the maker's 60-70 A gives no finding, and not even a not verified. |
| `bad-midpoint-tap` | (b) | Victron parts lack `forbidsMidpointTap`, so it's a warning. Manual: "Do not interconnect midpoints nor connect anything else at the midpoints." |

### False alarms (24)

| Count | Systems | Class | Cause |
| --- | --- | --- | --- |
| 11 | `good-2s2p-lfp-mppt`, `good-mp2-400ah-parallel`, `bad-mp2-70c-cable`, `bad-phoenix-on-24v`, `bad-parallel-shared-fuse`, `bad-series-mixed-capacity`, `bad-mp2-no-rcd-no-bond`, `bad-4s-32v-mega`, `bad-midpoint-tap`, `adv-2p-in-series-with-1`, `adv-inverter-beyond-table` | (a) | `elec-lfp-03` errors "no bms on the way" when the battery's M8 `bms` port is wired to a BMS. It only follows the current path, though the maker's BMS models control "loads and chargers via on/off signals". |
| 4 | `good-dcdc-orion-tr`, `bad-orion-tr-6mm-1m`, `bad-terminal-25mm`, `good-whole-van` | (a) | `elec-std-main` demands a main switch on the vehicle's starter battery. The research reads the standard as applying "not to automotive circuits". |
| 2 | `good-dcdc-orion-tr`, `good-whole-van` | (a) | `size-t3-c` warns on the Orion-Tr's own 60 A fuse. Following it would break the maker's figure. |
| 1 | `bad-phoenix-on-24v` | (a) | `elec-bank-mismatch` reports a healthy series link as "join -12.8 V to 0.8 V directly". |
| 2 | `good-24v-mp2-agm`, `bad-mp2-70c-cable` | (b) | No `efficiency` on the part, so 85 % is assumed, and `size-t1` states an error from it, on the maker's own 2 x 50 mm2 in one case. At the published 93 % the current is 271.6 A against 280.5 A. An error resting on an assumed input is also a code problem. |
| 3 | `adv-kissmann-on-12v`, `adv-branch-before-fuse`, `adv-bypassed-fuse` | (b) | Part says 24 V nominal, and also lists a 12 V current. The two facts disagree. |
| 1 | `good-dcdc-orion-xs` | (b) | With no sides on the part, the drop works out consistent with about 78 A from power over lowest voltage, not the stated 50 A. |

### Not verified where an answer exists (8)

| System | Class | Cause |
| --- | --- | --- |
| `good-shore-ip22`, `adv-hot-enclosed-derate` | (a) | A charger with `chargeCurrent` but no continuous power gets "a device's current isn't known", so every cable check on an IP22 answers not verified. |
| `bad-shore-no-rcd` | (a) | `required-in-path` tests an inverter-charger at its DC terminals, so shore power to a charger with no RCD never fires. Only an unrelated not verified appears. |
| `bad-pex-into-uniquick` | (a) | `port_match` returns on an unknown size basis before comparing systems, though PEX-A and UniQuick are both stated. |
| `good-4009-into-truma-boiler`, `good-whole-van`, `good-water-cold-4009` | (b) | No pump states `shutOffTolerance`, so 1.37 bar against 2.8 bar can't be answered. The sheet gives it. |
| `adv-inverter-beyond-table` | (d) | A table can't say "over 5 m not recommended". |

### Missed warnings (5)

| System | Class | Cause |
| --- | --- | --- |
| `bad-no-trap`, `bad-whole-van-many-faults` | (b) | `kitchen-sink` is a `fitting`, and `fixture_trap` only looks at `drain-outlet`. It says nothing. |
| `bad-orion-xs-fuse-150`, coordination | (b) | No polarity on the part, as above. 150 A on 16 mm2 gets no finding. |
| `bad-mains-into-therme`, backflow | (a) | The same `ports.first()` as the reducer. |
| `bad-dead-end-branch` | (d) | `dead_end` looks at unused manifold ports and doesn't follow a branch that ends at a valve. |

### Silent passes (3)

| System | Class | Cause |
| --- | --- | --- |
| `bad-mains-into-therme`, `missing-mains-into-pump` | (a) | An unknown supply pressure hits `else { continue }` and gives no not verified. |
| `good-dcdc-orion-xs` | (b) | No polarity on the part, so the bank isn't recognised and interrupt rating is never reached. |

By class: (a) 27, (b) 15, (d) 2.

## Part facts against their source

**Read in the maker's document this session:**

| Part | Fact | Source wording |
| --- | --- | --- |
| `shurflo-4008-101-e65` | No `shutOffTolerance` | "Shut-Off 55 PSI [3.8 Bar] ± 2 PSI [0.13 Bar]" |
| `shurflo-4009-101-b32` | No `shutOffTolerance` | "Shut-Off 1.37 Bar [20 PSI] ± 0.13 Bar [2 PSI]" |
| `victron-multiplus-ii-12-3000-120` | No `efficiency` | Manual: "Maximum efficiency 93 % 94% 95%", for 12, 24 and 48 V |
| `victron-multiplus-ii-24-3000-70` | No `efficiency`, fuse, capacity or cable table | "24/3000/70 200 - 700Ah 300A 50 mm2 95 mm2" |
| `victron-lifepo4-12-100-smart`, `-200-smart` | No `maxSeries`, no `forbidsMidpointTap` | "Connect a maximum of four 12.8V batteries"; "Do not interconnect midpoints" |
| `victron-inverter-smart-12-1600`, `-2000` | No `efficiency` | "Max. efficiency 12/ 24 /48 V 92 / 94 / 94 %" |
| `victron-orion-xs-12-12-50` | No polarity or side on the terminals | Manual: "Input / Starter battery", "Output / Auxilliary battery", "GND connection" |
| `truma-combi-d` | No pressure limits | "Maximum pressure when using a pressure pump for water Max. 2.8 bar System pressure Max. 4.5 bar" |

**Seen on the part, not in a maker's document:**

| Part | Problem |
| --- | --- |
| `abb-s201-c16` | A one-pole breaker with `in-n` and `out-n`, marked polarity line, pole L |
| `truma-boiler-gas-electric` | `12-v` has a positive port and no negative, so its 12 V side can't be wired |
| `kissmann-kb-43` | 24 V nominal beside a 12 V current; my search for a maker's sheet found nothing |
| `kitchen-sink`, `shower-tray` | Behaviour `fitting`, so the trap check skips them |
| `fiamma-aqua-8f-7` | No shut-off; its own specs give 1.8 bar and, from an older sheet, 1.5 bar |

**Not confirmed:** the part's "Pump max 2.8 bar, system max 4.5 bar" for the Truma Boiler. In the 2025 catalogue I found those figures only on the Combi pages, and on the boiler page only "Drain valve TB 10 / 2.8 bar". `bad-4008-into-truma-boiler` cites that catalogue on the part's word.

I didn't check the remaining parts against a maker's document. The values I did compare matched: MultiPlus-II fuse, cable and capacity, Inverter Smart power, SHURflo shut-off and fuse, IP22 current. Pages behind `reimo.com` and Blue Sea were not fetched.

## Not verified on real parts

1055 of the 1805 findings across the 90 systems are not verified (58 %). Every system has some, with a median of 10 and a maximum of 53. A passing check gives no finding, so this is a share of findings, not of checks.

| Not verified findings | Share | Why |
| --- | --- | --- |
| 202 | 19 % | Fuse rating, voltage, let-through or 5 s current |
| 166 | 16 % | Hose, port size or pressure |
| 157 | 15 % | Device current, efficiency or voltage |
| 141 | 13 % | Domains not analysed, and notices: scope, not a missing fact |
| 119 | 11 % | EMC mark, low-temperature charge, series limit |
| 106 | 10 % | Heights, length, ambient, fuse distance: what a person enters |
| 63 | 6 % | Battery short-circuit current |
| 98 | 9 % | Earth port, PV, cable type, other |

So about 77 % rest on a fact missing from a real part.

| Catalog facts | Parts that state it |
| --- | --- |
| Fuse rating | 5 of 11 fuses |
| Fuse or breaker `k2`, `i2t` | 0 of 16 |
| Battery short-circuit current | 0 of 7 |
| Battery series limit | 1 of 7 |
| Solar panel Voc, Isc, Vmp | 0 of 1 |
| Pump shut-off tolerance | 0 of 5 |
| Hose ratings | 1 of 12 |
| Inverter-charger efficiency | 2 of 10 |

The only rated protection in the catalog is 16, 60, 100, 150 and 300 A. Nothing fits a 5 A pump fuse or an MPPT's 35-40 A, so a correct small circuit can't reach a real answer.

## Does this support trusting the checks?

**No, not yet.** When the checks raise a problem, it's usually real. But a quiet result can't be relied on, and clean systems still draw false errors.

- Real catalog parts defeat checks that the accuracy suite passes. Mains water into a Therme with no reducer gives nothing. Shore power to a charger with no RCD gives no RCD finding. Both are silent, not "not verified".
- 8 of the 14 known-good systems still come back wrong after my own mistakes are removed. The largest single cause is the BMS false error, in 11 systems.
- Part data decides many answers: an assumed efficiency produced an error on a maker's own cable table.
- 58 % of findings are not verified, so the honest answer is usually "couldn't check" rather than a pass.

The 100 % on the accuracy suite does not carry over to new systems or real parts.
