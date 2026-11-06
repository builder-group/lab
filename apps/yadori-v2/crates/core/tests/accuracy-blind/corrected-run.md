# Corrected run

Written by the runner. `First run` judges with the expected answers as committed before the checks ran. `Corrected` takes out the 76 entries in `corrections.json`, each with source wording. `first-run.md` is never changed.

### Both columns

| Measure | First run, all | Corrected, all | First, with | Corrected, with | First, without | Corrected, without | First, known-good | Corrected, known-good | First, adversarial | Corrected, adversarial | First, missing-data | Corrected, missing-data |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 117 | 117 | 40 | 40 | 40 | 40 | 11 | 11 | 14 | 14 | 12 | 12 |
| Systems fully correct | 19 | 47 | 18 | 25 | 1 | 17 | 0 | 0 | 0 | 3 | 0 | 2 |
| Expectations written | 225 | 224 | 40 | 40 | 57 | 57 | 94 | 94 | 20 | 19 | 14 | 14 |
| Expectations correct | 160 | 167 | 26 | 27 | 42 | 44 | 73 | 75 | 9 | 11 | 10 | 10 |
| missed error | 2 | 2 | 2 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| missed warning | 10 | 9 | 7 | 7 | 0 | 0 | 0 | 0 | 3 | 2 | 0 | 0 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 4 | 3 | 4 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity above the source | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 1 | 0 | 0 |
| not verified where an answer exists | 1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| false alarm | 234 | 67 | 27 | 2 | 95 | 28 | 27 | 14 | 55 | 12 | 30 | 11 |
| verdict without its input | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| silent on a missing fact | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 | 3 |
| wrong reading | 38 | 34 | 0 | 0 | 14 | 12 | 20 | 18 | 3 | 3 | 1 | 1 |
| of the false alarms, findings no expectation named | 228 | 63 | 27 | 2 | 94 | 27 | 26 | 13 | 51 | 10 | 30 | 11 |
| Not-verified findings, all | 1883 | 1883 | 604 | 604 | 610 | 610 | 229 | 229 | 228 | 228 | 212 | 212 |

## Differential, first run

## Differential score, fault by fault

Pairs: 40. Fully right (found, right subject, right severity, figure given, absent without the fault): 25.

- Finding appears with the fault: 30
- On the right subject: 30
- At the right severity: 26
- Gives the figure: 37
- Absent without the fault: 39

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fan-on-24v | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-conv-neg"]; warning `electrical-eu.size-c2` [] ["r-conv-pos"]; warning `electrical-eu.size-c2` [] ["r-fan-pos2"]; error `electrical-eu.size-t1` [] ["r-fan-pos"] |
| series-midpoint-tap | yes | yes | yes | yes | yes | warning `electrical-eu.size-c2` [] ["r-mid"] | warning `electrical-eu.size-c2` [] ["r-conv-neg"]; warning `electrical-eu.size-c2` [] ["r-conv-pos"]; warning `electrical-eu.size-c2` [] ["r-fan-pos2"]; warning `electrical-eu.size-c2` [] ["r-nbx1"]; error `electrical-eu.size-t1` [] ["r-fan-pos"] |
| series-not-allowed | yes | yes | yes | yes | yes | warning `electrical-eu.size-c2` [] ["r-link"] | error `electrical-eu.elec-device-voltage` ["fr"] []; warning `electrical-eu.elec-par-02` [] ["r-nbx1"]; warning `electrical-eu.elec-par-02` [] ["rfs"]; warning `electrical-eu.elec-par-02` [] ["rsb"]; warning `electrical-eu.size-c2` [] ["r-nbx1"]; warning `electrical-eu.size-c2` [] ["rbf2"]; warning `electrical-eu.size-c2` [] ["rfj"]; warning `electrical-eu.size-c2` [] ["rfj2"]; warning `electrical-eu.size-c2` [] ["rneg2"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rfs"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rfs"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| parallel-no-fuse-each | yes | yes | yes | yes | yes | warning `electrical-eu.elec-par-02` [] ["r-mf"]; warning `electrical-eu.size-c2` [] ["r-mf"] | warning `electrical-eu.size-c2` [] ["r-f1"]; warning `electrical-eu.size-c2` [] ["r-f2"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-bms"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-js"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-bms"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-js"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| main-fuse-missing | NO | NO | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["rfs"] |
| branch-fuse-missing | yes | yes | yes | yes | yes | warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-pos"] |  |
| fuse-above-cable | yes | yes | yes | yes | yes |  |  |
| charge-current-vs-cable | yes | yes | yes | yes | yes | warning `electrical-eu.size-t2-h` [] ["r-mppt-neg"]; warning `electrical-eu.size-t2-h` [] ["r-mppt-pos"]; error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] |  |
| voltage-drop-long-thin | NO | NO | NO | NO | yes |  |  |
| inverter-reversed | yes | yes | yes | yes | yes | warning `electrical-eu.size-t3-c` ["f-inv"] ["rfs"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rsb"]; warning `electrical-eu.size-t6` ["inv"] ["rneg"] | warning `electrical-eu.size-t3-c` ["f-inv"] ["r-inv-neg"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["r-inv-pos"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rneg"]; warning `electrical-eu.size-t6` ["inv"] ["rbf"]; warning `electrical-eu.size-t6` ["inv"] ["rfs"]; warning `electrical-eu.size-t6` ["inv"] ["rsb"] |
| fuse-voltage-48v | yes | yes | yes | yes | yes |  |  |
| dcdc-cable-table | yes | yes | yes | yes | yes | error `electrical-eu.size-t1` [] ["r-dc-in-neg"]; error `electrical-eu.size-t1` [] ["r-dc-in-pos"]; error `electrical-eu.size-t1` [] ["r-st-f"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-neg"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-pos"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-neg"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-pos"] |  |
| battery-below-maker-minimum | yes | yes | yes | yes | yes |  |  |
| alternator-direct-lfp | yes | yes | yes | yes | yes | warning `electrical-eu.elec-bank-chemistry` ["bat","st"] []; error `electrical-eu.elec-bank-mismatch` ["bat","st"] []; warning `electrical-eu.elec-par-02` [] ["r-alt"]; warning `electrical-eu.elec-par-02` [] ["r-alt-neg"]; warning `electrical-eu.elec-par-04` ["bat","st"] []; warning `electrical-eu.size-c2` [] ["r-link"]; warning `electrical-eu.size-f5` [] ["r-st-f"]; error `electrical-eu.size-t3-a` ["mf"] ["r-link"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-link"] | warning `electrical-eu.size-c2` [] ["r-dc-in-neg"]; warning `electrical-eu.size-c2` [] ["r-dc-in-pos"]; warning `electrical-eu.size-c2` [] ["r-dc-out-neg"]; warning `electrical-eu.size-c2` [] ["r-dc-out-pos"]; warning `electrical-eu.size-t3-c` ["f-in"] ["r-dc-in-neg"]; warning `electrical-eu.size-t3-c` ["f-in"] ["r-dc-in-pos"] |
| mppt-fuse-range | yes | yes | yes | yes | yes |  |  |
| pv-outside-on-h07vk | NO | NO | NO | yes | yes | warning `electrical-eu.size-c2` [] ["r-pv-neg"]; warning `electrical-eu.size-c2` [] ["r-pv-pos"] |  |
| pv-negative-grounded | NO | NO | NO | yes | yes | warning `electrical-eu.size-c2` [] ["r-pv-gnd"] |  |
| shore-no-rcd | yes | yes | NO | yes | yes |  |  |
| inverter-no-rcd | yes | yes | yes | yes | yes |  |  |
| inverter-not-bonded | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-inv-pe"] |
| ac-input-over-limit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["mcb-in"] ["r-mcb-inv"]; warning `electrical-eu.size-t3-b` ["mcb-in"] ["r-mcb-inv"] |  |
| mcb-above-ac-cable | yes | yes | yes | yes | yes |  |  |
| shore-no-protective-conductor | yes | yes | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-in-pe"] |
| floating-inverter-no-link | NO | NO | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-inv-npe"] |
| pump-over-combi | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-t3-c` ["f-pump"] ["r-pump-neg"]; warning `electrical-eu.size-t3-c` ["f-pump"] ["r-pump-pos"] |
| pump-over-therme | yes | yes | yes | yes | yes |  |  |
| boiler-no-check-valve | yes | yes | yes | yes | yes |  |  |
| boiler-no-drain-valve | yes | yes | yes | yes | NO |  |  |
| grey-into-fresh | yes | yes | yes | yes | yes | warning `water-eu.wat-s-02` ["filler"] [] |  |
| pump-no-strainer | yes | yes | yes | yes | yes |  |  |
| gas-no-regulator | NO | NO | NO | yes | yes |  |  |
| heater-no-fuel-pump | NO | NO | NO | yes | yes |  |  |
| heater-wrong-fuse | yes | yes | NO | yes | yes |  |  |
| inverter-cable-in-conduit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-pos"] | warning `electrical-eu.size-c2` [] ["r-inv-neg"]; warning `electrical-eu.size-c2` [] ["r-inv-pos"] |
| derating-in-insulation | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] | warning `electrical-eu.size-c2` [] ["r-mppt-neg"]; warning `electrical-eu.size-c2` [] ["r-mppt-pos"] |
| main-fuse-far-away | NO | NO | NO | NO | yes |  |  |
| load-bypasses-shunt | NO | NO | NO | yes | yes |  |  |
| main-switch-missing | yes | yes | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["rsb"] |
| two-inverters-one-fuse | yes | yes | yes | yes | yes | warning `electrical-eu.size-c2` [] ["r-js"]; error `electrical-eu.size-t1` [] ["r-js"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-pos"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["r-js"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rneg"] | warning `electrical-eu.size-t3-c` ["f-inv1","f-inv2"] ["rneg"]; warning `electrical-eu.size-t3-c` ["f-inv1"] ["r-inv1-neg"]; warning `electrical-eu.size-t3-c` ["f-inv1"] ["r-inv1-pos"]; warning `electrical-eu.size-t3-c` ["f-inv2"] ["r-inv2-neg"]; warning `electrical-eu.size-t3-c` ["f-inv2"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-c` ["f-inv2"] ["r-nbx1"] |
| ground-cable-too-thin | NO | NO | NO | NO | yes |  |  |

## Differential, corrected

## Differential score, fault by fault

Pairs: 40. Fully right (found, right subject, right severity, figure given, absent without the fault): 26.

- Finding appears with the fault: 30
- On the right subject: 30
- At the right severity: 27
- Gives the figure: 37
- Absent without the fault: 39

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fan-on-24v | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-conv-neg"]; warning `electrical-eu.size-c2` [] ["r-conv-pos"]; warning `electrical-eu.size-c2` [] ["r-fan-pos2"]; error `electrical-eu.size-t1` [] ["r-fan-pos"] |
| series-midpoint-tap | yes | yes | yes | yes | yes | warning `electrical-eu.size-c2` [] ["r-mid"] | warning `electrical-eu.size-c2` [] ["r-conv-neg"]; warning `electrical-eu.size-c2` [] ["r-conv-pos"]; warning `electrical-eu.size-c2` [] ["r-fan-pos2"]; warning `electrical-eu.size-c2` [] ["r-nbx1"]; error `electrical-eu.size-t1` [] ["r-fan-pos"] |
| series-not-allowed | yes | yes | yes | yes | yes | warning `electrical-eu.size-c2` [] ["r-link"] | error `electrical-eu.elec-device-voltage` ["fr"] []; warning `electrical-eu.elec-par-02` [] ["r-nbx1"]; warning `electrical-eu.elec-par-02` [] ["rfs"]; warning `electrical-eu.elec-par-02` [] ["rsb"]; warning `electrical-eu.size-c2` [] ["r-nbx1"]; warning `electrical-eu.size-c2` [] ["rbf2"]; warning `electrical-eu.size-c2` [] ["rfj"]; warning `electrical-eu.size-c2` [] ["rfj2"]; warning `electrical-eu.size-c2` [] ["rneg2"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rfs"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rfs"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| parallel-no-fuse-each | yes | yes | yes | yes | yes | warning `electrical-eu.elec-par-02` [] ["r-mf"]; warning `electrical-eu.size-c2` [] ["r-mf"] | warning `electrical-eu.size-c2` [] ["r-f1"]; warning `electrical-eu.size-c2` [] ["r-f2"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-bms"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["r-js"]; error `electrical-eu.size-t3-a` ["mf","mf2"] ["rsb"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-bms"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["r-js"]; warning `electrical-eu.size-t3-b` ["mf","mf2"] ["rsb"] |
| main-fuse-missing | NO | NO | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["rfs"] |
| branch-fuse-missing | yes | yes | yes | yes | yes | warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4b` ["mf"] ["r-fr-pos"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-neg"]; warning `electrical-eu.size-t4` ["mf"] ["r-fr-pos"] |  |
| fuse-above-cable | yes | yes | yes | yes | yes |  |  |
| charge-current-vs-cable | yes | yes | yes | yes | yes | warning `electrical-eu.size-t2-h` [] ["r-mppt-neg"]; warning `electrical-eu.size-t2-h` [] ["r-mppt-pos"]; error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] |  |
| voltage-drop-long-thin | NO | NO | NO | NO | yes |  |  |
| inverter-reversed | yes | yes | yes | yes | yes | warning `electrical-eu.size-t3-c` ["f-inv"] ["rfs"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rsb"]; warning `electrical-eu.size-t6` ["inv"] ["rneg"] | warning `electrical-eu.size-t3-c` ["f-inv"] ["r-inv-neg"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["r-inv-pos"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rneg"]; warning `electrical-eu.size-t6` ["inv"] ["rbf"]; warning `electrical-eu.size-t6` ["inv"] ["rfs"]; warning `electrical-eu.size-t6` ["inv"] ["rsb"] |
| fuse-voltage-48v | yes | yes | yes | yes | yes |  |  |
| dcdc-cable-table | yes | yes | yes | yes | yes | error `electrical-eu.size-t1` [] ["r-dc-in-neg"]; error `electrical-eu.size-t1` [] ["r-dc-in-pos"]; error `electrical-eu.size-t1` [] ["r-st-f"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-neg"]; error `electrical-eu.size-t3-a` ["f-in"] ["r-dc-in-pos"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-neg"]; warning `electrical-eu.size-t3-b` ["f-in"] ["r-dc-in-pos"] |  |
| battery-below-maker-minimum | yes | yes | yes | yes | yes |  |  |
| alternator-direct-lfp | yes | yes | yes | yes | yes | warning `electrical-eu.elec-bank-chemistry` ["bat","st"] []; error `electrical-eu.elec-bank-mismatch` ["bat","st"] []; warning `electrical-eu.elec-par-02` [] ["r-alt"]; warning `electrical-eu.elec-par-02` [] ["r-alt-neg"]; warning `electrical-eu.elec-par-04` ["bat","st"] []; warning `electrical-eu.size-c2` [] ["r-link"]; warning `electrical-eu.size-f5` [] ["r-st-f"]; error `electrical-eu.size-t3-a` ["mf"] ["r-link"]; warning `electrical-eu.size-t3-b` ["mf"] ["r-link"] | warning `electrical-eu.size-c2` [] ["r-dc-in-neg"]; warning `electrical-eu.size-c2` [] ["r-dc-in-pos"]; warning `electrical-eu.size-c2` [] ["r-dc-out-neg"]; warning `electrical-eu.size-c2` [] ["r-dc-out-pos"]; warning `electrical-eu.size-t3-c` ["f-in"] ["r-dc-in-neg"]; warning `electrical-eu.size-t3-c` ["f-in"] ["r-dc-in-pos"] |
| mppt-fuse-range | yes | yes | yes | yes | yes |  |  |
| pv-outside-on-h07vk | NO | NO | NO | yes | yes | warning `electrical-eu.size-c2` [] ["r-pv-neg"]; warning `electrical-eu.size-c2` [] ["r-pv-pos"] |  |
| pv-negative-grounded | NO | NO | NO | yes | yes | warning `electrical-eu.size-c2` [] ["r-pv-gnd"] |  |
| shore-no-rcd | yes | yes | NO | yes | yes |  |  |
| inverter-no-rcd | yes | yes | yes | yes | yes |  |  |
| inverter-not-bonded | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-inv-pe"] |
| ac-input-over-limit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["mcb-in"] ["r-mcb-inv"]; warning `electrical-eu.size-t3-b` ["mcb-in"] ["r-mcb-inv"] |  |
| mcb-above-ac-cable | yes | yes | yes | yes | yes |  |  |
| shore-no-protective-conductor | yes | yes | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-in-pe"] |
| floating-inverter-no-link | NO | NO | NO | yes | yes |  | warning `electrical-eu.size-c2` [] ["r-inv-npe"] |
| pump-over-combi | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-t3-c` ["f-pump"] ["r-pump-neg"]; warning `electrical-eu.size-t3-c` ["f-pump"] ["r-pump-pos"] |
| pump-over-therme | yes | yes | yes | yes | yes |  |  |
| boiler-no-check-valve | yes | yes | yes | yes | yes |  |  |
| boiler-no-drain-valve | yes | yes | yes | yes | NO |  |  |
| grey-into-fresh | yes | yes | yes | yes | yes | warning `water-eu.wat-s-02` ["filler"] [] |  |
| pump-no-strainer | yes | yes | yes | yes | yes |  |  |
| gas-no-regulator | NO | NO | NO | yes | yes |  |  |
| heater-no-fuel-pump | NO | NO | NO | yes | yes |  |  |
| heater-wrong-fuse | yes | yes | NO | yes | yes |  |  |
| inverter-cable-in-conduit | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv-pos"] | warning `electrical-eu.size-c2` [] ["r-inv-neg"]; warning `electrical-eu.size-c2` [] ["r-inv-pos"] |
| derating-in-insulation | yes | yes | yes | yes | yes | error `electrical-eu.size-t3-a` ["f-mppt"] ["r-mppt-pos"]; warning `electrical-eu.size-t3-b` ["f-mppt"] ["r-mppt-pos"] | warning `electrical-eu.size-c2` [] ["r-mppt-neg"]; warning `electrical-eu.size-c2` [] ["r-mppt-pos"] |
| main-fuse-far-away | NO | NO | NO | NO | yes |  |  |
| load-bypasses-shunt | NO | NO | NO | yes | yes |  |  |
| main-switch-missing | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-c2` [] ["rsb"] |
| two-inverters-one-fuse | yes | yes | yes | yes | yes | warning `electrical-eu.size-c2` [] ["r-js"]; error `electrical-eu.size-t1` [] ["r-js"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv1-pos"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-neg"]; error `electrical-eu.size-t3-a` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv1-pos"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-neg"]; warning `electrical-eu.size-t3-b` ["f-inv"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["r-js"]; warning `electrical-eu.size-t3-c` ["f-inv"] ["rneg"] | warning `electrical-eu.size-t3-c` ["f-inv1","f-inv2"] ["rneg"]; warning `electrical-eu.size-t3-c` ["f-inv1"] ["r-inv1-neg"]; warning `electrical-eu.size-t3-c` ["f-inv1"] ["r-inv1-pos"]; warning `electrical-eu.size-t3-c` ["f-inv2"] ["r-inv2-neg"]; warning `electrical-eu.size-t3-c` ["f-inv2"] ["r-inv2-pos"]; warning `electrical-eu.size-t3-c` ["f-inv2"] ["r-nbx1"] |
| ground-cable-too-thin | NO | NO | NO | NO | yes |  |  |

## What remains failing after corrections

## Every failure

### missed error (2)

- `floating-inverter-no-link-with/flag:neutral-earth-link`
  - expected: error (or warning) on neutral-earth-link at inv/rcd
  - answered: no finding on this topic
  - why: 'Needs to be made' for the RCD to work. No hard number, so warning is also defensible.
  - source: Victron Inverter VE.Direct, Smart and SUN manual rev 02, p.8: "an internal or external neutral to ground connection needs to be made" (read)
- `gas-no-regulator-with/flag:gas-regulator`
  - expected: error on gas-regulator at cooker/cyl
  - answered: no finding on this topic
  - why: Vehicle working pressure is a fixed 30 mbar, only through such a regulator
  - source: Truma Combi manual and G 607 extract, in water-gas.md GAS-PRESSURE: "only regulators to DIN EN 16129 with a fixed 30 mbar" (read)

### missed warning (9)

- `adv-drop-only-round-the-loop/flag:voltage-drop`
  - expected: warning on voltage-drop at r-fr-pos/r-fr-neg/fr, giving 0.4 ± 0.09 V
  - answered: no finding on this topic
  - why: 9 m of 1.5 mm² at 3.33 A is about 0.4 V. Each leg alone looks fine.
  - source: Victron Wiring Unlimited rev 04, p.13: "we advise aiming for a voltage drop no bigger than 2.5%" (read)
- `adv-check-valve-backwards/flag:flow-direction`
  - expected: warning (or error) on flow-direction at cv/w-cv/w-heater
  - answered: no finding on this topic
  - why: The part's ports state in and out, and the feed enters by out. No source has wording for this, so warning; error fairly read.
  - source: The part's own port facts: "flowDirection in, flowDirection out" (read)
- `main-fuse-missing-with/flag:main-fuse`
  - expected: warning (or error) on main-fuse at bat/rbf/rsb/pb
  - answered: no finding on this topic
  - why: 'Usually' is soft wording, so warning; the cable to the bar has no protection at all, so error could fairly be read too.
  - source: Victron Wiring Unlimited rev 04, p.36: "A DC circuit usually contains a main battery fuse" (read)
- `voltage-drop-long-thin-with/flag:voltage-drop`
  - expected: warning on voltage-drop at r-fr-pos/r-fr-neg/fr, giving 0.5 ± 0.15 V
  - answered: no finding on this topic
  - why: 12 m of loop at 3.33 A is about 0.5 V, above 0.3 V. Victron advises, so warning.
  - source: Victron Wiring Unlimited rev 04, p.13: "we advise aiming for a voltage drop no bigger than 2.5%" (read)
- `pv-negative-grounded-with/flag:pv-grounded`
  - expected: warning (or error) on pv-grounded at r-pv-gnd/mppt/pv
  - answered: no finding on this topic
  - why: An imperative with no number, so warning; 'do not' could fairly be an error.
  - source: Victron Wiring Unlimited rev 04, p.69: "Do not ground the positive or negative of the PV array." (read)
- `heater-no-fuel-pump-with/flag:heater-fuel-pump`
  - expected: warning on heater-fuel-pump at heater/dtank
  - answered: no finding on this topic
  - why: Descriptive wording, so warning
  - source: Autoterm Air manual 2023, p.4: "Fuel is supplied by a separate fuel pump" (read)
- `main-fuse-far-away-with/flag:fuse-distance`
  - expected: warning on fuse-distance at rbf/mf, giving 2000 ± 50 mm
  - answered: no finding on this topic
  - why: No distance is verified for Germany, and 'close' is soft, so warning
  - source: Victron Inverter VE.Direct, Smart and SUN manual rev 02, p.7: "located close to the battery" (read)
- `load-bypasses-shunt-with/flag:shunt-bypass`
  - expected: warning on shunt-bypass at fr/sh/r-fr-neg/bat
  - answered: no finding on this topic
  - why: 'Should', and the stated effect is a wrong state of charge
  - source: Victron BMV and SmartShunt manual rev 20, p.11: "there should be no other connections on this side of the shunt" (read)
- `ground-cable-too-thin-with/flag:ground-cable`
  - expected: warning on ground-cable at rbond, giving 150 ± 1 A
  - answered: no finding on this topic
  - why: 'Should' carry a fault current at least equal to the DC fuse, so warning
  - source: Victron Wiring Unlimited rev 04, p.69: "able to carry a fault current at least equal to the DC fuse rating" (read)

### severity too low (3)

- `shore-no-rcd-with/flag:rcd-missing`
  - expected: error on rcd-missing at in/mcb/iso
  - answered: warning [electrical-eu.elec-std-rcd] on ["in"] []: Shore power inlet, CEE 16 A reaches a load with no rcd on the way. This rests on a UK reading of the standard.
  - why: An RCD interrupting all live conductors 'is required'
  - source: IET Wiring Matters on BS 7671 Section 721, p.5: "interrupting all live conductors is required to be provided" (read)
- `shore-no-protective-conductor-with/flag:shore-pe`
  - expected: error on shore-pe at in
  - answered: warning [electrical-eu.elec-std-pe] on ["in"] []: Shore power inlet, CEE 16 A's earth port has no connection. This rests on a UK reading of the standard.
  - why: 'Must include' a circuit protective conductor to the inlet's contact
  - source: IET Wiring Matters on BS 7671 Section 721, p.5: "The wiring system must include a circuit protective conductor" (read)
- `heater-wrong-fuse-with/flag:maker-fuse`
  - expected: error on maker-fuse at f-heater/heater, giving 40 ± 0.5 A
  - answered: warning [electrical-eu.size-f4-value] on ["heater"] ["r-heater-neg"]: Autoterm Air 2D diesel heater has a 40 A fuse where its maker gives 25 A. / warning [electrical-eu.size-f4-value] on ["heater"] ["r-heater-pos"]: Autoterm Air 2D diesel heater has a 40 A fuse where its maker gives 25 A.
  - why: An imperative, with 25 A named on the diagram
  - source: Autoterm Air manual 2023, p.5: "Do not use fuses rated differently from indicated on the electric circuit diagram." (read)

### figure not given (1)

- `adv-phoenix-long-no-extra-fuse/flag:maker-external-fuse`
  - expected: error on maker-external-fuse at inv/r-inv-pos, giving 2.5 ± 0.05 m
  - answered: gives no 2.5 ± 0.05: error [electrical-eu.elec-fuse-04] on ["inv"] []: Victron Phoenix Inverter 12/800 VE.Direct connects to the battery with no fuse or breaker on either pole.
  - why: 'Must be added' beyond 1.5 m, and this cable is 2.5 m
  - source: Victron Inverter VE.Direct, Smart and SUN manual rev 02, p.7: "an additional fuse or DC circuit breaker must be added to the battery cable" (read)

### not verified where an answer exists (1)

- `pv-outside-on-h07vk-with/flag:pv-exterior-cable`
  - expected: warning (or error) on pv-exterior-cable at r-pv-pos/r-pv-neg
  - answered: not-verified [electrical-eu.elec-std-pv-mb-3] on [] ["r-pv-neg","r-pv-pos"]: Not verified for 2: a cable's standard isn't known.
  - why: I read the merkblatt's rule only in the notes' words, so warning; error could fairly be read.
  - source: TÜV-Verband MB FZMO 769 3.1.2, in electrical.md ELEC-STD-PV-MB-3: "Exterior cable not EN 50618, or not flexible" (read-part)

### false alarm (67)

- `adv-fuse-only-in-return/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-drop-only-round-the-loop/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-discharge-only-in-sum/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-discharge-only-in-sum/unexpected:electrical-eu.size-t6`
  - expected: nothing from electrical-eu.size-t6
  - answered: warning [electrical-eu.size-t6] on ["inv"] ["r-lp-sw"]: Votronic SMI 1700 ST-NVS's terminal takes up to 50 mm², and this cable is 70 mm². / warning [electrical-eu.size-t6] on ["inv"] ["r-sw-f"]: Votronic SMI 1700 ST-NVS's terminal takes up to 50 mm², and this cable is 70 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-charge-only-in-sum/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-neg"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-pos"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f1"] ["r-f1-lp"]: Bussmann ANL 200 A is 200 A against 271.6 A of design current, and 339.6 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f1"] ["r-lp-sw"]: Bussmann ANL 200 A is 200 A against 271.6 A of design current, and 339.6 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f1"] ["r-sw-f"]: Bussmann ANL 200 A is 200 A against 271.6 A of design current, and 339.6 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-tapped-above-main-fuse/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-24v-fridge-on-12v/quiet:load-voltage-mismatch`
  - expected: no warning or error on load-voltage-mismatch at fr, and not 'not verified'
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: It runs on 12 V or 24 V by the note on the part
  - source: Owner's note on the part, no maker sheet found
- `adv-phoenix-short-no-extra-fuse/quiet:maker-external-fuse`
  - expected: no warning or error on maker-external-fuse at inv/r-inv-pos, and not 'not verified'
  - answered: error [electrical-eu.elec-fuse-04] on ["inv"] []: Victron Phoenix Inverter 12/800 VE.Direct connects to the battery with no fuse or breaker on either pole.
  - why: Within the 1.5 m the maker allows on its internal fuse
  - source: Victron Inverter VE.Direct, Smart and SUN manual rev 02, p.7
- `adv-maker-pair-fails-coordination/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-neg"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-pos"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-check-valve-backwards/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adv-check-valve-backwards/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-five-parts/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-small-dc/quiet:load-voltage-mismatch`
  - expected: no warning or error on load-voltage-mismatch at fan/fr, and not 'not verified'
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: 12 V loads on 12 V
  - source: MaxxFan operating guide, in sizing-method.md DEV-MAX-01
- `good-charging/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-charging/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-neg"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-pos"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-shore/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-inverter/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-water-combi/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-water-combi/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-water-mains-heater/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["rneg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-water-mains-heater/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-gas-and-diesel/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-fuse-block/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-whole-van/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good-whole-van/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-neg"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-pos"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-inv"] ["r-inv-neg"]: Littelfuse MEGA 100 A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-inv"] ["r-inv-pos"]: Littelfuse MEGA 100 A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-fr","f-inv","f-pump"] ["r-nbx1"]: Littelfuse ATO 10 A, Littelfuse MEGA 100 A, Littelfuse ATO 5 A is 115 A against 102.4 A of design current, and 128 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-inv","f-pump"] ["r-nbx2"]: Littelfuse MEGA 100 A, Littelfuse ATO 5 A is 105 A against 100.8 A of design current, and 125.9 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-fr","f-inv","f-pump"] ["rneg"]: Littelfuse ATO 10 A, Littelfuse MEGA 100 A, Littelfuse ATO 5 A is 115 A against 102.4 A of design current, and 128 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-run-length/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-lfp-short-circuit/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-alternator-rating/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-neg"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-out"] ["r-dc-out"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-out"] ["rfs"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["f-out"] ["rsb"]: Littelfuse MEGA 60 A is 60 A against 50 A of design current, and 62.5 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-fuse-rating/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-pump-shut-off/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-tank-vent/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["rneg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-tank-vent/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-hose-rating/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-hose-rating/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-rcd-figures/unexpected:electrical-eu.size-t6`
  - expected: nothing from electrical-eu.size-t6
  - answered: warning [electrical-eu.size-t6] on ["inv"] ["rbf"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rfs"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rsb"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-cable-choice/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `series-not-allowed-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `parallel-no-fuse-each-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `main-fuse-missing-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `branch-fuse-missing-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `fuse-above-cable-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `voltage-drop-long-thin-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-reversed-with/unexpected:electrical-eu.size-t6`
  - expected: nothing from electrical-eu.size-t6
  - answered: warning [electrical-eu.size-t6] on ["inv"] ["rneg"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-reversed-without/unexpected:electrical-eu.size-t6`
  - expected: nothing from electrical-eu.size-t6
  - answered: warning [electrical-eu.size-t6] on ["inv"] ["rbf"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rfs"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rsb"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `dcdc-cable-table-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-neg"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-pos"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `alternator-direct-lfp-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-neg"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-in"] ["r-dc-in-pos"]: Littelfuse MEGA 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. The device's maker stops at 60 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-not-bonded-without/unexpected:electrical-eu.size-t6`
  - expected: nothing from electrical-eu.size-t6
  - answered: warning [electrical-eu.size-t6] on ["inv"] ["rbf"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rfs"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rsb"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `floating-inverter-no-link-without/unexpected:electrical-eu.size-t6`
  - expected: nothing from electrical-eu.size-t6
  - answered: warning [electrical-eu.size-t6] on ["inv"] ["rbf"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rfs"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm². / warning [electrical-eu.size-t6] on ["inv"] ["rsb"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `pump-over-combi-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `pump-over-combi-without/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `pump-over-therme-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["rneg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `pump-over-therme-without/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `boiler-no-check-valve-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `boiler-no-check-valve-without/unexpected:water-eu.wat-m-07`
  - expected: nothing from water-eu.wat-m-07
  - answered: error [water-eu.wat-m-07] on ["heater"] []: Truma Boiler Gas/Electric's cold feed has no safety or drain valve, which its maker requires.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `boiler-no-check-valve-without/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `boiler-no-drain-valve-without/quiet:boiler-drain-valve`
  - expected: no warning or error on boiler-drain-valve at heater, and not 'not verified'
  - answered: error [water-eu.wat-m-07] on ["heater"] []: Truma Boiler Gas/Electric's cold feed has no safety or drain valve, which its maker requires.
  - why: The same system without the fault
  - source: Truma BG 10 / BGE 10 installation instructions, through the part's source
- `boiler-no-drain-valve-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `boiler-no-drain-valve-without/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `grey-into-fresh-with/unexpected:water-eu.wat-s-02`
  - expected: nothing from water-eu.wat-s-02
  - answered: warning [water-eu.wat-s-02] on ["filler"] []: Water inlet reaches Kitchen faucet with no backflow device on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `grey-into-fresh-without/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-neg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["r-pump-pos"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands. / warning [electrical-eu.size-t3-c] on ["f-pump"] ["rneg"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `grey-into-fresh-without/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `pump-no-strainer-without/unexpected:water-eu.wat-s-09`
  - expected: nothing from water-eu.wat-s-09
  - answered: warning [water-eu.wat-s-09] on ["dr"] []: Drain outlet drains to its tank with no trap on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `main-fuse-far-away-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `load-bypasses-shunt-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `main-switch-missing-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `ground-cable-too-thin-without/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage] on ["fr"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected

### silent on a missing fact (3)

- `missing-alternator-rating/unverified:alternator-capacity`
  - expected: not verified on alternator-capacity at alt/dc
  - answered: no answer at all
  - why: Whether the alternator has spare current isn't stated
  - source: electrical.md ELEC-ALT-01: spare current rarely known; alternator-12v states no rated current
- `missing-mains-pressure/unverified:pump-over-heater`
  - expected: not verified on pump-over-heater at heater/src
  - answered: no answer at all
  - why: The limit is known, the supply isn't
  - source: water-gas.md TS-U-01 pattern; water-source states no pressure
- `missing-rcd-figures/unverified:rcd-residual`
  - expected: not verified on rcd-residual at panel
  - answered: no answer at all
  - why: 30 mA is asked, and the part doesn't say what it trips at
  - source: IET p.5 asks 30 mA; ac-distribution-panel states no residual current

### wrong reading (34)

- `adv-drop-only-round-the-loop/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `adv-tapped-above-main-fuse/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `adv-24v-fridge-on-12v/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-five-parts/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-five-parts/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-small-dc/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-small-dc/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-charging/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-charging/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-shore/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-shore/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-inverter/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-inverter/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-gas-and-diesel/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-gas-and-diesel/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-24v-agm/number:current@r-fan-pos2`
  - expected: current on r-fan-pos2 within 2..2.6
  - answered: 0.000
  - why: 2.3 A
  - source: Arithmetic on the part's own figures
- `good-fuse-block/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-fuse-block/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `good-fuse-block/number:current@r-fb-pos`
  - expected: current on r-fb-pos within 4.5..6.8
  - answered: 3.970
  - why: The fridge's 3.33 A and the fan's 2.3 A
  - source: Arithmetic on the part's own figures
- `good-whole-van/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `good-whole-van/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.1..0.22
  - answered: 0.083
  - why: 6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable
  - source: Arithmetic on the part's own figures
- `missing-fuse-rating/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `fan-on-24v-without/number:current@r-fan-pos2`
  - expected: current on r-fan-pos2 within 2..2.6
  - answered: 0.000
  - why: The fan draws 2.3 A at its top speed, by the part
  - source: Arithmetic on the part's own figures
- `series-midpoint-tap-without/number:current@r-fan-pos2`
  - expected: current on r-fan-pos2 within 2..2.6
  - answered: 0.000
  - why: The fan draws 2.3 A at its top speed
  - source: Arithmetic on the part's own figures
- `series-not-allowed-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `parallel-no-fuse-each-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `main-fuse-missing-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `branch-fuse-missing-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `fuse-above-cable-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `voltage-drop-long-thin-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `voltage-drop-long-thin-without/number:voltageDrop@r-fr-pos+r-fr-neg`
  - expected: voltageDrop on r-fr-pos+r-fr-neg within 0.08..0.2
  - answered: 0.069
  - why: 12 m of 6 mm² at 3.33 A
  - source: Arithmetic on the part's own figures
- `load-bypasses-shunt-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `main-switch-missing-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures
- `ground-cable-too-thin-without/number:current@r-fr-pos`
  - expected: current on r-fr-pos within 3..3.7
  - answered: 1.670
  - why: The fridge draws 3.33 A at 12 V, by the note on the part
  - source: Arithmetic on the part's own figures

