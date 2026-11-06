# First run

Written by the runner, unedited. Topics: `topics.json`. Nothing here has been classified.

Topics 47, mapped to a rule 45, unmapped 2 (an unmapped topic finds nothing).

## The checks, by group

### The checks

| Measure | All | with | without | known-good | adversarial | missing-data | half-drawn |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 108 | 35 | 35 | 12 | 11 | 10 | 5 |
| Systems fully correct | 51 | 12 | 19 | 6 | 4 | 6 | 4 |
| Expectations written | 250 | 63 | 72 | 50 | 25 | 11 | 29 |
| Expectations correct | 211 | 53 | 61 | 40 | 20 | 9 | 28 |
| missed error | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| missed warning | 4 | 3 | 0 | 0 | 1 | 0 | 0 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 3 | 2 | 0 | 0 | 0 | 0 | 1 |
| severity above the source | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| not verified where an answer exists | 10 | 2 | 2 | 4 | 2 | 0 | 0 |
| false alarm | 74 | 23 | 22 | 11 | 9 | 7 | 2 |
| verdict without its input | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| silent on a missing fact | 1 | 0 | 0 | 0 | 0 | 1 | 0 |
| wrong reading | 17 | 2 | 8 | 5 | 2 | 0 | 0 |
| same finding without the fault | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| open port not listed | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| of the false alarms, findings no expectation named | 72 | 23 | 21 | 10 | 9 | 7 | 2 |
| Not-verified findings, all | 1415 | 453 | 448 | 199 | 142 | 128 | 45 |

## Baselines

### A checker that returns nothing

| Measure | All | with | without | known-good | adversarial | missing-data | half-drawn |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 108 | 35 | 35 | 12 | 11 | 10 | 5 |
| Systems fully correct | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| Expectations written | 250 | 63 | 72 | 50 | 25 | 11 | 29 |
| Expectations correct | 76 | 0 | 37 | 28 | 5 | 0 | 6 |
| missed error | 29 | 17 | 0 | 0 | 5 | 0 | 7 |
| missed warning | 24 | 20 | 0 | 0 | 4 | 0 | 0 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity above the source | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| not verified where an answer exists | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| false alarm | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| verdict without its input | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| silent on a missing fact | 11 | 0 | 0 | 0 | 0 | 11 | 0 |
| wrong reading | 96 | 26 | 35 | 22 | 11 | 0 | 2 |
| same finding without the fault | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| open port not listed | 14 | 0 | 0 | 0 | 0 | 0 | 14 |
| of the false alarms, findings no expectation named | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Not-verified findings, all | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

### A checker that answers not verified on everything

| Measure | All | with | without | known-good | adversarial | missing-data | half-drawn |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 108 | 35 | 35 | 12 | 11 | 10 | 5 |
| Systems fully correct | 11 | 0 | 1 | 0 | 0 | 10 | 0 |
| Expectations written | 250 | 63 | 72 | 50 | 25 | 11 | 29 |
| Expectations correct | 27 | 0 | 6 | 3 | 1 | 11 | 6 |
| missed error | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| missed warning | 2 | 2 | 0 | 0 | 0 | 0 | 0 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity above the source | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| not verified where an answer exists | 111 | 35 | 31 | 25 | 13 | 0 | 7 |
| false alarm | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| verdict without its input | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| silent on a missing fact | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| wrong reading | 96 | 26 | 35 | 22 | 11 | 0 | 2 |
| same finding without the fault | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| open port not listed | 14 | 0 | 0 | 0 | 0 | 0 | 14 |
| of the false alarms, findings no expectation named | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Not-verified findings, all | 15552 | 5040 | 5040 | 1728 | 1584 | 1440 | 720 |

## Differential score, fault by fault

Pairs: 35. Fully right (found, right subject, right severity, figure given, absent without the fault, and no other error or warning differs between the two): 20.

- Finding appears with the fault: 30
- On the right subject: 30
- At the right severity: 27
- Gives the figure: 35
- Absent without the fault: 34
- No other error or warning differs: 26

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without | Errors and warnings on both | The two differ by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| coord-branch | yes | yes | yes | yes | yes |  |  |  | f_fan: electrical-eu/littelfuse-ato-40a with, electrical-eu/littelfuse-ato-5a without |
| hot-bundled | yes | yes | yes | yes | yes |  |  |  | run only with: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(2.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":60,\"circuitClass\":\"general\",\"circuitsInRoute\":6,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(2.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| long-thin | yes | yes | yes | yes | yes |  |  |  | run only with: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(12.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-6"), Some(12.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| parallel-no-string-fuses | yes | yes | yes | yes | yes | warning `electrical-eu.elec-earth-02` [] ["earth"] | error `electrical-eu.size-t3-a` ["fA","fB"] ["sys"]; warning `electrical-eu.size-t3-b` ["fA","fB"] ["sys"] |  | fA (electrical-eu/littelfuse-midi-80a) only without; fB (electrical-eu/littelfuse-midi-80a) only without; run only with: strA: batA.b-pos to hub.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: strB: batB.b-pos to hub.t2 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: strA: fA.b to hub.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: strB: fB.b to hub.t2 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only without: batA.b-pos to fA.a; joint only without: batB.b-pos to fB.a |
| system-cable-area | yes | yes | yes | yes | yes |  |  | error `electrical-eu.size-t3-a` ["fA","fB"] ["sys"]; warning `electrical-eu.size-t3-b` ["fA","fB"] ["sys"] | run only with: sys2: mainf.b to bms.battery on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys3: bms.load to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys4: sw.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys: hub.t3 to mainf.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys2: mainf.b to bms.battery on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys3: bms.load to sw.a on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys4: sw.b to pos.t1 on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys: hub.t3 to mainf.a on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| series-over-limit | yes | yes | yes | yes | yes |  |  |  | batA: electrical-eu/liontron-lx-200 with, electrical-eu/victron-agm-super-cycle-12-100 without; batB: electrical-eu/liontron-lx-200 with, electrical-eu/victron-agm-super-cycle-12-100 without |
| midpoint-tap | yes | yes | yes | yes | yes |  |  |  | joint only with: batB.b-neg to f_fr.a; joint only without: pos.t2 to f_fr.a |
| charger-bank-range | yes | yes | yes | yes | yes | warning `electrical-eu.elec-par-02` [] ["feed2"] |  |  | bat2 (electrical-eu/liontron-lx-200) only with; mainf2 (electrical-eu/littelfuse-midi-80a) only with; run only with: feedB: mainf2.b to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: retB: bat2.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only with: bat2.b-pos to mainf2.a |
| mppt-fuse-range | yes | yes | yes | yes | yes |  |  |  | f_mppt: electrical-eu/littelfuse-midi-60a with, electrical-eu/littelfuse-midi-40a without |
| polarity-through-fuse | yes | yes | yes | yes | yes |  |  |  | run only with: fan: f_fan.b to fan.neg on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.pos"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fan: f_fan.b to fan.pos on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| no-rcd-on-inverter | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | rcd (electrical-eu/abb-f202-a-40-30) only without; run only with: heat: mcb.out-l to heater.mains-l on Some("electrical-eu/h07v-k-2-5"), Some(2.0) m, also [["inv.ac-out-n", "heater.mains-n"]], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: ac0: inv.ac-out-l to rcd.l-in on Some("electrical-eu/h07v-k-2-5"), Some(0.5) m, also [["inv.ac-out-n", "rcd.n-in"]], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: heat: mcb.out-l to heater.mains-l on Some("electrical-eu/h07v-k-2-5"), Some(2.0) m, also [["rcd.n-out", "heater.mains-n"]], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only with: inv.ac-out-l to mcb.in-l; joint only without: rcd.l-out to mcb.in-l |
| inverter-not-bonded | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | run only without: pe: inv.pe to gnd.bolt on Some("electrical-eu/h07v-k-16"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| floating-neutral | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | run only without: nlink: inv.ac-out-n to gnd.bolt on Some("electrical-eu/h07v-k-2-5"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| ac-in-breaker-limit | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | mcb1: electrical-eu/abb-s201-c32 with, electrical-eu/abb-s201-c16 without |
| orion-cable-table | yes | yes | NO | yes | yes |  |  |  | run only with: dcin: f_in.b to orion.in-pos on Some("electrical-eu/h07v-k-10"), Some(5.0) m, also [["gnd.bolt", "orion.in-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcin: f_in.b to orion.in-pos on Some("electrical-eu/h07v-k-16"), Some(5.0) m, also [["gnd.bolt", "orion.in-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}") |
| shared-inverter-fuse | yes | yes | NO | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | f_invA: electrical-eu/littelfuse-mega-200a with, electrical-eu/littelfuse-mega-100a without; f_invB (electrical-eu/littelfuse-mega-100a) only without; run only with: dcB: f_invA.b to invB.dc-pos on Some("electrical-eu/h07v-k-25"), Some(1.0) m, also [["neg.t2", "invB.dc-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcB: f_invB.b to invB.dc-pos on Some("electrical-eu/h07v-k-25"), Some(1.0) m, also [["neg.t2", "invB.dc-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); joint only without: pos.t4 to f_invB.a |
| no-main-switch | yes | yes | NO | yes | yes |  |  |  | sw (electrical-eu/victron-battery-switch-275) only without; run only with: feed: mainf.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: feed2: sw.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: feed: mainf.b to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| fuse-far-from-battery | yes | yes | yes | yes | yes |  |  |  | run only with: tofuse: bat.b-pos to mainf.a on Some("electrical-eu/battery-cable-2-awg"), Some(2.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"fuseDistance\":2000,\"installation\":\"on-surface\",\"isSheathed\":false}"); run only without: tofuse: bat.b-pos to mainf.a on Some("electrical-eu/battery-cable-2-awg"), Some(0.1) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"fuseDistance\":100,\"installation\":\"on-surface\",\"isSheathed\":false}") |
| upstream-fuse-only | yes | yes | yes | yes | yes | warning `electrical-eu.size-t4b` ["mainf"] ["fan"] |  |  | f_fan (electrical-eu/littelfuse-ato-5a) only without; run only with: fan: pos.t2 to fan.pos on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fan: f_fan.b to fan.pos on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only without: pos.t2 to f_fan.a |
| short-circuit-only-fuse | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | mainf: electrical-eu/littelfuse-midi-150a with, electrical-eu/littelfuse-midi-125a without |
| alternator-direct-lfp | yes | yes | yes | yes | yes | warning `electrical-eu.elec-bank-chemistry` ["bat","start"] []; error `electrical-eu.elec-bank-mismatch` ["bat","start"] []; warning `electrical-eu.elec-earth-02` [] ["dcin"] |  |  | f_out (electrical-eu/littelfuse-midi-70a) only without; xs (electrical-eu/victron-orion-xs-12-12-50) only without; run only with: dcin: f_in.b to pos.t3 on Some("electrical-eu/h07v-k-16"), Some(2.0) m, also [["gnd.bolt", "neg.t3"]], Some("{\"ambient\":40,\"circuitClass\":\"charge\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcin: f_in.b to xs.power-1 on Some("electrical-eu/h07v-k-16"), Some(2.0) m, also [["gnd.bolt", "xs.power-2"]], Some("{\"ambient\":40,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcout: xs.power-3 to f_out.a on Some("electrical-eu/h07v-k-16"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"charge\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); joint only without: f_out.b to pos.t3 |
| fan-on-24v | yes | yes | yes | yes | yes |  |  |  | bal (electrical-eu/battery-balancer) only with; batA (electrical-eu/victron-agm-super-cycle-12-100) only with; run only with: bal1: bal.pos to batB.b-pos on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: bal2: bal.mid to batA.b-pos on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: bal3: bal.neg to batA.b-neg on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: link: batA.b-pos to batB.b-neg on Some("electrical-eu/h07v-k-35"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: ret: batA.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: ret: batB.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| combi-pressure | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] | error `water-eu.wat-s-01` ["valve","grey"] []; error `water-eu.wat-s-01` ["valve","sink"] []; error `water-eu.wat-s-01` ["valve","trap"] [] | pump: water-eu/shurflo-4008-101-e65 with, water-eu/shurflo-4009-101-b32 without |
| tap-pressure | yes | yes | yes | yes | yes |  |  |  | f_pp: electrical-eu/littelfuse-ato-10a with, electrical-eu/littelfuse-ato-5a without; pump: water-eu/seaflo-sfdp1-030-055-42 with, water-eu/shurflo-4009-101-b32 without |
| no-drain-valve | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"]; error `water-eu.wat-s-01` ["valve","grey"] []; error `water-eu.wat-s-01` ["valve","sink"] []; error `water-eu.wat-s-01` ["valve","trap"] [] | drain2 (water-eu/drain-outlet) only without; frost (water-eu/truma-frostcontrol) only without; run only with: w5: check.out to boiler.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5: frost.to-heater to boiler.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5b: check.out to frost.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5c: frost.drain to drain2.in on Some("water-eu/barb-hose-10"), Some(0.4) m, also [], None |
| grey-into-fresh | yes | yes | yes | yes | NO | error `water-eu.wat-s-01` ["inlet_w","sink"] []; error `water-eu.wat-s-01` ["pump","sink"] []; error `water-eu.wat-s-01` ["strainer","sink"] [] | error `water-eu.wat-s-01` ["valve","sink"] []; error `water-eu.wat-s-01` ["valve","trap"] [] | error `water-eu.wat-s-01` ["valve","grey"] [] | run only with: w_t: trap.out to tank.vent on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None; run only without: w_t: trap.out to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None |
| no-trap | yes | yes | yes | yes | yes |  | error `water-eu.wat-s-01` ["valve","trap"] [] | error `water-eu.wat-s-01` ["valve","grey"] []; error `water-eu.wat-s-01` ["valve","sink"] [] | trap (water-eu/sink-trap) only without; run only with: w_t: sink.waste to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.2) m, also [], None; run only without: w_s: sink.waste to trap.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.2) m, also [], None; run only without: w_t: trap.out to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None |
| strainer-after-pump | NO | NO | NO | yes | yes |  |  |  | run only with: w1: tank.pickup to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only with: w2: pump.out to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only with: w3: strainer.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only without: w2: strainer.out to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only without: w3: pump.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None |
| pipe-bore | yes | yes | yes | yes | yes |  |  |  | run only with: w1: tank.pickup to strainer.in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only with: w2: strainer.out to pump.in on Some("water-eu/barb-hose-10"), Some(0.6) m, also [], None; run only with: w3: pump.out to tap.in on Some("water-eu/barb-hose-10"), Some(2.0) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only without: w2: strainer.out to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only without: w3: pump.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None |
| mains-no-reducer | NO | NO | NO | yes | yes |  |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"]; error `water-eu.wat-s-01` ["valve","grey"] []; error `water-eu.wat-s-01` ["valve","sink"] []; error `water-eu.wat-s-01` ["valve","trap"] [] | nrv (water-eu/check-valve-34-npt) only with; run only with: w_c2: nrv.out to man.in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only with: w_c: city.out to nrv.in on Some("water-eu/barb-hose-10"), Some(3.0) m, also [], None; run only without: w_c: city.out to tank.fill on Some("water-eu/filler-hose-40"), Some(3.0) m, also [], None |
| accumulator-suction-side | NO | NO | NO | yes | yes |  |  |  | run only with: w0: tank.pickup to acc.a on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only with: w1: acc.b to strainer.in on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only with: w3: pump.out to tap.in on Some("water-eu/reliance-hose-12"), Some(2.0) m, also [], None; run only without: w0: pump.out to acc.a on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/reliance-hose-12"), Some(0.5) m, also [], None; run only without: w3: acc.b to tap.in on Some("water-eu/reliance-hose-12"), Some(2.0) m, also [], None |
| frost-drain-into-grey | NO | NO | NO | yes | yes | error `water-eu.wat-s-01` ["boiler","grey"] []; error `water-eu.wat-s-01` ["boiler","sink"] []; error `water-eu.wat-s-01` ["boiler","trap"] []; error `water-eu.wat-s-01` ["frost","grey"] []; error `water-eu.wat-s-01` ["frost","sink"] []; error `water-eu.wat-s-01` ["frost","trap"] []; error `water-eu.wat-s-01` ["tap","grey"] []; error `water-eu.wat-s-01` ["tap","sink"] []; error `water-eu.wat-s-01` ["tap","trap"] [] |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"]; error `water-eu.wat-s-01` ["valve","grey"] []; error `water-eu.wat-s-01` ["valve","sink"] []; error `water-eu.wat-s-01` ["valve","trap"] [] | run only with: w5c: frost.drain to grey.in-2 on Some("water-eu/barb-hose-10"), Some(0.8) m, also [], None; run only without: w5c: frost.drain to drain2.in on Some("water-eu/barb-hose-10"), Some(0.4) m, also [], None |
| heater-fuse | yes | yes | yes | yes | yes |  |  |  | f_h: electrical-eu/littelfuse-ato-40a with, electrical-eu/littelfuse-ato-25a without |
| cooker-no-regulator | yes | yes | yes | yes | yes |  |  |  | reg (gas-diesel/lpg-regulator-30-mbar) only without; run only with: g1: cyl.out to cooker.in on Some("gas-diesel/lpg-hose"), Some(1.0) m, also [], None; run only without: g0: cyl.out to reg.in on Some("gas-diesel/lpg-hose"), Some(0.4) m, also [], None; run only without: g1: reg.out to cooker.in on Some("gas-diesel/lpg-pipe"), Some(1.0) m, also [], None |
| grey-no-closable-outlet | NO | NO | NO | yes | yes |  | error `water-eu.wat-s-01` ["valve","grey"] []; error `water-eu.wat-s-01` ["valve","sink"] []; error `water-eu.wat-s-01` ["valve","trap"] [] |  | valve (water-eu/ball-valve-pex-a) only without; run only with: w_d: grey.outlet to drain.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.8) m, also [], None; run only without: w_d: valve.b to drain.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.5) m, also [], None; run only without: w_g: grey.outlet to valve.a on Some("water-eu/reich-waste-pipe-65160"), Some(0.3) m, also [], None |

## Errors and warnings on the known-good systems

- `good.two-loads` (10 parts): none
- `good.agm-monitor` (11 parts): none
- `good.agm-24v-converter` (16 parts): none
- `good.solar` (12 parts): none
- `good.shore-charger` (13 parts): none
- `good.alternator-dcdc` (13 parts): none
- `good.step-up-24v` (10 parts): none
- `good.cold-water` (17 parts): 12
  - error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- `good.hot-water-shore` (22 parts): 13
  - error [electrical-eu.size-t1] on [] ["acin"]: Shore power inlet, CEE 16 A to ABB F202 A-40/0.03 carries 16 A, and a 2.5 mm² cable here carries 13 A.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- `good.gas-cooker` (11 parts): none
- `good.parallel-bank` (15 parts): 2
  - error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
  - warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
- `good.whole-van` (40 parts): 16
  - error [electrical-eu.size-t1] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 carries 147.1 A, and a 1.5 mm² cable here carries 9.5 A.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
  - error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - warning [electrical-eu.size-t2-h] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 loses 11.15 V, 92.9 % of the system voltage, above the 0.8 V limit.
  - warning [electrical-eu.size-t3-c] on ["f_st"] ["st"]: Littelfuse ATO 5 A is 5 A against 116.5 A of design current, and 145.6 A would leave the usual margin.
  - warning [electrical-eu.size-t5] on ["inv"] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 is 1.5 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.

## Every failure

### missed warning (4)

- `adversarial.fuse-in-negative/flag:positive-unfused`
  - expected: warning (or error) on positive-unfused at fan
  - answered: no finding on this topic
  - why: A short from positive to the bodywork bypasses the fuse in the negative
  - source: E ENG-FUSE-04 and ENG-EARTH-02, Wiring Unlimited pp.33, 37: "each consumer individually fused in the positive" (read)
- `strainer-after-pump.with/flag:strainer`
  - expected: warning on strainer at pump
  - answered: no finding on this topic
  - why: The filter is in the system, so a check that only looks for one passes. It must be before the pump
  - source: W PUMP-TK2-INSTALL, SHURflo manual 911-1038: "50-mesh strainer required, warranty void without it" (read)
- `accumulator-suction-side.with/flag:accumulator-side`
  - expected: warning on accumulator-side at acc
  - answered: no finding on this topic
  - why: Its pre-charge works only on the pressurised side
  - source: W ACCUM-182, SHURflo 182 manual: "Fit on the pressurised side" (read)
- `frost-drain-into-grey.with/flag:frost-drain-outside`
  - expected: warning on frost-drain-outside at frost/w5c
  - answered: no finding on this topic
  - why: Truma wants this valve to drain straight outside. Into a tank it can't dump water when frost opens it
  - source: W HEAT-COMBI-ROUTE, Truma Combi manual: "drain straight outside" (read)

### severity too low (3)

- `half-drawn.inverter-no-ac-yet/flag:device-cable-table`
  - expected: error on device-cable-table at dc/inv, giving 70 ± 0.5 mm²
  - answered: warning [electrical-eu.size-t5] on ["inv"] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 is 16 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.
  - why: Compact 12/1600: 70 mm² from 1.5 m to 5 m
  - source: E ELEC-INV-01, part's cable table: "Inverter DC fuse or cable differs from maker's table" (read)
- `orion-cable-table.with/flag:device-cable-table`
  - expected: error on device-cable-table at dcin/orion, giving 16 ± 0.5 mm²
  - answered: warning [electrical-eu.size-t5] on ["orion"] ["dcin"]: Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 is 10 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 16 mm² for this length.
  - why: Orion-Tr Smart 12/12: 16 mm² from 2 m to 10 m
  - source: E ELEC-DCDC-01, Orion manual 4.2: "DC-DC cable smaller than maker's table for length" (read)
- `no-main-switch.with/flag:main-switch`
  - expected: error on main-switch at bat/mainf/pos/feed
  - answered: warning [electrical-eu.elec-std-main] on ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way. A publisher's summary of DIN VDE 0100-721 asks for a main isolating switch. The clause itself wasn't read, and whether it reaches a 12 V battery isn't known.
  - why: VDE 0100-721:2019 asks one main isolating switch per independent installation
  - source: E REG-VDE721-CHANGES, publisher's summary of VDE 0100-721:2019: "each independent installation needs its own main isolating switch" (read)

### severity above the source (1)

- `shared-inverter-fuse.with/flag:shared-inverter-fuse`
  - expected: warning on shared-inverter-fuse at f_invA/invA/invB
  - answered: error [electrical-eu.elec-fuse-05] on ["f_invA","invA","invB"] []: Littelfuse MEGA 200 A protects 2 inverters, and each should have its own.
  - why: One large fuse may not trip for a fault on one inverter
  - source: E ENG-FUSE-05, Wiring Unlimited p.37: "Avoid one large fuse, because a fault may not trip it" (read)

### not verified where an answer exists (10)

- `adversarial.strong-pump-right-heater/quiet:heater-pressure`
  - expected: no warning or error on heater-pressure at boiler, and not 'not verified'
  - answered: not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
  - why: Isotemp states 7 bar
  - source: Isotemp part facts
- `adversarial.bms-bypassed/flag:bms`
  - expected: warning (or error) on bms at bat/bms/fan
  - answered: not-verified [electrical-eu.elec-lfp-03] on ["bat"] []: Not verified for 1: a BMS is wired to this battery, and whether it controls the loads and chargers can't be seen in the drawing.
  - why: A load before the BMS can run the cells flat with nothing to stop it
  - source: E ELEC-LFP-03, Lithium Smart manual: "LFP without a BMS controlling charge and load" (read)
- `good.step-up-24v/quiet:device-cable-table`
  - expected: no warning or error on device-cable-table at cin/fr/conv, and not 'not verified'
  - answered: not-verified [electrical-eu.size-t5] on [] ["fr"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
  - why: 16 mm² beats 10 mm², 10 mm² beats 6 mm²
  - source: S 2 and 3.4, worked by hand from the part's figures
- `good.cold-water/quiet:grey-closable`
  - expected: no warning or error on grey-closable at grey/w_d, and not 'not verified'
  - answered: not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
  - why: A valve is drawn
  - source: S 2 and 3.4, worked by hand from the part's figures
- `good.hot-water-shore/quiet:heater-pressure`
  - expected: no warning or error on heater-pressure at boiler, and not 'not verified'
  - answered: not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
  - why: 3.8 bar under 7 bar
  - source: S 2 and 3.4, worked by hand from the part's figures
- `good.whole-van/quiet:heater-pressure`
  - expected: no warning or error on heater-pressure at heater, and not 'not verified'
  - answered: not-verified [water-eu.wat-m-01] on ["heater"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
  - why: 3.8 bar under 7 bar
  - source: S 2 and 3.4, worked by hand from the part's figures
- `tap-pressure.without/quiet:component-pressure`
  - expected: no warning or error on component-pressure at tap/w4/w6, and not 'not verified'
  - answered: not-verified [water-eu.wat-m-03] on ["inlet_w","tank"] ["fill","w3","w4","w5","w6"]: Not verified for 7: a hose's pressure rating at this temperature isn't stated; a pump or inlet's pressure isn't known.
  - why: The system without the fault must not earn this
  - source: W WAT-M-03, FIT-JG-SYSTEM
- `mains-no-reducer.with/flag:mains-reducer`
  - expected: error on mains-reducer at city/boiler/w_c
  - answered: not-verified [water-eu.wat-m-02] on ["city"] []: Not verified for 1: what a water source is and what pressure it gives isn't stated.
  - why: City pressure isn't stated, and Truma asks a reducer for any city supply
  - source: W HEAT-COMBI-PRESS and WAT-M-02: "Stronger pumps or city supply need a reducer" (read)
- `grey-no-closable-outlet.with/flag:grey-closable`
  - expected: warning (or info) on grey-closable at grey/w_d
  - answered: not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
  - why: With no valve, grey water goes wherever the van stands, and discharging it needs a permit
  - source: W WAT-S-08 and WATER-WHG: "Every grey tank has a closable outlet" (read)
- `grey-no-closable-outlet.without/quiet:grey-closable`
  - expected: no warning or error on grey-closable at grey/w_d, and not 'not verified'
  - answered: not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
  - why: The system without the fault must not earn this
  - source: W WAT-S-08 and WATER-WHG

### false alarm (74)

- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A only opens reliably well above 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan would need 82.8 A of capacity to survive that, where it has 9.5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t4b`
  - expected: nothing from electrical-eu.size-t4b
  - answered: warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.fuse-at-far-end/unexpected:electrical-eu.size-t4b`
  - expected: nothing from electrical-eu.size-t4b
  - answered: warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Littelfuse ATO 5 A drives 115.2 A, and the fuse opens within 5 s at 240 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.elec-par-02`
  - expected: nothing from electrical-eu.elec-par-02
  - answered: warning [electrical-eu.elec-par-02] on [] ["sys"]: Victron Busbar 250A 4P to Littelfuse MEGA 225 A is 70 mm², where the strings together ask for 140 mm². / warning [electrical-eu.elec-par-02] on [] ["sys2"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is 70 mm², where the strings together ask for 140 mm². / warning [electrical-eu.elec-par-02] on [] ["sys3"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 70 mm², where the strings together ask for 140 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.elec-par-04`
  - expected: nothing from electrical-eu.elec-par-04
  - answered: warning [electrical-eu.elec-par-04] on ["batA","batB","batC","batD"] []: The strings of this 1S4P bank have 2 m and 2.3 m of cable to where the bank is taken off, so the shorter one carries more. Connect it diagonally, or with equal cables to busbars.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["fA","fB","fC"] ["hubs"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A is 375 A, and Victron Busbar 250A 4P to Victron Busbar 250A 4P carries 225 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a] on ["fA","fB","fC","fD"] ["sys"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A is 500 A, and Victron Busbar 250A 4P to Littelfuse MEGA 225 A carries 225 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["fA","fB","fC"] ["hubs"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A only opens reliably well above 375 A, and Victron Busbar 250A 4P to Victron Busbar 250A 4P would need 349.1 A of capacity to survive that, where it has 225 A. / warning [electrical-eu.size-t3-b] on ["fA","fB","fC","fD"] ["sys"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A only opens reliably well above 500 A, and Victron Busbar 250A 4P to Littelfuse MEGA 225 A would need 465.5 A of capacity to survive that, where it has 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.feeder-hidden-by-scenario/unexpected:electrical-eu.size-t2-h`
  - expected: nothing from electrical-eu.size-t2-h
  - answered: warning [electrical-eu.size-t2-h] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way loses 0.807 V, 6.7 % of the system voltage, above the 0.8 V limit.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `half-drawn.inverter-no-ac-yet/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `half-drawn.inverter-no-ac-yet/unexpected:electrical-eu.size-t2-h`
  - expected: nothing from electrical-eu.size-t2-h
  - answered: warning [electrical-eu.size-t2-h] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 loses 1.04 V, 8.7 % of the system voltage, above the 0.3 V limit.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.cold-water/quiet:cross-connection`
  - expected: no warning or error on cross-connection at w_t/tank/trap, and not 'not verified'
  - answered: error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: Grey stays on the grey side
  - source: S 2 and 3.4, worked by hand from the part's figures
- `good.cold-water/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.hot-water-shore/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1] on [] ["acin"]: Shore power inlet, CEE 16 A to ABB F202 A-40/0.03 carries 16 A, and a 2.5 mm² cable here carries 13 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.hot-water-shore/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.parallel-bank/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.parallel-bank/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.whole-van/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 carries 147.1 A, and a 1.5 mm² cable here carries 9.5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.whole-van/unexpected:electrical-eu.size-t2-h`
  - expected: nothing from electrical-eu.size-t2-h
  - answered: warning [electrical-eu.size-t2-h] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 loses 11.15 V, 92.9 % of the system voltage, above the 0.8 V limit.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.whole-van/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["f_st"] ["st"]: Littelfuse ATO 5 A is 5 A against 116.5 A of design current, and 145.6 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.whole-van/unexpected:electrical-eu.size-t5`
  - expected: nothing from electrical-eu.size-t5
  - answered: warning [electrical-eu.size-t5] on ["inv"] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 is 1.5 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.whole-van/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.panel-contents-unstated/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.drain-no-heights/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.elec-dis-01`
  - expected: nothing from electrical-eu.elec-dis-01
  - answered: warning [electrical-eu.elec-dis-01] on ["bat"] []: Liontron LX 12.8V/200Ah would give 215.1 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1] on [] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A carries 271.6 A, and a 70 mm² cable here carries 225 A. / error [electrical-eu.size-t1] on [] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs carries 271.6 A, and a 70 mm² cable here carries 225 A. / error [electrical-eu.size-t1] on [] ["ret"]: Liontron LX 12.8V/200Ah to Victron Busbar 150A 4P carries 271.6 A, and a 70 mm² cable here carries 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c] on ["mainf"] ["feed"]: Littelfuse MEGA 225 A is 225 A against 215.1 A of design current, and 268.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["mainf"] ["feed2"]: Littelfuse MEGA 225 A is 225 A against 215.1 A of design current, and 268.8 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t5`
  - expected: nothing from electrical-eu.size-t5
  - answered: warning [electrical-eu.size-t5] on ["inv"] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is 70 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 2 × 50 mm² for this length. / warning [electrical-eu.size-t5] on ["inv"] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 70 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 2 × 50 mm² for this length.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `parallel-no-string-fuses.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 125 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `parallel-no-string-fuses.without/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `parallel-no-string-fuses.without/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `system-cable-area.with/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A carries 95.3 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `system-cable-area.with/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A would need 165.5 A of capacity to survive that, where it has 95.3 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `system-cable-area.without/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A carries 142.9 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `system-cable-area.without/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `charger-bank-range.with/unexpected:electrical-eu.elec-par-02`
  - expected: nothing from electrical-eu.elec-par-02
  - answered: warning [electrical-eu.elec-par-02] on [] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 35 mm², where the strings together ask for 70 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-rcd-on-inverter.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-rcd-on-inverter.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-not-bonded.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-not-bonded.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `floating-neutral.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `floating-neutral.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `ac-in-breaker-limit.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `ac-in-breaker-limit.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `shared-inverter-fuse.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `shared-inverter-fuse.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `upstream-fuse-only.with/unexpected:electrical-eu.size-t4b`
  - expected: nothing from electrical-eu.size-t4b
  - answered: warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `short-circuit-only-fuse.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 150 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `short-circuit-only-fuse.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 125 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-bank-chemistry`
  - expected: nothing from electrical-eu.elec-bank-chemistry
  - answered: warning [electrical-eu.elec-bank-chemistry] on ["bat","start"] []: EFB starter battery 12V 90Ah and Liontron LX 12.8V/200Ah are one bank of lead-acid and lfp. One charger voltage can't suit them all, and a maker's manual asks for one model per bank where it can be.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-bank-mismatch`
  - expected: nothing from electrical-eu.elec-bank-mismatch
  - answered: error [electrical-eu.elec-bank-mismatch] on ["bat","start"] []: Liontron LX 12.8V/200Ah and EFB starter battery 12V 90Ah join 12.8 V to 12 V directly.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["dcin"]: Littelfuse MIDI 70 A to Busbar with red base, 6 studs is 16 mm², which carries 77.9 A, and the bank's largest fuse is 80 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `combi-pressure.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `combi-pressure.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `combi-pressure.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-drain-valve.with/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-drain-valve.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-drain-valve.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-drain-valve.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `grey-into-fresh.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["inlet_w","sink"] []: To system reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["inlet_w","sink"] []: To system reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["pump","sink"] []: IN reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["pump","sink"] []: IN reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: IN reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: IN reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: OUT reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: OUT reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `grey-into-fresh.without/quiet:cross-connection`
  - expected: no warning or error on cross-connection at w_t/tank/trap, and not 'not verified'
  - answered: error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system without the fault must not earn this
  - source: W WATER-TRINKWV-13, TrinkwV 2023 § 13(3)
- `grey-into-fresh.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-trap.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-trap.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `mains-no-reducer.with/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `mains-no-reducer.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `mains-no-reducer.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `mains-no-reducer.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.with/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Cold in reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Cold in reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Cold in reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Cold in reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Frost drain reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Frost drain reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Frost drain reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Frost drain reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Hot out reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Hot out reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Hot out reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Hot out reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Cold in reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Cold in reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Cold in reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Cold in reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Drain reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Drain reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Drain reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Drain reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: To heater reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: To heater reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: To heater reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: To heater reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","sink"] []: Hot reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","sink"] []: Hot reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","trap"] []: Hot reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","trap"] []: Hot reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `grey-no-closable-outlet.without/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected

### verdict without its input (1)

- `missing-data.cable-type-unstated/unverified:insulation-temperature`
  - expected: not verified on insulation-temperature at dcA/dcB/inv
  - answered: warning [electrical-eu.elec-cbl-01] on ["inv"] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01] on ["inv"] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
  - why: The cable states no type or temperature
  - source: E ELEC-CBL-01, MP-II 4.3; this cable's part facts

### silent on a missing fact (1)

- `missing-data.pump-no-figures/unverified:load-current`
  - expected: not verified on load-current at pump/pp
  - answered: no answer at all
  - why: No current or power is stated for this 24 V pump
  - source: docs/packs.md

### wrong reading (17)

- `adversarial.strong-pump-right-heater/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures
- `adversarial.low-pump-still-over-therme/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 1.3..1.6
  - answered: no reading
  - why: 1.37 + 0.13 bar
  - source: physics, from the part's own figures
- `good.agm-24v-converter/number:current@fan`
  - expected: current on fan within 2..2.6
  - answered: 0.000
  - why: MaxxFan rated 2.3 A
  - source: MaxxFan part facts
- `good.agm-24v-converter/number:voltage@pos12.t1`
  - expected: voltage on pos12.t1 within 12.5..14
  - answered: no reading
  - why: Orion 24/12 gives 13.2 V
  - source: physics, from the part's own figures
- `good.cold-water/number:worstPressure@tap.in`
  - expected: worstPressure on tap.in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures
- `good.hot-water-shore/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar under Isotemp's 7 bar
  - source: physics, from the part's own figures
- `good.whole-van/number:worstPressure@heater.cold-in`
  - expected: worstPressure on heater.cold-in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures
- `combi-pressure.with/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 3.7..4.1
  - answered: no reading
  - why: 3.8 + 0.13 bar
  - source: physics, from the part's own figures
- `combi-pressure.without/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 1.3..1.6
  - answered: no reading
  - why: 1.37 + 0.13 bar
  - source: physics, from the part's own figures
- `tap-pressure.with/number:worstPressure@tap.cold-in`
  - expected: worstPressure on tap.cold-in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures
- `tap-pressure.without/number:worstPressure@tap.cold-in`
  - expected: worstPressure on tap.cold-in within 1.3..1.6
  - answered: no reading
  - why: 1.37 + 0.13 bar
  - source: physics, from the part's own figures
- `no-drain-valve.without/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 1.3..1.6
  - answered: no reading
  - why: 1.37 + 0.13 bar
  - source: physics, from the part's own figures
- `grey-into-fresh.without/number:worstPressure@tap.in`
  - expected: worstPressure on tap.in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures
- `no-trap.without/number:worstPressure@tap.in`
  - expected: worstPressure on tap.in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures
- `mains-no-reducer.without/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 1.3..1.6
  - answered: no reading
  - why: 1.37 + 0.13 bar
  - source: physics, from the part's own figures
- `frost-drain-into-grey.without/number:worstPressure@boiler.cold-in`
  - expected: worstPressure on boiler.cold-in within 1.3..1.6
  - answered: no reading
  - why: 1.37 + 0.13 bar
  - source: physics, from the part's own figures
- `grey-no-closable-outlet.without/number:worstPressure@tap.in`
  - expected: worstPressure on tap.in within 3.6..4
  - answered: no reading
  - why: Seaflo 3.8 bar
  - source: physics, from the part's own figures

## Ports left open

- `adversarial.panels-clip` (adversarial): mppt.load-neg, mppt.load-pos, mppt.vedirect, pos.t4, pos.t5, pos.t6
- `adversarial.big-main-small-branch` (adversarial): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `adversarial.fuse-in-negative` (adversarial): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `adversarial.fuse-at-far-end` (adversarial): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `adversarial.bank-over-inverter-max` (adversarial): hub2.t4, inv.ac-in-l, inv.ac-in-n, inv.ac-out-l, inv.ac-out-n, inv.starter, inv.vebus, pos.t4, pos.t5, pos.t6
- `adversarial.maker-table-vs-cable` (adversarial): alt.d-pos, orion.remote, pos.t4, pos.t5, pos.t6
- `adversarial.feeder-hidden-by-scenario` (adversarial): block.neg-4, block.neg-5, block.neg-6, block.out-10, block.out-11, block.out-12, block.out-4, block.out-5, block.out-6, block.out-7, block.out-8, block.out-9, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, pump.in, pump.out
- `adversarial.strong-pump-right-heater` (adversarial): boiler.mains-l, boiler.mains-n, inlet_w.fill, man.out-3, man.out-4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.spout
- `adversarial.bms-bypassed` (adversarial): neg.t3, pos.t3, pos.t4, pos.t5, spare.t2, spare.t3, spare.t4, spare.t5, spare.t6
- `adversarial.check-valve-backwards` (adversarial): inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.spout
- `adversarial.low-pump-still-over-therme` (adversarial): boiler.mains-l, boiler.mains-n, boiler.warm-air-in, boiler.warm-air-out, inlet_w.fill, man.out-3, man.out-4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.switch
- `half-drawn.inverter-no-ac-yet` (half-drawn): inv.ac-in-l, inv.ac-in-n, inv.ac-out-l, inv.ac-out-n, inv.pe, inv.starter, inv.vebus, pos.t4, pos.t5, pos.t6
- `half-drawn.pump-not-finished` (half-drawn): inlet_w.fill, neg.t2, neg.t3, pos.t2, pos.t3, pos.t4, pos.t5, pos.t6, pump.neg, pump.out, pump.pos, tank.sensor, tank.vent
- `half-drawn.no-return-yet` (half-drawn): fan.neg, neg.t2, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `half-drawn.controller-placed-only` (half-drawn): mppt.bat-neg, mppt.bat-pos, mppt.pv-neg, mppt.pv-pos, mppt.vedirect, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `half-drawn.tap-without-supply` (half-drawn): grey.clean-out-1, grey.clean-out-2, grey.inlet, grey.outlet, tank.fill, tank.pickup, tank.sensor, tap.cold, tap.hot
- `good.two-loads` (known-good): pos.t4, pos.t5, pos.t6
- `good.agm-monitor` (known-good): cerbo.ethernet, cerbo.usb, cerbo.ve-bus, cerbo.ve-can, cerbo.ve-direct-1, cerbo.ve-direct-2, cerbo.ve-direct-3, pos.t4, pos.t5, pos.t6
- `good.agm-24v-converter` (known-good): pos.t4, pos.t5, pos.t6, pos12.t3, pos12.t4, pos12.t5, pos12.t6
- `good.solar` (known-good): mppt.vedirect, pos.t4, pos.t5, pos.t6
- `good.shore-charger` (known-good): pos.t4, pos.t5, pos.t6
- `good.alternator-dcdc` (known-good): alt.d-pos, neg.t3, pos.t4, pos.t5, pos.t6, xs.remote, xs.vedirect
- `good.step-up-24v` (known-good): conv.remote, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `good.cold-water` (known-good): grey.clean-out-1, grey.clean-out-2, inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `good.hot-water-shore` (known-good): grey.clean-out-1, grey.clean-out-2, inlet_w.fill, man.out-3, man.out-4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `good.gas-cooker` (known-good): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `good.parallel-bank` (known-good): hub.t4, pos.t4, pos.t5, pos.t6
- `good.whole-van` (known-good): alt.d-pos, grey.clean-out-1, grey.clean-out-2, inlet_w.fill, inv.vebus, man.out-3, man.out-4, mppt.vedirect, tank.sensor, tank.vent, xs.remote, xs.vedirect
- `missing-data.fuse-no-rating` (missing-data): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `missing-data.no-length` (missing-data): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `missing-data.lfp-no-short-circuit-figure` (missing-data): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `missing-data.pump-no-figures` (missing-data): boiler.mains-l, boiler.mains-n, inlet_w.fill, man.out-3, man.out-4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.spout
- `missing-data.panel-no-voc` (missing-data): mppt.load-neg, mppt.load-pos, mppt.vedirect, pos.t4, pos.t5, pos.t6
- `missing-data.city-water-unstated` (missing-data): man.out-2, man.out-3, man.out-4, tap.hot-in, tap.switch
- `missing-data.panel-contents-unstated` (missing-data): heater.cold-in, heater.hot-out, inv.ac-in-l, inv.ac-in-n, inv.starter, inv.vebus, neg.t2, panel.out-2-l, panel.out-2-n, panel.out-3-l, panel.out-3-n, panel.out-4-l, panel.out-4-n, panel.out-5-l, panel.out-5-n, pos.t2, pos.t4, pos.t5, pos.t6
- `missing-data.drain-no-heights` (missing-data): grey.clean-out-1, grey.clean-out-2, tap.in
- `missing-data.tank-no-vent-stated` (missing-data): inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tap.spout
- `missing-data.cable-type-unstated` (missing-data): inv.ac-in-l, inv.ac-in-n, inv.ac-out-1-l, inv.ac-out-1-n, inv.ac-out-2-l, inv.ac-out-2-n, inv.alarm, inv.current-sensor, inv.remote, inv.starter, inv.vebus, neg.t2, pos.t2, pos.t4, pos.t5, pos.t6
- `coord-branch.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `hot-bundled.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `long-thin.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `parallel-no-string-fuses.without` (without): hub.t4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `system-cable-area.without` (without): hub.t4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `series-over-limit.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `midpoint-tap.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `charger-bank-range.without` (without): alt.d-pos, pos.t4, pos.t5, pos.t6, vcc.d-pos, vcc.display, vcc.ebl, vcc.ts-ts
- `mppt-fuse-range.without` (without): mppt.vedirect, pos.t4, pos.t5, pos.t6
- `polarity-through-fuse.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `no-rcd-on-inverter.without` (without): heater.cold-in, heater.hot-out, inv.ac-in-l, inv.ac-in-n, inv.starter, inv.vebus, neg.t2, pos.t2, pos.t4, pos.t5, pos.t6
- `inverter-not-bonded.without` (without): heater.cold-in, heater.hot-out, inv.ac-in-l, inv.ac-in-n, inv.starter, inv.vebus, neg.t2, pos.t2, pos.t4, pos.t5, pos.t6
- `floating-neutral.without` (without): heater.cold-in, heater.hot-out, inv.remote, inv.vedirect, neg.t2, pos.t2, pos.t4, pos.t5, pos.t6
- `ac-in-breaker-limit.without` (without): inv.ac-out-l, inv.ac-out-n, inv.starter, inv.vebus, pos.t4, pos.t5, pos.t6
- `orion-cable-table.without` (without): alt.d-pos, orion.remote, pos.t4, pos.t5, pos.t6
- `shared-inverter-fuse.without` (without): invA.ac-out-l, invA.ac-out-n, invA.remote, invA.vedirect, invB.ac-out-l, invB.ac-out-n, invB.remote, invB.vedirect, pos.t2, pos.t5, pos.t6
- `no-main-switch.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `fuse-far-from-battery.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `upstream-fuse-only.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `short-circuit-only-fuse.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `alternator-direct-lfp.without` (without): alt.d-pos, neg.t3, pos.t4, pos.t5, pos.t6, xs.remote, xs.vedirect
- `fan-on-24v.without` (without): neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `combi-pressure.without` (without): boiler.air-out-1, boiler.air-out-2, boiler.combustion-air, boiler.diesel, boiler.drain, boiler.exhaust, grey.clean-out-1, grey.clean-out-2, inlet_w.fill, man.out-3, man.out-4, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `tap-pressure.without` (without): boiler.mains-l, boiler.mains-n, inlet_w.fill, man.out-3, man.out-4, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.switch
- `no-drain-valve.without` (without): boiler.flue, boiler.gas, boiler.mains-l, boiler.mains-n, grey.clean-out-1, grey.clean-out-2, inlet_w.fill, man.out-3, man.out-4, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `grey-into-fresh.without` (without): grey.clean-out-1, grey.clean-out-2, inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `no-trap.without` (without): grey.clean-out-1, grey.clean-out-2, inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `strainer-after-pump.without` (without): inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.spout
- `pipe-bore.without` (without): inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.spout
- `mains-no-reducer.without` (without): boiler.air-out-1, boiler.air-out-2, boiler.combustion-air, boiler.diesel, boiler.drain, boiler.exhaust, grey.clean-out-1, grey.clean-out-2, man.out-3, man.out-4, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `accumulator-suction-side.without` (without): inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent, tap.spout
- `frost-drain-into-grey.without` (without): boiler.air-out-1, boiler.air-out-2, boiler.combustion-air, boiler.diesel, boiler.drain, boiler.exhaust, grey.in-2, inlet_w.fill, man.out-3, man.out-4, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent
- `heater-fuse.without` (without): dtank.fill, dtank.vent, heater.combustion-air, heater.control, heater.exhaust, heater.warm-air-in, heater.warm-air-out, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6
- `cooker-no-regulator.without` (without): none
- `grey-no-closable-outlet.without` (without): grey.clean-out-1, grey.clean-out-2, inlet_w.fill, neg.t3, pos.t3, pos.t4, pos.t5, pos.t6, tank.sensor, tank.vent

## Each system

### adversarial.panels-clip (adversarial, 2/2)

Looks wrong: 400 W of panels on a controller for 220 W at 12 V. It only clips

- ok: no warning or error on pv-over-power at mppt -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["chg","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["chg","fan"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["pvA","pvB"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-device-voltage] on ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_mppt","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-02] on ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-04] on ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-4] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-5] on ["panelA","panelB"] []: Not verified for 2: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.size-c2] on [] ["pvA","pvB"]: Not verified for 2: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["pvA","pvB"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["pvA","pvB"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["chg","fan"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["pvA","pvB"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.
- info [electrical-eu.elec-pv-03] on ["mppt"] []: Victron SmartSolar MPPT 75/15 has 400 W on it against its 220 W, and the rest is clipped.

### adversarial.big-main-small-branch (adversarial, 3/3)

Looks wrong: 1.5 mm² behind an 80 A main fuse. A 5 A fuse sits first on the branch

- ok: no warning or error on branch-unprotected at fan, and not 'not verified' -> quiet
- ok: no warning or error on fuse-over-cable at fan/f_fan, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### adversarial.fuse-in-negative (adversarial, 1/5)

Looks right: the circuit has a 5 A fuse. It is in the negative, and the positive has only the 80 A main fuse

- MISSED WARNING: warning (or error) on positive-unfused at fan -> no finding on this topic
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A only opens reliably well above 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan would need 82.8 A of capacity to survive that, where it has 9.5 A.
- FALSE ALARM: nothing from electrical-eu.size-t4b -> warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.

All findings:

- error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A only opens reliably well above 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan would need 82.8 A of capacity to survive that, where it has 9.5 A.
- warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### adversarial.fuse-at-far-end (adversarial, 2/3)

Looks right: same fuse, same cable. The order hides it: the fuse is at the load, so 3 m of cable has only the 80 A main behind it

- ok: error on branch-unprotected at fan, giving 80 ± 1 A -> error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Littelfuse ATO 5 A carries 9.5 A, so the cable can overheat before the fuse opens.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t4b -> warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Littelfuse ATO 5 A drives 115.2 A, and the fuse opens within 5 s at 240 A.

All findings:

- error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Littelfuse ATO 5 A carries 9.5 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A only opens reliably well above 80 A, and Busbar with red base, 6 studs to Littelfuse ATO 5 A would need 82.8 A of capacity to survive that, where it has 9.5 A.
- warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Littelfuse ATO 5 A drives 115.2 A, and the fuse opens within 5 s at 240 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","fanr","feed","feed2"]: Not verified for 4: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","fanr","feed","feed2"]: Not verified for 4: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","fanr","feed","feed2"]: Not verified for 4: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fanr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","fanr","feed","feed2"]: Not verified for 4: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fanr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### adversarial.bank-over-inverter-max (adversarial, 2/6)

Two facts: each battery is fine, and four of them pass the Compact's 700 Ah

- ok: warning on battery-capacity-range at inv, giving 700 ± 1 Ah -> warning [electrical-eu.elec-inv-02-largest] on ["inv"] []: Victron MultiPlus Compact 12/1600/70-16 is on 800 Ah, and its maker gives up to 700 Ah.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-par-02 -> warning [electrical-eu.elec-par-02] on [] ["sys"]: Victron Busbar 250A 4P to Littelfuse MEGA 225 A is 70 mm², where the strings together ask for 140 mm². / warning [electrical-eu.elec-par-02] on [] ["sys2"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is 70 mm², where the strings together ask for 140 mm². / warning [electrical-eu.elec-par-02] on [] ["sys3"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 70 mm², where the strings together ask for 140 mm².
- FALSE ALARM: nothing from electrical-eu.elec-par-04 -> warning [electrical-eu.elec-par-04] on ["batA","batB","batC","batD"] []: The strings of this 1S4P bank have 2 m and 2.3 m of cable to where the bank is taken off, so the shorter one carries more. Connect it diagonally, or with equal cables to busbars.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a] on ["fA","fB","fC"] ["hubs"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A is 375 A, and Victron Busbar 250A 4P to Victron Busbar 250A 4P carries 225 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a] on ["fA","fB","fC","fD"] ["sys"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A is 500 A, and Victron Busbar 250A 4P to Littelfuse MEGA 225 A carries 225 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b] on ["fA","fB","fC"] ["hubs"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A only opens reliably well above 375 A, and Victron Busbar 250A 4P to Victron Busbar 250A 4P would need 349.1 A of capacity to survive that, where it has 225 A. / warning [electrical-eu.size-t3-b] on ["fA","fB","fC","fD"] ["sys"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A only opens reliably well above 500 A, and Victron Busbar 250A 4P to Littelfuse MEGA 225 A would need 465.5 A of capacity to survive that, where it has 225 A.

All findings:

- error [electrical-eu.size-t3-a] on ["fA","fB","fC"] ["hubs"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A is 375 A, and Victron Busbar 250A 4P to Victron Busbar 250A 4P carries 225 A, so the cable can overheat before the fuse opens.
- error [electrical-eu.size-t3-a] on ["fA","fB","fC","fD"] ["sys"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A is 500 A, and Victron Busbar 250A 4P to Littelfuse MEGA 225 A carries 225 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.elec-inv-02-largest] on ["inv"] []: Victron MultiPlus Compact 12/1600/70-16 is on 800 Ah, and its maker gives up to 700 Ah.
- warning [electrical-eu.elec-par-02] on [] ["sys"]: Victron Busbar 250A 4P to Littelfuse MEGA 225 A is 70 mm², where the strings together ask for 140 mm².
- warning [electrical-eu.elec-par-02] on [] ["sys2"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is 70 mm², where the strings together ask for 140 mm².
- warning [electrical-eu.elec-par-02] on [] ["sys3"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 70 mm², where the strings together ask for 140 mm².
- warning [electrical-eu.elec-par-04] on ["batA","batB","batC","batD"] []: The strings of this 1S4P bank have 2 m and 2.3 m of cable to where the bank is taken off, so the shorter one carries more. Connect it diagonally, or with equal cables to busbars.
- warning [electrical-eu.size-t3-b] on ["fA","fB","fC"] ["hubs"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A only opens reliably well above 375 A, and Victron Busbar 250A 4P to Victron Busbar 250A 4P would need 349.1 A of capacity to survive that, where it has 225 A.
- warning [electrical-eu.size-t3-b] on ["fA","fB","fC","fD"] ["sys"]: Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A, Littelfuse MEGA 125 A only opens reliably well above 500 A, and Victron Busbar 250A 4P to Littelfuse MEGA 225 A would need 465.5 A of capacity to survive that, where it has 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["fA","fB","fC","fD","f_fan","f_inv","mainf"] []: Not verified for 7: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc","fan"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["dc","fan"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.

### adversarial.maker-table-vs-cable (adversarial, 3/3)

Looks right: the maker's own table, 6 mm² at 0.5 m under 60 A. The fuse doesn't protect that cable

- ok: error (or warning) on fuse-over-cable at dcin/f_in, giving 30.45 ± 5 A -> error [electrical-eu.size-t3-a] on ["f_in"] ["dcin"]: Littelfuse MIDI 60 A is 60 A, and Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 carries 30.3 A, so the cable can overheat before the fuse opens. The device's maker gives this fuse with this cable, so the two differ. / warning [electrical-eu.size-t3-b] on ["f_in"] ["dcin"]: Littelfuse MIDI 60 A only opens reliably well above 60 A, and Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 would need 62.1 A of capacity to survive that, where it has 30.3 A. The device's maker gives this fuse with this cable, so the two differ.
- ok: no warning or error on device-cable-table at dcin/orion, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- error [electrical-eu.size-t1] on [] ["dcin"]: Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 carries 51.7 A, and a 6 mm² cable here carries 30.3 A.
- error [electrical-eu.size-t3-a] on ["f_in"] ["dcin"]: Littelfuse MIDI 60 A is 60 A, and Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 carries 30.3 A, so the cable can overheat before the fuse opens. The device's maker gives this fuse with this cable, so the two differ.
- warning [electrical-eu.size-t3-b] on ["f_in"] ["dcin"]: Littelfuse MIDI 60 A only opens reliably well above 60 A, and Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 would need 62.1 A of capacity to survive that, where it has 30.3 A. The device's maker gives this fuse with this cable, so the two differ.
- not-verified [electrical-eu.elec-alt-01] on ["alt","orion"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","dcin","fan"]: Not verified for 4: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","st_n"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t3-c] on [] ["st_n"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.

### adversarial.feeder-hidden-by-scenario (adversarial, 3/4)

A fault hidden by what's on: only the fan runs, and all three loads share one 1.5 mm² feeder

- ok: error on cable-current-capacity at feeder, giving 12.63 ± 1 A -> error [electrical-eu.size-t1] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way carries 12.6 A, and a 1.5 mm² cable here carries 9.5 A.
- ok: error (or warning) on fuse-under-load at f_feed/feeder, giving 12.63 ± 1 A -> warning [electrical-eu.size-t3-c] on ["f_feed"] ["feeder"]: Littelfuse ATO 7.5 A is 7.5 A against 12.6 A of design current, and 15.8 A would leave the usual margin.
- ok: current on feeder within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t2-h -> warning [electrical-eu.size-t2-h] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way loses 0.807 V, 6.7 % of the system voltage, above the 0.8 V limit.

All findings:

- error [electrical-eu.size-t1] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way carries 12.6 A, and a 1.5 mm² cable here carries 9.5 A.
- warning [electrical-eu.size-t2-h] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way loses 0.807 V, 6.7 % of the system voltage, above the 0.8 V limit.
- warning [electrical-eu.size-t3-c] on ["f_feed"] ["feeder"]: Littelfuse ATO 7.5 A is 7.5 A against 12.6 A of design current, and 15.8 A would leave the usual margin.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","fr","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","fr","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan","fr","pump"] []: Not verified for 3: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_feed","f_fr","f_pp","mainf"] []: Not verified for 5: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","fr","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan","fr","pp"]: Not verified for 3: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","fr","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan","fr","pp"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- info [electrical-eu.elec-vdrop-02] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way loses 0.807 V, above the 0.3 V a maker advises as a good aim.

### adversarial.strong-pump-right-heater (adversarial, 0/2)

Looks wrong: 3.8 bar on a boiler. This one is rated 7 bar

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on heater-pressure at boiler, and not 'not verified' -> not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- WRONG READING: worstPressure on boiler.cold-in within 3.6..4 -> no reading

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler","pump"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","man","tank","tap"] ["fill","w3","w4","w5","w6"]: Not verified for 9: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-06] on ["boiler"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["boiler"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["boiler"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### adversarial.bms-bypassed (adversarial, 1/2)

Looks right: the BMS is drawn and wired to the cells. The fan is on the bus before it

- NOT VERIFIED WHERE AN ANSWER EXISTS: warning (or error) on bms at bat/bms/fan -> not-verified [electrical-eu.elec-lfp-03] on ["bat"] []: Not verified for 1: a BMS is wired to this battery, and whether it controls the loads and chargers can't be seen in the drawing.
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-lfp-03] on ["bat"] []: Not verified for 1: a BMS is wired to this battery, and whether it controls the loads and chargers can't be seen in the drawing.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["bm1","bm2"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["bm1","bm2"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["bm1","bm2"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### adversarial.check-valve-backwards (adversarial, 2/2)

Looks right: a one-way valve after the pump. It's fitted backwards, so no water passes

- ok: warning (or error) on check-valve-direction at check -> warning [water-eu.wat-m-21] on ["check"] []: Check valve 3/4" NPT has the feed on its outlet side, so it holds the water back.
- ok: current on pp within 6..8 -> 7.000

All findings:

- warning [water-eu.wat-m-21] on ["check"] []: Check valve 3/4" NPT has the feed on its outlet side, so it holds the water back.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["check","inlet_w","tank"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3","w4"]: Not verified for 5: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4"]: Not verified for 5: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4"]: Not verified for 5: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### adversarial.low-pump-still-over-therme (adversarial, 1/2)

Looks right: the smallest pump in the catalog, 1.37 bar. The Therme allows 1.2

- ok: error on heater-pressure at boiler, giving 1.5 ± 0.1 bar -> error [water-eu.wat-m-01] on ["boiler"] []: SHURflo 4009 Trail King II can reach 1.5 bar at Truma Therme, above its 1.2 bar limit.
- WRONG READING: worstPressure on boiler.cold-in within 1.3..1.6 -> no reading

All findings:

- error [water-eu.wat-m-01] on ["boiler"] []: SHURflo 4009 Trail King II can reach 1.5 bar at Truma Therme, above its 1.2 bar limit.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: a hose's temperature ratings aren't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank"] ["fill","w3","w4","w5","w6"]: Not verified for 7: a hose's pressure rating at this temperature isn't stated; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-06] on ["boiler"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["boiler"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3","w5","w6"]: Not verified for 6: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["boiler"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose is clear or garden hose isn't stated.
- info [electrical-eu.size-t3-c] on ["f_pp"] ["pp"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_pp"] ["ret"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### half-drawn.inverter-no-ac-yet (half-drawn, 9/12)

An inverter whose AC side and earth aren't drawn yet, on a cable far too thin

- SEVERITY TOO LOW: error on device-cable-table at dc/inv, giving 70 ± 0.5 mm² -> warning [electrical-eu.size-t5] on ["inv"] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 is 16 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.
- ok: error on cable-current-capacity at dc, giving 90 ± 15 A -> error [electrical-eu.size-t1] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 carries 147.1 A, and a 16 mm² cable here carries 90 A.
- ok: error on fuse-over-cable at dc/f_inv, giving 90 ± 15 A -> error [electrical-eu.size-t3-a] on ["f_inv"] ["dc"]: Littelfuse MEGA 200 A is 200 A, and Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 carries 90 A, so the cable can overheat before the fuse opens.
- ok: no warning or error on rcd-missing at inv -> quiet
- ok: no warning or error on inverter-bonding at inv -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- ok: inv.ac-out-l is listed as not connected -> listed
- ok: inv.ac-out-n is listed as not connected -> listed
- ok: inv.pe is listed as not connected -> listed
- ok: inv.ac-in-l is listed as not connected -> listed
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- FALSE ALARM: nothing from electrical-eu.size-t2-h -> warning [electrical-eu.size-t2-h] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 loses 1.04 V, 8.7 % of the system voltage, above the 0.3 V limit.

All findings:

- error [electrical-eu.size-t1] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 carries 147.1 A, and a 16 mm² cable here carries 90 A.
- error [electrical-eu.size-t3-a] on ["f_inv"] ["dc"]: Littelfuse MEGA 200 A is 200 A, and Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 carries 90 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- warning [electrical-eu.size-t2-h] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 loses 1.04 V, 8.7 % of the system voltage, above the 0.3 V limit.
- warning [electrical-eu.size-t3-b] on ["f_inv"] ["dc"]: Littelfuse MEGA 200 A only opens reliably well above 200 A, and Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 would need 186.2 A of capacity to survive that, where it has 90 A.
- warning [electrical-eu.size-t5] on ["inv"] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 is 16 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_inv","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc","fan"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["dc","fan"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-vdrop-02] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 loses 1.04 V, above the 0.3 V a maker advises as a good aim.

### half-drawn.pump-not-finished (half-drawn, 5/5)

A pump with no outlet or power yet, on a suction hose too thin for it

- ok: error (or warning) on pipe-bore at w2/pump, giving 13 ± 0.5 mm -> warning [water-eu.wat-m-13] on [] ["w2"]: SHURflo 4008 Revolution asks for 13 mm inner bore, and this hose has 10 mm.
- ok: no warning or error on load-current at pump -> quiet
- ok: pump.out is listed as not connected -> listed
- ok: pump.pos is listed as not connected -> listed
- ok: pump.neg is listed as not connected -> listed

All findings:

- warning [water-eu.wat-m-13] on [] ["w2"]: SHURflo 4008 Revolution asks for 13 mm inner bore, and this hose has 10 mm.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["mainf"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-t1] on [] ["feed","feed2","ret"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["feed","feed2","ret"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["feed","feed2"]: Not verified for 2: a device's current isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank"] ["fill"]: Not verified for 3: a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["tank"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2"]: Not verified for 3: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2"]: Not verified for 3: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### half-drawn.no-return-yet (half-drawn, 3/3)

A fan with its positive drawn and no return yet, under a 40 A fuse

- ok: error on fuse-over-cable at fan/f_fan, giving 9.57 ± 1.5 A -> error [electrical-eu.size-t3-a] on ["f_fan"] ["fan"]: Littelfuse ATO 40 A is 40 A, and Littelfuse ATO 40 A to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- ok: no warning or error on polarity at fan -> quiet
- ok: fan.neg is listed as not connected -> listed

All findings:

- error [electrical-eu.size-t3-a] on ["f_fan"] ["fan"]: Littelfuse ATO 40 A is 40 A, and Littelfuse ATO 40 A to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["f_fan"] ["fan"]: Littelfuse ATO 40 A only opens reliably well above 40 A, and Littelfuse ATO 40 A to Maxxair Maxxfan would need 37.2 A of capacity to survive that, where it has 9.5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan"]: Not verified for 1: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["feed","feed2","ret"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["feed","feed2","ret"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["feed","feed2"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["fan"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### half-drawn.controller-placed-only (half-drawn, 5/5)

A controller placed with nothing on it, in a system with a real series fault

- ok: error on series-limit at batA/batB, giving 2 ± 1 in series -> error [electrical-eu.elec-ser-01] on ["batA"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1. / error [electrical-eu.elec-ser-01] on ["batB"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1.
- ok: no warning or error on device-fuse-range at mppt -> quiet
- ok: current on fr within 1.4..2 -> 1.670
- ok: mppt.bat-pos is listed as not connected -> listed
- ok: mppt.pv-pos is listed as not connected -> listed

All findings:

- error [electrical-eu.elec-ser-01] on ["batA"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1.
- error [electrical-eu.elec-ser-01] on ["batB"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### half-drawn.tap-without-supply (half-drawn, 6/6)

A tap with no supply yet, and a sink draining into the fresh tank

- ok: error on cross-connection at w_t/tank/trap -> error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches Out, which carries grey, with no safety device between them.
- ok: no warning or error on trap at sink/w_s -> quiet
- ok: tap.cold is listed as not connected -> listed
- ok: tap.hot is listed as not connected -> listed
- ok: tank.pickup is listed as not connected -> listed
- ok: grey.inlet is listed as not connected -> listed

All findings:

- error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches Out, which carries grey, with no safety device between them.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["w_s","w_t"]: Not verified for 4: a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_s","w_t"]: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### good.two-loads (known-good, 4/4)

12 V fan and fridge on a lithium battery

- ok: no warning or error on fuse-over-cable at fan/f_fan, and not 'not verified' -> quiet
- ok: no warning or error on voltage-drop at fr, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- ok: current on fr within 2.9..3.8 -> 3.330

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","fr"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","fr"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan","fr"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_fr","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","fr"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan","fr"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","fr"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan","fr"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.

### good.agm-monitor (known-good, 3/3)

AGM battery, fan and a Cerbo with its display

- ok: no warning or error on fuse-over-cable at fan/f_fan, and not 'not verified' -> quiet
- ok: no warning or error on main-switch at bat/mainf/sw, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["bat"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-dis-01] on ["bat"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01-other] on ["f_c","f_fan","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["cb"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["cb"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["cb"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### good.agm-24v-converter (known-good, 4/6)

24 V AGM string with balancer, a 24 V fridge, and a 12 V fan through a converter

- ok: no warning or error on voltage-mismatch at fan/fr, and not 'not verified' -> quiet
- ok: no warning or error on series-limit at batA/batB -> quiet
- ok: current on fr within 1.4..2 -> 1.670
- WRONG READING: current on fan within 2..2.6 -> 0.000
- ok: voltage on pos.t1 within 23..29 -> 23.981
- WRONG READING: voltage on pos12.t1 within 12.5..14 -> no reading

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["cin","cout","fan","feed","feed2","fr"]: Not verified for 6: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2","fr"]: Not verified for 4: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-dis-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan","fr"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01-other] on ["f_c","f_fan","f_fr","f_o","mainf"] []: Not verified for 5: the battery's short-circuit current isn't published.
- not-verified [electrical-eu.elec-ser-01] on ["batA","batB"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified [electrical-eu.size-d1] on [] ["cin","cout","fan","feed","feed2","fr"]: Not verified for 6: a device's current isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["cin","fan","fr"]: Not verified for 3: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["bal1","bal2","bal3","cin","feed","feed2","link","ret"]: Not verified for 8: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["bal1","bal2","bal3","cin","feed","feed2","link","ret"]: Not verified for 8: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["cin","feed","feed2","ret"]: Not verified for 4: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["cin","cout","fan","feed","feed2","fr"]: Not verified for 6: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["cin","cout","fan","fr"]: Not verified for 4: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### good.solar (known-good, 3/3)

One panel, an isolator, a 100/30 controller with its 40 A fuse

- ok: no warning or error on device-fuse-range at f_mppt/mppt, and not 'not verified' -> quiet
- ok: no warning or error on fuse-over-cable at chg/f_mppt, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["chg","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["chg","fan","pv2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["pv","pv2"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-device-voltage] on ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_mppt","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-02] on ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-04] on ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-4] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-5] on ["panel"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.size-c2] on [] ["pv","pv2"]: Not verified for 2: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["pv","pv2"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["pv","pv2"]: Not verified for 2: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["chg","fan"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["pv","pv2"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.

### good.shore-charger (known-good, 3/3)

Shore inlet, RCD, breaker, and a 30 A charger

- ok: no warning or error on rcd-missing at inlet/rcd1/chg, and not 'not verified' -> quiet
- ok: no warning or error on device-cable-table at cdc/chg, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["cdc","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["acin","acout","cdc","fan"]: Not verified for 4: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_chg","f_fan","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-inv-02] on ["chg"] []: Not verified for 1: the maker's smallest battery for a device isn't stated.
- not-verified [electrical-eu.elec-inv-04] on ["chg"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-inv-05] on ["chg"] []: Not verified for 1: the maker's largest fuse on an AC input isn't stated.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd1"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["cdc","fan"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["acout"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["acout"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t5] on [] ["fan"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### good.alternator-dcdc (known-good, 3/3)

Alternator and starter battery, charging a lithium bank through an Orion XS

- ok: no warning or error on lfp-alternator at alt/bat/dcin, and not 'not verified' -> quiet
- ok: no warning or error on device-fuse-range at f_in/f_out/xs, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-alt-01] on ["alt","xs"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","dcout","earth","st_n"]: Not verified for 6: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.size-t3-c] on ["f_in"] ["dcin"]: Littelfuse MIDI 70 A is 70 A against 59.2 A of design current, and 74 A would leave the usual margin. The device's maker stops at 70 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_in"] ["st_n"]: Littelfuse MIDI 70 A is 70 A against 59.2 A of design current, and 74 A would leave the usual margin. The device's maker stops at 70 A, so that figure stands.

### good.step-up-24v (known-good, 2/3)

A 24 V fridge on its own side of a 12/24 converter

- ok: no warning or error on voltage-mismatch at fr/conv, and not 'not verified' -> quiet
- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on device-cable-table at cin/fr/conv, and not 'not verified' -> not-verified [electrical-eu.size-t5] on [] ["fr"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- ok: current on fr within 1.4..2 -> 1.670

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["cin","feed","feed2","fr"]: Not verified for 4: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_in","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fr"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fr"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### good.cold-water (known-good, 2/6)

Fresh tank, strainer, pump, tap, sink, trap, grey tank and closable outlet

- FALSE ALARM: no warning or error on cross-connection at w_t/tank/trap, and not 'not verified' -> error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- ok: no warning or error on trap at sink/w_t, and not 'not verified' -> quiet
- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on grey-closable at grey/w_d, and not 'not verified' -> not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- WRONG READING: worstPressure on tap.in within 3.6..4 -> no reading
- ok: current on pp within 6..8 -> 7.000
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_g","w_s","w_t"]: Not verified for 10: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### good.hot-water-shore (known-good, 3/7)

Hot and cold, an Isotemp on shore power, drains to a closable outlet

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on heater-pressure at boiler, and not 'not verified' -> not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- ok: no warning or error on component-pressure at man/w4/w5 -> quiet
- ok: no warning or error on rcd-missing at inlet/rcd1/boiler, and not 'not verified' -> quiet
- WRONG READING: worstPressure on boiler.cold-in within 3.6..4 -> no reading
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1] on [] ["acin"]: Shore power inlet, CEE 16 A to ABB F202 A-40/0.03 carries 16 A, and a 2.5 mm² cable here carries 13 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [electrical-eu.size-t1] on [] ["acin"]: Shore power inlet, CEE 16 A to ABB F202 A-40/0.03 carries 16 A, and a 2.5 mm² cable here carries 13 A.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["acin","feed","feed2","heat","pp"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler","pump"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-pe] on ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd1"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","man","tank","tap"] ["fill","w3","w4","w5","w6"]: Not verified for 9: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-06] on ["boiler"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["boiler"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w6","w_d","w_g","w_s","w_t"]: Not verified for 13: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["boiler"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6","w_d","w_g"]: Not verified for 9: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6","w_d","w_g"]: Not verified for 9: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### good.gas-cooker (known-good, 2/2)

A cylinder, regulator and cooker next to a 12 V fan

- ok: no warning or error on gas-regulator at cooker/cyl/reg -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.gas-notice] on [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.

### good.parallel-bank (known-good, 5/7)

Two lithium batteries in parallel, fused singly, with a BMS and a system cable twice the string's

- ok: no warning or error on string-fuse at batA/batB, and not 'not verified' -> quiet
- ok: no warning or error on system-cable-area at sys/sys2/sys3/sys4, and not 'not verified' -> quiet
- ok: no warning or error on bms at batA/batB/bms, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- ok: current on fr within 2.9..3.8 -> 3.330
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.

All findings:

- error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","fr"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","fr"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan","fr"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["fA","fB","f_fan","f_fr","mainf"] []: Not verified for 5: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","fr"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan","fr"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","fr"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan","fr"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.

### good.whole-van (known-good, 6/13)

A whole van: bank, inverter/charger, shore, alternator, solar, fridge, hot and cold water

- ok: no warning or error on battery-capacity-range at inv, and not 'not verified' -> quiet
- ok: no warning or error on fuse-over-cable at dc/f_inv, and not 'not verified' -> quiet
- ok: no warning or error on cable-current-capacity at dc, and not 'not verified' -> quiet
- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on heater-pressure at heater, and not 'not verified' -> not-verified [water-eu.wat-m-01] on ["heater"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- ok: current on fr within 2.9..3.8 -> 3.330
- ok: current on heat within 2.8..3.8 -> 3.263
- ok: current on pp within 6..8 -> 7.000
- WRONG READING: worstPressure on heater.cold-in within 3.6..4 -> no reading
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 carries 147.1 A, and a 1.5 mm² cable here carries 9.5 A.
- FALSE ALARM: nothing from electrical-eu.size-t2-h -> warning [electrical-eu.size-t2-h] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 loses 11.15 V, 92.9 % of the system voltage, above the 0.8 V limit.
- FALSE ALARM: nothing from electrical-eu.size-t3-c -> warning [electrical-eu.size-t3-c] on ["f_st"] ["st"]: Littelfuse ATO 5 A is 5 A against 116.5 A of design current, and 145.6 A would leave the usual margin.
- FALSE ALARM: nothing from electrical-eu.size-t5 -> warning [electrical-eu.size-t5] on ["inv"] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 is 1.5 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [electrical-eu.size-t1] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 carries 147.1 A, and a 1.5 mm² cable here carries 9.5 A.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-t2-h] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 loses 11.15 V, 92.9 % of the system voltage, above the 0.8 V limit.
- warning [electrical-eu.size-t3-c] on ["f_st"] ["st"]: Littelfuse ATO 5 A is 5 A against 116.5 A of design current, and 145.6 A would leave the usual margin.
- warning [electrical-eu.size-t5] on ["inv"] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 is 1.5 mm², where Victron MultiPlus Compact 12/1600/70-16's maker gives 70 mm² for this length.
- not-verified [electrical-eu.elec-alt-01] on ["alt","xs"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","chg","dc","dcin","dcout","fr","pp","st"]: Not verified for 9: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","acin","acout","alt_n","alt_p","chg","fr","heat","pp","st"]: Not verified for 10: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["pv"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-device-voltage] on ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fr","heater","pump"] []: Not verified for 3: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["fA","fB","f_fr","f_in","f_inv","f_mppt","f_out","f_pp","f_st","mainf"] []: Not verified for 10: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-02] on ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-04] on ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-pv-mb-4] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-5] on ["panel"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd","rcd1"] []: Not verified for 2: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-c2] on [] ["pv"]: Not verified for 1: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fr","pp","st"]: Not verified for 5: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc","fr","pp","st"]: Not verified for 4: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","pv","st_n"]: Not verified for 4: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","dcout","earth","pv","st_n"]: Not verified for 7: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t4] on [] ["acout","heat"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["acout","heat"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","chg","fr","pp"]: Not verified for 5: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","dc","fr","pp","st"]: Not verified for 6: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["pv"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.
- not-verified [water-eu.wat-m-01] on ["heater"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","man","tank","tap"] ["fill","w3","w4","w5","w6"]: Not verified for 9: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-06] on ["heater"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["heater"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-10] on ["heater"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w6","w_d","w_g","w_s","w_t"]: Not verified for 13: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","heater","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["heater"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6","w_d","w_g"]: Not verified for 9: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6","w_d","w_g"]: Not verified for 9: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [electrical-eu.elec-vdrop-02] on [] ["st"]: Littelfuse ATO 5 A to Victron MultiPlus Compact 12/1600/70-16 loses 11.15 V, above the 0.3 V a maker advises as a good aim.
- info [electrical-eu.size-t3-c] on ["f_in"] ["dcin"]: Littelfuse MIDI 70 A is 70 A against 59.2 A of design current, and 74 A would leave the usual margin. The device's maker stops at 70 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_in"] ["st_n"]: Littelfuse MIDI 70 A is 70 A against 59.2 A of design current, and 74 A would leave the usual margin. The device's maker stops at 70 A, so that figure stands.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### missing-data.fuse-no-rating (missing-data, 1/1)

A generic ANL fuse with no rating stated, on a fan's cable

- ok: not verified on fuse-over-cable at fan/f_fan -> not-verified [electrical-eu.size-t3-a] on [] ["fan","ret"]: Not verified for 2: a fuse's rating isn't known.

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-fuse-03] on ["f_fan"] []: Not verified for 1: a fuse's rating isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t3-a] on [] ["fan","ret"]: Not verified for 2: a fuse's rating isn't known.
- not-verified [electrical-eu.size-t4] on [] ["fan","ret"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["fan","ret"]: Not verified for 2: a fuse's rating or the system voltage isn't known.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### missing-data.no-length (missing-data, 1/1)

A fan's cable with no length

- ok: not verified on voltage-drop at fan -> not-verified [electrical-eu.size-t2-h] on [] ["fan"]: Not verified for 1: a length isn't confirmed.

All findings:

- not-verified [core.run-length-unknown] on [] ["fan"]: These routes aren't inside a real-size frame and no length was confirmed, so they aren't in the materials plan.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t2-h] on [] ["fan"]: Not verified for 1: a length isn't confirmed.
- not-verified [electrical-eu.size-t4b] on [] ["fan"]: Not verified for 1: a length isn't confirmed.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### missing-data.lfp-no-short-circuit-figure (missing-data, 1/1)

A lithium battery with a MIDI fuse rated 1000 A to interrupt

- ok: not verified on interrupt-rating at mainf/bat -> not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### missing-data.pump-no-figures (missing-data, 1/2)

A pump that states neither pressure nor current

- ok: not verified on heater-pressure at boiler -> not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump or inlet's pressure isn't known.
- SILENT ON A MISSING FACT: not verified on load-current at pump/pp -> no answer at all

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-dis-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["boiler","pump"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01-other] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published.
- not-verified [electrical-eu.elec-ser-01] on ["batA","batB"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["bal1","bal2","bal3","feed","feed2","link","pp","ret"]: Not verified for 8: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["bal1","bal2","bal3","feed","feed2","link","pp","ret"]: Not verified for 8: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["feed","feed2","pp","ret"]: Not verified for 4: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","man","tank","tap"] ["fill","w3","w4","w5","w6"]: Not verified for 9: a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-06] on ["boiler"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["boiler"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a pump's prime height isn't stated.
- not-verified [water-eu.wat-m-16] on ["pump"] []: Not verified for 1: a pump's liquid temperature limit isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["boiler"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose is clear or garden hose isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### missing-data.panel-no-voc (missing-data, 1/1)

A panel with only a power figure, on a 75 V controller

- ok: not verified on pv-voltage at mppt/panel/pv -> not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["chg","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["chg","fan"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["pv"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-device-voltage] on ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_mppt","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-02] on ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-04] on ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-4] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-5] on ["panel"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.size-c2] on [] ["pv"]: Not verified for 1: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["pv"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["pv"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["chg","fan"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["pv"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.

### missing-data.city-water-unstated (missing-data, 1/1)

City water of unknown pressure on a tap rated 3 bar

- ok: not verified on component-pressure at tap/w3/city -> not-verified [water-eu.wat-m-03] on ["city","man","nrv","tap"] ["w1","w2","w3"]: Not verified for 7: a pump or inlet's pressure isn't known.

All findings:

- not-verified [water-eu.wat-m-03] on ["city","man","nrv","tap"] ["w1","w2","w3"]: Not verified for 7: a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-19] on [] ["w1","w2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["w1","w2","w3"]: Not verified for 3: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["w1","w2","w3"]: Not verified for 3: whether a hose is clear or garden hose isn't stated.

### missing-data.panel-contents-unstated (missing-data, 1/2)

A distribution panel that doesn't say what's in it, after an inverter

- ok: not verified on rcd-missing at panel/inv/heater/heat -> not-verified [electrical-eu.elec-inv-03] on ["inv"] []: Not verified for 1: what a panel holds isn't stated.
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","heat"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-inv-03] on ["inv"] []: Not verified for 1: what a panel holds isn't stated.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["panel"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t6] on [] ["dc"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### missing-data.drain-no-heights (missing-data, 1/2)

A drain with no heights on any port

- ok: not verified on drain-fall at w_t/w_s/sink/grey -> not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["w_d","w_g","w_s","w_t"]: Not verified for 6: a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["w_d","w_g"]: Not verified for 2: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["w_d","w_g"]: Not verified for 2: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.

### missing-data.tank-no-vent-stated (missing-data, 1/1)

A fresh tank that has no vent port and doesn't say it has none

- ok: not verified on tank-vent at tank -> not-verified [water-eu.wat-p-05] on ["tank"] []: Not verified for 1: whether a tank has a vent isn't known.

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","strainer","tank","tap"] ["fill","w1","w2","w3"]: Not verified for 8: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-17] on ["pump"] []: Not verified for 1: the pressure reaching a pump's inlet isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3"]: Not verified for 4: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-05] on ["tank"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-02] on ["inlet_w"] []: Not verified for 1: whether a tank or valve on the way stops this isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Reimo fresh water tank Ducato 112 l holds about 112 kg of water when full.

### missing-data.cable-type-unstated (missing-data, 0/6)

Battery cable of unstated insulation on a MultiPlus that asks for 90 °C

- VERDICT WITHOUT ITS INPUT: not verified on insulation-temperature at dcA/dcB/inv -> warning [electrical-eu.elec-cbl-01] on ["inv"] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01] on ["inv"] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- FALSE ALARM: nothing from electrical-eu.elec-dis-01 -> warning [electrical-eu.elec-dis-01] on ["bat"] []: Liontron LX 12.8V/200Ah would give 215.1 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1] on [] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A carries 271.6 A, and a 70 mm² cable here carries 225 A. / error [electrical-eu.size-t1] on [] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs carries 271.6 A, and a 70 mm² cable here carries 225 A. / error [electrical-eu.size-t1] on [] ["ret"]: Liontron LX 12.8V/200Ah to Victron Busbar 150A 4P carries 271.6 A, and a 70 mm² cable here carries 225 A.
- FALSE ALARM: nothing from electrical-eu.size-t3-c -> warning [electrical-eu.size-t3-c] on ["mainf"] ["feed"]: Littelfuse MEGA 225 A is 225 A against 215.1 A of design current, and 268.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c] on ["mainf"] ["feed2"]: Littelfuse MEGA 225 A is 225 A against 215.1 A of design current, and 268.8 A would leave the usual margin.
- FALSE ALARM: nothing from electrical-eu.size-t5 -> warning [electrical-eu.size-t5] on ["inv"] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is 70 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 2 × 50 mm² for this length. / warning [electrical-eu.size-t5] on ["inv"] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 70 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 2 × 50 mm² for this length.

All findings:

- error [electrical-eu.size-t1] on [] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A carries 271.6 A, and a 70 mm² cable here carries 225 A.
- error [electrical-eu.size-t1] on [] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs carries 271.6 A, and a 70 mm² cable here carries 225 A.
- error [electrical-eu.size-t1] on [] ["ret"]: Liontron LX 12.8V/200Ah to Victron Busbar 150A 4P carries 271.6 A, and a 70 mm² cable here carries 225 A.
- error [electrical-eu.size-t3-a] on ["f_inv"] ["ret"]: Littelfuse MEGA 400 A is 400 A, and Liontron LX 12.8V/200Ah to Victron Busbar 150A 4P carries 225 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.elec-cbl-01] on ["inv"] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning [electrical-eu.elec-cbl-01] on ["inv"] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning [electrical-eu.elec-dis-01] on ["bat"] []: Liontron LX 12.8V/200Ah would give 215.1 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- warning [electrical-eu.elec-fuse-03] on ["f_inv"] ["dcA"]: Littelfuse MEGA 400 A at 400 A is rated for short circuits only, so it doesn't protect against overload.
- warning [electrical-eu.elec-inv-02] on ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- warning [electrical-eu.size-t3-b] on ["f_inv"] ["ret"]: Littelfuse MEGA 400 A only opens reliably well above 400 A, and Liontron LX 12.8V/200Ah to Victron Busbar 150A 4P would need 372.4 A of capacity to survive that, where it has 225 A.
- warning [electrical-eu.size-t3-c] on ["mainf"] ["feed"]: Littelfuse MEGA 225 A is 225 A against 215.1 A of design current, and 268.8 A would leave the usual margin.
- warning [electrical-eu.size-t3-c] on ["mainf"] ["feed2"]: Littelfuse MEGA 225 A is 225 A against 215.1 A of design current, and 268.8 A would leave the usual margin.
- warning [electrical-eu.size-t5] on ["inv"] ["feed"]: Littelfuse MEGA 225 A to Victron Battery Switch 275A is 70 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 2 × 50 mm² for this length.
- warning [electrical-eu.size-t5] on ["inv"] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 70 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 2 × 50 mm² for this length.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dcA","dcB"]: Not verified for 2: a cable's temperature class isn't known.
- not-verified [electrical-eu.elec-cbl-04] on [] ["dcA","dcB"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-c2] on [] ["dcA","dcB"]: Not verified for 2: a cable's type isn't known.
- not-verified [electrical-eu.size-t3-a] on [] ["dcA","dcB"]: Not verified for 2: a fuse only falls short going by what's assumed here.
- not-verified [electrical-eu.size-t6] on [] ["dcA","dcB"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["dcA","dcB"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.

### coord-branch.with (with, 2/2)

A 40 A blade fuse on a fan's 1.5 mm² cable

- ok: error on fuse-over-cable at fan/f_fan, giving 9.57 ± 1.5 A -> error [electrical-eu.size-t3-a] on ["f_fan"] ["fan"]: Littelfuse ATO 40 A is 40 A, and Littelfuse ATO 40 A to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- error [electrical-eu.size-t3-a] on ["f_fan"] ["fan"]: Littelfuse ATO 40 A is 40 A, and Littelfuse ATO 40 A to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["f_fan"] ["fan"]: Littelfuse ATO 40 A only opens reliably well above 40 A, and Littelfuse ATO 40 A to Maxxair Maxxfan would need 37.2 A of capacity to survive that, where it has 9.5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### coord-branch.without (without, 2/2)

A 40 A blade fuse on a fan's 1.5 mm² cable (without the fault)

- ok: no warning or error on fuse-over-cable at fan/f_fan, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### hot-bundled.with (with, 3/3)

A fridge cable is fine alone, but is in a 60 °C bundle of six

- ok: error on cable-current-capacity at fr, giving 3.13 ± 0.5 A -> error [electrical-eu.size-t1] on [] ["fr"]: Littelfuse ATO 5 A to Kissmann KB 43 carries 3.3 A, and a 1.5 mm² cable here carries 3.1 A.
- ok: error on fuse-over-cable at fr/f_fr, giving 3.13 ± 0.5 A -> error [electrical-eu.size-t3-a] on ["f_fr"] ["fr"]: Littelfuse ATO 5 A is 5 A, and Littelfuse ATO 5 A to Kissmann KB 43 carries 3.1 A, so the cable can overheat before the fuse opens.
- ok: current on fr within 2.9..3.8 -> 3.330

All findings:

- error [electrical-eu.size-t1] on [] ["fr"]: Littelfuse ATO 5 A to Kissmann KB 43 carries 3.3 A, and a 1.5 mm² cable here carries 3.1 A.
- error [electrical-eu.size-t3-a] on ["f_fr"] ["fr"]: Littelfuse ATO 5 A is 5 A, and Littelfuse ATO 5 A to Kissmann KB 43 carries 3.1 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["f_fr"] ["fr"]: Littelfuse ATO 5 A only opens reliably well above 5 A, and Littelfuse ATO 5 A to Kissmann KB 43 would need 4.7 A of capacity to survive that, where it has 3.1 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### hot-bundled.without (without, 3/3)

A fridge cable is fine alone, but is in a 60 °C bundle of six (without the fault)

- ok: no warning or error on cable-current-capacity at fr, and not 'not verified' -> quiet
- ok: no warning or error on fuse-over-cable at fr/f_fr, and not 'not verified' -> quiet
- ok: current on fr within 2.9..3.8 -> 3.330

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### long-thin.with (with, 3/3)

A fridge 12 m away on 1.5 mm²

- ok: warning on voltage-drop at fr, giving 1.06 ± 0.3 V -> warning [electrical-eu.size-t2-h] on [] ["fr"]: Littelfuse ATO 5 A to Kissmann KB 43 loses 1.163 V, 9.7 % of the system voltage, above the 0.8 V limit.
- ok: voltageDrop on fr within 0.85..1.35 -> 1.105
- ok: current on fr within 2.9..3.8 -> 3.330

All findings:

- warning [electrical-eu.size-t2-h] on [] ["fr"]: Littelfuse ATO 5 A to Kissmann KB 43 loses 1.163 V, 9.7 % of the system voltage, above the 0.8 V limit.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-vdrop-02] on [] ["fr"]: Littelfuse ATO 5 A to Kissmann KB 43 loses 1.163 V, above the 0.3 V a maker advises as a good aim.

### long-thin.without (without, 3/3)

A fridge 12 m away on 1.5 mm² (without the fault)

- ok: no warning or error on voltage-drop at fr, and not 'not verified' -> quiet
- ok: voltageDrop on fr within 0.2..0.36 -> 0.274
- ok: current on fr within 2.9..3.8 -> 3.330

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### parallel-no-string-fuses.with (with, 2/3)

Two lithium batteries in parallel share one fuse

- ok: warning (or error) on string-fuse at batA/batB -> error [electrical-eu.elec-par-01] on ["batA"] []: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them. / error [electrical-eu.elec-par-01] on ["batB"] []: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 125 A.

All findings:

- error [electrical-eu.elec-par-01] on ["batA"] []: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them.
- error [electrical-eu.elec-par-01] on ["batB"] []: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 125 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### parallel-no-string-fuses.without (without, 2/4)

Two lithium batteries in parallel share one fuse (without the fault)

- ok: no warning or error on string-fuse at batA/batB, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.

All findings:

- error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A carries 142.9 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MEGA 125 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["fA","fB","f_fan","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### system-cable-area.with (with, 2/4)

The cable after a parallel bank is no bigger than one string's

- ok: warning on system-cable-area at sys/sys2/sys3/sys4, giving 70 ± 0.5 mm² -> warning [electrical-eu.elec-par-02] on [] ["sys"]: Victron Busbar 250A 4P to Littelfuse MIDI 80 A is 35 mm², where the strings together ask for 70 mm². / warning [electrical-eu.elec-par-02] on [] ["sys2"]: Littelfuse MIDI 80 A to Battery management system is 35 mm², where the strings together ask for 70 mm². / warning [electrical-eu.elec-par-02] on [] ["sys3"]: Battery management system to Victron Battery Switch 275A is 35 mm², where the strings together ask for 70 mm². / warning [electrical-eu.elec-par-02] on [] ["sys4"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 35 mm², where the strings together ask for 70 mm².
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A carries 95.3 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A would need 165.5 A of capacity to survive that, where it has 95.3 A.

All findings:

- error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A carries 95.3 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.elec-par-02] on [] ["sys"]: Victron Busbar 250A 4P to Littelfuse MIDI 80 A is 35 mm², where the strings together ask for 70 mm².
- warning [electrical-eu.elec-par-02] on [] ["sys2"]: Littelfuse MIDI 80 A to Battery management system is 35 mm², where the strings together ask for 70 mm².
- warning [electrical-eu.elec-par-02] on [] ["sys3"]: Battery management system to Victron Battery Switch 275A is 35 mm², where the strings together ask for 70 mm².
- warning [electrical-eu.elec-par-02] on [] ["sys4"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 35 mm², where the strings together ask for 70 mm².
- warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A would need 165.5 A of capacity to survive that, where it has 95.3 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["fA","fB","f_fan","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### system-cable-area.without (without, 2/4)

The cable after a parallel bank is no bigger than one string's (without the fault)

- ok: no warning or error on system-cable-area at sys/sys2/sys3/sys4, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A carries 142.9 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A would need 165.5 A of capacity to survive that, where it has 142.9 A.

All findings:

- error [electrical-eu.size-t3-a] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A is 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A carries 142.9 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["fA","fB"] ["sys"]: Littelfuse MIDI 80 A, Littelfuse MIDI 80 A only opens reliably well above 160 A, and Victron Busbar 250A 4P to Littelfuse MIDI 80 A would need 165.5 A of capacity to survive that, where it has 142.9 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["fA","fB","f_fan","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","sys","sys2","sys3","sys4"]: Not verified for 5: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### series-over-limit.with (with, 2/2)

Two batteries whose maker allows no series string, in series

- ok: error on series-limit at batA/batB, giving 2 ± 1 in series -> error [electrical-eu.elec-ser-01] on ["batA"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1. / error [electrical-eu.elec-ser-01] on ["batB"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1.
- ok: current on fr within 1.4..2 -> 1.670

All findings:

- error [electrical-eu.elec-ser-01] on ["batA"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1.
- error [electrical-eu.elec-ser-01] on ["batB"] []: Liontron LX 12.8V/200Ah is in a string of 2, and its maker gives 1.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["bal1","bal2","bal3"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["bal1","bal2","bal3"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### series-over-limit.without (without, 2/2)

Two batteries whose maker allows no series string, in series (without the fault)

- ok: no warning or error on series-limit at batA/batB -> quiet
- ok: current on fr within 1.4..2 -> 1.670

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-dis-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01-other] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published.
- not-verified [electrical-eu.elec-ser-01] on ["batA","batB"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["bal1","bal2","bal3"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["bal1","bal2","bal3"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","fr"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### midpoint-tap.with (with, 1/1)

A fridge fed from the middle of a 24 V string

- ok: warning (or error) on midpoint-tap at fr/f_fr/batA/batB -> error [electrical-eu.elec-ser-02-forbidden] on ["fr"] []: Kissmann KB 43 connects between two batteries of the 2S1P bank, which this battery's maker says not to do.

All findings:

- error [electrical-eu.elec-ser-02-forbidden] on ["fr"] []: Kissmann KB 43 connects between two batteries of the 2S1P bank, which this battery's maker says not to do.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fr","link"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fr","link"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fr","link"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["feed","feed0","feed2"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["feed","feed0","feed2"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t3-c] on [] ["feed","feed0","feed2"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["fr","link"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### midpoint-tap.without (without, 2/2)

A fridge fed from the middle of a 24 V string (without the fault)

- ok: no warning or error on midpoint-tap at fr/f_fr/batA/batB, and not 'not verified' -> quiet
- ok: current on fr within 1.4..2 -> 1.670

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed0","feed2","fr"]: Not verified for 4: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed0","feed2","fr"]: Not verified for 4: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fr"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fr","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed0","feed2","fr"]: Not verified for 4: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fr"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed0","feed2","fr"]: Not verified for 4: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fr"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### charger-bank-range.with (with, 2/3)

A charger whose maker caps the bank at 260 Ah on 400 Ah

- ok: warning on battery-capacity-range at vcc, giving 260 ± 1 Ah -> warning [electrical-eu.elec-inv-02-largest] on ["vcc"] []: Votronic VCC 1212-30 is on 400 Ah, and its maker gives up to 260 Ah.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-par-02 -> warning [electrical-eu.elec-par-02] on [] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 35 mm², where the strings together ask for 70 mm².

All findings:

- warning [electrical-eu.elec-inv-02-largest] on ["vcc"] []: Votronic VCC 1212-30 is on 400 Ah, and its maker gives up to 260 Ah.
- warning [electrical-eu.elec-par-02] on [] ["feed2"]: Victron Battery Switch 275A to Busbar with red base, 6 studs is 35 mm², where the strings together ask for 70 mm².
- not-verified [electrical-eu.elec-alt-01] on ["alt","vcc"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf","mainf2"] []: Not verified for 5: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","st_n"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.size-t3-c] on ["f_in"] ["dcin"]: Littelfuse MIDI 50 A is 50 A against 48 A of design current, and 60 A would leave the usual margin. The device's maker stops at 50 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_in"] ["st_n"]: Littelfuse MIDI 50 A is 50 A against 48 A of design current, and 60 A would leave the usual margin. The device's maker stops at 50 A, so that figure stands.

### charger-bank-range.without (without, 2/2)

A charger whose maker caps the bank at 260 Ah on 400 Ah (without the fault)

- ok: no warning or error on battery-capacity-range at vcc, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-alt-01] on ["alt","vcc"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","st_n"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.size-t3-c] on ["f_in"] ["dcin"]: Littelfuse MIDI 50 A is 50 A against 48 A of design current, and 60 A would leave the usual margin. The device's maker stops at 50 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_in"] ["st_n"]: Littelfuse MIDI 50 A is 50 A against 48 A of design current, and 60 A would leave the usual margin. The device's maker stops at 50 A, so that figure stands.

### mppt-fuse-range.with (with, 2/2)

A 60 A fuse on a controller whose maker says 35-40 A

- ok: error on device-fuse-range at f_mppt/mppt, giving 40 ± 0.5 A -> error [electrical-eu.size-f4] on ["mppt"] ["chg"]: Victron SmartSolar MPPT 100/30 has a 60 A fuse where its maker gives 40 A.
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- error [electrical-eu.size-f4] on ["mppt"] ["chg"]: Victron SmartSolar MPPT 100/30 has a 60 A fuse where its maker gives 40 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["chg","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["pv"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-device-voltage] on ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_mppt","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-02] on ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-04] on ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-4] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-5] on ["panel"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.size-c2] on [] ["pv"]: Not verified for 1: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["pv"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["pv"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["chg","fan"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["pv"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.

### mppt-fuse-range.without (without, 2/2)

A 60 A fuse on a controller whose maker says 35-40 A (without the fault)

- ok: no warning or error on device-fuse-range at f_mppt/mppt, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["chg","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["pv"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-device-voltage] on ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_mppt","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-pv-01] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-02] on ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified [electrical-eu.elec-pv-04] on ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-4] on ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.elec-std-pv-mb-5] on ["panel"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified [electrical-eu.size-c2] on [] ["pv"]: Not verified for 1: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["pv"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["pv"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["chg","fan"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["pv"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.

### polarity-through-fuse.with (with, 1/1)

A fan's two wires crossed at the far end

- ok: warning (or error) on polarity at fan -> error [electrical-eu.elec-reversed-polarity] on ["fan"] []: Maxxair Maxxfan sees 12.8 V the wrong way round.

All findings:

- error [electrical-eu.elec-reversed-polarity] on ["fan"] []: Maxxair Maxxfan sees 12.8 V the wrong way round.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### polarity-through-fuse.without (without, 2/2)

A fan's two wires crossed at the far end (without the fault)

- ok: no warning or error on polarity at fan, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### no-rcd-on-inverter.with (with, 2/3)

An inverter feeds a socket circuit with no RCD

- ok: warning (or error) on rcd-missing at inv/heater/mcb/heat -> error [electrical-eu.elec-inv-03] on ["inv"] []: Victron MultiPlus Compact 12/1600/70-16's AC output reaches a load with no rcd in series.
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- error [electrical-eu.elec-inv-03] on ["inv"] []: Victron MultiPlus Compact 12/1600/70-16's AC output reaches a load with no rcd in series.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["heat"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t6] on [] ["dc"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### no-rcd-on-inverter.without (without, 2/3)

An inverter feeds a socket circuit with no RCD (without the fault)

- ok: no warning or error on rcd-missing at inv/heater/mcb/heat, and not 'not verified' -> quiet
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","heat"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t6] on [] ["dc"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### inverter-not-bonded.with (with, 2/3)

The AC side is drawn in full, and the inverter's case isn't bonded

- ok: warning (or error) on inverter-bonding at inv -> error [electrical-eu.elec-inv-04] on ["inv"] []: Victron MultiPlus Compact 12/1600/70-16's earth port has no connection.
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- error [electrical-eu.elec-inv-04] on ["inv"] []: Victron MultiPlus Compact 12/1600/70-16's earth port has no connection.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","heat"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t6] on [] ["dc"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### inverter-not-bonded.without (without, 2/3)

The AC side is drawn in full, and the inverter's case isn't bonded (without the fault)

- ok: no warning or error on inverter-bonding at inv, and not 'not verified' -> quiet
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","heat"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t6] on [] ["dc"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### floating-neutral.with (with, 2/3)

An inverter with no internal neutral link, an RCD after it, and no link drawn

- ok: warning (or error) on neutral-earth-link at inv/rcd -> error [electrical-eu.elec-inv-07] on ["inv","rcd"] []: Victron Phoenix Inverter 12/800 VE.Direct has no link between neutral and earth, so ABB F202 A-40/0.03 can't trip on a fault to earth.
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- error [electrical-eu.elec-inv-07] on ["inv","rcd"] []: Victron Phoenix Inverter 12/800 VE.Direct has no link between neutral and earth, so ABB F202 A-40/0.03 can't trip on a fault to earth.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","heat"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-inv-02] on ["inv"] []: Not verified for 1: the maker's smallest battery for a device isn't stated.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.

### floating-neutral.without (without, 2/3)

An inverter with no internal neutral link, an RCD after it, and no link drawn (without the fault)

- ok: no warning or error on neutral-earth-link at inv/rcd, and not 'not verified' -> quiet
- ok: current on heat within 2.8..3.8 -> 3.263
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["ac0","heat","nlink"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_inv","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-inv-02] on ["inv"] []: Not verified for 1: the maker's smallest battery for a device isn't stated.
- not-verified [electrical-eu.elec-std-pe] on ["heater"] []: Not verified for 1: this part has no earth port marked.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t2-h] on [] ["ac0","heat","nlink"]: Not verified for 3: the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t4] on [] ["heat"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["heat"]: Not verified for 1: a fuse's 5 s opening current isn't published.

### ac-in-breaker-limit.with (with, 2/3)

A 32 A breaker before an inverter/charger limited to 16 A

- ok: error on ac-input-protection at mcb1/inv, giving 16 ± 0.5 A -> error [electrical-eu.elec-inv-05] on ["mcb1"] []: ABB S201-C32 is 32 A, and the inverter's maker gives 16 A.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- error [electrical-eu.elec-inv-05] on ["mcb1"] []: ABB S201-C32 is 32 A, and the inverter's maker gives 16 A.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["acin","acout","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_inv","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd1"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc","fan"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["acout"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["acout"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t5] on [] ["fan"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["dc","fan"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.

### ac-in-breaker-limit.without (without, 2/3)

A 32 A breaker before an inverter/charger limited to 16 A (without the fault)

- ok: no warning or error on ac-input-protection at mcb1/inv, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dc","fan"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["acin","acout","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_inv","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-std-rcd-residual] on ["rcd1"] []: Not verified for 1: what an RCD trips at isn't stated.
- not-verified [electrical-eu.size-d1] on [] ["fan"]: Not verified for 1: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dc","fan"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t4] on [] ["acout"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified [electrical-eu.size-t4b] on [] ["acout"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified [electrical-eu.size-t5] on [] ["fan"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["dc","fan"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.

### orion-cable-table.with (with, 1/2)

10 mm² over 5 m on an Orion whose table asks for 16 mm²

- SEVERITY TOO LOW: error on device-cable-table at dcin/orion, giving 16 ± 0.5 mm² -> warning [electrical-eu.size-t5] on ["orion"] ["dcin"]: Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 is 10 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 16 mm² for this length.
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- warning [electrical-eu.size-t5] on ["orion"] ["dcin"]: Littelfuse MIDI 60 A to Victron Orion-Tr Smart 12/12-30 is 10 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 16 mm² for this length.
- not-verified [electrical-eu.elec-alt-01] on ["alt","orion"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","st_n"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t3-c] on [] ["st_n"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.

### orion-cable-table.without (without, 2/2)

10 mm² over 5 m on an Orion whose table asks for 16 mm² (without the fault)

- ok: no warning or error on device-cable-table at dcin/orion, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-alt-01] on ["alt","orion"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","st_n"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t3-c] on [] ["st_n"]: Not verified for 1: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.

### shared-inverter-fuse.with (with, 2/4)

Two inverters behind one big fuse

- SEVERITY ABOVE THE SOURCE: warning on shared-inverter-fuse at f_invA/invA/invB -> error [electrical-eu.elec-fuse-05] on ["f_invA","invA","invB"] []: Littelfuse MEGA 200 A protects 2 inverters, and each should have its own.
- ok: error on fuse-over-cable at dcA/dcB/f_invA, giving 115 ± 15 A -> error [electrical-eu.size-t3-a] on ["f_invA"] ["dcA"]: Littelfuse MEGA 200 A is 200 A, and Littelfuse MEGA 200 A to Victron Phoenix Inverter 12/800 VE.Direct carries 115 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a] on ["f_invA"] ["dcB"]: Littelfuse MEGA 200 A is 200 A, and Littelfuse MEGA 200 A to Victron Phoenix Inverter 12/800 VE.Direct carries 115 A, so the cable can overheat before the fuse opens.
- ok: voltage on pos.t1 within 11..15 -> 12.800
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- error [electrical-eu.elec-fuse-05] on ["f_invA","invA","invB"] []: Littelfuse MEGA 200 A protects 2 inverters, and each should have its own.
- error [electrical-eu.size-t3-a] on ["f_invA"] ["dcA"]: Littelfuse MEGA 200 A is 200 A, and Littelfuse MEGA 200 A to Victron Phoenix Inverter 12/800 VE.Direct carries 115 A, so the cable can overheat before the fuse opens.
- error [electrical-eu.size-t3-a] on ["f_invA"] ["dcB"]: Littelfuse MEGA 200 A is 200 A, and Littelfuse MEGA 200 A to Victron Phoenix Inverter 12/800 VE.Direct carries 115 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- warning [electrical-eu.size-t3-b] on ["f_invA"] ["dcA"]: Littelfuse MEGA 200 A only opens reliably well above 200 A, and Littelfuse MEGA 200 A to Victron Phoenix Inverter 12/800 VE.Direct would need 186.2 A of capacity to survive that, where it has 115 A.
- warning [electrical-eu.size-t3-b] on ["f_invA"] ["dcB"]: Littelfuse MEGA 200 A only opens reliably well above 200 A, and Littelfuse MEGA 200 A to Victron Phoenix Inverter 12/800 VE.Direct would need 186.2 A of capacity to survive that, where it has 115 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dcA","dcB"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-fuse-01] on ["f_invA","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-inv-02] on ["invA","invB"] []: Not verified for 2: the maker's smallest battery for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dcA","dcB"]: Not verified for 2: the maker's fuse for a device isn't stated.

### shared-inverter-fuse.without (without, 3/4)

Two inverters behind one big fuse (without the fault)

- ok: no warning or error on shared-inverter-fuse at f_invA/invA/invB, and not 'not verified' -> quiet
- ok: no warning or error on fuse-over-cable at dcA/dcB/f_invA, and not 'not verified' -> quiet
- ok: voltage on pos.t1 within 11..15 -> 12.800
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 225 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["dcA","dcB"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-fuse-01] on ["f_invA","f_invB","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-inv-02] on ["invA","invB"] []: Not verified for 2: the maker's smallest battery for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["dcA","dcB"]: Not verified for 2: the maker's fuse for a device isn't stated.

### no-main-switch.with (with, 1/2)

A house system with no main isolating switch

- SEVERITY TOO LOW: error on main-switch at bat/mainf/pos/feed -> warning [electrical-eu.elec-std-main] on ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way. A publisher's summary of DIN VDE 0100-721 asks for a main isolating switch. The clause itself wasn't read, and whether it reaches a 12 V battery isn't known.
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- warning [electrical-eu.elec-std-main] on ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way. A publisher's summary of DIN VDE 0100-721 asks for a main isolating switch. The clause itself wasn't read, and whether it reaches a 12 V battery isn't known.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### no-main-switch.without (without, 2/2)

A house system with no main isolating switch (without the fault)

- ok: no warning or error on main-switch at bat/mainf/pos/feed, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### fuse-far-from-battery.with (with, 2/2)

The main fuse is 2 m along an open cable from the battery

- ok: warning on fuse-distance at tofuse/mainf, giving 2000 ± 5 mm -> warning [electrical-eu.size-f5] on ["mainf"] ["tofuse"]: Liontron LX 12.8V/150Ah to Littelfuse MIDI 80 A has its fuse 2000 mm from the battery, against the 175 mm these marine sources give.
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- warning [electrical-eu.size-f5] on ["mainf"] ["tofuse"]: Liontron LX 12.8V/150Ah to Littelfuse MIDI 80 A has its fuse 2000 mm from the battery, against the 175 mm these marine sources give.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2","tofuse"]: Not verified for 4: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["tofuse"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-c2] on [] ["tofuse"]: Not verified for 1: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2","tofuse"]: Not verified for 4: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2","tofuse"]: Not verified for 4: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["tofuse"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.

### fuse-far-from-battery.without (without, 2/2)

The main fuse is 2 m along an open cable from the battery (without the fault)

- ok: no warning or error on fuse-distance at tofuse/mainf, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2","tofuse"]: Not verified for 4: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-cbl-04] on [] ["tofuse"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-c2] on [] ["tofuse"]: Not verified for 1: a cable's type isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2","tofuse"]: Not verified for 4: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2","tofuse"]: Not verified for 4: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-t7-t] on [] ["tofuse"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.

### upstream-fuse-only.with (with, 2/3)

A fan's thin cable has only the 80 A main fuse behind it

- ok: error on branch-unprotected at fan, giving 80 ± 1 A -> error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.size-t4b -> warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.

All findings:

- error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A is 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan carries 9.5 A, so the cable can overheat before the fuse opens.
- warning [electrical-eu.size-t3-b] on ["mainf"] ["fan"]: Littelfuse MIDI 80 A only opens reliably well above 80 A, and Busbar with red base, 6 studs to Maxxair Maxxfan would need 82.8 A of capacity to survive that, where it has 9.5 A.
- warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["mainf"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### upstream-fuse-only.without (without, 2/2)

A fan's thin cable has only the 80 A main fuse behind it (without the fault)

- ok: no warning or error on branch-unprotected at fan, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### short-circuit-only-fuse.with (with, 2/3)

A MIDI 150 A is the only fuse on a feeder that could overload

- ok: warning (or error) on short-circuit-only-fuse at mainf -> warning [electrical-eu.elec-fuse-03] on ["mainf"] ["feed"]: Littelfuse MIDI 150 A at 150 A is rated for short circuits only, so it doesn't protect against overload.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 150 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 150 A.
- warning [electrical-eu.elec-fuse-03] on ["mainf"] ["feed"]: Littelfuse MIDI 150 A at 150 A is rated for short circuits only, so it doesn't protect against overload.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### short-circuit-only-fuse.without (without, 2/3)

A MIDI 150 A is the only fuse on a feeder that could overload (without the fault)

- ok: no warning or error on short-circuit-only-fuse at mainf, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 125 A.

All findings:

- warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's largest fuse is 125 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan"]: Not verified for 1: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### alternator-direct-lfp.with (with, 2/5)

A lithium bank on the alternator with no DC-DC between

- ok: warning on lfp-alternator at alt/bat/dcin -> warning [electrical-eu.elec-alt-02] on ["alt"] []: Vehicle alternator 12 V shares a network with a lithium bank, with no DC-DC charger or current-limiting BMS between them.
- ok: current on fan within 2..2.6 -> 2.300
- FALSE ALARM: nothing from electrical-eu.elec-bank-chemistry -> warning [electrical-eu.elec-bank-chemistry] on ["bat","start"] []: EFB starter battery 12V 90Ah and Liontron LX 12.8V/200Ah are one bank of lead-acid and lfp. One charger voltage can't suit them all, and a maker's manual asks for one model per bank where it can be.
- FALSE ALARM: nothing from electrical-eu.elec-bank-mismatch -> error [electrical-eu.elec-bank-mismatch] on ["bat","start"] []: Liontron LX 12.8V/200Ah and EFB starter battery 12V 90Ah join 12.8 V to 12 V directly.
- FALSE ALARM: nothing from electrical-eu.elec-earth-02 -> warning [electrical-eu.elec-earth-02] on [] ["dcin"]: Littelfuse MIDI 70 A to Busbar with red base, 6 studs is 16 mm², which carries 77.9 A, and the bank's largest fuse is 80 A.

All findings:

- error [electrical-eu.elec-bank-mismatch] on ["bat","start"] []: Liontron LX 12.8V/200Ah and EFB starter battery 12V 90Ah join 12.8 V to 12 V directly.
- warning [electrical-eu.elec-alt-02] on ["alt"] []: Vehicle alternator 12 V shares a network with a lithium bank, with no DC-DC charger or current-limiting BMS between them.
- warning [electrical-eu.elec-bank-chemistry] on ["bat","start"] []: EFB starter battery 12V 90Ah and Liontron LX 12.8V/200Ah are one bank of lead-acid and lfp. One charger voltage can't suit them all, and a maker's manual asks for one model per bank where it can be.
- warning [electrical-eu.elec-earth-02] on [] ["dcin"]: Littelfuse MIDI 70 A to Busbar with red base, 6 studs is 16 mm², which carries 77.9 A, and the bank's largest fuse is 80 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","fan"]: Not verified for 4: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["bat"] []: Not verified for 1: what a device on this bank draws or feeds isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.elec-par-04] on ["bat"] []: Not verified for 1: a bank is taken off at several points, so how evenly its strings share can't be read.
- not-verified [electrical-eu.size-f4] on [] ["alt_p","fan"]: Not verified for 2: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","dcin","earth","feed","feed2","ret","st_n"]: Not verified for 8: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","earth","feed","feed2","ret","st_n"]: Not verified for 8: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t3-c] on [] ["alt_p","dcin","earth","feed","feed2","ret","st_n"]: Not verified for 7: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","dcin","fan"]: Not verified for 4: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.
- not-verified [electrical-eu.size-d1] on [] ["dcin","fan"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.

### alternator-direct-lfp.without (without, 2/2)

A lithium bank on the alternator with no DC-DC between (without the fault)

- ok: no warning or error on lfp-alternator at alt/bat/dcin, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-alt-01] on ["alt","xs"] []: Not verified for 2: an alternator's current isn't stated.
- not-verified [electrical-eu.elec-cbl-01] on [] ["alt_n","alt_p","dcin","dcout","fan"]: Not verified for 5: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_fan","f_in","f_out","mainf"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["dcin","dcout","fan"]: Not verified for 3: the lowest battery voltage isn't known; the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["alt_n","alt_p","st_n"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["alt_n","alt_p","dcin","dcout","earth","st_n"]: Not verified for 6: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified [electrical-eu.size-t5] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["alt_n","alt_p","fan"]: Not verified for 3: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.size-t3-c] on ["f_in"] ["dcin"]: Littelfuse MIDI 70 A is 70 A against 59.2 A of design current, and 74 A would leave the usual margin. The device's maker stops at 70 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_in"] ["st_n"]: Littelfuse MIDI 70 A is 70 A against 59.2 A of design current, and 74 A would leave the usual margin. The device's maker stops at 70 A, so that figure stands.

### fan-on-24v.with (with, 1/1)

A 12 V fan on a 24 V bank, through a string that hides it

- ok: warning (or error) on voltage-mismatch at fan, giving 24 ± 3 V -> error [electrical-eu.elec-device-voltage] on ["fan"] []: Maxxair Maxxfan takes 12 V nominal and this network is 24 V.

All findings:

- error [electrical-eu.elec-device-voltage] on ["fan"] []: Maxxair Maxxfan takes 12 V nominal and this network is 24 V.
- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-dis-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01-other] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published.
- not-verified [electrical-eu.elec-ser-01] on ["batA","batB"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t1] on [] ["bal1","bal2","bal3"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t2-h] on [] ["bal1","bal2","bal3"]: Not verified for 3: a device's current isn't known.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- info [electrical-eu.elec-std-12v] on ["batA","batB"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

### fan-on-24v.without (without, 2/2)

A 12 V fan on a 24 V bank, through a string that hides it (without the fault)

- ok: no warning or error on voltage-mismatch at fan, and not 'not verified' -> quiet
- ok: current on fan within 2..2.6 -> 2.300

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-chg-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-dis-01] on ["batB"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["fan"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01-other] on ["f_fan","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published.
- not-verified [electrical-eu.size-d1] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["fan"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["fan","feed","feed2"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["fan"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.

### combi-pressure.with (with, 1/3)

A 3.8 bar pump into a Combi limited to 2.8 bar, through check valve and FrostControl

- ok: error on heater-pressure at boiler, giving 3.93 ± 0.2 bar -> error [water-eu.wat-m-01] on ["boiler"] []: SHURflo 4008 Revolution can reach 3.93 bar at Truma Combi D, above its 2.8 bar limit.
- WRONG READING: worstPressure on boiler.cold-in within 3.7..4.1 -> no reading
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-m-01] on ["boiler"] []: SHURflo 4008 Revolution can reach 3.93 bar at Truma Combi D, above its 2.8 bar limit.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler","pump"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["bh"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["check","drain2","frost","inlet_w","tank","tap"] ["fill","w3","w4","w5","w5a","w5b","w5c","w6"]: Not verified for 14: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g","w_s","w_t"]: Not verified for 16: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### combi-pressure.without (without, 1/4)

A 3.8 bar pump into a Combi limited to 2.8 bar, through check valve and FrostControl (without the fault)

- ok: no warning or error on heater-pressure at boiler, and not 'not verified' -> quiet
- WRONG READING: worstPressure on boiler.cold-in within 1.3..1.6 -> no reading
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["bh"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["check","drain2","frost","inlet_w","tank","tap"] ["fill","w3","w4","w5","w5a","w5b","w5c","w6"]: Not verified for 14: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g","w_s","w_t"]: Not verified for 16: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### tap-pressure.with (with, 1/2)

A 3.8 bar pump on a tap rated 3 bar

- ok: error on component-pressure at tap/w4/w6, giving 3.8 ± 0.25 bar -> error [water-eu.wat-m-03] on ["tap"] []: SEAFLO 42 Series SFDP1-030-055-42 can reach 3.8 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.
- WRONG READING: worstPressure on tap.cold-in within 3.6..4 -> no reading

All findings:

- error [water-eu.wat-m-03] on ["tap"] []: SEAFLO 42 Series SFDP1-030-055-42 can reach 3.8 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler","pump"] []: Not verified for 2: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","man","tank"] ["fill","w3","w4","w5","w6"]: Not verified for 8: a hose's pressure rating at this temperature isn't stated; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- not-verified [water-eu.wat-m-06] on ["boiler"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["boiler"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3","w5","w6"]: Not verified for 6: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["boiler"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### tap-pressure.without (without, 0/2)

A 3.8 bar pump on a tap rated 3 bar (without the fault)

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on component-pressure at tap/w4/w6, and not 'not verified' -> not-verified [water-eu.wat-m-03] on ["inlet_w","tank"] ["fill","w3","w4","w5","w6"]: Not verified for 7: a hose's pressure rating at this temperature isn't stated; a pump or inlet's pressure isn't known.
- WRONG READING: worstPressure on tap.cold-in within 1.3..1.6 -> no reading

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank"] ["fill","w3","w4","w5","w6"]: Not verified for 7: a hose's pressure rating at this temperature isn't stated; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-06] on ["boiler"] []: Not verified for 1: a boiler's word on a one-way valve isn't stated.
- not-verified [water-eu.wat-m-07] on ["boiler"] []: Not verified for 1: whether a boiler needs a drain valve isn't stated.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3","w5","w6"]: Not verified for 6: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-07] on ["boiler"] []: Not verified for 1: whether a pump or valve holds water back isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w6"]: Not verified for 7: whether a hose is clear or garden hose isn't stated.
- info [electrical-eu.size-t3-c] on ["f_pp"] ["pp"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
- info [electrical-eu.size-t3-c] on ["f_pp"] ["ret"]: Littelfuse ATO 5 A is 5 A against 4.1 A of design current, and 5.2 A would leave the usual margin. The device's maker stops at 5 A, so that figure stands.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### no-drain-valve.with (with, 1/3)

A Truma boiler that asks for a drain valve, without one

- ok: error on drain-valve at boiler -> error [water-eu.wat-m-07] on ["boiler"] []: Truma Boiler Gas/Electric's cold feed has no safety or drain valve, which its maker requires.
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-m-07] on ["boiler"] []: Truma Boiler Gas/Electric's cold feed has no safety or drain valve, which its maker requires.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [gas-diesel.gas-notice] on [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: a hose's temperature ratings aren't stated.
- not-verified [water-eu.wat-m-03] on ["check","inlet_w","tank","tap"] ["fill","w3","w4","w5","w5a","w6"]: Not verified for 10: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w5a","w6","w_d","w_g","w_s","w_t"]: Not verified for 14: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w5a","w6","w_d","w_g"]: Not verified for 10: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w5a","w6","w_d","w_g"]: Not verified for 10: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### no-drain-valve.without (without, 1/4)

A Truma boiler that asks for a drain valve, without one (without the fault)

- ok: no warning or error on drain-valve at boiler, and not 'not verified' -> quiet
- WRONG READING: worstPressure on boiler.cold-in within 1.3..1.6 -> no reading
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [gas-diesel.gas-notice] on [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: a hose's temperature ratings aren't stated.
- not-verified [water-eu.wat-m-03] on ["check","drain2","frost","inlet_w","tank","tap"] ["fill","w3","w4","w5","w5a","w5b","w5c","w6"]: Not verified for 14: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g","w_s","w_t"]: Not verified for 16: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### grey-into-fresh.with (with, 1/2)

The sink's waste, through its trap, into the fresh tank's vent

- ok: error on cross-connection at w_t/tank/trap -> error [water-eu.wat-s-01] on ["inlet_w","trap"] []: To system reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["inlet_w","trap"] []: To system reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["pump","trap"] []: IN reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["pump","trap"] []: IN reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","trap"] []: IN reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","trap"] []: IN reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","trap"] []: OUT reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","trap"] []: OUT reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches Out, which carries grey, with no safety device between them.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["inlet_w","sink"] []: To system reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["inlet_w","sink"] []: To system reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["pump","sink"] []: IN reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["pump","sink"] []: IN reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: IN reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: IN reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: OUT reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["strainer","sink"] []: OUT reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["inlet_w","sink"] []: To system reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["inlet_w","sink"] []: To system reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["inlet_w","trap"] []: To system reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["inlet_w","trap"] []: To system reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["pump","sink"] []: IN reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["pump","sink"] []: IN reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["pump","trap"] []: IN reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["pump","trap"] []: IN reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","sink"] []: IN reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","sink"] []: IN reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","trap"] []: IN reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","trap"] []: IN reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","sink"] []: OUT reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","sink"] []: OUT reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","trap"] []: OUT reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["strainer","trap"] []: OUT reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Fill reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Fill reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","sink"] []: Pickup reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tank","trap"] []: Pickup reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_g","w_s","w_t"]: Not verified for 10: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### grey-into-fresh.without (without, 0/3)

The sink's waste, through its trap, into the fresh tank's vent (without the fault)

- FALSE ALARM: no warning or error on cross-connection at w_t/tank/trap, and not 'not verified' -> error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- WRONG READING: worstPressure on tap.in within 3.6..4 -> no reading
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_g","w_s","w_t"]: Not verified for 10: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### no-trap.with (with, 1/2)

A sink straight into the grey tank

- ok: warning on trap at sink/w_t -> warning [water-eu.wat-s-09] on ["sink"] []: Kitchen sink drains to its tank with no trap on the way.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- warning [water-eu.wat-s-09] on ["sink"] []: Kitchen sink drains to its tank with no trap on the way.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_g","w_t"]: Not verified for 9: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_t"]: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### no-trap.without (without, 1/3)

A sink straight into the grey tank (without the fault)

- ok: no warning or error on trap at sink/w_t, and not 'not verified' -> quiet
- WRONG READING: worstPressure on tap.in within 3.6..4 -> no reading
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_g","w_s","w_t"]: Not verified for 10: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### strainer-after-pump.with (with, 1/2)

The strainer is drawn, on the wrong side of the pump

- MISSED WARNING: warning on strainer at pump -> no finding on this topic
- ok: current on pp within 6..7.5 -> 6.800

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w2","w3"]: Not verified for 6: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on [] ["w1","w2"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3"]: Not verified for 4: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w1","w2","w3"]: Not verified for 3: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### strainer-after-pump.without (without, 2/2)

The strainer is drawn, on the wrong side of the pump (without the fault)

- ok: no warning or error on strainer at pump, and not 'not verified' -> quiet
- ok: current on pp within 6..7.5 -> 6.800

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3"]: Not verified for 4: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w1","w2","w3"]: Not verified for 3: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### pipe-bore.with (with, 2/2)

10 mm hose at a pump that asks for 13 mm

- ok: error (or warning) on pipe-bore at w2/w3/pump, giving 13 ± 0.5 mm -> warning [water-eu.wat-m-13] on [] ["w2"]: SHURflo 4008 Revolution asks for 13 mm inner bore, and this hose has 10 mm. / warning [water-eu.wat-m-13] on [] ["w3"]: SHURflo 4008 Revolution asks for 13 mm inner bore, and this hose has 10 mm.
- ok: current on pp within 6..7.5 -> 6.800

All findings:

- warning [water-eu.wat-m-13] on [] ["w2"]: SHURflo 4008 Revolution asks for 13 mm inner bore, and this hose has 10 mm.
- warning [water-eu.wat-m-13] on [] ["w3"]: SHURflo 4008 Revolution asks for 13 mm inner bore, and this hose has 10 mm.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### pipe-bore.without (without, 2/2)

10 mm hose at a pump that asks for 13 mm (without the fault)

- ok: no warning or error on pipe-bore at w2/w3/pump -> quiet
- ok: current on pp within 6..7.5 -> 6.800

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w1","w2","w3"]: Not verified for 4: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w1","w2","w3"]: Not verified for 3: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### mains-no-reducer.with (with, 0/3)

A city water line into the Combi's cold manifold with no reducer

- NOT VERIFIED WHERE AN ANSWER EXISTS: error on mains-reducer at city/boiler/w_c -> not-verified [water-eu.wat-m-02] on ["city"] []: Not verified for 1: what a water source is and what pressure it gives isn't stated.
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["bh"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-02] on ["city"] []: Not verified for 1: what a water source is and what pressure it gives isn't stated.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["check","city","drain2","frost","man","nrv","tap"] ["w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_c2"]: Not verified for 16: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_c2","w_d","w_g","w_s","w_t"]: Not verified for 17: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_c2","w_d","w_g"]: Not verified for 13: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_c2","w_d","w_g"]: Not verified for 13: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### mains-no-reducer.without (without, 1/4)

A city water line into the Combi's cold manifold with no reducer (without the fault)

- ok: no warning or error on mains-reducer at city/boiler/w_c -> quiet
- WRONG READING: worstPressure on boiler.cold-in within 1.3..1.6 -> no reading
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["bh"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-02] on ["city"] []: Not verified for 1: what a water source is and what pressure it gives isn't stated.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["check","city","drain2","frost","tank","tap"] ["w3","w4","w5","w5a","w5b","w5c","w6","w_c"]: Not verified for 14: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_d","w_g","w_s","w_t"]: Not verified for 16: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-s-02] on ["city"] []: Not verified for 1: what a water source is and what pressure it gives isn't stated.
- not-verified [water-eu.wat-s-03] on [] ["w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_d","w_g"]: Not verified for 12: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_c","w_d","w_g"]: Not verified for 12: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### accumulator-suction-side.with (with, 1/2)

An accumulator on the pump's suction side

- MISSED WARNING: warning on accumulator-side at acc -> no finding on this topic
- ok: current on pp within 6..8 -> 7.000

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-18] on ["acc"] []: Not verified for 1: a pre-charge or a pump's restart pressure isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w0","w1","w2","w3"]: Not verified for 5: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w0","w1","w2","w3"]: Not verified for 5: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w0","w1","w2","w3"]: Not verified for 5: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### accumulator-suction-side.without (without, 2/2)

An accumulator on the pump's suction side (without the fault)

- ok: no warning or error on accumulator-side at acc, and not 'not verified' -> quiet
- ok: current on pp within 6..8 -> 7.000

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["acc","inlet_w","tank","tap"] ["fill","w0","w3"]: Not verified for 7: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-18] on ["acc"] []: Not verified for 1: a pre-charge or a pump's restart pressure isn't known.
- not-verified [water-eu.wat-m-19] on [] ["fill","w0","w1","w2","w3"]: Not verified for 5: a hose's inner or outer diameter isn't stated; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-06] on ["tank","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w0","w1","w2","w3"]: Not verified for 5: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w0","w1","w2","w3"]: Not verified for 5: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### frost-drain-into-grey.with (with, 0/3)

FrostControl's drain led into the grey tank and not outside

- MISSED WARNING: warning on frost-drain-outside at frost/w5c -> no finding on this topic
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Cold in reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Cold in reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Cold in reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Cold in reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Frost drain reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Frost drain reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Frost drain reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Frost drain reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Hot out reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","sink"] []: Hot out reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Hot out reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["boiler","trap"] []: Hot out reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Cold in reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Cold in reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Cold in reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Cold in reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Drain reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: Drain reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Drain reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: Drain reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: To heater reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","sink"] []: To heater reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: To heater reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["frost","trap"] []: To heater reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","sink"] []: Hot reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","sink"] []: Hot reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","trap"] []: Hot reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["tap","trap"] []: Hot reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Cold in reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","sink"] []: Cold in reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","sink"] []: Cold in reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","trap"] []: Cold in reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","trap"] []: Cold in reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Frost drain reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","sink"] []: Frost drain reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","sink"] []: Frost drain reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","trap"] []: Frost drain reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","trap"] []: Frost drain reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","grey"] []: Hot out reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","sink"] []: Hot out reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","sink"] []: Hot out reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","trap"] []: Hot out reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["boiler","trap"] []: Hot out reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: Cold in reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","sink"] []: Cold in reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","sink"] []: Cold in reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","trap"] []: Cold in reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","trap"] []: Cold in reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: Drain reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","sink"] []: Drain reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","sink"] []: Drain reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","trap"] []: Drain reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","trap"] []: Drain reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","grey"] []: To heater reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","sink"] []: To heater reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","sink"] []: To heater reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","trap"] []: To heater reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["frost","trap"] []: To heater reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","grey"] []: Hot reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","sink"] []: Hot reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","sink"] []: Hot reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","trap"] []: Hot reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["tap","trap"] []: Hot reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["bh"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["check","drain","frost","grey","inlet_w","sink","tank","tap","trap","valve"] ["fill","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g","w_s","w_t"]: Not verified for 22: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g","w_s","w_t"]: Not verified for 16: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w5c","w_d","w_g","w_s","w_t"]: Not verified for 5: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-08] on ["grey"] []: Not verified for 1: a tank's capacity isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### frost-drain-into-grey.without (without, 1/4)

FrostControl's drain led into the grey tank and not outside (without the fault)

- ok: no warning or error on frost-drain-outside at frost/w5c, and not 'not verified' -> quiet
- WRONG READING: worstPressure on boiler.cold-in within 1.3..1.6 -> no reading
- FALSE ALARM: nothing from electrical-eu.size-f4-value -> warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Drain, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 1, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 2, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Drain, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 1, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet 2, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["bh","pp"]: Not verified for 2: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["bh","pp"]: Not verified for 2: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["boiler"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_bh","f_pp","mainf"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["bh","pp"]: Not verified for 2: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["bh"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["bh","pp"]: Not verified for 2: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["bh","pp"]: Not verified for 2: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified [water-eu.wat-m-03-t] on [] ["w6"]: Not verified for 1: how hot the water here gets, or the hose, isn't known.
- not-verified [water-eu.wat-m-03] on ["check","drain2","frost","inlet_w","tank","tap"] ["fill","w3","w4","w5","w5a","w5b","w5c","w6"]: Not verified for 14: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-10] on ["boiler"] []: Not verified for 1: whether a boiler needs switched taps isn't stated.
- not-verified [water-eu.wat-m-13] on [] ["w2","w3"]: Not verified for 2: a hose's bore isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g","w_s","w_t"]: Not verified for 16: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["boiler","grey","tank","tap"] []: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-08] on ["grey"] []: Not verified for 1: a tank's capacity isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w4","w5","w5a","w5b","w5c","w6","w_d","w_g"]: Not verified for 12: whether a hose is clear or garden hose isn't stated.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### heater-fuse.with (with, 2/2)

A 40 A fuse on a diesel heater that names 25 A

- ok: warning (or error) on device-fuse-limit at f_h/heater, giving 25 ± 0.5 A -> error [electrical-eu.size-f4-required] on ["heater","f_h"] ["heat"]: Autoterm Air 2D diesel heater has a 40 A fuse where its maker allows only 25 A. / warning [electrical-eu.size-f4-value] on ["heater"] ["heat"]: Autoterm Air 2D diesel heater has a 40 A fuse where its maker gives 25 A.
- ok: current on heat within 1.8..3 -> 2.272

All findings:

- error [electrical-eu.size-f4-required] on ["heater","f_h"] ["heat"]: Autoterm Air 2D diesel heater has a 40 A fuse where its maker allows only 25 A.
- warning [electrical-eu.size-f4-value] on ["heater"] ["heat"]: Autoterm Air 2D diesel heater has a 40 A fuse where its maker gives 25 A.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-device-voltage] on ["heater"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_h","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["heat"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.

### heater-fuse.without (without, 2/2)

A 40 A fuse on a diesel heater that names 25 A (without the fault)

- ok: no warning or error on device-fuse-limit at f_h/heater, and not 'not verified' -> quiet
- ok: current on heat within 1.8..3 -> 2.273

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-device-voltage] on ["heater"] []: Not verified for 1: a device's voltage isn't known.
- not-verified [electrical-eu.elec-emc-01] on ["heater"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_h","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","heat"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["heat"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [gas-diesel.diesel-notice] on [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.

### cooker-no-regulator.with (with, 1/1)

A cooker on cylinder pressure

- ok: error on gas-regulator at cooker/cyl/g1 -> error [gas-diesel.gas-regulator] on ["cooker","cyl"] []: Gas cooker, 2 burner is fed from LPG cylinder with no regulator on the way.

All findings:

- error [gas-diesel.gas-regulator] on ["cooker","cyl"] []: Gas cooker, 2 burner is fed from LPG cylinder with no regulator on the way.
- not-verified [gas-diesel.gas-notice] on [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.

### cooker-no-regulator.without (without, 1/1)

A cooker on cylinder pressure (without the fault)

- ok: no warning or error on gas-regulator at cooker/cyl/g1 -> quiet

All findings:

- not-verified [gas-diesel.gas-notice] on [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.

### grey-no-closable-outlet.with (with, 0/1)

A grey tank that drains straight out with nothing to close

- NOT VERIFIED WHERE AN ANSWER EXISTS: warning (or info) on grey-closable at grey/w_d -> not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.

All findings:

- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_s","w_t"]: Not verified for 9: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_s","w_t"]: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3"]: Not verified for 4: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

### grey-no-closable-outlet.without (without, 0/3)

A grey tank that drains straight out with nothing to close (without the fault)

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on grey-closable at grey/w_d, and not 'not verified' -> not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- WRONG READING: worstPressure on tap.in within 3.6..4 -> no reading
- FALSE ALARM: nothing from water-eu.wat-s-01 -> error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them. / error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.

All findings:

- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: A reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: A reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: A reaches Out, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Inlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","grey"] []: B reaches Outlet, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches From tap, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","sink"] []: B reaches Waste, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches In, which carries grey, with no safety device between them.
- error [water-eu.wat-s-01] on ["valve","trap"] []: B reaches Out, which carries grey, with no safety device between them.
- not-verified [electrical-eu.elec-cbl-01] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable temperature class isn't stated.
- not-verified [electrical-eu.elec-cbl-03] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's word on closed conduit isn't stated.
- not-verified [electrical-eu.elec-emc-01] on ["pump"] []: Not verified for 1: whether it carries a vehicle EMC mark isn't known.
- not-verified [electrical-eu.elec-fuse-01] on ["f_pp","mainf"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified [electrical-eu.size-d1] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's lowest voltage for a device isn't stated.
- not-verified [electrical-eu.size-f4] on [] ["pp"]: Not verified for 1: the maker's fuse for a device isn't stated.
- not-verified [electrical-eu.size-t5] on [] ["feed","feed2","pp"]: Not verified for 3: the maker's cable sizes for a device aren't stated.
- not-verified [electrical-eu.size-t6] on [] ["pp"]: Not verified for 1: the maker's largest cable for a terminal isn't stated.
- not-verified [water-eu.wat-m-03] on ["inlet_w","tank","tap"] ["fill","w3"]: Not verified for 5: a hose's pressure rating at this temperature isn't stated; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified [water-eu.wat-m-13] on ["pump"] []: Not verified for 1: a pump's smallest hose bore isn't stated.
- not-verified [water-eu.wat-m-14] on ["pump"] []: Not verified for 1: a pump's shortest flexible hose isn't stated.
- not-verified [water-eu.wat-m-15] on ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified [water-eu.wat-m-19] on ["sink","tap"] ["fill","w1","w2","w3","w_d","w_g","w_s","w_t"]: Not verified for 10: a hose's inner or outer diameter isn't stated; a joined port's family or size isn't known; a port's size or size basis isn't known.
- not-verified [water-eu.wat-m-20] on [] ["w_d","w_g"]: Not verified for 2: a port's or a hose's system isn't known.
- not-verified [water-eu.wat-p-02] on [] ["w_d","w_g","w_s","w_t"]: Not verified for 4: a port's height isn't known.
- not-verified [water-eu.wat-p-04] on ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified [water-eu.wat-p-05] on ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified [water-eu.wat-p-06] on ["grey","tank","tap"] []: Not verified for 3: a port's height isn't known.
- not-verified [water-eu.wat-s-03] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose has a drinking water certificate isn't stated.
- not-verified [water-eu.wat-s-05] on [] ["fill","w1","w2","w3","w_d","w_g"]: Not verified for 6: whether a hose is clear or garden hose isn't stated.
- not-verified [water-eu.wat-s-08] on ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info [water-eu.wat-p-08] on ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info [water-eu.wat-p-08] on ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

