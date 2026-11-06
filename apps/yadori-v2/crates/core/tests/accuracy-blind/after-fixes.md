# After the fixes

Not blind: the checks were fixed after reading `first-run.md`, so this measures the fixes, not the checks' standing. Written by the runner. `As committed` judges with the expected answers as first committed. `Corrected` takes out the entries in `corrections.json`. `Second reader` is that with the 94 keys the second reader rejected taken back, from `second-read.json`, and the 10 fuse margin keys it downgraded left in. Replayed on the first run the same filter gives the reader's own 21. No expected answer was edited.

These numbers carry the test's own limits, which the second reader names and which aren't fixed here: 16 of the author's 25 `with` passes skip findings shared with their twin, `tolerate` ignores the subject, 14 or more systems labelled clean were tolerated instead of redrawn, and 40 systems rest on one part.

### Both columns

| Measure | As committed, all | Corrected, all | Second reader, all | As committed, with | Corrected, with | Second reader, with | As committed, without | Corrected, without | Second reader, without | As committed, known-good | Corrected, known-good | Second reader, known-good | As committed, adversarial | Corrected, adversarial | Second reader, adversarial | As committed, missing-data | Corrected, missing-data | Second reader, missing-data |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 117 | 117 | 117 | 40 | 40 | 40 | 40 | 40 | 40 | 11 | 11 | 11 | 14 | 14 | 14 | 12 | 12 | 12 |
| Systems fully correct | 88 | 112 | 112 | 32 | 38 | 38 | 33 | 40 | 40 | 9 | 11 | 11 | 5 | 12 | 12 | 9 | 11 | 11 |
| Expectations written | 225 | 224 | 224 | 40 | 40 | 40 | 57 | 57 | 57 | 94 | 94 | 94 | 20 | 19 | 19 | 14 | 14 | 14 |
| Expectations correct | 214 | 221 | 221 | 37 | 38 | 38 | 55 | 57 | 57 | 92 | 94 | 94 | 16 | 18 | 18 | 14 | 14 | 14 |
| missed error | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| missed warning | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 4 | 3 | 3 | 3 | 2 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 1 | 0 | 0 | 0 |
| severity above the source | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| not verified where an answer exists | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| false alarm | 71 | 2 | 2 | 15 | 0 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 29 | 1 | 1 | 7 | 1 | 1 |
| verdict without its input | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| silent on a missing fact | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| wrong reading | 4 | 0 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| of the false alarms, findings no expectation named | 69 | 2 | 2 | 15 | 0 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 27 | 1 | 1 | 7 | 1 | 1 |
| Not-verified findings, all | 1698 | 1698 | 1698 | 544 | 544 | 544 | 547 | 547 | 547 | 208 | 208 | 208 | 207 | 207 | 207 | 192 | 192 | 192 |

## What a person is asked

Questions across the 117 systems: 846. Per system: 7.2 on average, 16 at most. A question is what one answer settles, and the not-verified findings above gather under them.

| Question | Systems asking |
| --- | --- |
| the conditions the cables run in aren't stated | 114 |
| the battery's short-circuit current isn't published | 106 |
| what the devices' makers ask of their cables isn't stated | 106 |
| whether a device carries a vehicle EMC mark isn't stated | 96 |
| how a part's water ports are made and how high they sit isn't stated | 52 |
| what a boiler's maker asks for isn't stated | 52 |
| what a cable is isn't fully stated | 46 |
| what the mains parts are isn't stated | 46 |
| what a device draws or runs on isn't stated | 36 |
| what a fuse's sheet says isn't stated | 34 |
| the return goes through the chassis, whose resistance can't be known | 24 |
| what a hose is isn't fully stated | 20 |
| what pressure reaches the parts, and what they take, isn't stated | 20 |
| what a pump's maker asks for isn't stated | 19 |
| gas-diesel.diesel-notice | 18 |
| what a tank has isn't fully stated | 18 |
| what a battery's sheet says isn't stated | 15 |
| what a solar panel or its controller gives isn't stated | 14 |
| gas-diesel.gas-notice | 8 |
| a connection has no cable chosen yet | 1 |
| a length isn't confirmed | 1 |

## Differential, as committed

## Differential score, fault by fault

Pairs: 40. Fully right (found, right subject, right severity, figure given, absent without the fault): 37.

- Finding appears with the fault: 40
- On the right subject: 40
- At the right severity: 37
- Gives the figure: 40
- Absent without the fault: 40

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fan-on-24v | yes | yes | yes | yes | yes |  |  |
| series-midpoint-tap | yes | yes | yes | yes | yes |  |  |
| series-not-allowed | yes | yes | yes | yes | yes |  | warning `electrical-eu.elec-par-02` [] ["r-nbx1"]; warning `electrical-eu.elec-par-02` [] ["rfs"]; warning `electrical-eu.elec-par-02` [] ["rsb"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rfs"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rfs"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| parallel-no-fuse-each | yes | yes | yes | yes | yes | warning `electrical-eu.elec-par-02` [] ["r-mf"] | error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-bms"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-js"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-bms"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-js"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| main-fuse-missing | yes | yes | yes | yes | yes |  |  |
| branch-fuse-missing | yes | yes | yes | yes | yes | warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-pos"] |  |
| fuse-above-cable | yes | yes | yes | yes | yes |  |  |
| charge-current-vs-cable | yes | yes | yes | yes | yes | warning `electrical-eu.size-t2-h` [] ["r-mppt-neg"]; warning `electrical-eu.size-t2-h` [] ["r-mppt-pos"]; error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] |  |
| voltage-drop-long-thin | yes | yes | NO | yes | yes |  |  |
| inverter-reversed | yes | yes | yes | yes | yes |  |  |
| fuse-voltage-48v | yes | yes | yes | yes | yes |  |  |
| dcdc-cable-table | yes | yes | yes | yes | yes | error `electrical-eu.size-t1` [] ["r-dc-in-neg"]; error `electrical-eu.size-t1` [] ["r-dc-in-pos"]; error `electrical-eu.size-t1` [] ["r-st-f"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-neg"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-pos"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-neg"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-pos"] |  |
| battery-below-maker-minimum | yes | yes | yes | yes | yes |  |  |
| alternator-direct-lfp | yes | yes | yes | yes | yes | warning `electrical-eu.elec-bank-chemistry` ["bat","st"] []; error `electrical-eu.elec-bank-mismatch` ["bat","st"] []; warning `electrical-eu.elec-par-04` ["bat","st"] []; error `electrical-eu.size-t3-a` ["mf"] ["r-link"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-link"] |  |
| mppt-fuse-range | yes | yes | yes | yes | yes |  |  |
| pv-outside-on-h07vk | yes | yes | yes | yes | yes |  |  |
| pv-negative-grounded | yes | yes | yes | yes | yes |  |  |
| shore-no-rcd | yes | yes | yes | yes | yes |  |  |
| inverter-no-rcd | yes | yes | yes | yes | yes |  |  |
| inverter-not-bonded | yes | yes | yes | yes | yes |  |  |
| ac-input-over-limit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["mcb-in"] ["r-mcb-inv"]; warning `electrical-eu.size-t3-b` ["mcb-in"] ["r-mcb-inv"] |  |
| mcb-above-ac-cable | yes | yes | yes | yes | yes |  |  |
| shore-no-protective-conductor | yes | yes | NO | yes | yes |  |  |
| floating-inverter-no-link | yes | yes | yes | yes | yes |  |  |
| pump-over-combi | yes | yes | yes | yes | yes |  |  |
| pump-over-therme | yes | yes | yes | yes | yes |  |  |
| boiler-no-check-valve | yes | yes | yes | yes | yes |  |  |
| boiler-no-drain-valve | yes | yes | yes | yes | yes |  |  |
| grey-into-fresh | yes | yes | yes | yes | yes |  |  |
| pump-no-strainer | yes | yes | yes | yes | yes |  |  |
| gas-no-regulator | yes | yes | yes | yes | yes |  |  |
| heater-no-fuel-pump | yes | yes | yes | yes | yes |  |  |
| heater-wrong-fuse | yes | yes | yes | yes | yes |  |  |
| inverter-cable-in-conduit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-pos"] |  |
| derating-in-insulation | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] |  |
| main-fuse-far-away | yes | yes | yes | yes | yes |  |  |
| load-bypasses-shunt | yes | yes | yes | yes | yes |  |  |
| main-switch-missing | yes | yes | NO | yes | yes |  |  |
| two-inverters-one-fuse | yes | yes | yes | yes | yes | error `electrical-eu.size-t1` [] ["r-js"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-pos"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["r-js"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rneg"] |  |
| ground-cable-too-thin | yes | yes | yes | yes | yes |  |  |

## Differential, corrected

## Differential score, fault by fault

Pairs: 40. Fully right (found, right subject, right severity, figure given, absent without the fault): 38.

- Finding appears with the fault: 40
- On the right subject: 40
- At the right severity: 38
- Gives the figure: 40
- Absent without the fault: 40

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fan-on-24v | yes | yes | yes | yes | yes |  |  |
| series-midpoint-tap | yes | yes | yes | yes | yes |  |  |
| series-not-allowed | yes | yes | yes | yes | yes |  | warning `electrical-eu.elec-par-02` [] ["r-nbx1"]; warning `electrical-eu.elec-par-02` [] ["rfs"]; warning `electrical-eu.elec-par-02` [] ["rsb"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rfs"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rfs"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| parallel-no-fuse-each | yes | yes | yes | yes | yes | warning `electrical-eu.elec-par-02` [] ["r-mf"] | error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-bms"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-js"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-bms"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-js"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| main-fuse-missing | yes | yes | yes | yes | yes |  |  |
| branch-fuse-missing | yes | yes | yes | yes | yes | warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-pos"] |  |
| fuse-above-cable | yes | yes | yes | yes | yes |  |  |
| charge-current-vs-cable | yes | yes | yes | yes | yes | warning `electrical-eu.size-t2-h` [] ["r-mppt-neg"]; warning `electrical-eu.size-t2-h` [] ["r-mppt-pos"]; error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] |  |
| voltage-drop-long-thin | yes | yes | NO | yes | yes |  |  |
| inverter-reversed | yes | yes | yes | yes | yes |  |  |
| fuse-voltage-48v | yes | yes | yes | yes | yes |  |  |
| dcdc-cable-table | yes | yes | yes | yes | yes | error `electrical-eu.size-t1` [] ["r-dc-in-neg"]; error `electrical-eu.size-t1` [] ["r-dc-in-pos"]; error `electrical-eu.size-t1` [] ["r-st-f"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-neg"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-pos"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-neg"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-pos"] |  |
| battery-below-maker-minimum | yes | yes | yes | yes | yes |  |  |
| alternator-direct-lfp | yes | yes | yes | yes | yes | warning `electrical-eu.elec-bank-chemistry` ["bat","st"] []; error `electrical-eu.elec-bank-mismatch` ["bat","st"] []; warning `electrical-eu.elec-par-04` ["bat","st"] []; error `electrical-eu.size-t3-a` ["mf"] ["r-link"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-link"] |  |
| mppt-fuse-range | yes | yes | yes | yes | yes |  |  |
| pv-outside-on-h07vk | yes | yes | yes | yes | yes |  |  |
| pv-negative-grounded | yes | yes | yes | yes | yes |  |  |
| shore-no-rcd | yes | yes | yes | yes | yes |  |  |
| inverter-no-rcd | yes | yes | yes | yes | yes |  |  |
| inverter-not-bonded | yes | yes | yes | yes | yes |  |  |
| ac-input-over-limit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["mcb-in"] ["r-mcb-inv"]; warning `electrical-eu.size-t3-b` ["mcb-in"] ["r-mcb-inv"] |  |
| mcb-above-ac-cable | yes | yes | yes | yes | yes |  |  |
| shore-no-protective-conductor | yes | yes | NO | yes | yes |  |  |
| floating-inverter-no-link | yes | yes | yes | yes | yes |  |  |
| pump-over-combi | yes | yes | yes | yes | yes |  |  |
| pump-over-therme | yes | yes | yes | yes | yes |  |  |
| boiler-no-check-valve | yes | yes | yes | yes | yes |  |  |
| boiler-no-drain-valve | yes | yes | yes | yes | yes |  |  |
| grey-into-fresh | yes | yes | yes | yes | yes |  |  |
| pump-no-strainer | yes | yes | yes | yes | yes |  |  |
| gas-no-regulator | yes | yes | yes | yes | yes |  |  |
| heater-no-fuel-pump | yes | yes | yes | yes | yes |  |  |
| heater-wrong-fuse | yes | yes | yes | yes | yes |  |  |
| inverter-cable-in-conduit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-pos"] |  |
| derating-in-insulation | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] |  |
| main-fuse-far-away | yes | yes | yes | yes | yes |  |  |
| load-bypasses-shunt | yes | yes | yes | yes | yes |  |  |
| main-switch-missing | yes | yes | yes | yes | yes |  |  |
| two-inverters-one-fuse | yes | yes | yes | yes | yes | error `electrical-eu.size-t1` [] ["r-js"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-pos"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["r-js"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rneg"] |  |
| ground-cable-too-thin | yes | yes | yes | yes | yes |  |  |

## What still fails, second reader

## Every failure

### severity too low (3)

- `adv-drop-only-round-the-loop/flag:voltage-drop`
  - expected: warning on voltage-drop at r-fr-pos/r-fr-neg/fr, giving 0.4 ± 0.09 V
  - answered: info [electrical-eu.elec-vdrop-02] on [] ["r-fr-neg"]: Kissmann KB 43 to Victron Busbar 250A 4P loses 0.418 V, above the 0.3 V a maker advises as a good aim. / info [electrical-eu.elec-vdrop-02] on [] ["r-fr-pos"]: Littelfuse ATO 10 A to Kissmann KB 43 loses 0.418 V, above the 0.3 V a maker advises as a good aim.
  - why: 9 m of 1.5 mm² at 3.33 A is about 0.4 V. Each leg alone looks fine.
  - source: Victron Wiring Unlimited rev 04, p.13: "we advise aiming for a voltage drop no bigger than 2.5%" (read)
- `voltage-drop-long-thin-with/flag:voltage-drop`
  - expected: warning on voltage-drop at r-fr-pos/r-fr-neg/fr, giving 0.5 ± 0.15 V
  - answered: info [electrical-eu.elec-vdrop-02] on [] ["r-fr-neg"]: Kissmann KB 43 to Victron Busbar 250A 4P loses 0.557 V, above the 0.3 V a maker advises as a good aim. / info [electrical-eu.elec-vdrop-02] on [] ["r-fr-pos"]: Littelfuse ATO 10 A to Kissmann KB 43 loses 0.557 V, above the 0.3 V a maker advises as a good aim.
  - why: 12 m of loop at 3.33 A is about 0.5 V, above 0.3 V. Victron advises, so warning.
  - source: Victron Wiring Unlimited rev 04, p.13: "we advise aiming for a voltage drop no bigger than 2.5%" (read)
- `shore-no-protective-conductor-with/flag:shore-pe`
  - expected: error on shore-pe at in
  - answered: warning [electrical-eu.elec-std-pe] on ["in"] []: Shore power inlet, CEE 16 A's earth port has no connection. This rests on a UK reading of the standard.
  - why: 'Must include' a circuit protective conductor to the inlet's contact
  - source: IET Wiring Matters on BS 7671 Section 721, p.5: "The wiring system must include a circuit protective conductor" (read)

### false alarm (2)

- `adv-charge-only-in-sum/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f1"] ["r-f1-lp"]: Bussmann ANL 200 A is 200 A against 215.1 A of design current, and 268.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f1"] ["r-lp-sw"]: Bussmann ANL 200 A is 200 A against 215.1 A of design current, and 268.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f1"] ["r-sw-f"]: Bussmann ANL 200 A is 200 A against 215.1 A of design current, and 268.8 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-alternator-rating/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in"]: Littelfuse MEGA 60 A is 60 A against 59.2 A of design current, and 74 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-neg"]: Littelfuse MEGA 60 A is 60 A against 59.2 A of design current, and 74 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-out"] ["r-dc-out"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-out"] ["rfs"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-out"] ["rsb"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected

