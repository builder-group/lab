# After the gap fixes

Not blind: these cases were read before the checks were fixed, and this run follows further fixes for capability gaps a reading of a real project found. It measures whether those fixes kept this suite's answers, not the checks' standing. Written by the runner. `As committed` judges with the expected answers as first committed. `Corrected` takes out the entries in `corrections.json`. `Second reader` is that with the separate reader's verdicts from `second-read.json`: the corrections it rejected taken back, and what it holds true added, each with source wording. No expected answer was edited. Two topics that were unmapped because no rule existed now name the rules written for them, so those flags can pass in every column.

### All columns

| Measure | As committed, all | Corrected, all | Second reader, all | As committed, with | Corrected, with | Second reader, with | As committed, without | Corrected, without | Second reader, without | As committed, known-good | Corrected, known-good | Second reader, known-good | As committed, adversarial | Corrected, adversarial | Second reader, adversarial | As committed, missing-data | Corrected, missing-data | Second reader, missing-data | As committed, half-drawn | Corrected, half-drawn | Second reader, half-drawn |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 108 | 108 | 108 | 35 | 35 | 35 | 35 | 35 | 35 | 12 | 12 | 12 | 11 | 11 | 11 | 10 | 10 | 10 | 5 | 5 | 5 |
| Systems fully correct | 59 | 104 | 106 | 18 | 32 | 34 | 20 | 35 | 35 | 5 | 11 | 11 | 5 | 11 | 11 | 7 | 10 | 10 | 4 | 5 | 5 |
| Expectations written | 250 | 248 | 248 | 63 | 63 | 63 | 72 | 72 | 72 | 50 | 48 | 48 | 25 | 25 | 25 | 11 | 11 | 11 | 29 | 29 | 29 |
| Expectations correct | 221 | 246 | 247 | 57 | 61 | 62 | 63 | 72 | 72 | 42 | 48 | 48 | 22 | 25 | 25 | 9 | 11 | 11 | 28 | 29 | 29 |
| missed error | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| missed warning | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 3 | 1 | 1 | 2 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 |
| severity above the source | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| not verified where an answer exists | 6 | 0 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | 3 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| false alarm | 43 | 2 | 1 | 15 | 1 | 0 | 11 | 0 | 0 | 2 | 1 | 1 | 7 | 0 | 0 | 6 | 0 | 0 | 2 | 0 | 0 |
| verdict without its input | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| silent on a missing fact | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | 0 |
| wrong reading | 17 | 0 | 0 | 2 | 0 | 0 | 8 | 0 | 0 | 5 | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| same finding without the fault | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| open port not listed | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| of the false alarms, findings no expectation named | 43 | 2 | 1 | 15 | 1 | 0 | 11 | 0 | 0 | 2 | 1 | 1 | 7 | 0 | 0 | 6 | 0 | 0 | 2 | 0 | 0 |
| Not-verified findings, all | 1188 | 1188 | 1188 | 377 | 377 | 377 | 372 | 372 | 372 | 174 | 174 | 174 | 117 | 117 | 117 | 108 | 108 | 108 | 40 | 40 | 40 |

## What true readings alone would score

A checker with no rules: this run's readings and what's not connected, and no finding or suggestion. Read the numbers above against this. A system with no flag or not-verified expectation passes on readings alone, so the fault-side columns and the differential say more than the total.

### No rules, true readings

| Measure | As committed, all | Corrected, all | Second reader, all | Second reader, with | Second reader, without | Second reader, known-good | Second reader, adversarial | Second reader, missing-data | Second reader, half-drawn |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Systems | 108 | 108 | 108 | 35 | 35 | 12 | 11 | 10 | 5 |
| Systems fully correct | 37 | 50 | 50 | 0 | 35 | 12 | 3 | 0 | 0 |
| Expectations written | 250 | 248 | 248 | 63 | 72 | 48 | 25 | 11 | 29 |
| Expectations correct | 169 | 184 | 184 | 26 | 72 | 48 | 16 | 0 | 22 |
| missed error | 29 | 27 | 28 | 17 | 0 | 0 | 5 | 0 | 6 |
| missed warning | 24 | 25 | 24 | 19 | 0 | 0 | 4 | 0 | 1 |
| wrong subject | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity too low | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| severity above the source | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| figure not given | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| not verified where an answer exists | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| false alarm | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| verdict without its input | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| silent on a missing fact | 11 | 12 | 12 | 1 | 0 | 0 | 0 | 11 | 0 |
| wrong reading | 17 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| same finding without the fault | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| open port not listed | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| of the false alarms, findings no expectation named | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Not-verified findings, all | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

## What a person is asked

Questions across the 108 systems: 578. Per system: 5.4 on average, 17 at most. A question is what one answer settles, and the not-verified findings above gather under them.

| Question | Systems asking |
| --- | --- |
| the battery's short-circuit current isn't published | 103 |
| what the devices' makers ask of their cables isn't stated | 101 |
| whether a device carries a vehicle EMC mark isn't stated | 100 |
| how a part's water ports are made and how high they sit isn't stated | 34 |
| what a hose is isn't fully stated | 34 |
| what pressure reaches the parts, and what they take, isn't stated | 32 |
| what a device draws or runs on isn't stated | 26 |
| what a pump's maker asks for isn't stated | 24 |
| what a tank has isn't fully stated | 20 |
| what a battery's sheet says isn't stated | 15 |
| what a boiler's maker asks for isn't stated | 15 |
| what a fuse's sheet says isn't stated | 12 |
| gas-diesel.diesel-notice | 11 |
| the return goes through the chassis, whose resistance can't be known | 10 |
| what the mains parts are isn't stated | 10 |
| the conditions the cables run in aren't stated | 9 |
| what a cable is isn't fully stated | 9 |
| what a solar panel or its controller gives isn't stated | 6 |
| gas-diesel.gas-notice | 5 |
| a fuse's rating isn't known | 1 |
| a length isn't confirmed | 1 |

## Differential, as committed

## Differential score, fault by fault

Pairs: 35. Fully right (found, right subject, right severity, figure given, absent without the fault, and no other error or warning differs between the two): 26.

- Finding appears with the fault: 34
- On the right subject: 34
- At the right severity: 31
- Gives the figure: 35
- Absent without the fault: 35
- No other error or warning differs: 30

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without | Errors and warnings on both | The two differ by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| coord-branch | yes | yes | yes | yes | yes |  |  |  | f_fan: electrical-eu/littelfuse-ato-40a with, electrical-eu/littelfuse-ato-5a without |
| hot-bundled | yes | yes | yes | yes | yes |  |  |  | run only with: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(2.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":60,\"circuitClass\":\"general\",\"circuitsInRoute\":6,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(2.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| long-thin | yes | yes | yes | yes | yes |  |  |  | run only with: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(12.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-6"), Some(12.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| parallel-no-string-fuses | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | fA (electrical-eu/littelfuse-midi-80a) only without; fB (electrical-eu/littelfuse-midi-80a) only without; run only with: strA: batA.b-pos to hub.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: strB: batB.b-pos to hub.t2 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: strA: fA.b to hub.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: strB: fB.b to hub.t2 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only without: batA.b-pos to fA.a; joint only without: batB.b-pos to fB.a |
| system-cable-area | yes | yes | yes | yes | yes |  |  |  | run only with: sys2: mainf.b to bms.battery on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys3: bms.load to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys4: sw.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys: hub.t3 to mainf.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys2: mainf.b to bms.battery on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys3: bms.load to sw.a on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys4: sw.b to pos.t1 on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys: hub.t3 to mainf.a on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| series-over-limit | yes | yes | yes | yes | yes |  |  |  | batA: electrical-eu/liontron-lx-200 with, electrical-eu/victron-agm-super-cycle-12-100 without; batB: electrical-eu/liontron-lx-200 with, electrical-eu/victron-agm-super-cycle-12-100 without |
| midpoint-tap | yes | yes | yes | yes | yes |  |  |  | joint only with: batB.b-neg to f_fr.a; joint only without: pos.t2 to f_fr.a |
| charger-bank-range | yes | yes | yes | yes | yes | warning `electrical-eu.elec-earth-02` [] ["earth"]; warning `electrical-eu.elec-par-02` [] ["feed2"] |  |  | bat2 (electrical-eu/liontron-lx-200) only with; mainf2 (electrical-eu/littelfuse-midi-80a) only with; run only with: feedB: mainf2.b to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: retB: bat2.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only with: bat2.b-pos to mainf2.a |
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
| alternator-direct-lfp | yes | yes | yes | yes | yes | warning `electrical-eu.elec-bank-chemistry` ["bat","start"] [] |  |  | f_out (electrical-eu/littelfuse-midi-70a) only without; xs (electrical-eu/victron-orion-xs-12-12-50) only without; run only with: dcin: f_in.b to pos.t3 on Some("electrical-eu/h07v-k-16"), Some(2.0) m, also [["gnd.bolt", "neg.t3"]], Some("{\"ambient\":40,\"circuitClass\":\"charge\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcin: f_in.b to xs.power-1 on Some("electrical-eu/h07v-k-16"), Some(2.0) m, also [["gnd.bolt", "xs.power-2"]], Some("{\"ambient\":40,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcout: xs.power-3 to f_out.a on Some("electrical-eu/h07v-k-16"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"charge\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); joint only without: f_out.b to pos.t3 |
| fan-on-24v | yes | yes | yes | yes | yes |  |  |  | bal (electrical-eu/battery-balancer) only with; batA (electrical-eu/victron-agm-super-cycle-12-100) only with; run only with: bal1: bal.pos to batB.b-pos on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: bal2: bal.mid to batA.b-pos on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: bal3: bal.neg to batA.b-neg on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: link: batA.b-pos to batB.b-neg on Some("electrical-eu/h07v-k-35"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: ret: batA.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: ret: batB.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| combi-pressure | yes | yes | yes | yes | yes |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] |  | pump: water-eu/shurflo-4008-101-e65 with, water-eu/shurflo-4009-101-b32 without |
| tap-pressure | yes | yes | yes | yes | yes |  |  |  | f_pp: electrical-eu/littelfuse-ato-10a with, electrical-eu/littelfuse-ato-5a without; pump: water-eu/seaflo-sfdp1-030-055-42 with, water-eu/shurflo-4009-101-b32 without |
| no-drain-valve | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] | drain2 (water-eu/drain-outlet) only without; frost (water-eu/truma-frostcontrol) only without; run only with: w5: check.out to boiler.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5: frost.to-heater to boiler.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5b: check.out to frost.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5c: frost.drain to drain2.in on Some("water-eu/barb-hose-10"), Some(0.4) m, also [], None |
| grey-into-fresh | yes | yes | yes | yes | yes |  |  |  | run only with: w_t: trap.out to tank.vent on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None; run only without: w_t: trap.out to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None |
| no-trap | yes | yes | yes | yes | yes |  |  |  | trap (water-eu/sink-trap) only without; run only with: w_t: sink.waste to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.2) m, also [], None; run only without: w_s: sink.waste to trap.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.2) m, also [], None; run only without: w_t: trap.out to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None |
| strainer-after-pump | yes | yes | yes | yes | yes |  |  |  | run only with: w1: tank.pickup to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only with: w2: pump.out to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only with: w3: strainer.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only without: w2: strainer.out to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only without: w3: pump.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None |
| pipe-bore | yes | yes | yes | yes | yes |  |  |  | run only with: w1: tank.pickup to strainer.in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only with: w2: strainer.out to pump.in on Some("water-eu/barb-hose-10"), Some(0.6) m, also [], None; run only with: w3: pump.out to tap.in on Some("water-eu/barb-hose-10"), Some(2.0) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only without: w2: strainer.out to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only without: w3: pump.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None |
| mains-no-reducer | NO | NO | NO | yes | yes |  |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] | nrv (water-eu/check-valve-34-npt) only with; run only with: w_c2: nrv.out to man.in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only with: w_c: city.out to nrv.in on Some("water-eu/barb-hose-10"), Some(3.0) m, also [], None; run only without: w_c: city.out to tank.fill on Some("water-eu/filler-hose-40"), Some(3.0) m, also [], None |
| accumulator-suction-side | yes | yes | yes | yes | yes |  |  |  | run only with: w0: tank.pickup to acc.a on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only with: w1: acc.b to strainer.in on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only with: w3: pump.out to tap.in on Some("water-eu/reliance-hose-12"), Some(2.0) m, also [], None; run only without: w0: pump.out to acc.a on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/reliance-hose-12"), Some(0.5) m, also [], None; run only without: w3: acc.b to tap.in on Some("water-eu/reliance-hose-12"), Some(2.0) m, also [], None |
| frost-drain-into-grey | yes | yes | yes | yes | yes | error `water-eu.wat-s-01` ["boiler","grey","frost"] ["w5","w5c"] |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] | run only with: w5c: frost.drain to grey.in-2 on Some("water-eu/barb-hose-10"), Some(0.8) m, also [], None; run only without: w5c: frost.drain to drain2.in on Some("water-eu/barb-hose-10"), Some(0.4) m, also [], None |
| heater-fuse | yes | yes | yes | yes | yes |  |  |  | f_h: electrical-eu/littelfuse-ato-40a with, electrical-eu/littelfuse-ato-25a without |
| cooker-no-regulator | yes | yes | yes | yes | yes |  |  |  | reg (gas-diesel/lpg-regulator-30-mbar) only without; run only with: g1: cyl.out to cooker.in on Some("gas-diesel/lpg-hose"), Some(1.0) m, also [], None; run only without: g0: cyl.out to reg.in on Some("gas-diesel/lpg-hose"), Some(0.4) m, also [], None; run only without: g1: reg.out to cooker.in on Some("gas-diesel/lpg-pipe"), Some(1.0) m, also [], None |
| grey-no-closable-outlet | yes | yes | yes | yes | yes |  |  |  | valve (water-eu/ball-valve-pex-a) only without; run only with: w_d: grey.outlet to drain.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.8) m, also [], None; run only without: w_d: valve.b to drain.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.5) m, also [], None; run only without: w_g: grey.outlet to valve.a on Some("water-eu/reich-waste-pipe-65160"), Some(0.3) m, also [], None |

## Differential, corrected

## Differential score, fault by fault

Pairs: 34. Fully right (found, right subject, right severity, figure given, absent without the fault, and no other error or warning differs between the two): 31.

- Finding appears with the fault: 34
- On the right subject: 34
- At the right severity: 32
- Gives the figure: 34
- Absent without the fault: 34
- No other error or warning differs: 33

| Pair | Appears | Subject | Severity | Figure | Absent without | Other errors and warnings only with | Other errors and warnings only without | Errors and warnings on both | The two differ by |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| coord-branch | yes | yes | yes | yes | yes |  |  |  | f_fan: electrical-eu/littelfuse-ato-40a with, electrical-eu/littelfuse-ato-5a without |
| hot-bundled | yes | yes | yes | yes | yes |  |  |  | run only with: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(2.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":60,\"circuitClass\":\"general\",\"circuitsInRoute\":6,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(2.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| long-thin | yes | yes | yes | yes | yes |  |  |  | run only with: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-1-5"), Some(12.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fr: f_fr.b to fr.pos on Some("electrical-eu/h07v-k-6"), Some(12.0) m, also [["neg.t2", "fr.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| parallel-no-string-fuses | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | fA (electrical-eu/littelfuse-midi-80a) only without; fB (electrical-eu/littelfuse-midi-80a) only without; run only with: strA: batA.b-pos to hub.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: strB: batB.b-pos to hub.t2 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: strA: fA.b to hub.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: strB: fB.b to hub.t2 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only without: batA.b-pos to fA.a; joint only without: batB.b-pos to fB.a |
| system-cable-area | yes | yes | yes | yes | yes |  |  |  | run only with: sys2: mainf.b to bms.battery on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys3: bms.load to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys4: sw.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: sys: hub.t3 to mainf.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys2: mainf.b to bms.battery on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys3: bms.load to sw.a on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys4: sw.b to pos.t1 on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: sys: hub.t3 to mainf.a on Some("electrical-eu/h07v-k-70"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| series-over-limit | yes | yes | yes | yes | yes |  |  |  | batA: electrical-eu/liontron-lx-200 with, electrical-eu/victron-agm-super-cycle-12-100 without; batB: electrical-eu/liontron-lx-200 with, electrical-eu/victron-agm-super-cycle-12-100 without |
| midpoint-tap | yes | yes | yes | yes | yes |  |  |  | joint only with: batB.b-neg to f_fr.a; joint only without: pos.t2 to f_fr.a |
| charger-bank-range | yes | yes | yes | yes | yes |  |  |  | bat2 (electrical-eu/liontron-lx-200) only with; mainf2 (electrical-eu/littelfuse-midi-80a) only with; run only with: feedB: mainf2.b to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: retB: bat2.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only with: bat2.b-pos to mainf2.a |
| mppt-fuse-range | yes | yes | yes | yes | yes |  |  |  | f_mppt: electrical-eu/littelfuse-midi-60a with, electrical-eu/littelfuse-midi-40a without |
| polarity-through-fuse | yes | yes | yes | yes | yes |  |  |  | run only with: fan: f_fan.b to fan.neg on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.pos"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fan: f_fan.b to fan.pos on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| no-rcd-on-inverter | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | rcd (electrical-eu/abb-f202-a-40-30) only without; run only with: heat: mcb.out-l to heater.mains-l on Some("electrical-eu/h07v-k-2-5"), Some(2.0) m, also [["inv.ac-out-n", "heater.mains-n"]], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: ac0: inv.ac-out-l to rcd.l-in on Some("electrical-eu/h07v-k-2-5"), Some(0.5) m, also [["inv.ac-out-n", "rcd.n-in"]], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: heat: mcb.out-l to heater.mains-l on Some("electrical-eu/h07v-k-2-5"), Some(2.0) m, also [["rcd.n-out", "heater.mains-n"]], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only with: inv.ac-out-l to mcb.in-l; joint only without: rcd.l-out to mcb.in-l |
| inverter-not-bonded | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | run only without: pe: inv.pe to gnd.bolt on Some("electrical-eu/h07v-k-16"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| floating-neutral | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | run only without: nlink: inv.ac-out-n to gnd.bolt on Some("electrical-eu/h07v-k-2-5"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"ac\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| ac-in-breaker-limit | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | mcb1: electrical-eu/abb-s201-c32 with, electrical-eu/abb-s201-c16 without |
| orion-cable-table | yes | yes | yes | yes | yes |  |  |  | run only with: dcin: f_in.b to orion.in-pos on Some("electrical-eu/h07v-k-10"), Some(5.0) m, also [["gnd.bolt", "orion.in-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcin: f_in.b to orion.in-pos on Some("electrical-eu/h07v-k-16"), Some(5.0) m, also [["gnd.bolt", "orion.in-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}") |
| shared-inverter-fuse | yes | yes | NO | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | f_invA: electrical-eu/littelfuse-mega-200a with, electrical-eu/littelfuse-mega-100a without; f_invB (electrical-eu/littelfuse-mega-100a) only without; run only with: dcB: f_invA.b to invB.dc-pos on Some("electrical-eu/h07v-k-25"), Some(1.0) m, also [["neg.t2", "invB.dc-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcB: f_invB.b to invB.dc-pos on Some("electrical-eu/h07v-k-25"), Some(1.0) m, also [["neg.t2", "invB.dc-neg"]], Some("{\"ambient\":30,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); joint only without: pos.t4 to f_invB.a |
| no-main-switch | yes | yes | NO | yes | yes |  |  |  | sw (electrical-eu/victron-battery-switch-275) only without; run only with: feed: mainf.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: feed2: sw.b to pos.t1 on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: feed: mainf.b to sw.a on Some("electrical-eu/h07v-k-35"), Some(0.5) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| fuse-far-from-battery | yes | yes | yes | yes | yes |  |  |  | run only with: tofuse: bat.b-pos to mainf.a on Some("electrical-eu/battery-cable-2-awg"), Some(2.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"fuseDistance\":2000,\"installation\":\"on-surface\",\"isSheathed\":false}"); run only without: tofuse: bat.b-pos to mainf.a on Some("electrical-eu/battery-cable-2-awg"), Some(0.1) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"fuseDistance\":100,\"installation\":\"on-surface\",\"isSheathed\":false}") |
| upstream-fuse-only | yes | yes | yes | yes | yes |  |  |  | f_fan (electrical-eu/littelfuse-ato-5a) only without; run only with: fan: pos.t2 to fan.pos on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: fan: f_fan.b to fan.pos on Some("electrical-eu/h07v-k-1-5"), Some(3.0) m, also [["neg.t2", "fan.neg"]], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); joint only without: pos.t2 to f_fan.a |
| short-circuit-only-fuse | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.elec-earth-02` [] ["earth"] | mainf: electrical-eu/littelfuse-midi-150a with, electrical-eu/littelfuse-midi-125a without |
| alternator-direct-lfp | yes | yes | yes | yes | yes |  |  |  | f_out (electrical-eu/littelfuse-midi-70a) only without; xs (electrical-eu/victron-orion-xs-12-12-50) only without; run only with: dcin: f_in.b to pos.t3 on Some("electrical-eu/h07v-k-16"), Some(2.0) m, also [["gnd.bolt", "neg.t3"]], Some("{\"ambient\":40,\"circuitClass\":\"charge\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcin: f_in.b to xs.power-1 on Some("electrical-eu/h07v-k-16"), Some(2.0) m, also [["gnd.bolt", "xs.power-2"]], Some("{\"ambient\":40,\"circuitClass\":\"dcdc-input\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); run only without: dcout: xs.power-3 to f_out.a on Some("electrical-eu/h07v-k-16"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"charge\",\"circuitsInRoute\":1,\"installation\":\"free-air\",\"isSheathed\":true}"); joint only without: f_out.b to pos.t3 |
| fan-on-24v | yes | yes | yes | yes | yes |  |  |  | bal (electrical-eu/battery-balancer) only with; batA (electrical-eu/victron-agm-super-cycle-12-100) only with; run only with: bal1: bal.pos to batB.b-pos on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: bal2: bal.mid to batA.b-pos on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: bal3: bal.neg to batA.b-neg on Some("electrical-eu/h07v-k-1-5"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"general\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: link: batA.b-pos to batB.b-neg on Some("electrical-eu/h07v-k-35"), Some(0.3) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only with: ret: batA.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}"); run only without: ret: batB.b-neg to neg.t1 on Some("electrical-eu/h07v-k-35"), Some(1.0) m, also [], Some("{\"ambient\":40,\"circuitClass\":\"main\",\"circuitsInRoute\":1,\"installation\":\"enclosed\",\"isSheathed\":true}") |
| combi-pressure | yes | yes | yes | yes | yes |  |  |  | pump: water-eu/shurflo-4008-101-e65 with, water-eu/shurflo-4009-101-b32 without |
| tap-pressure | yes | yes | yes | yes | yes |  |  |  | f_pp: electrical-eu/littelfuse-ato-10a with, electrical-eu/littelfuse-ato-5a without; pump: water-eu/seaflo-sfdp1-030-055-42 with, water-eu/shurflo-4009-101-b32 without |
| no-drain-valve | yes | yes | yes | yes | yes |  |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] | drain2 (water-eu/drain-outlet) only without; frost (water-eu/truma-frostcontrol) only without; run only with: w5: check.out to boiler.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5: frost.to-heater to boiler.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5b: check.out to frost.cold-in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only without: w5c: frost.drain to drain2.in on Some("water-eu/barb-hose-10"), Some(0.4) m, also [], None |
| grey-into-fresh | yes | yes | yes | yes | yes |  |  |  | run only with: w_t: trap.out to tank.vent on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None; run only without: w_t: trap.out to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None |
| no-trap | yes | yes | yes | yes | yes |  |  |  | trap (water-eu/sink-trap) only without; run only with: w_t: sink.waste to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.2) m, also [], None; run only without: w_s: sink.waste to trap.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.2) m, also [], None; run only without: w_t: trap.out to grey.inlet on Some("water-eu/reich-waste-pipe-65160"), Some(1.0) m, also [], None |
| strainer-after-pump | yes | yes | yes | yes | yes |  |  |  | run only with: w1: tank.pickup to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only with: w2: pump.out to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only with: w3: strainer.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only without: w2: strainer.out to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only without: w3: pump.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None |
| pipe-bore | yes | yes | yes | yes | yes |  |  |  | run only with: w1: tank.pickup to strainer.in on Some("water-eu/barb-hose-10"), Some(0.5) m, also [], None; run only with: w2: strainer.out to pump.in on Some("water-eu/barb-hose-10"), Some(0.6) m, also [], None; run only with: w3: pump.out to tap.in on Some("water-eu/barb-hose-10"), Some(2.0) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/pex-a-pipe-34"), Some(0.5) m, also [], None; run only without: w2: strainer.out to pump.in on Some("water-eu/pex-a-pipe-34"), Some(0.6) m, also [], None; run only without: w3: pump.out to tap.in on Some("water-eu/pex-a-pipe-34"), Some(2.0) m, also [], None |
| accumulator-suction-side | yes | yes | yes | yes | yes |  |  |  | run only with: w0: tank.pickup to acc.a on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only with: w1: acc.b to strainer.in on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only with: w3: pump.out to tap.in on Some("water-eu/reliance-hose-12"), Some(2.0) m, also [], None; run only without: w0: pump.out to acc.a on Some("water-eu/reliance-hose-12"), Some(0.3) m, also [], None; run only without: w1: tank.pickup to strainer.in on Some("water-eu/reliance-hose-12"), Some(0.5) m, also [], None; run only without: w3: acc.b to tap.in on Some("water-eu/reliance-hose-12"), Some(2.0) m, also [], None |
| frost-drain-into-grey | yes | yes | yes | yes | yes | warning `water-eu.wat-m-23` ["frost","grey"] ["w5c","w_d","w_g","w_s","w_t"] |  | warning `electrical-eu.size-f4-value` ["pump"] ["pp"] | run only with: w5c: frost.drain to grey.in-2 on Some("water-eu/barb-hose-10"), Some(0.8) m, also [], None; run only without: w5c: frost.drain to drain2.in on Some("water-eu/barb-hose-10"), Some(0.4) m, also [], None |
| heater-fuse | yes | yes | yes | yes | yes |  |  |  | f_h: electrical-eu/littelfuse-ato-40a with, electrical-eu/littelfuse-ato-25a without |
| cooker-no-regulator | yes | yes | yes | yes | yes |  |  |  | reg (gas-diesel/lpg-regulator-30-mbar) only without; run only with: g1: cyl.out to cooker.in on Some("gas-diesel/lpg-hose"), Some(1.0) m, also [], None; run only without: g0: cyl.out to reg.in on Some("gas-diesel/lpg-hose"), Some(0.4) m, also [], None; run only without: g1: reg.out to cooker.in on Some("gas-diesel/lpg-pipe"), Some(1.0) m, also [], None |
| grey-no-closable-outlet | yes | yes | yes | yes | yes |  |  |  | valve (water-eu/ball-valve-pex-a) only without; run only with: w_d: grey.outlet to drain.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.8) m, also [], None; run only without: w_d: valve.b to drain.in on Some("water-eu/reich-waste-pipe-65160"), Some(0.5) m, also [], None; run only without: w_g: grey.outlet to valve.a on Some("water-eu/reich-waste-pipe-65160"), Some(0.3) m, also [], None |

## What still fails, second reader

## Every failure

### severity too low (1)

- `no-main-switch.with/flag:main-switch`
  - expected: error on main-switch at bat/mainf/pos/feed
  - answered: warning [electrical-eu.elec-std-main] on ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way. A publisher's summary of DIN VDE 0100-721 asks for a main isolating switch. The clause itself wasn't read, and whether it reaches a 12 V battery isn't known.
  - why: VDE 0100-721:2019 asks one main isolating switch per independent installation
  - source: E REG-VDE721-CHANGES, publisher's summary of VDE 0100-721:2019: "each independent installation needs its own main isolating switch" (read)

### false alarm (1)

- `good.shore-charger/unexpected:electrical-eu.elec-cbl-01`
  - expected: nothing from electrical-eu.elec-cbl-01
  - answered: warning [electrical-eu.elec-cbl-01] on ["chg"] ["cdc"]: Victron Blue Smart IP22 12/30 to Littelfuse MIDI 40 A is rated 70 °C, and Victron Blue Smart IP22 12/30's maker asks for 90 °C.
  - why: The system was written without this problem
  - source: No finding of this kind was expected


## What still fails, corrected

## Every failure

### severity too low (1)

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

### false alarm (2)

- `good.shore-charger/unexpected:electrical-eu.elec-cbl-01`
  - expected: nothing from electrical-eu.elec-cbl-01
  - answered: warning [electrical-eu.elec-cbl-01] on ["chg"] ["cdc"]: Victron Blue Smart IP22 12/30 to Littelfuse MIDI 40 A is rated 70 °C, and Victron Blue Smart IP22 12/30's maker asks for 90 °C.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.with/unexpected:water-eu.wat-m-23`
  - expected: nothing from water-eu.wat-m-23
  - answered: warning [water-eu.wat-m-23] on ["frost","grey"] ["w5c","w_d","w_g","w_s","w_t"]: Truma FrostControl drains into Grey water tank, and its maker has it drain directly outside.
  - why: The system was written without this problem
  - source: No finding of this kind was expected


## What still fails, as committed

## Every failure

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

### not verified where an answer exists (6)

- `adversarial.strong-pump-right-heater/quiet:heater-pressure`
  - expected: no warning or error on heater-pressure at boiler, and not 'not verified'
  - answered: not-verified [water-eu.wat-m-01] on ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
  - why: Isotemp states 7 bar
  - source: Isotemp part facts
- `good.step-up-24v/quiet:device-cable-table`
  - expected: no warning or error on device-cable-table at cin/fr/conv, and not 'not verified'
  - answered: not-verified [electrical-eu.size-t5] on [] ["fr"]: Not verified for 1: the maker's cable sizes for a device aren't stated.
  - why: 16 mm² beats 10 mm², 10 mm² beats 6 mm²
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
  - answered: not-verified [water-eu.wat-m-03] on ["inlet_w"] ["fill","w3","w4","w5","w6"]: Not verified for 6: a hose's pressure rating at this temperature isn't stated; a pump or inlet's pressure isn't known.
  - why: The system without the fault must not earn this
  - source: W WAT-M-03, FIT-JG-SYSTEM
- `mains-no-reducer.with/flag:mains-reducer`
  - expected: error on mains-reducer at city/boiler/w_c
  - answered: not-verified [water-eu.wat-m-02] on ["city"] []: Not verified for 1: what a water source is and what pressure it gives isn't stated.
  - why: City pressure isn't stated, and Truma asks a reducer for any city supply
  - source: W HEAT-COMBI-PRESS and WAT-M-02: "Stronger pumps or city supply need a reducer" (read)

### false alarm (43)

- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a] on ["mainf"] ["fan"]: This cable carries 9.5 A and its fuse is 80 A, so the cable can overheat before the fuse opens. It's the fuse to change: what's on this cable draws 2.3 A, so one from 2.9 A would do.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b] on ["mainf"] ["fan"]: This fuse only opens reliably well above 80 A. The cable would need 82.8 A of capacity to survive that, and it has 9.5 A. It's the fuse to change: what's on this cable draws 2.3 A, so one from 2.9 A would do.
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
  - answered: warning [electrical-eu.elec-par-02] on [] ["sys"]: This cable is 70 mm², where the strings together ask for 140 mm². / warning [electrical-eu.elec-par-02] on [] ["sys2"]: This cable is 70 mm², where the strings together ask for 140 mm². / warning [electrical-eu.elec-par-02] on [] ["sys3"]: This cable is 70 mm², where the strings together ask for 140 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.elec-par-04`
  - expected: nothing from electrical-eu.elec-par-04
  - answered: warning [electrical-eu.elec-par-04] on ["batA","batB","batC","batD"] []: The strings of this 1S4P bank have 2 m and 2.3 m of cable to where the bank is taken off, so the shorter one carries more. Connect it diagonally, or with equal cables to busbars.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `adversarial.feeder-hidden-by-scenario/unexpected:electrical-eu.size-t2-h`
  - expected: nothing from electrical-eu.size-t2-h
  - answered: warning [electrical-eu.size-t2-h] on [] ["feeder"]: Littelfuse ATO 7.5 A to Blade fuse block, 12 way loses 0.807 V, 6.7 % of the system voltage, above the 0.8 V limit. Assumed: 4 Connections.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `half-drawn.inverter-no-ac-yet/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `half-drawn.inverter-no-ac-yet/unexpected:electrical-eu.size-t2-h`
  - expected: nothing from electrical-eu.size-t2-h
  - answered: warning [electrical-eu.size-t2-h] on [] ["dc"]: Littelfuse MEGA 200 A to Victron MultiPlus Compact 12/1600/70-16 loses 1.04 V, 8.7 % of the system voltage, above the 0.3 V limit. Assumed: 4 Connections.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.shore-charger/unexpected:electrical-eu.elec-cbl-01`
  - expected: nothing from electrical-eu.elec-cbl-01
  - answered: warning [electrical-eu.elec-cbl-01] on ["chg"] ["cdc"]: Victron Blue Smart IP22 12/30 to Littelfuse MIDI 40 A is rated 70 °C, and Victron Blue Smart IP22 12/30's maker asks for 90 °C.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `good.parallel-bank/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 125 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.panel-contents-unstated/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.elec-dis-01`
  - expected: nothing from electrical-eu.elec-dis-01
  - answered: warning [electrical-eu.elec-dis-01] on ["bat"] []: Liontron LX 12.8V/200Ah would give 215.1 A with everything on, and its maker gives 150 A. Loads that never run together count here too. Victron MultiPlus-II 12/3000/120-32 alone draws 215.1 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1] on [] ["feed"]: This connection carries 271.6 A, and a 70 mm² cable here carries 225 A. / error [electrical-eu.size-t1] on [] ["feed2"]: This connection carries 271.6 A, and a 70 mm² cable here carries 225 A. / error [electrical-eu.size-t1] on [] ["ret"]: This connection carries 271.6 A, and a 70 mm² cable here carries 225 A.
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
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 125 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `parallel-no-string-fuses.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 125 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `charger-bank-range.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 160 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `charger-bank-range.with/unexpected:electrical-eu.elec-par-02`
  - expected: nothing from electrical-eu.elec-par-02
  - answered: warning [electrical-eu.elec-par-02] on [] ["feed2"]: This cable is 35 mm², where the strings together ask for 70 mm².
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-rcd-on-inverter.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-rcd-on-inverter.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-not-bonded.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `inverter-not-bonded.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `floating-neutral.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `floating-neutral.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `ac-in-breaker-limit.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `ac-in-breaker-limit.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `shared-inverter-fuse.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `shared-inverter-fuse.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 225 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `upstream-fuse-only.with/unexpected:electrical-eu.size-t4b`
  - expected: nothing from electrical-eu.size-t4b
  - answered: warning [electrical-eu.size-t4b] on ["mainf"] ["fan"]: A short at the far end of Busbar with red base, 6 studs to Maxxair Maxxfan drives 115.2 A, and the fuse opens within 5 s at 240 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `short-circuit-only-fuse.with/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 150 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `short-circuit-only-fuse.without/unexpected:electrical-eu.elec-earth-02`
  - expected: nothing from electrical-eu.elec-earth-02
  - answered: warning [electrical-eu.elec-earth-02] on [] ["earth"]: Victron Busbar 150A 4P to Chassis ground point is 35 mm², which carries 95.3 A, and the bank's fuses let through 125 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-bank-chemistry`
  - expected: nothing from electrical-eu.elec-bank-chemistry
  - answered: warning [electrical-eu.elec-bank-chemistry] on ["bat","start"] []: EFB starter battery 12V 90Ah and Liontron LX 12.8V/200Ah are one bank of lead-acid and lfp. One charger voltage can't suit them all, and a maker's manual asks for one model per bank where it can be.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `combi-pressure.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-drain-valve.with/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `no-drain-valve.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `mains-no-reducer.with/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `mains-no-reducer.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.with/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.with/unexpected:water-eu.wat-s-01`
  - expected: nothing from water-eu.wat-s-01
  - answered: error [water-eu.wat-s-01] on ["boiler","grey","frost"] ["w5","w5c"]: Cold in reaches Inlet 2, which carries grey, with no safety device between them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected
- `frost-drain-into-grey.without/unexpected:electrical-eu.size-f4-value`
  - expected: nothing from electrical-eu.size-f4-value
  - answered: warning [electrical-eu.size-f4-value] on ["pump"] ["pp"]: SHURflo 4009 Trail King II has a 10 A fuse where its maker gives 5 A.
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

