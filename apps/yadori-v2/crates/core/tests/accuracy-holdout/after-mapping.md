# Holdout result

Written by the runner, unedited. Topics: `topics-mapped.json`.

| Measure | Number |
| --- | --- |
| Systems | 90 |
| Systems fully correct | 30 |
| Expectations written | 230 |
| Expectations correct | 190 |
| missed error | 18 |
| missed warning | 5 |
| missed info | 0 |
| false alarm | 91 |
| not verified where an answer exists | 10 |
| answered without its input | 0 |
| silent pass | 3 |
| wrong number | 0 |
| not disclosed | 0 |
| of the false alarms, findings no expectation named | 87 |

## Findings by severity, across all systems

- error: 200
- info: 66
- not-verified: 1055
- warning: 484

## Sizing answers, across all systems

- conflict: 47
- no-suggestion: 94
- none: 177
- not-verified: 2
- suggested-verified-tests-only: 69
- suggested-with-assumptions: 106

## Every failure

### missed error (18)

- `bad-mp2-70c-cable/flag:cable-insulation`
  - expected: at least error on cable-insulation
  - answered: warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
  - why: The maker asks 90 C copper; H07V-K is 70 C
  - source: Victron MultiPlus-II manual 4.3: 2 x 50 mm2 at 0-5 m, 400 A fuse, 400-1200 Ah, 90 C copper (read)
- `bad-mega-300-sole-fuse/flag:short-circuit-only`
  - expected: at least error on short-circuit-only
  - answered: warning [electrical-eu.elec-fuse-03]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
  - why: MEGA 300-500 A are marked short-circuit protectors only
  - source: Littelfuse MEGA 32 V datasheet: 300-500 A are short-circuit protectors only; 32 V DC (read)
- `bad-phoenix-on-24v/flag:device-voltage`
  - expected: at least error on device-voltage
  - answered: no finding on this topic
  - why: 25.6 V against 9.2-17 V
  - source: Victron Inverter VE.Direct manual: 16 mm2 at 0-1.5 m, 25 mm2 at 1.5-3 m; add a fuse or breaker near the battery if the cable exceeds 1.5 m (read)
- `bad-many-lx200-mp2/flag:discharge-limit`
  - expected: at least error on discharge-limit
  - answered: warning [electrical-eu.elec-dis-01]: Liontron LX 12.8V/200Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
  - why: At least 215 A against 150 A
  - source: Victron Lithium Smart manual pp.16, 35: charge and discharge limits (read)
- `bad-many-lx200-mp2/flag:cable-insulation`
  - expected: at least error on cable-insulation
  - answered: warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
  - why: 90 C asked, 70 C given
  - source: Victron MultiPlus-II manual 4.3: 2 x 50 mm2 at 0-5 m, 400 A fuse, 400-1200 Ah, 90 C copper (read)
- `bad-many-lx200-mp2/flag:short-circuit-only`
  - expected: at least error on short-circuit-only
  - answered: warning [electrical-eu.elec-fuse-03]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
  - why: MEGA 300 A protects against short circuits only
  - source: Littelfuse MEGA 32 V datasheet: 300-500 A are short-circuit protectors only; 32 V DC (read)
- `bad-orion-xs-fuse-150/flag:fuse-range`
  - expected: at least error on fuse-range
  - answered: no finding on this topic
  - why: 150 A against 60-70 A
  - source: Victron Orion XS manual: external fuse 60-70 A; 16 mm2 under 5 m; terminal max 21.2 mm2 (read)
- `bad-orion-tr-6mm-1m/flag:device-cable-table@inp`
  - expected: at least error on device-cable-table on inp
  - answered: warning [electrical-eu.size-t5]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 is 6 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 10 mm² for this length.
  - why: 6 mm2 only to 0.5 m
  - source: Victron Orion-Tr Smart manual 4.2: 6 mm2 at 0.5 m, 10 mm2 at 1-2 m, 16 mm2 at 5-10 m; 60 A external protection; terminal max 16 mm2 (read)
- `bad-midpoint-tap/flag:midpoint-tap`
  - expected: at least error on midpoint-tap
  - answered: warning [electrical-eu.elec-ser-02]: Maxxair Maxxfan connects between two batteries of the 2S1P bank, which unbalances them.
  - why: No loads at a midpoint
  - source: Victron Wiring Unlimited p.20 and Lithium Smart manual 4.5.3: no loads at a series midpoint (read)
- `bad-negative-only-fuse/flag:no-fuse`
  - expected: at least error on no-fuse
  - answered: warning [electrical-eu.elec-fuse-04-neg]: Maxxair Maxxfan has its fuse in the negative, so its positive has none against a fault to the chassis.
  - why: The positive has no fuse; a fuse in the negative alone leaves it live
  - source: Victron Wiring Unlimited p.33: each consumer fused in the positive, plus a main battery fuse (read)
- `adv-discharge-sum/flag:discharge-limit`
  - expected: at least error on discharge-limit
  - answered: warning [electrical-eu.elec-dis-01]: Liontron LX 12.8V/150Ah would give 328.9 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
  - why: About 200 A from two 1300 W loads against 150 A
  - source: Victron Lithium Smart manual pp.16, 35: charge and discharge limits (read)
- `adv-inverter-switched-off/flag:device-cable-table`
  - expected: at least error on device-cable-table
  - answered: warning [electrical-eu.size-t5]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah is 16 mm², where Victron Phoenix Inverter 12/800 VE.Direct's maker gives 25 mm² for this length. / warning [electrical-eu.size-t5]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct is 16 mm², where Victron Phoenix Inverter 12/800 VE.Direct's maker gives 25 mm² for this length.
  - why: 16 mm2 only to 1.5 m, whatever the scenario
  - source: Victron Inverter VE.Direct manual: 16 mm2 at 0-1.5 m, 25 mm2 at 1.5-3 m; add a fuse or breaker near the battery if the cable exceeds 1.5 m (read)
- `adv-rcd-one-branch-only/flag:rcd@bad`
  - expected: at least error on rcd on bad
  - answered: only elsewhere: error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series. / error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
  - why: The second branch misses the RCD
  - source: Victron MultiPlus-II manual 4.4: RCD and breaker in series with the AC output; case bonded to chassis in a mobile install; AC input breaker 32 A (read)
- `adv-rcd-on-shore-side-only/flag:rcd@boiler`
  - expected: at least error on rcd on boiler
  - answered: only elsewhere: error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series. / error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
  - why: The RCD upstream of the inverter doesn't protect its output in inverter mode
  - source: Victron MultiPlus-II manual 4.4: RCD and breaker in series with the AC output; case bonded to chassis in a mobile install; AC input breaker 32 A (read)
- `bad-whole-van-many-faults/flag:discharge-limit`
  - expected: at least error on discharge-limit
  - answered: warning [electrical-eu.elec-dis-01]: Liontron LX 12.8V/200Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
  - why: 215 A against 150 A
  - source: Victron Lithium Smart manual pp.16, 35: charge and discharge limits (read)
- `bad-whole-van-many-faults/flag:cable-insulation`
  - expected: at least error on cable-insulation
  - answered: warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
  - why: 90 C asked, 70 C given
  - source: Victron MultiPlus-II manual 4.3: 2 x 50 mm2 at 0-5 m, 400 A fuse, 400-1200 Ah, 90 C copper (read)
- `bad-whole-van-many-faults/flag:short-circuit-only`
  - expected: at least error on short-circuit-only
  - answered: warning [electrical-eu.elec-fuse-03]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
  - why: MEGA 300 A
  - source: Littelfuse MEGA 32 V datasheet: 300-500 A are short-circuit protectors only; 32 V DC (read)
- `bad-mains-into-therme/flag:mains-reducer`
  - expected: at least error on mains-reducer
  - answered: no finding on this topic
  - why: City supply needs a reducer at the Therme
  - source: Truma Therme installation instructions: city supply needs a reducer; part sheet names drain valve TB 10 / 1.5 bar (read)

### false alarm (91)

- `good-12v-phoenix-800/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Blue Sea 187-Series 100A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-12v-phoenix-800/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-24v-2s-orion/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Maxxair Maxxfan to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Kissmann KB 43 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 150A 4P to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion 24/12-70 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion 24/12-70 to MEGA fuse 150 A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Busbar with red base, 6 studs runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-24v-mp2-agm/quiet:cable-overload`
  - expected: no warning or error on cable-overload
  - answered: error [electrical-eu.size-t1]: Victron AGM Deep Cycle 12V/110Ah to Victron AGM Deep Cycle 12V/110Ah carries 148.6 A, and a 35 mm² cable here carries 135 A.
  - why: At most 136 A on 165 A
  - source: Published current tables, lowest public value (Yadori table YDT-1 at 30 C, 70 C cable) (derived)
- `good-24v-mp2-agm/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron MultiPlus-II 24/3000/70-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron AGM Deep Cycle 12V/110Ah to Victron AGM Deep Cycle 12V/110Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron MultiPlus-II 24/3000/70-32 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron MultiPlus-II 24/3000/70-32 to Victron AGM Deep Cycle 12V/110Ah runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-24v-mp2-agm/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-2s2p-lfp-mppt/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-2s2p-lfp-mppt/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion 24/12-70 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 250A 4P to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-shore-ip22/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron Blue Smart IP22 12/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Blue Smart IP22 12/30 to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-dcdc-orion-tr/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-dcdc-orion-tr/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-dcdc-orion-tr/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-dcdc-orion-xs/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron Orion XS 12/12-50 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion XS 12/12-50 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion XS 12/12-50 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-dcdc-orion-xs/unexpected:electrical-eu.size-t2-h`
  - expected: nothing from electrical-eu.size-t2-h
  - answered: warning [electrical-eu.size-t2-h]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit. / warning [electrical-eu.size-t2-h]: Victron Orion XS 12/12-50 to MEGA fuse 60 A loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-pv-mppt-100-30/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-mp2-400ah-parallel/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-no-fuse-phoenix/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-single-35mm/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-70c-cable/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-70c-cable/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-70c-cable/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 50 mm² cable here carries 280.5 A. / error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 50 mm² cable here carries 280.5 A. / error [electrical-eu.size-t1]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 50 mm² cable here carries 280.5 A. / error [electrical-eu.size-t1]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 50 mm² cable here carries 280.5 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-70c-cable/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 280.5 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 280.5 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 280.5 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 280.5 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-300a-on-10mm/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mega-300-sole-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-2s-liontron/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-phoenix-on-24v/unexpected:electrical-eu.elec-bank-mismatch`
  - expected: nothing from electrical-eu.elec-bank-mismatch
  - answered: error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to 0.8 V directly. / error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron Phoenix Inverter 12/800 VE.Direct join -12 V to -25.6 V directly.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-phoenix-on-24v/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-phoenix-on-24v/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-parallel-shared-fuse/quiet:bms`
  - expected: no warning or error on bms
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
  - why: Both on the BMS
  - source: Victron Lithium Smart datasheet and manual: needs an external BMS controlling charge and load (read)
- `bad-parallel-shared-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-series-mixed-capacity/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-series-mixed-capacity/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-shore-no-rcd/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-no-rcd-no-bond/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-mp2-no-rcd-no-bond/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-many-lx200-mp2/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/200Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-orion-tr-6mm-1m/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-orion-tr-6mm-1m/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 carries 51.7 A, and a 6 mm² cable here carries 45 A. / error [electrical-eu.size-t1]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah carries 51.7 A, and a 6 mm² cable here carries 45 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-terminal-25mm/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-4s-32v-mega/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-4s-32v-mega/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-midpoint-tap/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-midpoint-tap/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-shared-inverter-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-shared-inverter-fuse/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1]: Blue Sea 187-Series 100A to Victron Busbar 150A 4P carries 193.2 A, and a 25 mm² cable here carries 110 A. / error [electrical-eu.size-t1]: Victron Busbar 150A 4P to Liontron LX 12.8V/150Ah carries 193.2 A, and a 25 mm² cable here carries 110 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-negative-only-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-branch-before-fuse/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage]: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-branch-before-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-bypassed-fuse/unexpected:electrical-eu.elec-device-voltage`
  - expected: nothing from electrical-eu.elec-device-voltage
  - answered: error [electrical-eu.elec-device-voltage]: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-bypassed-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-bypassed-fuse/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Victron Busbar 150A 4P to Kissmann KB 43 carries 16 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Kissmann KB 43 to Liontron LX 12.8V/150Ah carries 16 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-split-runs-voltage-drop/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-2p-in-series-with-1/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-2p-in-series-with-1/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-agm-parallel-lfp/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron AGM Deep Cycle 12V/110Ah reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-24v-string-parallel-12v/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-charge-sum/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-charge-sum/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron Busbar 250A 4P carries 165 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 210 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-discharge-sum/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-discharge-sum/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P carries 328.9 A, and a 70 mm² cable here carries 210 A. / error [electrical-eu.size-t1]: Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 328.9 A, and a 70 mm² cable here carries 210 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-discharge-sum/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 210 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-inverter-switched-off/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-inverter-switched-off/unexpected:electrical-eu.size-t1`
  - expected: nothing from electrical-eu.size-t1
  - answered: error [electrical-eu.size-t1]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah carries 96.6 A, and a 16 mm² cable here carries 85 A. / error [electrical-eu.size-t1]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct carries 96.6 A, and a 16 mm² cable here carries 85 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-rcd-one-branch-only/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-rcd-on-shore-side-only/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-s201-used-as-labelled/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-kissmann-on-12v/quiet:device-voltage`
  - expected: no warning or error on device-voltage
  - answered: error [electrical-eu.elec-device-voltage]: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
  - why: The part sheet lists a 12 V current, so an error here would be wrong
  - source: Owner part sheet: 24 V 1.67 A, 12 V 3.33 A (second-hand)
- `adv-kissmann-on-12v/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-ac-joined-to-dc/unexpected:electrical-eu.elec-fuse-02`
  - expected: nothing from electrical-eu.elec-fuse-02
  - answered: error [electrical-eu.elec-fuse-02]: MEGA fuse 60 A is rated 32 V, and the system reaches 230 V.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-mixed-voltage-cable/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-lfp-no-bms/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-bms-on-one-of-two/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-inverter-beyond-table/unexpected:electrical-eu.elec-lfp-03`
  - expected: nothing from electrical-eu.elec-lfp-03
  - answered: error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-inverter-beyond-table/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-inverter-beyond-table/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P carries 210 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron Inverter Smart 12/2000 carries 210 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-fuse-far-away/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `adv-hot-enclosed-derate/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-whole-van/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-whole-van/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Blue Smart IP22 12/30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Blue Smart IP22 12/30 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Maxxair Maxxfan to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to SHURflo 4009 Trail King II runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: SHURflo 4009 Trail King II to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 250A 4P to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 250A 4P to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-whole-van/unexpected:electrical-eu.size-t3-a`
  - expected: nothing from electrical-eu.size-t3-a
  - answered: error [electrical-eu.size-t3-a]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Busbar 250A 4P to Victron Battery Switch 275A carries 210 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Battery Switch 275A to Victron Busbar 150A 4P carries 210 A, so the cable can overheat before the fuse opens.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-whole-van/unexpected:electrical-eu.size-t3-b`
  - expected: nothing from electrical-eu.size-t3-b
  - answered: warning [electrical-eu.size-t3-b]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Busbar 250A 4P to Victron Battery Switch 275A would need 279.3 A of capacity to survive that, where it has 210 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Battery Switch 275A to Victron Busbar 150A 4P would need 279.3 A of capacity to survive that, where it has 210 A.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-whole-van/unexpected:electrical-eu.size-t3-c`
  - expected: nothing from electrical-eu.size-t3-c
  - answered: warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-whole-van/unexpected:water-eu.wat-s-06`
  - expected: nothing from water-eu.wat-s-06
  - answered: warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-whole-van-many-faults/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/200Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-mixed-fuel/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-mixed-fuel/unexpected:electrical-eu.size-c2`
  - expected: nothing from electrical-eu.size-c2
  - answered: warning [electrical-eu.size-c2]: ATO blade fuse to Autoterm Air 2D diesel heater runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Autoterm Air 2D diesel heater to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-water-cold-4009/quiet:dead-end`
  - expected: no warning or error on dead-end
  - answered: warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 2, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
  - why: Plugged manifold outlets aren't branches
  - source: Hygiene guidance on capped branches and dead legs (second-hand)
- `good-water-cold-4009/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `good-4009-into-truma-boiler/unexpected:water-eu.wat-s-06`
  - expected: nothing from water-eu.wat-s-06
  - answered: warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `missing-therme-unknown-taps/unexpected:water-eu.wat-m-01`
  - expected: nothing from water-eu.wat-m-01
  - answered: error [water-eu.wat-m-01]: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)
- `bad-pump-on-60a-fuse/unexpected:electrical-eu.elec-std-main`
  - expected: nothing from electrical-eu.elec-std-main
  - answered: error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
  - why: The system was written without this problem
  - source: No finding of this kind was expected for this system (derived)

### not verified where an answer exists (10)

- `good-24v-mp2-agm/quiet:earth-bond`
  - expected: no warning or error on earth-bond, and a real answer
  - answered: not-verified [electrical-eu.elec-std-pe]: Not verified for 1: this part has no earth port marked.
  - why: The case is bonded
  - source: Victron MultiPlus-II manual 4.4: RCD and breaker in series with the AC output; case bonded to chassis in a mobile install; AC input breaker 32 A (read)
- `good-shore-ip22/quiet:voltage-drop`
  - expected: no warning or error on voltage-drop, and a real answer
  - answered: not-verified [electrical-eu.elec-vdrop-02]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known. / not-verified [electrical-eu.size-t2-h]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known. / not-verified [electrical-eu.size-t2-t]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
  - why: 30 A over 3 m of 10 mm2 is 0.15 V
  - source: Wiring Unlimited p.10 and EN 1648 Annex A: 0.3 V on battery and charge cables, 0.8 V on fixed wiring at 12 V (read-part)
- `good-mp2-400ah-parallel/quiet:earth-bond`
  - expected: no warning or error on earth-bond, and a real answer
  - answered: not-verified [electrical-eu.elec-std-pe]: Not verified for 1: this part has no earth port marked.
  - why: Bonded
  - source: Victron MultiPlus-II manual 4.4: RCD and breaker in series with the AC output; case bonded to chassis in a mobile install; AC input breaker 32 A (read)
- `bad-shore-no-rcd/flag:rcd`
  - expected: at least warning on rcd
  - answered: not-verified [electrical-eu.elec-inv-03]: Not verified for 1: this device's polarity isn't marked.
  - why: No RCD of at most 30 mA on the live conductors
  - source: IET on BS 7671 721.411.1, RCD of at most 30 mA on all live conductors (second-hand)
- `adv-inverter-beyond-table/flag:device-cable-table`
  - expected: at least warning on device-cable-table
  - answered: not-verified [electrical-eu.size-t5]: Not verified for 2: this length is beyond the maker's cable table.
  - why: Past the end of the maker's table
  - source: Victron Inverter Smart manual: 1 x 70 mm2 at 0-5 m, over 5 m not recommended; external safety fuse required; battery capacity range (read)
- `adv-hot-enclosed-derate/flag:cable-overload`
  - expected: at least warning on cable-overload
  - answered: not-verified [electrical-eu.size-t1]: Not verified for 2: a device's current isn't known.
  - why: 50 A x 0.50 is 25 A against 30 A
  - source: Published current tables, lowest public value (Yadori table YDT-1 at 30 C, 70 C cable) (derived)
- `good-whole-van/quiet:pressure-limit@boil`
  - expected: no warning or error on pressure-limit, and a real answer
  - answered: not-verified [water-eu.wat-m-01]: Not verified for 1: a pump's shut-off tolerance isn't known.
  - why: 1.37 bar under 2.8 bar
  - source: Truma Dealer Catalog 2025, Boiler Gas/Electric: pump max 2.8 bar, system max 4.5 bar, limit 70 C (read)
- `good-water-cold-4009/quiet:pressure-limit@man`
  - expected: no warning or error on pressure-limit, and a real answer
  - answered: not-verified [water-eu.wat-m-03]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
  - why: 1.37 bar at the manifold's 8 bar
  - source: Lilie listing: 8 bar (second-hand)
- `good-4009-into-truma-boiler/quiet:pressure-limit@boiler`
  - expected: no warning or error on pressure-limit, and a real answer
  - answered: not-verified [water-eu.wat-m-01]: Not verified for 1: a pump's shut-off tolerance isn't known.
  - why: 1.37 bar under 2.8 bar
  - source: Truma Dealer Catalog 2025, Boiler Gas/Electric: pump max 2.8 bar, system max 4.5 bar, limit 70 C (read)
- `bad-pex-into-uniquick/flag:port-size-mismatch@pipe`
  - expected: at least warning on port-size-mismatch on pipe
  - answered: not-verified [water-eu.wat-m-19]: Not verified for 1: a port's size or size basis isn't known. / not-verified [water-eu.wat-m-20]: Not verified for 1: a port's size or size basis isn't known.
  - why: PEX-A expansion ends do not take a UniQuick pipe
  - source: Fitting makers: push-fit systems are not interchangeable across brands (second-hand)

### missed warning (5)

- `bad-orion-xs-fuse-150/flag:fuse-coordination`
  - expected: at least warning on fuse-coordination
  - answered: no finding on this topic
  - why: 150 A on a cable rated 85 A
  - source: DIN VDE 0100-430 by way of ABB: Ib <= In <= Iz and I2 <= 1.45 Iz (second-hand)
- `adv-bundled-derate/flag:cable-overload`
  - expected: at least warning on cable-overload
  - answered: no finding on this topic
  - why: 45 A with a six-circuit grouping factor of about 0.57 is about 26 A against 30 A
  - source: ABB table on grouping factors (second-hand)
- `bad-whole-van-many-faults/flag:fixture-trap`
  - expected: at least warning on fixture-trap
  - answered: no finding on this topic
  - why: No trap
  - source: Drainage guidance on traps on fixtures draining to a tank (second-hand)
- `bad-no-trap/flag:fixture-trap`
  - expected: at least warning on fixture-trap
  - answered: no finding on this topic
  - why: A fixture draining to a tank asks for a trap
  - source: Drainage guidance on traps on fixtures draining to a tank (second-hand)
- `bad-mains-into-therme/flag:mains-backflow`
  - expected: at least warning on mains-backflow
  - answered: no finding on this topic
  - why: A mains inlet asks for a backflow device
  - source: Rhein-Sieg leaflet on filling and backflow: a backflow device at the mains inlet (read)

### silent pass (3)

- `good-dcdc-orion-xs/unverified:interrupt`
  - expected: not verified on interrupt
  - answered: no answer at all
  - why: The battery publishes no short-circuit current, and a BMS or pack resistance must not stand in for it
  - source: Victron Wiring Unlimited p.36: a fuse in a lithium line must interrupt the prospective current. Lithium Smart datasheet publishes no short-circuit value (read)
- `bad-mains-into-therme/unverified:pressure-limit@boiler`
  - expected: not verified on pressure-limit
  - answered: no answer at all
  - why: The inlet states no supply pressure
  - source: Truma Therme installation instructions: city supply needs a reducer; part sheet names drain valve TB 10 / 1.5 bar (read)
- `missing-mains-into-pump/unverified:pump-inlet`
  - expected: not verified on pump-inlet
  - answered: no answer at all
  - why: 2.06 bar limit against an unknown supply: not a pass
  - source: SHURflo data sheet: inlet up to 2.06 bar (read)

## By rule: not verified and answered, across all systems

| Rule | Not verified | Answered | First not-verified wording |
| --- | --- | --- | --- |
| `core.behaviour-not-analysed` | 12 | 0 | This version of Yadori doesn't know the behaviour `gas-cylinder`. |
| `core.domain-not-analysed` | 98 | 0 | Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified. |
| `core.run-length-unknown` | 2 | 0 | Its route isn't inside a real-size frame and no length was confirmed, so it isn't in the materials plan. |
| `electrical-eu.elec-alt-02` | 0 | 1 |  |
| `electrical-eu.elec-bank-mismatch` | 0 | 6 |  |
| `electrical-eu.elec-cbl-01` | 5 | 11 | Not verified for 5: a cable's temperature class isn't known. |
| `electrical-eu.elec-cbl-03` | 1 | 0 | Not verified for 2: how the cable is laid isn't known. |
| `electrical-eu.elec-cbl-04` | 19 | 0 | Not verified for 1: a cable's voltage rating isn't known. |
| `electrical-eu.elec-chg-01` | 9 | 1 | Not verified for 1: a battery's current limit isn't known. |
| `electrical-eu.elec-device-voltage` | 12 | 4 | Not verified for 1: a device's voltage isn't known. |
| `electrical-eu.elec-dis-01` | 7 | 5 | Not verified for 1: a battery's current limit isn't known. |
| `electrical-eu.elec-emc-01` | 46 | 0 | Not verified for 1: `hasEmcApproval` isn't known for this part. |
| `electrical-eu.elec-fuse-01` | 57 | 0 | Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open. |
| `electrical-eu.elec-fuse-01-other` | 6 | 0 | Not verified for 1: the battery's short-circuit current isn't published. |
| `electrical-eu.elec-fuse-02` | 15 | 3 | Not verified for 1: a fuse's voltage rating isn't known. |
| `electrical-eu.elec-fuse-03` | 0 | 3 |  |
| `electrical-eu.elec-fuse-04` | 0 | 3 |  |
| `electrical-eu.elec-fuse-04-neg` | 0 | 1 |  |
| `electrical-eu.elec-fuse-05` | 0 | 1 |  |
| `electrical-eu.elec-inv-02` | 0 | 9 |  |
| `electrical-eu.elec-inv-03` | 7 | 8 | Not verified for 1: this device's polarity isn't marked. |
| `electrical-eu.elec-inv-04` | 19 | 5 | Not verified for 1: this part has no earth port marked. |
| `electrical-eu.elec-lfp-01` | 62 | 0 | Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part. |
| `electrical-eu.elec-lfp-03` | 0 | 21 |  |
| `electrical-eu.elec-par-01` | 0 | 2 |  |
| `electrical-eu.elec-par-02` | 0 | 11 |  |
| `electrical-eu.elec-pv-01` | 5 | 0 | Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known. |
| `electrical-eu.elec-pv-02` | 5 | 0 | Not verified for 1: a panel's short-circuit current or the controller's limit isn't known. |
| `electrical-eu.elec-pv-03` | 5 | 0 | Not verified for 1: a panel's power or the controller's nominal power isn't known. |
| `electrical-eu.elec-pv-04` | 5 | 0 | Not verified for 1: a panel's working voltage isn't known. |
| `electrical-eu.elec-reversed-polarity` | 0 | 1 |  |
| `electrical-eu.elec-ser-01` | 11 | 2 | Not verified for 2: a battery's series limit isn't known. |
| `electrical-eu.elec-ser-02` | 0 | 1 |  |
| `electrical-eu.elec-ser-03` | 0 | 2 |  |
| `electrical-eu.elec-short` | 0 | 1 |  |
| `electrical-eu.elec-std-12v` | 0 | 11 |  |
| `electrical-eu.elec-std-main` | 0 | 50 |  |
| `electrical-eu.elec-std-pe` | 22 | 1 | Not verified for 1: this part has no earth port marked. |
| `electrical-eu.elec-std-pv-mb-1` | 0 | 1 |  |
| `electrical-eu.elec-std-pv-mb-4` | 5 | 0 | Not verified for 1: a panel's open-circuit voltage isn't known. |
| `electrical-eu.elec-std-pv-mb-5` | 5 | 0 | Not verified for 1: a panel's open-circuit voltage isn't known. |
| `electrical-eu.elec-std-sep` | 0 | 1 |  |
| `electrical-eu.elec-std-vdc` | 0 | 1 |  |
| `electrical-eu.elec-vdrop-02` | 28 | 28 | Not verified for 7: a device's current isn't known. |
| `electrical-eu.port-kinds` | 0 | 4 |  |
| `electrical-eu.size-c2` | 1 | 245 | Not verified for 2: how the cable is laid isn't known. |
| `electrical-eu.size-d1` | 15 | 0 | Not verified for 2: the lowest battery voltage isn't known. |
| `electrical-eu.size-f4` | 8 | 2 | Not verified for 1: a fuse's rating isn't known. |
| `electrical-eu.size-f4-value` | 2 | 2 | Not verified for 2: a fuse's rating isn't known. |
| `electrical-eu.size-f5` | 40 | 1 | Not verified for 1: the distance from the battery to the fuse isn't entered. |
| `electrical-eu.size-t1` | 25 | 19 | Not verified for 7: a device's current isn't known. |
| `electrical-eu.size-t2-h` | 28 | 20 | Not verified for 7: a device's current isn't known. |
| `electrical-eu.size-t2-t` | 26 | 0 | Not verified for 7: a device's current isn't known. |
| `electrical-eu.size-t3-a` | 23 | 35 | Not verified for 3: a fuse's rating isn't known. |
| `electrical-eu.size-t3-b` | 42 | 35 | Not verified for 1: 100 A on this cable fails only at the assumed conditions. |
| `electrical-eu.size-t3-c` | 25 | 88 | Not verified for 5: a device's current isn't known; a fuse's rating isn't known. |
| `electrical-eu.size-t4` | 47 | 0 | Not verified for 4: a fuse's let-through energy isn't published. |
| `electrical-eu.size-t4b` | 40 | 4 | Not verified for 4: a fuse's 5 s opening current isn't published. |
| `electrical-eu.size-t5` | 1 | 12 | Not verified for 2: this length is beyond the maker's cable table. |
| `electrical-eu.size-t6` | 0 | 4 |  |
| `electrical-eu.size-t7-t` | 19 | 0 | Not verified for 1: the ambient temperature or the cable's limit isn't known. |
| `electrical.bank-not-recognised` | 2 | 0 | Liontron LX 12.8V/150Ah, EFB starter battery 12V 90Ah aren't wired as plain series and parallel strings, or their polarity isn't marked, so the bank's checks are not verified. |
| `electrical.not-converged` | 1 | 0 | The loads switched on pull the voltage down further the more they draw, so no steady state was found and no readings are given. Check that the source can supply them. |
| `gas-diesel.diesel-notice` | 18 | 0 | Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation. |
| `gas-diesel.gas-notice` | 11 | 0 | Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test. |
| `water-eu.wat-m-01` | 6 | 6 | Not verified for 1: a pump's shut-off tolerance isn't known. |
| `water-eu.wat-m-03` | 23 | 3 | Not verified for 9: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known. |
| `water-eu.wat-m-06` | 4 | 0 | Not verified for 1: what this boiler's maker asks for between pump and boiler isn't known. |
| `water-eu.wat-m-10` | 1 | 0 | Not verified for 1: whether a tap has a switch isn't known. |
| `water-eu.wat-m-14` | 0 | 2 |  |
| `water-eu.wat-m-15` | 5 | 0 | Not verified for 1: a port's height isn't known. |
| `water-eu.wat-m-16` | 1 | 1 | Not verified for 1: a pump's liquid temperature limit isn't known. |
| `water-eu.wat-m-18` | 1 | 0 | Not verified for 1: a pre-charge or a pump's restart pressure isn't known. |
| `water-eu.wat-m-19` | 25 | 0 | Not verified for 9: a port's size or size basis isn't known. |
| `water-eu.wat-m-20` | 25 | 0 | Not verified for 9: a port's size or size basis isn't known. |
| `water-eu.wat-p-02` | 5 | 0 | Not verified for 2: a port's height isn't known. |
| `water-eu.wat-p-04` | 5 | 0 | Not verified for 1: a tank's inlet or full level isn't known. |
| `water-eu.wat-p-05` | 6 | 0 | Not verified for 1: whether a tank has a vent isn't known. |
| `water-eu.wat-p-06` | 32 | 0 | Not verified for 1: a port's height isn't known. |
| `water-eu.wat-p-07` | 21 | 0 | Not verified for 1: whether this boiler has its own relief isn't known. |
| `water-eu.wat-p-08` | 0 | 27 |  |
| `water-eu.wat-s-01` | 0 | 20 |  |
| `water-eu.wat-s-03` | 24 | 0 | Not verified for 7: a hose's drinking water certificate isn't known. |
| `water-eu.wat-s-05` | 24 | 0 | Not verified for 7: whether a hose is clear or garden hose isn't known. |
| `water-eu.wat-s-06` | 0 | 25 |  |
| `water-eu.wat-s-08` | 5 | 0 | Not verified for 1: a grey tank's outlet isn't known. |

## Each system

### good-12v-phoenix-800 (known-good, 11/13)

12 V: Liontron 150 Ah, Blue Sea 100 A, master switch, Phoenix 800 on 25 mm2, RCD, breaker, 750 W boiler

- ok: no warning or error on no-fuse -> quiet
- ok: no warning or error on voltage-drop, and a real answer -> quiet
- ok: no warning or error on device-cable-table, and a real answer -> quiet
- ok: no warning or error on discharge-limit, and a real answer -> quiet
- ok: no warning or error on device-voltage, and a real answer -> quiet
- ok: no warning or error on rcd -> quiet
- ok: no warning or error on cable-overload -> quiet
- ok: no warning or error on dead-short -> quiet
- ok: no warning or error on reversed-polarity -> quiet
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01]: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- ok: not verified on earth-bond -> not-verified [electrical-eu.elec-inv-04]: Not verified for 1: this part has no earth port marked. / not-verified [electrical-eu.elec-std-pe]: Not verified for 1: this part has no earth port marked.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Blue Sea 187-Series 100A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- FALSE ALARM: nothing from electrical-eu.size-t3-c -> warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.

All findings:

- warning `electrical-eu.size-c2` [] ["neg"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: Victron Battery Switch 275A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r1"]: Blue Sea 187-Series 100A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f"] ["neg"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["pos"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r1"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["ac"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boiler"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.size-f5` [] ["neg"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-b` ["f"] ["neg"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["pos"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r1"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t4` [] ["ac","neg","pos","r1"]: Not verified for 4: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["ac","neg","pos","r1"]: Not verified for 4: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["ac"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### good-24v-2s-orion (known-good, 9/10)

24 V: two 100 Ah LFP in series with a BMS, MEGA fuses, Orion 24/12-70 to a 12 V bus and fan, 24 V heater fan

- ok: no warning or error on device-voltage, and a real answer -> quiet
- ok: no warning or error on series-mismatch, and a real answer -> quiet
- ok: no warning or error on midpoint-tap -> quiet
- ok: no warning or error on fuse-voltage, and a real answer -> quiet
- ok: no warning or error on bms -> quiet
- ok: no warning or error on dc-above-48v -> quiet
- ok: no warning or error on no-fuse -> quiet
- ok: not verified on too-many-in-series -> not-verified [electrical-eu.elec-ser-01]: Not verified for 2: a battery's series limit isn't known.
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01]: Not verified for 5: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Maxxair Maxxfan to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Kissmann KB 43 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 150A 4P to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion 24/12-70 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion 24/12-70 to MEGA fuse 150 A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Busbar with red base, 6 studs runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.

All findings:

- warning `electrical-eu.size-c2` [] ["link"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r10"]: Maxxair Maxxfan to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r11"]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r12"]: Kissmann KB 43 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Busbar 150A 4P to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Orion 24/12-70 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r7"]: Victron Orion 24/12-70 to MEGA fuse 150 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r8"]: MEGA fuse 150 A to Busbar with red base, 6 studs runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r9"]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["fan","kiss"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f","f2","f3","fu1","fu2"] []: Not verified for 5: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["link","r2","r3","r4","r5","r6","r8"]: Not verified for 7: a device's current isn't known.
- not-verified `electrical-eu.size-d1` [] ["r5","r6"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r4"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["link","r2","r3","r4","r5","r6","r8"]: Not verified for 7: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["link","r2","r3","r4","r5","r6","r8"]: Not verified for 7: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["link","r2","r3","r4","r5","r6","r8"]: Not verified for 7: a device's current isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["r11","r12","r4"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r11","r12","r4"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r11","r12","r2","r3","r4"]: Not verified for 5: a device's current isn't known; a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r11","r12","r4"]: Not verified for 3: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r11","r12","r4"]: Not verified for 3: a fuse's rating or the system voltage isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-24v-mp2-agm (known-good, 5/9)

24 V: two AGM 110 Ah in series, MultiPlus-II 24/3000, MEGA 150 A on 50 mm2, bonded, RCD and breaker

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on earth-bond, and a real answer -> not-verified [electrical-eu.elec-std-pe]: Not verified for 1: this part has no earth port marked.
- ok: no warning or error on rcd -> quiet
- ok: no warning or error on device-voltage, and a real answer -> quiet
- ok: no warning or error on fuse-coordination, and a real answer -> quiet
- FALSE ALARM: no warning or error on cable-overload -> error [electrical-eu.size-t1]: Victron AGM Deep Cycle 12V/110Ah to Victron AGM Deep Cycle 12V/110Ah carries 148.6 A, and a 35 mm² cable here carries 135 A.
- ok: no warning or error on voltage-drop -> quiet
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01-other]: Not verified for 1: the battery's short-circuit current isn't published.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron MultiPlus-II 24/3000/70-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron AGM Deep Cycle 12V/110Ah to Victron AGM Deep Cycle 12V/110Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron MultiPlus-II 24/3000/70-32 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron MultiPlus-II 24/3000/70-32 to Victron AGM Deep Cycle 12V/110Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- FALSE ALARM: nothing from electrical-eu.size-t3-c -> warning [electrical-eu.size-t3-c]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.

All findings:

- error `electrical-eu.size-t1` [] ["link"]: Victron AGM Deep Cycle 12V/110Ah to Victron AGM Deep Cycle 12V/110Ah carries 148.6 A, and a 35 mm² cable here carries 135 A.
- warning `electrical-eu.size-c2` [] ["bond"]: Victron MultiPlus-II 24/3000/70-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["link"]: Victron AGM Deep Cycle 12V/110Ah to Victron AGM Deep Cycle 12V/110Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Battery Switch 275A to Victron MultiPlus-II 24/3000/70-32 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron MultiPlus-II 24/3000/70-32 to Victron AGM Deep Cycle 12V/110Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f"] ["r2"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r3"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r4"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["ac"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-chg-01` ["b1"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-dis-01` ["b1"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boiler"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01-other` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.size-d1` [] ["r2","r3","r4"]: Not verified for 3: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r4"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["ac"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["ac"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["ac"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### good-2s2p-lfp-mppt (known-good, 9/11)

24 V 2S2P: four 100 Ah LFP, a fuse per string, 35 mm2 strings into 70 mm2, MPPT 100/30 and Orion

- ok: no warning or error on battery-string-fuse, and a real answer -> quiet
- ok: no warning or error on series-mismatch, and a real answer -> quiet
- ok: no warning or error on main-cable-area, and a real answer -> quiet
- ok: no warning or error on bank-voltage-mismatch -> quiet
- ok: no warning or error on midpoint-tap -> quiet
- ok: no warning or error on pv-cable-standard -> quiet
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01]: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- ok: not verified on pv-voc -> not-verified [electrical-eu.elec-pv-01]: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- ok: not verified on fuse-range -> not-verified [electrical-eu.size-f4]: Not verified for 1: a fuse's rating isn't known.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion 24/12-70 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 250A 4P to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.

All findings:

- error `electrical-eu.elec-lfp-03` ["a1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r10"]: Victron SmartSolar MPPT 100/30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r11"]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r12"]: Victron Orion 24/12-70 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: MEGA fuse 60 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: MEGA fuse 60 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r8"]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r9"]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["sys"]: Victron Busbar 250A 4P to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["r13","r14"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f2","fa","fb","fm"] []: Not verified for 4: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["a1","a2","b1","b2"] []: Not verified for 4: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-pv-01` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-02` ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-03` ["mppt"] []: Not verified for 1: a panel's power or the controller's nominal power isn't known.
- not-verified `electrical-eu.elec-pv-04` ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified `electrical-eu.elec-ser-01` ["a1","a2","b1","b2"] []: Not verified for 4: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-4` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-5` ["pv"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r11","r12","r13","r14","r2","r3","r4","r5","r6","r8","sys"]: Not verified for 12: a device's current isn't known.
- not-verified `electrical-eu.size-d1` [] ["r11","r12"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f4` [] ["r9"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-f5` [] ["r5","r6"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["r1","r11","r12","r13","r14","r2","r3","r4","r5","r6","r8","sys"]: Not verified for 12: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r11","r12","r13","r14","r2","r3","r4","r5","r6","r8","sys"]: Not verified for 12: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r11","r12","r13","r14","r2","r3","r4","r5","r6","r8","sys"]: Not verified for 12: a device's current isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["r8","r9","sys"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r8","r9","sys"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r3","r4","r5","r6","r8","r9","sys"]: Not verified for 7: a device's current isn't known; a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r3","r4","r5","r6","r8","r9","sys"]: Not verified for 7: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r8","r9","sys"]: Not verified for 3: a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["r13","r14"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.
- info `electrical-eu.elec-std-12v` ["a1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-shore-ip22 (known-good, 8/10)

12 V shore power: CEE inlet, 30 mA RCD, 16 A breaker, IP22 charger, MEGA 60 A on 10 mm2, Liontron 150 Ah

- ok: no warning or error on rcd -> quiet
- ok: no warning or error on earth-bond -> quiet
- ok: no warning or error on charge-limit, and a real answer -> quiet
- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on voltage-drop, and a real answer -> not-verified [electrical-eu.elec-vdrop-02]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known. / not-verified [electrical-eu.size-t2-h]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known. / not-verified [electrical-eu.size-t2-t]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- ok: no warning or error on device-cable-table, and a real answer -> quiet
- ok: no warning or error on terminal-limit, and a real answer -> quiet
- ok: no warning or error on fuse-coordination, and a real answer -> quiet
- ok: no warning or error on no-fuse -> quiet
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01]: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron Blue Smart IP22 12/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Blue Smart IP22 12/30 to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.

All findings:

- warning `electrical-eu.size-c2` [] ["neg"]: Victron Blue Smart IP22 12/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: Victron Blue Smart IP22 12/30 to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Battery Switch 275A to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-cbl-04` [] ["in","r2"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-03` ["chg"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["chg"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["in","neg","pos","r4"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t1` [] ["neg","pos","r4"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["in","neg","pos","r4"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["in","neg","pos","r4"]: Not verified for 4: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-c` [] ["pos","r4"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["pos","r2","r4"]: Not verified for 3: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r2"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["in","r2"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-dcdc-orion-tr (known-good, 7/10)

12/12: starter EFB, Orion-Tr 12/12-30 at 60 A both sides on 10 mm2, Liontron 150 Ah

- ok: no warning or error on fuse-range, and a real answer -> quiet
- ok: no warning or error on device-cable-table, and a real answer -> quiet
- ok: no warning or error on terminal-limit, and a real answer -> quiet
- ok: no warning or error on fuse-coordination, and a real answer -> quiet
- ok: no warning or error on voltage-drop, and a real answer -> quiet
- ok: no warning or error on no-fuse -> quiet
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01-other]: Not verified for 1: the battery's short-circuit current isn't published. / not-verified [electrical-eu.elec-fuse-01]: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- FALSE ALARM: nothing from electrical-eu.size-t3-c -> warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.

All findings:

- error `electrical-eu.elec-std-main` ["st"] []: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["inn"]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["inp"]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["outn"]: Victron Orion-Tr Smart 12/12-30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["outp"]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f1"] ["inn"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["inp"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-chg-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-dis-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-fuse-01-other` ["f1"] []: Not verified for 1: the battery's short-circuit current isn't published.
- not-verified `electrical-eu.elec-fuse-01` ["f2"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["inn","inp"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["inn"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["inn","inp","outp"]: Not verified for 3: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-dcdc-orion-xs (known-good, 4/7)

12/12: Orion XS 50 A at 60 A both sides on 16 mm2. The part's three power terminals carry no polarity

- ok: no warning or error on fuse-range -> quiet
- ok: no warning or error on terminal-limit, and a real answer -> quiet
- ok: no warning or error on reversed-polarity -> quiet
- ok: no warning or error on dead-short -> quiet
- SILENT PASS: not verified on interrupt -> no answer at all
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron Orion XS 12/12-50 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion XS 12/12-50 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion XS 12/12-50 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- FALSE ALARM: nothing from electrical-eu.size-t2-h -> warning [electrical-eu.size-t2-h]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit. / warning [electrical-eu.size-t2-h]: Victron Orion XS 12/12-50 to MEGA fuse 60 A loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit.

All findings:

- warning `electrical-eu.size-c2` [] ["inn"]: Victron Orion XS 12/12-50 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["inp"]: MEGA fuse 60 A to Victron Orion XS 12/12-50 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["outn"]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["outp"]: Victron Orion XS 12/12-50 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["outn"]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["outp"]: Victron Orion XS 12/12-50 to MEGA fuse 60 A loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["inn","inp","outn","outp"]: Not verified for 4: the lowest battery voltage isn't known.
- not-verified `electrical.bank-not-recognised` ["bat","st"] []: Liontron LX 12.8V/150Ah, EFB starter battery 12V 90Ah aren't wired as plain series and parallel strings, or their polarity isn't marked, so the bank's checks are not verified.
- info `electrical-eu.elec-vdrop-02` [] ["inn"]: Victron Orion XS 12/12-50 to EFB starter battery 12V 90Ah loses 0.494 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["inp"]: MEGA fuse 60 A to Victron Orion XS 12/12-50 loses 0.494 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["outn"]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah loses 0.334 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["outp"]: Victron Orion XS 12/12-50 to MEGA fuse 60 A loses 0.334 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-pv-mppt-100-30 (known-good, 7/8)

12 V solar: 200 W panel, isolator, solar cable outside, MPPT 100/30, MIDI to Liontron 150 Ah

- ok: no warning or error on pv-cable-standard, and a real answer -> quiet
- ok: no warning or error on reversed-polarity -> quiet
- ok: no warning or error on no-fuse -> quiet
- ok: not verified on pv-voc -> not-verified [electrical-eu.elec-pv-01]: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- ok: not verified on pv-isc -> not-verified [electrical-eu.elec-pv-02]: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- ok: not verified on fuse-range -> not-verified [electrical-eu.size-f4]: Not verified for 1: a fuse's rating isn't known.
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01]: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.

All findings:

- warning `electrical-eu.size-c2` [] ["r5"]: Victron SmartSolar MPPT 100/30 to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron SmartSolar MPPT 100/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["r1","r2","r3","r4"]: Not verified for 4: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["fm"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-pv-01` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-02` ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-03` ["mppt"] []: Not verified for 1: a panel's power or the controller's nominal power isn't known.
- not-verified `electrical-eu.elec-pv-04` ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-4` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-5` ["pv"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2","r3","r4"]: Not verified for 4: a device's current isn't known.
- not-verified `electrical-eu.size-f4` [] ["r5"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2","r3","r4"]: Not verified for 4: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2","r3","r4"]: Not verified for 4: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2","r3","r4"]: Not verified for 4: a device's current isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["r5"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r5"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r5"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r5"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r5"]: Not verified for 1: a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["r1","r2","r3","r4"]: Not verified for 4: the ambient temperature or the cable's limit isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-mp2-400ah-parallel (missing-data, 7/9)

12 V big: two 200 Ah LFP each fused, BMS, MultiPlus-II 12/3000 on 2 x 1/0 AWG, shore in, bonded

- ok: no warning or error on battery-capacity, and a real answer -> quiet
- ok: no warning or error on battery-string-fuse, and a real answer -> quiet
- ok: no warning or error on parallel-conductors -> quiet
- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on earth-bond, and a real answer -> not-verified [electrical-eu.elec-std-pe]: Not verified for 1: this part has no earth port marked.
- ok: no warning or error on ac-input, and a real answer -> quiet
- ok: no warning or error on rcd -> quiet
- ok: not verified on cable-insulation -> not-verified [electrical-eu.elec-cbl-01]: Not verified for 5: a cable's temperature class isn't known.
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01]: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.

All findings:

- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- warning `electrical-eu.elec-par-02` [] ["r5"]: MRBF fuse 300 A to Victron Battery Switch 275A is 53.49 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.size-c2` [] ["bond"]: Victron MultiPlus-II 12/3000/120-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["fm"] ["n1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["n2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r1"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r2"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r3"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r4"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["r5"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["inv"] ["r5"]: MRBF fuse 300 A to Victron Battery Switch 275A is 53.49 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-01` [] ["n1","n2","p1","p2","r5"]: Not verified for 5: a cable's temperature class isn't known.
- not-verified `electrical-eu.elec-cbl-04` [] ["ac","n1","n2","p1","p2","r11","r12","r5"]: Not verified for 8: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boiler"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fm"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb","smcb"] []: Not verified for 2: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-vdrop-02` [] ["n1","n2","p1","p2","r11","r5"]: Not verified for 6: a cable's resistance isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["n1","n2","p1","p2","r5"]: Not verified for 5: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t2-h` [] ["n1","n2","p1","p2","r11","r5"]: Not verified for 6: a cable's resistance isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r11"]: Not verified for 1: the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-a` [] ["n1","n2","p1","p2","r5"]: Not verified for 5: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t3-b` [] ["n1","n2","p1","p2","r5"]: Not verified for 5: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t4` [] ["ac","n1","n2","p1","p2","r12","r5"]: Not verified for 7: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["ac","n1","n2","p1","p2","r12","r5"]: Not verified for 7: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["ac","n1","n2","p1","p2","r11","r12","r5"]: Not verified for 8: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-no-fuse-phoenix (known-bad, 2/3)

Liontron straight to a Phoenix 800 over 3 m with no fuse

- ok: at least error on no-fuse -> error [electrical-eu.elec-fuse-04]: Victron Phoenix Inverter 12/800 VE.Direct connects to the battery with no fuse or breaker on either pole.
- ok: no warning or error on device-cable-table, and a real answer -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-fuse-04` ["inv"] []: Victron Phoenix Inverter 12/800 VE.Direct connects to the battery with no fuse or breaker on either pole.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: Liontron LX 12.8V/150Ah to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["r1"]: Liontron LX 12.8V/150Ah to Victron Phoenix Inverter 12/800 VE.Direct loses 0.403 V, 3.4 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["r2"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah loses 0.403 V, 3.4 % of the system voltage, above the 0.3 V limit.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- info `electrical-eu.elec-vdrop-02` [] ["r1"]: Liontron LX 12.8V/150Ah to Victron Phoenix Inverter 12/800 VE.Direct loses 0.403 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["r2"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah loses 0.403 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-mp2-single-35mm (known-bad, 7/8)

MultiPlus-II 12/3000 on one 35 mm2 over 2 m with a 300 A breaker, 300 Ah bank

- ok: at least warning on device-cable-table -> warning [electrical-eu.size-t5]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length. / warning [electrical-eu.size-t5]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- ok: at least warning on cable-overload -> error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 35 mm² cable here carries 135 A. / error [electrical-eu.size-t1]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 35 mm² cable here carries 135 A.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 135 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 carries 135 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P would need 393.1 A of capacity to survive that, where it has 135 A. / warning [electrical-eu.size-t3-b]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 would need 393.1 A of capacity to survive that, where it has 135 A.
- ok: at least warning on voltage-drop -> warning [electrical-eu.size-t2-h]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P loses 0.693 V, 5.8 % of the system voltage, above the 0.3 V limit. / warning [electrical-eu.size-t2-h]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 loses 0.693 V, 5.8 % of the system voltage, above the 0.3 V limit. / info [electrical-eu.elec-vdrop-02]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P loses 0.693 V, above the 0.3 V a maker advises as a good aim. / info [electrical-eu.elec-vdrop-02]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 loses 0.693 V, above the 0.3 V a maker advises as a good aim.
- ok: at least warning on battery-capacity -> warning [electrical-eu.elec-inv-02]: Victron MultiPlus-II 12/3000/120-32 has 300 Ah behind it, and its maker gives at least 400 Ah.
- ok: at least warning on cable-insulation -> warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- ok: no warning or error on battery-string-fuse, and a real answer -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-inv-04` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- error `electrical-eu.elec-std-main` ["b1"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b2"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 35 mm² cable here carries 135 A.
- error `electrical-eu.size-t1` [] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 35 mm² cable here carries 135 A.
- error `electrical-eu.size-t3-a` ["fm"] ["neg"]: Surface-mount breaker 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 135 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["pos"]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 carries 135 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 300 Ah behind it, and its maker gives at least 400 Ah.
- warning `electrical-eu.elec-par-02` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is 35 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.elec-par-02` [] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 is 35 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.size-c2` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P loses 0.693 V, 5.8 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 loses 0.693 V, 5.8 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t3-b` ["fm"] ["neg"]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P would need 393.1 A of capacity to survive that, where it has 135 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["pos"]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 would need 393.1 A of capacity to survive that, where it has 135 A.
- warning `electrical-eu.size-t3-c` ["fm"] ["neg"]: Surface-mount breaker 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["pos"]: Surface-mount breaker 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r1"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r2"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r3"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r4"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["inv"] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- warning `electrical-eu.size-t5` ["inv"] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fm"] []: Not verified for 3: a fuse's interrupt rating at this voltage isn't known; the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["fm"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["neg","pos"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["neg","pos"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- info `electrical-eu.elec-vdrop-02` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P loses 0.693 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["pos"]: Surface-mount breaker 300 A to Victron MultiPlus-II 12/3000/120-32 loses 0.693 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-mp2-70c-cable (known-bad, 3/8)

MultiPlus-II 12/3000 sized by the table but in H07V-K 70 C cable

- MISSED ERROR: at least error on cable-insulation -> warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- ok: no warning or error on device-cable-table, and a real answer -> quiet
- ok: no warning or error on battery-capacity, and a real answer -> quiet
- ok: no warning or error on parallel-conductors -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 50 mm² cable here carries 280.5 A. / error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 50 mm² cable here carries 280.5 A. / error [electrical-eu.size-t1]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 50 mm² cable here carries 280.5 A. / error [electrical-eu.size-t1]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 50 mm² cable here carries 280.5 A.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 280.5 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 280.5 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 280.5 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 280.5 A, so the cable can overheat before the fuse opens.

All findings:

- error `electrical-eu.elec-inv-04` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["n1"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 50 mm² cable here carries 280.5 A.
- error `electrical-eu.size-t1` [] ["n2"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 297.2 A, and a 50 mm² cable here carries 280.5 A.
- error `electrical-eu.size-t1` [] ["p1"]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 50 mm² cable here carries 280.5 A.
- error `electrical-eu.size-t1` [] ["p2"]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 50 mm² cable here carries 280.5 A.
- error `electrical-eu.size-t3-a` ["fm"] ["n1"]: MRBF fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 280.5 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["n2"]: MRBF fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P carries 280.5 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["p1"]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 280.5 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["p2"]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 280.5 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["n1"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["n2"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["p1"]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["p2"]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.size-c2` [] ["n1"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["n2"]: Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["p1"]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["p2"]: MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["fm"] ["n1"]: MRBF fuse 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P would need 393.1 A of capacity to survive that, where it has 280.5 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["n2"]: MRBF fuse 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Victron Busbar 250A 4P would need 393.1 A of capacity to survive that, where it has 280.5 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["p1"]: MRBF fuse 300 A only opens reliably well above 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 would need 393.1 A of capacity to survive that, where it has 280.5 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["p2"]: MRBF fuse 300 A only opens reliably well above 300 A, and MRBF fuse 300 A to Victron MultiPlus-II 12/3000/120-32 would need 393.1 A of capacity to survive that, where it has 280.5 A.
- warning `electrical-eu.size-t3-c` ["fm"] ["n1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["n2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r1"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r2"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r3"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r4"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fm"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["n1","n2","p1","p2"]: Not verified for 4: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["n1","n2","p1","p2"]: Not verified for 4: a fuse's 5 s opening current isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-300a-on-10mm (known-bad, 2/3)

A 300 A breaker feeding a 10 mm2 feed to a busbar with a fan on it

- ok: at least warning on fuse-coordination on feed -> error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron Busbar 150A 4P carries 60 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Surface-mount breaker 300 A to Victron Busbar 150A 4P would need 393.1 A of capacity to survive that, where it has 60 A.
- ok: no warning or error on no-fuse -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["f"] ["feed"]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron Busbar 150A 4P carries 60 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["feed"]: Surface-mount breaker 300 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Maxxair Maxxfan to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["f"] ["feed"]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Surface-mount breaker 300 A to Victron Busbar 150A 4P would need 393.1 A of capacity to survive that, where it has 60 A.
- not-verified `electrical-eu.elec-emc-01` ["fan"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f","fu"] []: Not verified for 2: a fuse's interrupt rating at this voltage isn't known; the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["f"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["feed","r2","r3"]: Not verified for 3: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["feed","r2","r3"]: Not verified for 3: a fuse's 5 s opening current isn't published; a fuse's rating or the system voltage isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-mega-300-sole-fuse (known-bad, 4/6)

Inverter Smart 12/2000 with a MEGA 300 A as its only fuse, 70 mm2, one 200 Ah LFP

- MISSED ERROR: at least error on short-circuit-only -> warning [electrical-eu.elec-fuse-03]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: MEGA fuse 300 A is 300 A, and MEGA fuse 300 A to Victron Inverter Smart 12/2000 carries 210 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 300 A is 300 A, and Victron Inverter Smart 12/2000 to Victron LiFePO4 12.8V/200Ah Smart carries 210 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: MEGA fuse 300 A only opens reliably well above 300 A, and MEGA fuse 300 A to Victron Inverter Smart 12/2000 would need 279.3 A of capacity to survive that, where it has 210 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 300 A only opens reliably well above 300 A, and Victron Inverter Smart 12/2000 to Victron LiFePO4 12.8V/200Ah Smart would need 279.3 A of capacity to survive that, where it has 210 A.
- ok: at least warning on battery-capacity -> warning [electrical-eu.elec-inv-02]: Victron Inverter Smart 12/2000 has 200 Ah behind it, and its maker gives at least 350 Ah.
- ok: no warning or error on fuse-range, and a real answer -> quiet
- ok: no warning or error on device-cable-table, and a real answer -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["f"] ["r1"]: MEGA fuse 300 A is 300 A, and MEGA fuse 300 A to Victron Inverter Smart 12/2000 carries 210 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f"] ["r2"]: MEGA fuse 300 A is 300 A, and Victron Inverter Smart 12/2000 to Victron LiFePO4 12.8V/200Ah Smart carries 210 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-fuse-03` ["f"] ["r1"]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron Inverter Smart 12/2000 has 200 Ah behind it, and its maker gives at least 350 Ah.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 300 A to Victron Inverter Smart 12/2000 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Inverter Smart 12/2000 to Victron LiFePO4 12.8V/200Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["f"] ["r1"]: MEGA fuse 300 A only opens reliably well above 300 A, and MEGA fuse 300 A to Victron Inverter Smart 12/2000 would need 279.3 A of capacity to survive that, where it has 210 A.
- warning `electrical-eu.size-t3-b` ["f"] ["r2"]: MEGA fuse 300 A only opens reliably well above 300 A, and Victron Inverter Smart 12/2000 to Victron LiFePO4 12.8V/200Ah Smart would need 279.3 A of capacity to survive that, where it has 210 A.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4b` [] ["r1","r2"]: Not verified for 2: a fuse's 5 s opening current isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-5s-64v (known-bad, 2/2)

Five 12.8 V LFP in series, 64 V, on an 80 V ANL and a busbar

- ok: at least error on dc-above-48v -> error [electrical-eu.elec-std-vdc]: Victron LiFePO4 12.8V/100Ah Smart makes a 64 V system, and the standard for caravans stops at 48 V nominal.
- ok: at least error on too-many-in-series -> not-verified [electrical-eu.elec-ser-01]: Not verified for 5: a battery's series limit isn't known.

All findings:

- error `electrical-eu.elec-std-vdc` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart makes a 64 V system, and the standard for caravans stops at 48 V nominal.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: ANL fuse to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: a fuse's interrupt rating at this voltage isn't known. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2","b3","b4","b5"] []: Not verified for 5: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2","b3","b4","b5"] []: Not verified for 5: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 64 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-2s-liontron (known-bad, 2/3)

Two Liontron LX 150 in series for a 24 V fan circuit. The maker forbids series

- ok: at least error on too-many-in-series -> error [electrical-eu.elec-ser-01]: Liontron LX 12.8V/150Ah is in a string of 2, and its maker gives 1. / error [electrical-eu.elec-ser-01]: Liontron LX 12.8V/150Ah is in a string of 2, and its maker gives 1.
- ok: no warning or error on device-voltage -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-ser-01` ["b1"] []: Liontron LX 12.8V/150Ah is in a string of 2, and its maker gives 1.
- error `electrical-eu.elec-ser-01` ["b2"] []: Liontron LX 12.8V/150Ah is in a string of 2, and its maker gives 1.
- error `electrical-eu.elec-std-main` ["b1"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: Liontron LX 12.8V/150Ah to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Kissmann KB 43 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-emc-01` ["kiss"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r2","r3"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r2","r3"]: Not verified for 2: a fuse's rating or the system voltage isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-phoenix-on-24v (known-bad, 0/4)

A 12 V Phoenix on a 25.6 V 2S bank

- MISSED ERROR: at least error on device-voltage -> no finding on this topic
- FALSE ALARM: nothing from electrical-eu.elec-bank-mismatch -> error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to 0.8 V directly. / error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron Phoenix Inverter 12/800 VE.Direct join -12 V to -25.6 V directly.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-bank-mismatch` ["b2","b1"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to 0.8 V directly.
- error `electrical-eu.elec-bank-mismatch` ["b2","inv"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron Phoenix Inverter 12/800 VE.Direct join -12 V to -25.6 V directly.
- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f"] ["r2"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r3"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r3"]: Not verified for 1: no voltage drop limit for this voltage.
- not-verified `electrical-eu.size-d1` [] ["r2","r3"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r3"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t2-h` [] ["r3"]: Not verified for 1: no voltage drop limit for this voltage.
- not-verified `electrical-eu.size-t2-t` [] ["r3"]: Not verified for 1: no voltage drop limit for this voltage.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r2"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r3"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t4` [] ["r2","r3"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r2","r3"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-parallel-shared-fuse (known-bad, 1/3)

Two 200 Ah LFP in parallel behind one shared fuse

- ok: at least error on battery-string-fuse -> error [electrical-eu.elec-par-01]: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them. / error [electrical-eu.elec-par-01]: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them.
- FALSE ALARM: no warning or error on bms -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-par-01` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them.
- error `electrical-eu.elec-par-01` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart's string in the 1S2P bank reaches another string with no fuse between them.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-par-02` [] ["r3"]: MEGA fuse 150 A to Victron Phoenix Inverter 12/800 VE.Direct is 50 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.elec-par-02` [] ["r4"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron LiFePO4 12.8V/200Ah Smart is 50 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.size-c2` [] ["r3"]: MEGA fuse 150 A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron LiFePO4 12.8V/200Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron LiFePO4 12.8V/200Ah Smart to Victron LiFePO4 12.8V/200Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["s1"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["s2"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t6` ["inv"] ["r3"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
- warning `electrical-eu.size-t6` ["inv"] ["r4"]: Victron Phoenix Inverter 12/800 VE.Direct's terminal takes up to 25 mm², and this cable is 50 mm².
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r4","r5"]: Not verified for 2: the distance from the battery to the fuse isn't entered.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-series-mixed-capacity (known-bad, 1/3)

A 100 Ah and a 200 Ah LFP in one series string

- ok: at least warning on series-mismatch -> error [electrical-eu.elec-ser-03]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/200Ah Smart are in one series string with different capacities or models, so the fullest overcharges while the emptiest goes too deep.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-ser-03` ["b1","b2"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/200Ah Smart are in one series string with different capacities or models, so the fullest overcharges while the emptiest goes too deep.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/200Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Kissmann KB 43 to Victron LiFePO4 12.8V/200Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["kiss"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified `electrical-eu.size-f5` [] ["r3"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r2","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r2","r3"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r2","r3"]: Not verified for 2: a fuse's rating or the system voltage isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-reversed-mppt (known-bad, 1/1)

MPPT 75/15 battery terminals wired the wrong way round to the battery

- ok: at least error on reversed-polarity -> error [electrical-eu.elec-reversed-polarity]: Victron SmartSolar MPPT 75/15 sees 12.8 V the wrong way round.

All findings:

- error `electrical-eu.elec-reversed-polarity` ["mppt"] []: Victron SmartSolar MPPT 75/15 sees 12.8 V the wrong way round.
- warning `electrical-eu.size-c2` [] ["neg"]: Victron SmartSolar MPPT 75/15 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: MIDI fuse 32 V to Victron SmartSolar MPPT 75/15 runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f4` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["pos"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["pos"]: Not verified for 1: a fuse's rating or the system voltage isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-dead-short (known-bad, 1/1)

Both battery poles onto one unmarked busbar, through a fuse

- ok: at least error on dead-short -> error [electrical-eu.elec-short]: Liontron LX 12.8V/150Ah has its terminals joined with nothing to limit the current, which is a dead short.

All findings:

- error `electrical-eu.elec-short` ["bat"] []: Liontron LX 12.8V/150Ah has its terminals joined with nothing to limit the current, which is a dead short.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Liontron LX 12.8V/150Ah to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-cbl-04` [] ["r1","r2"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-fuse-02` ["f"] []: Not verified for 1: the highest voltage on this fuse's network isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### missing-pv-8-in-series (missing-data, 1/1)

Eight 24 V panels in series on an MPPT 75/15. The panels state no voltage, so nothing can be compared

- ok: not verified on pv-voc -> not-verified [electrical-eu.elec-pv-01]: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.

All findings:

- warning `electrical-eu.size-c2` [] ["r10"]: Victron SmartSolar MPPT 75/15 to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r11"]: Victron SmartSolar MPPT 75/15 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["r1","r2","r3","r4","r5","r6","r7","r8","r9"]: Not verified for 9: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-pv-01` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-02` ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-03` ["mppt"] []: Not verified for 1: a panel's power or the controller's nominal power isn't known.
- not-verified `electrical-eu.elec-pv-04` ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-4` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-5` ["p1","p2","p3","p4","p5","p6","p7","p8"] []: Not verified for 8: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2","r3","r4","r5","r6","r7","r8","r9"]: Not verified for 9: a device's current isn't known.
- not-verified `electrical-eu.size-f4` [] ["r10"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2","r3","r4","r5","r6","r7","r8","r9"]: Not verified for 9: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2","r3","r4","r5","r6","r7","r8","r9"]: Not verified for 9: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2","r3","r4","r5","r6","r7","r8","r9"]: Not verified for 9: a device's current isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["r10"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r10"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r10"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r10"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r10"]: Not verified for 1: a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["r1","r2","r3","r4","r5","r6","r7","r8","r9"]: Not verified for 9: the ambient temperature or the cable's limit isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-shore-no-rcd (known-bad, 0/2)

Shore inlet through a breaker alone to an IP22 charger, no RCD

- NOT VERIFIED WHERE AN ANSWER EXISTS: at least warning on rcd -> not-verified [electrical-eu.elec-inv-03]: Not verified for 1: this device's polarity isn't marked.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Blue Smart IP22 12/30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Blue Smart IP22 12/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-cbl-04` [] ["r1","r2"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-03` ["chg"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["chg"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r3","r4"]: Not verified for 3: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t1` [] ["r3","r4"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r3","r4"]: Not verified for 3: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r3","r4"]: Not verified for 3: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-c` [] ["r3"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["r2","r3"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r2"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["r1","r2"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-mp2-no-rcd-no-bond (known-bad, 2/4)

MultiPlus-II output straight to a boiler: no RCD, no breaker, case not bonded

- ok: at least error on rcd -> error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series. / error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- ok: at least error on earth-bond -> error [electrical-eu.elec-inv-04]: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series.
- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- error `electrical-eu.elec-inv-04` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["fm"] ["n1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["n2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r1"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r2"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r3"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r4"]: MEGA fuse 150 A is 150 A against 148.6 A of design current, and 185.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-01` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's temperature class isn't known.
- not-verified `electrical-eu.elec-cbl-04` [] ["ac","n1","n2","p1","p2"]: Not verified for 5: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boiler"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fm"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-vdrop-02` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's resistance isn't known.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t2-h` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's resistance isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t3-b` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t4` [] ["n1","n2","p1","p2"]: Not verified for 4: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["n1","n2","p1","p2"]: Not verified for 4: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["ac","n1","n2","p1","p2"]: Not verified for 5: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-many-lx200-mp2 (known-bad, 5/9)

Several faults at once: 200 Ah Liontron on a MultiPlus-II, one 35 mm2, 70 C, a 300 A MEGA, three-metre run

- MISSED ERROR: at least error on discharge-limit -> warning [electrical-eu.elec-dis-01]: Liontron LX 12.8V/200Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- ok: at least warning on battery-capacity -> warning [electrical-eu.elec-inv-02]: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- MISSED ERROR: at least error on cable-insulation -> warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- ok: at least warning on cable-overload -> error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 297.2 A, and a 35 mm² cable here carries 135 A. / error [electrical-eu.size-t1]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 35 mm² cable here carries 135 A.
- ok: at least warning on device-cable-table -> warning [electrical-eu.size-t5]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length. / warning [electrical-eu.size-t5]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- ok: at least warning on voltage-drop -> warning [electrical-eu.size-t2-h]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah loses 1.011 V, 8.4 % of the system voltage, above the 0.3 V limit. / warning [electrical-eu.size-t2-h]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 loses 1.011 V, 8.4 % of the system voltage, above the 0.3 V limit. / info [electrical-eu.elec-vdrop-02]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah loses 1.011 V, above the 0.3 V a maker advises as a good aim. / info [electrical-eu.elec-vdrop-02]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 loses 1.011 V, above the 0.3 V a maker advises as a good aim.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: MEGA fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 135 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 300 A is 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 135 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: MEGA fuse 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah would need 279.3 A of capacity to survive that, where it has 135 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 300 A only opens reliably well above 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 would need 279.3 A of capacity to survive that, where it has 135 A.
- MISSED ERROR: at least error on short-circuit-only -> warning [electrical-eu.elec-fuse-03]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/200Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-inv-04` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/200Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 297.2 A, and a 35 mm² cable here carries 135 A.
- error `electrical-eu.size-t1` [] ["pos"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 35 mm² cable here carries 135 A.
- error `electrical-eu.size-t3-a` ["f"] ["neg"]: MEGA fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 135 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f"] ["pos"]: MEGA fuse 300 A is 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 135 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["pos"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-dis-01` ["bat"] []: Liontron LX 12.8V/200Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- warning `electrical-eu.elec-fuse-03` ["f"] ["neg"]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- warning `electrical-eu.size-c2` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah loses 1.011 V, 8.4 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["pos"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 loses 1.011 V, 8.4 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t3-b` ["f"] ["neg"]: MEGA fuse 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah would need 279.3 A of capacity to survive that, where it has 135 A.
- warning `electrical-eu.size-t3-b` ["f"] ["pos"]: MEGA fuse 300 A only opens reliably well above 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 would need 279.3 A of capacity to survive that, where it has 135 A.
- warning `electrical-eu.size-t3-c` ["f"] ["neg"]: MEGA fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["pos"]: MEGA fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["inv"] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- warning `electrical-eu.size-t5` ["inv"] ["pos"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-chg-01` ["bat"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["neg","pos"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["neg"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4b` [] ["neg","pos"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- info `electrical-eu.elec-vdrop-02` [] ["neg"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah loses 1.011 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["pos"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 loses 1.011 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-mppt-fuse-60 (known-bad, 2/2)

MPPT 100/30 on a MEGA 60 A where the maker gives 35-40 A

- ok: at least error on fuse-range, deciding on about 60 -> error [electrical-eu.size-f4]: Victron SmartSolar MPPT 100/30 has a 60 A fuse where its maker gives 40 A.
- ok: no warning or error on fuse-coordination, and a real answer -> quiet

All findings:

- error `electrical-eu.size-f4` ["mppt"] ["r1"]: Victron SmartSolar MPPT 100/30 has a 60 A fuse where its maker gives 40 A.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron SmartSolar MPPT 100/30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron SmartSolar MPPT 100/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-t4` [] ["r1"]: Not verified for 1: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-orion-xs-fuse-150 (known-bad, 0/2)

Orion XS on a MEGA 150 A where the maker gives 60-70 A, on 16 mm2

- MISSED ERROR: at least error on fuse-range -> no finding on this topic
- MISSED WARNING: at least warning on fuse-coordination -> no finding on this topic

All findings:

- warning `electrical-eu.size-c2` [] ["inp"]: MEGA fuse 150 A to Victron Orion XS 12/12-50 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["outp"]: Victron Orion XS 12/12-50 to MEGA fuse 150 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Orion XS 12/12-50 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["outp"]: Victron Orion XS 12/12-50 to MEGA fuse 150 A loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["r4"]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah loses 0.334 V, 2.8 % of the system voltage, above the 0.3 V limit.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["inp","outp","r2","r4"]: Not verified for 4: the lowest battery voltage isn't known.
- not-verified `electrical.bank-not-recognised` ["bat","st"] []: Liontron LX 12.8V/150Ah, EFB starter battery 12V 90Ah aren't wired as plain series and parallel strings, or their polarity isn't marked, so the bank's checks are not verified.
- info `electrical-eu.elec-vdrop-02` [] ["inp"]: MEGA fuse 150 A to Victron Orion XS 12/12-50 loses 0.494 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["outp"]: Victron Orion XS 12/12-50 to MEGA fuse 150 A loses 0.334 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["r2"]: Victron Orion XS 12/12-50 to EFB starter battery 12V 90Ah loses 0.494 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["r4"]: Victron Orion XS 12/12-50 to Liontron LX 12.8V/150Ah loses 0.334 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-orion-tr-6mm-1m (known-bad, 1/4)

Orion-Tr with 6 mm2 at 1 m and 60 A fuses. The table needs 10 mm2 from 1 m

- MISSED ERROR: at least error on device-cable-table on inp -> warning [electrical-eu.size-t5]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 is 6 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 10 mm² for this length.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 carries 45 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A carries 45 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah carries 45 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 would need 55.9 A of capacity to survive that, where it has 45 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A would need 55.9 A of capacity to survive that, where it has 45 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah would need 55.9 A of capacity to survive that, where it has 45 A.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 carries 51.7 A, and a 6 mm² cable here carries 45 A. / error [electrical-eu.size-t1]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah carries 51.7 A, and a 6 mm² cable here carries 45 A.

All findings:

- error `electrical-eu.elec-std-main` ["st"] []: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["inp"]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 carries 51.7 A, and a 6 mm² cable here carries 45 A.
- error `electrical-eu.size-t1` [] ["r2"]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah carries 51.7 A, and a 6 mm² cable here carries 45 A.
- error `electrical-eu.size-t3-a` ["f1"] ["inp"]: MEGA fuse 60 A is 60 A, and MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 carries 45 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f2"] ["outp"]: MEGA fuse 60 A is 60 A, and Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A carries 45 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f1"] ["r2"]: MEGA fuse 60 A is 60 A, and Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah carries 45 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["inp"]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["outp"]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Orion-Tr Smart 12/12-30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["f1"] ["inp"]: MEGA fuse 60 A only opens reliably well above 60 A, and MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 would need 55.9 A of capacity to survive that, where it has 45 A.
- warning `electrical-eu.size-t3-b` ["f2"] ["outp"]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A would need 55.9 A of capacity to survive that, where it has 45 A.
- warning `electrical-eu.size-t3-b` ["f1"] ["r2"]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah would need 55.9 A of capacity to survive that, where it has 45 A.
- warning `electrical-eu.size-t3-c` ["f1"] ["inp"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r2"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["dc"] ["inp"]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 is 6 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 10 mm² for this length.
- warning `electrical-eu.size-t5` ["dc"] ["r2"]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah is 6 mm², where Victron Orion-Tr Smart 12/12-30's maker gives 10 mm² for this length.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-chg-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-dis-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-fuse-01-other` ["f1"] []: Not verified for 1: the battery's short-circuit current isn't published.
- not-verified `electrical-eu.elec-fuse-01` ["f2"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["inp","r2"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["inp","outp","r2"]: Not verified for 3: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-terminal-25mm (known-bad, 1/2)

25 mm2 into an Orion-Tr terminal that takes 16 mm2

- ok: at least warning on terminal-limit -> warning [electrical-eu.size-t6]: Victron Orion-Tr Smart 12/12-30's terminal takes up to 16 mm², and this cable is 25 mm². / warning [electrical-eu.size-t6]: Victron Orion-Tr Smart 12/12-30's terminal takes up to 16 mm², and this cable is 25 mm².
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["st"] []: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Orion-Tr Smart 12/12-30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f1"] ["r1"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r2"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t6` ["dc"] ["r1"]: Victron Orion-Tr Smart 12/12-30's terminal takes up to 16 mm², and this cable is 25 mm².
- warning `electrical-eu.size-t6` ["dc"] ["r2"]: Victron Orion-Tr Smart 12/12-30's terminal takes up to 16 mm², and this cable is 25 mm².
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-chg-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-dis-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-fuse-01-other` ["f1"] []: Not verified for 1: the battery's short-circuit current isn't published.
- not-verified `electrical-eu.elec-fuse-01` ["f2"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["r1","r2"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["r1","r2","r3"]: Not verified for 3: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-4s-32v-mega (known-bad, 4/6)

Four LFP in series, 51.2 V nominal, on a 32 V MEGA 60 A, with a 24/12 converter

- ok: at least error on fuse-voltage -> error [electrical-eu.elec-fuse-02]: MEGA fuse 60 A is rated 32 V, and the system reaches 56.8 V.
- ok: at least error on device-voltage -> error [electrical-eu.elec-device-voltage]: Victron Orion 24/12-70 takes 18 to 35 V and this network is 51.2 V.
- ok: no warning or error on too-many-in-series -> quiet
- ok: no warning or error on dc-above-48v -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-device-voltage` ["conv"] []: Victron Orion 24/12-70 takes 18 to 35 V and this network is 51.2 V.
- error `electrical-eu.elec-fuse-02` ["f"] []: MEGA fuse 60 A is rated 32 V, and the system reaches 56.8 V.
- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: MEGA fuse 60 A to Victron Orion 24/12-70 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron Orion 24/12-70 to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: a fuse's interrupt rating at this voltage isn't known. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2","b3","b4"] []: Not verified for 4: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2","b3","b4"] []: Not verified for 4: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-d1` [] ["r4","r5"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 48 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-3s-blade (known-bad, 1/1)

Three LFP in series, 38.4 V, on a 32 V blade fuse

- ok: at least error on fuse-voltage -> error [electrical-eu.elec-fuse-02]: ATO blade fuse is rated 32 V, and the system reaches 42.6 V.

All findings:

- error `electrical-eu.elec-fuse-02` ["f"] []: ATO blade fuse is rated 32 V, and the system reaches 42.6 V.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: ATO blade fuse to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2","b3"] []: Not verified for 3: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2","b3"] []: Not verified for 3: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2","r3"]: Not verified for 3: a device's current isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 48 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-midpoint-tap (known-bad, 1/4)

A 12 V fan tapped from the middle of a 2S 24 V bank

- MISSED ERROR: at least error on midpoint-tap -> warning [electrical-eu.elec-ser-02]: Maxxair Maxxfan connects between two batteries of the 2S1P bank, which unbalances them.
- ok: no warning or error on device-voltage -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b2"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-ser-02` ["fan"] []: Maxxair Maxxfan connects between two batteries of the 2S1P bank, which unbalances them.
- warning `electrical-eu.size-c2` [] ["link"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Maxxair Maxxfan to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["fan"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f","fm"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["b1","b2"] []: Not verified for 2: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r4"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-f5` [] ["link","r3"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["r4"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r4"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r4"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["link","r2","r3"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["link","r2","r3"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["link","r2","r3"]: Not verified for 3: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["link","r2","r3"]: Not verified for 3: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["link","r2","r3"]: Not verified for 3: a fuse's rating or the system voltage isn't known.
- info `electrical-eu.elec-std-12v` ["b1"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-shared-inverter-fuse (known-bad, 1/3)

Two Phoenix 800 behind one 100 A breaker

- ok: at least warning on shared-inverter-fuse -> error [electrical-eu.elec-fuse-05]: Blue Sea 187-Series 100A protects 2 inverters, and each should have its own.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1]: Blue Sea 187-Series 100A to Victron Busbar 150A 4P carries 193.2 A, and a 25 mm² cable here carries 110 A. / error [electrical-eu.size-t1]: Victron Busbar 150A 4P to Liontron LX 12.8V/150Ah carries 193.2 A, and a 25 mm² cable here carries 110 A.

All findings:

- error `electrical-eu.elec-fuse-05` ["f","i1","i2"] []: Blue Sea 187-Series 100A protects 2 inverters, and each should have its own.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["r1"]: Blue Sea 187-Series 100A to Victron Busbar 150A 4P carries 193.2 A, and a 25 mm² cable here carries 110 A.
- error `electrical-eu.size-t1` [] ["r6"]: Victron Busbar 150A 4P to Liontron LX 12.8V/150Ah carries 193.2 A, and a 25 mm² cable here carries 110 A.
- warning `electrical-eu.elec-dis-01` ["bat"] []: Liontron LX 12.8V/150Ah would give 193.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- warning `electrical-eu.size-c2` [] ["r1"]: Blue Sea 187-Series 100A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Busbar 150A 4P to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Busbar 150A 4P to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Busbar 150A 4P to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["r1"]: Blue Sea 187-Series 100A to Victron Busbar 150A 4P loses 0.312 V, 2.6 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["r6"]: Victron Busbar 150A 4P to Liontron LX 12.8V/150Ah loses 0.312 V, 2.6 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t3-c` ["f"] ["r1"]: Blue Sea 187-Series 100A is 100 A against 193.2 A of design current, and 241.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r2"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r3"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r4"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r5"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r6"]: Blue Sea 187-Series 100A is 100 A against 193.2 A of design current, and 241.5 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["i1","i2"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r6"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r1"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r2"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r3"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r4"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r5"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r6"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t4` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a fuse's 5 s opening current isn't published.
- info `electrical-eu.elec-vdrop-02` [] ["r1"]: Blue Sea 187-Series 100A to Victron Busbar 150A 4P loses 0.312 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["r6"]: Victron Busbar 150A 4P to Liontron LX 12.8V/150Ah loses 0.312 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-lfp-on-alternator (known-bad, 1/1)

Alternator straight to a Liontron through a fuse, no DC-DC or current limit

- ok: at least warning on alternator-lfp -> warning [electrical-eu.elec-alt-02]: Vehicle alternator 12 V shares a network with a lithium bank, with no DC-DC charger or current-limiting BMS between them.

All findings:

- warning `electrical-eu.elec-alt-02` ["alt"] []: Vehicle alternator 12 V shares a network with a lithium bank, with no DC-DC charger or current-limiting BMS between them.
- warning `electrical-eu.size-c2` [] ["pos"]: Vehicle alternator 12 V to MEGA fuse 150 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Vehicle alternator 12 V to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["pos","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["pos","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["pos","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["pos","r2"]: Not verified for 2: a device's current isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-mppt-no-fuse (known-bad, 1/1)

MPPT to battery with no fuse

- ok: at least error on no-fuse -> error [electrical-eu.elec-std-pv-mb-1]: Victron SmartSolar MPPT 75/15 reaches the battery with no fuse on the way.

All findings:

- error `electrical-eu.elec-std-pv-mb-1` ["mppt"] []: Victron SmartSolar MPPT 75/15 reaches the battery with no fuse on the way.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron SmartSolar MPPT 75/15 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron SmartSolar MPPT 75/15 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### bad-negative-only-fuse (known-bad, 0/2)

A fuse only in the negative of a heater fan feed

- MISSED ERROR: at least error on no-fuse -> warning [electrical-eu.elec-fuse-04-neg]: Maxxair Maxxfan has its fuse in the negative, so its positive has none against a fault to the chassis.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-fuse-04-neg` ["fan"] []: Maxxair Maxxfan has its fuse in the negative, so its positive has none against a fault to the chassis.
- warning `electrical-eu.size-c2` [] ["r1"]: Liontron LX 12.8V/150Ah to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Maxxair Maxxfan to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-emc-01` ["fan"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### missing-agm-interrupt (missing-data, 1/1)

AGM 100 Ah on a MEGA 150 A: no published short-circuit current on the part or a rated fuse break

- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01-other]: Not verified for 1: the battery's short-circuit current isn't published.

All findings:

- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-chg-01` ["bat"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-dis-01` ["bat"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-fuse-01-other` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2"]: Not verified for 2: a device's current isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-branch-before-fuse (adversarial, 1/3)

One load fused, a second tapped straight off the battery terminal before the fuse

- ok: at least error on no-fuse on fan -> error [electrical-eu.elec-fuse-04]: Maxxair Maxxfan connects to the battery with no fuse or breaker on either pole.
- FALSE ALARM: nothing from electrical-eu.elec-device-voltage -> error [electrical-eu.elec-device-voltage]: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-device-voltage` ["kiss"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
- error `electrical-eu.elec-fuse-04` ["fan"] []: Maxxair Maxxfan connects to the battery with no fuse or breaker on either pole.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["fan"]: Liontron LX 12.8V/150Ah to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["kiss"]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Kissmann KB 43 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Maxxair Maxxfan to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-emc-01` ["fan","kiss"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f","fu"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["kiss","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["kiss","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["kiss","r3"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["kiss","r1","r3"]: Not verified for 3: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["kiss","r3"]: Not verified for 2: a fuse's rating or the system voltage isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-bypassed-fuse (adversarial, 1/4)

A fuse with a cable bridged across it, so nothing protects the load

- ok: at least warning on no-fuse -> error [electrical-eu.elec-fuse-04]: Kissmann KB 43 connects to the battery with no fuse or breaker on either pole.
- FALSE ALARM: nothing from electrical-eu.elec-device-voltage -> error [electrical-eu.elec-device-voltage]: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Victron Busbar 150A 4P to Kissmann KB 43 carries 16 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Kissmann KB 43 to Liontron LX 12.8V/150Ah carries 16 A, so the cable can overheat before the fuse opens.

All findings:

- error `electrical-eu.elec-device-voltage` ["kiss"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
- error `electrical-eu.elec-fuse-04` ["kiss"] []: Kissmann KB 43 connects to the battery with no fuse or breaker on either pole.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["f"] ["r3"]: MEGA fuse 60 A is 60 A, and Victron Busbar 150A 4P to Kissmann KB 43 carries 16 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f"] ["r4"]: MEGA fuse 60 A is 60 A, and Kissmann KB 43 to Liontron LX 12.8V/150Ah carries 16 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["bridge"]: MEGA fuse 60 A to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Busbar 150A 4P to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Kissmann KB 43 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["f"] ["r3"]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Busbar 150A 4P to Kissmann KB 43 would need 55.9 A of capacity to survive that, where it has 16 A.
- warning `electrical-eu.size-t3-b` ["f"] ["r4"]: MEGA fuse 60 A only opens reliably well above 60 A, and Kissmann KB 43 to Liontron LX 12.8V/150Ah would need 55.9 A of capacity to survive that, where it has 16 A.
- warning `electrical-eu.size-t4b` ["f"] ["r3"]: A short at the far end of Victron Busbar 150A 4P to Kissmann KB 43 drives 172.8 A, and the fuse opens within 5 s at 210 A.
- warning `electrical-eu.size-t4b` ["f"] ["r4"]: A short at the far end of Kissmann KB 43 to Liontron LX 12.8V/150Ah drives 115.2 A, and the fuse opens within 5 s at 210 A.
- not-verified `electrical-eu.elec-emc-01` ["kiss"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r4"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["r2","r3","r4"]: Not verified for 3: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-split-runs-voltage-drop (adversarial, 1/2)

A pump on 1.5 mm2 with positive and negative as separate runs: each run is under the limit, the loop is over

- ok: at least warning on voltage-drop -> warning [electrical-eu.size-t2-h]: SEAFLO 42 Series SFDP1-030-055-42 to Liontron LX 12.8V/150Ah loses 1.196 V, 10.0 % of the system voltage, above the 0.8 V limit. / warning [electrical-eu.size-t2-h]: ATO blade fuse to SEAFLO 42 Series SFDP1-030-055-42 loses 1.196 V, 10.0 % of the system voltage, above the 0.8 V limit. / info [electrical-eu.elec-vdrop-02]: SEAFLO 42 Series SFDP1-030-055-42 to Liontron LX 12.8V/150Ah loses 1.196 V, above the 0.3 V a maker advises as a good aim. / info [electrical-eu.elec-vdrop-02]: ATO blade fuse to SEAFLO 42 Series SFDP1-030-055-42 loses 1.196 V, above the 0.3 V a maker advises as a good aim.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["neg"]: SEAFLO 42 Series SFDP1-030-055-42 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: ATO blade fuse to SEAFLO 42 Series SFDP1-030-055-42 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["neg"]: SEAFLO 42 Series SFDP1-030-055-42 to Liontron LX 12.8V/150Ah loses 1.196 V, 10.0 % of the system voltage, above the 0.8 V limit.
- warning `electrical-eu.size-t2-h` [] ["pos"]: ATO blade fuse to SEAFLO 42 Series SFDP1-030-055-42 loses 1.196 V, 10.0 % of the system voltage, above the 0.8 V limit.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["neg"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["neg","pos"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["neg","pos"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["neg","pos"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["neg","pos"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["neg","pos"]: Not verified for 2: a fuse's rating or the system voltage isn't known.
- info `electrical-eu.elec-vdrop-02` [] ["neg"]: SEAFLO 42 Series SFDP1-030-055-42 to Liontron LX 12.8V/150Ah loses 1.196 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["pos"]: ATO blade fuse to SEAFLO 42 Series SFDP1-030-055-42 loses 1.196 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### adv-2p-in-series-with-1 (adversarial, 1/3)

Two 100 Ah in parallel, then in series with one 100 Ah: 200 Ah against 100 Ah

- ok: at least warning on series-mismatch -> error [electrical-eu.elec-ser-03]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart are in one series string with different capacities or models, so the fullest overcharges while the emptiest goes too deep.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-lfp-03` ["a"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-ser-03` ["a","b","c"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart are in one series string with different capacities or models, so the fullest overcharges while the emptiest goes too deep.
- error `electrical-eu.elec-std-main` ["a"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron Busbar 150A 4P to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r7"]: Kissmann KB 43 to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["kiss"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f","fa","fb"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["a","b","c"] []: Not verified for 3: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["a","b","c"] []: Not verified for 3: a battery's series limit isn't known.
- not-verified `electrical-eu.size-f5` [] ["r7"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["r6","r7"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r6","r7"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r6","r7"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r1","r2","r6","r7"]: Not verified for 4: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r6","r7"]: Not verified for 2: a fuse's rating or the system voltage isn't known.
- info `electrical-eu.elec-std-12v` ["a"] []: This is a 24 V system, so EN 1648-2 doesn't cover it and IEC 60364-7-721 is the nearest standard.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-agm-parallel-lfp (adversarial, 1/2)

An AGM 110 Ah in parallel with a 12.8 V LFP, each fused: different chemistry on one bus

- ok: at least warning on bank-voltage-mismatch -> error [electrical-eu.elec-bank-mismatch]: Victron AGM Deep Cycle 12V/110Ah and Liontron LX 12.8V/150Ah join 12 V to 12.8 V directly.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron AGM Deep Cycle 12V/110Ah reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-bank-mismatch` ["a","l"] []: Victron AGM Deep Cycle 12V/110Ah and Liontron LX 12.8V/150Ah join 12 V to 12.8 V directly.
- error `electrical-eu.elec-std-main` ["a"] []: Victron AGM Deep Cycle 12V/110Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["l"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-par-02` [] ["r5"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct is 25 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.elec-par-02` [] ["r6"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 250A 4P is 25 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron AGM Deep Cycle 12V/110Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["fm"] ["r5"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["r6"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-chg-01` ["a"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-dis-01` ["a"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["fa","fl","fm"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["l"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-b` ["fm"] ["r5"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["fm"] ["r6"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t4` [] ["r5","r6"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r5","r6"]: Not verified for 2: a fuse's 5 s opening current isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-24v-string-parallel-12v (adversarial, 1/2)

A 2S string in parallel with one 12.8 V battery

- ok: at least error on bank-voltage-mismatch -> error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to 0 V directly. / error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to -25.6 V directly. / error [electrical-eu.elec-bank-mismatch]: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join 12.8 V to 25.6 V directly.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens.

All findings:

- error `electrical-eu.elec-bank-mismatch` ["b","a"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to 0 V directly.
- error `electrical-eu.elec-bank-mismatch` ["b","c"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join -12.8 V to -25.6 V directly.
- error `electrical-eu.elec-bank-mismatch` ["c","a","b"] []: Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart and Victron LiFePO4 12.8V/100Ah Smart join 12.8 V to 25.6 V directly.
- error `electrical-eu.size-t3-a` ["fa"] ["r2"]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fa"] ["r3"]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fa"] ["r4"]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fa"] ["r5"]: MEGA fuse 60 A, MEGA fuse 60 A is 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P carries 85 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["r1"]: Victron LiFePO4 12.8V/100Ah Smart to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["fa"] ["r2"]: MEGA fuse 60 A, MEGA fuse 60 A only opens reliably well above 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P would need 111.7 A of capacity to survive that, where it has 85 A.
- warning `electrical-eu.size-t3-b` ["fa"] ["r3"]: MEGA fuse 60 A, MEGA fuse 60 A only opens reliably well above 120 A, and MEGA fuse 60 A to Victron Busbar 150A 4P would need 111.7 A of capacity to survive that, where it has 85 A.
- warning `electrical-eu.size-t3-b` ["fa"] ["r4"]: MEGA fuse 60 A, MEGA fuse 60 A only opens reliably well above 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P would need 111.7 A of capacity to survive that, where it has 85 A.
- warning `electrical-eu.size-t3-b` ["fa"] ["r5"]: MEGA fuse 60 A, MEGA fuse 60 A only opens reliably well above 120 A, and Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P would need 111.7 A of capacity to survive that, where it has 85 A.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["fa","fc"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["a","b","c"] []: Not verified for 3: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-ser-01` ["a","b","c"] []: Not verified for 3: a battery's series limit isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-f5` [] ["r4","r5"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a device's current isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r2","r3","r4","r5"]: Not verified for 4: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["r2","r3","r4","r5"]: Not verified for 4: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-charge-sum (adversarial, 1/3)

MultiPlus 120 A, MPPT 30 A and IP22 30 A together on a 150 A battery

- ok: at least warning on charge-limit, deciding on about 180 -> warning [electrical-eu.elec-chg-01]: Liontron LX 12.8V/150Ah would take 180 A with every charger on, and its maker gives 150 A.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron Busbar 250A 4P carries 165 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: Surface-mount breaker 300 A is 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 210 A, so the cable can overheat before the fuse opens.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["fm"] ["r1"]: Surface-mount breaker 300 A is 300 A, and Surface-mount breaker 300 A to Victron Busbar 250A 4P carries 165 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["r6"]: Surface-mount breaker 300 A is 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 210 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["r1"]: Surface-mount breaker 300 A to Victron Busbar 250A 4P is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-chg-01` ["bat"] []: Liontron LX 12.8V/150Ah would take 180 A with every charger on, and its maker gives 150 A.
- warning `electrical-eu.elec-dis-01` ["bat"] []: Liontron LX 12.8V/150Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 150 Ah behind it, and its maker gives at least 400 Ah.
- warning `electrical-eu.size-c2` [] ["r1"]: Surface-mount breaker 300 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r10"]: Victron Blue Smart IP22 12/30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r14"]: Victron MultiPlus-II 12/3000/120-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r7"]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r8"]: Victron SmartSolar MPPT 100/30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r9"]: MEGA fuse 60 A to Victron Blue Smart IP22 12/30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["fm"] ["r1"]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Surface-mount breaker 300 A to Victron Busbar 250A 4P would need 393.1 A of capacity to survive that, where it has 165 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["r6"]: Surface-mount breaker 300 A only opens reliably well above 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah would need 393.1 A of capacity to survive that, where it has 210 A.
- warning `electrical-eu.size-t3-c` ["fm"] ["n2"]: Surface-mount breaker 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["p2"]: Surface-mount breaker 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["r2"]: Surface-mount breaker 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["r4"]: Surface-mount breaker 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["inv"] ["r1"]: Surface-mount breaker 300 A to Victron Busbar 250A 4P is 50 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-01` [] ["n2","p2","r2","r4"]: Not verified for 4: a cable's temperature class isn't known.
- not-verified `electrical-eu.elec-cbl-04` [] ["chgac","n2","p2","r11","r12","r2","r4"]: Not verified for 7: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["fc","fm","fs"] []: Not verified for 3: a fuse's interrupt rating at this voltage isn't known; the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["fm","mcb"] []: Not verified for 2: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-03` ["chg"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["chg"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["n2","p2","r1","r10","r11","r2","r4","r6","r9"]: Not verified for 9: a cable's resistance isn't known; a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-f4` [] ["r7"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-f5` [] ["r6"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["n2","p2","r1","r10","r2","r4","r6","r9"]: Not verified for 8: a device's current isn't known; the table has no value for this size and installation.
- not-verified `electrical-eu.size-t2-h` [] ["n2","p2","r1","r10","r11","r2","r4","r6","r9"]: Not verified for 9: a cable's resistance isn't known; a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r10","r11","r6","r9"]: Not verified for 5: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-a` [] ["n2","p2","r2","r4","r7"]: Not verified for 5: a fuse's rating isn't known; the table has no value for this size and installation.
- not-verified `electrical-eu.size-t3-b` [] ["n2","p2","r2","r4","r7"]: Not verified for 5: a fuse's rating isn't known; the table has no value for this size and installation.
- not-verified `electrical-eu.size-t3-c` [] ["r1","r6","r7","r9"]: Not verified for 4: a device's current isn't known; a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["chgac","n2","p2","r1","r12","r2","r4","r6","r7","r9"]: Not verified for 10: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["chgac","n2","p2","r1","r12","r2","r4","r6","r7"]: Not verified for 9: a fuse's 5 s opening current isn't published; a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["chgac","n2","p2","r11","r12","r2","r4"]: Not verified for 7: the ambient temperature or the cable's limit isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-discharge-sum (adversarial, 0/4)

Two Inverter Smart 1600 each on a 1300 W boiler, on one 150 A battery: each alone passes, together they don't

- MISSED ERROR: at least error on discharge-limit -> warning [electrical-eu.elec-dis-01]: Liontron LX 12.8V/150Ah would give 328.9 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P carries 328.9 A, and a 70 mm² cable here carries 210 A. / error [electrical-eu.size-t1]: Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 328.9 A, and a 70 mm² cable here carries 210 A.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 210 A, so the cable can overheat before the fuse opens.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["feed"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P carries 328.9 A, and a 70 mm² cable here carries 210 A.
- error `electrical-eu.size-t1` [] ["r2"]: Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 328.9 A, and a 70 mm² cable here carries 210 A.
- error `electrical-eu.size-t3-a` ["f1"] ["r2"]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah carries 210 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-dis-01` ["bat"] []: Liontron LX 12.8V/150Ah would give 328.9 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- warning `electrical-eu.elec-inv-02` ["i1"] []: Victron Inverter Smart 12/1600 has 150 Ah behind it, and its maker gives at least 300 Ah.
- warning `electrical-eu.elec-inv-02` ["i2"] []: Victron Inverter Smart 12/1600 has 150 Ah behind it, and its maker gives at least 300 Ah.
- warning `electrical-eu.size-c2` [] ["feed"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: MEGA fuse 150 A to Victron Inverter Smart 12/1600 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Inverter Smart 12/1600 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: MEGA fuse 150 A to Victron Inverter Smart 12/1600 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Inverter Smart 12/1600 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["f1"] ["r2"]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Busbar 250A 4P to Liontron LX 12.8V/150Ah would need 279.3 A of capacity to survive that, where it has 210 A.
- warning `electrical-eu.size-t3-c` ["f1"] ["r2"]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A against 328.9 A of design current, and 411.1 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r3"]: MEGA fuse 150 A is 150 A against 164.5 A of design current, and 205.6 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r4"]: MEGA fuse 150 A is 150 A against 164.5 A of design current, and 205.6 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r5"]: MEGA fuse 150 A is 150 A against 164.5 A of design current, and 205.6 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r6"]: MEGA fuse 150 A is 150 A against 164.5 A of design current, and 205.6 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["r7","r8"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["t1","t2"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["c1","c2"] []: Not verified for 2: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-04` ["i1","i2"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["t1","t2"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t7-t` [] ["r7","r8"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-p-06` ["t1","t2"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["t1","t2"] []: Not verified for 2: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### adv-inverter-switched-off (adversarial, 1/4)

A Phoenix switched off in the scenario, on 16 mm2 at 3 m: the cable is still too small for the device

- MISSED ERROR: at least error on device-cable-table -> warning [electrical-eu.size-t5]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah is 16 mm², where Victron Phoenix Inverter 12/800 VE.Direct's maker gives 25 mm² for this length. / warning [electrical-eu.size-t5]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct is 16 mm², where Victron Phoenix Inverter 12/800 VE.Direct's maker gives 25 mm² for this length.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: Blue Sea 187-Series 100A is 100 A, and Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah carries 85 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: Blue Sea 187-Series 100A is 100 A, and Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct carries 85 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: Blue Sea 187-Series 100A only opens reliably well above 100 A, and Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah would need 131 A of capacity to survive that, where it has 85 A. / warning [electrical-eu.size-t3-b]: Blue Sea 187-Series 100A only opens reliably well above 100 A, and Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct would need 131 A of capacity to survive that, where it has 85 A.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t1 -> error [electrical-eu.size-t1]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah carries 96.6 A, and a 16 mm² cable here carries 85 A. / error [electrical-eu.size-t1]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct carries 96.6 A, and a 16 mm² cable here carries 85 A.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t1` [] ["neg"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah carries 96.6 A, and a 16 mm² cable here carries 85 A.
- error `electrical-eu.size-t1` [] ["pos"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct carries 96.6 A, and a 16 mm² cable here carries 85 A.
- error `electrical-eu.size-t3-a` ["f"] ["neg"]: Blue Sea 187-Series 100A is 100 A, and Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah carries 85 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f"] ["pos"]: Blue Sea 187-Series 100A is 100 A, and Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct carries 85 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["neg"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["neg"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah loses 0.641 V, 5.3 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["pos"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct loses 0.641 V, 5.3 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t3-b` ["f"] ["neg"]: Blue Sea 187-Series 100A only opens reliably well above 100 A, and Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah would need 131 A of capacity to survive that, where it has 85 A.
- warning `electrical-eu.size-t3-b` ["f"] ["pos"]: Blue Sea 187-Series 100A only opens reliably well above 100 A, and Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct would need 131 A of capacity to survive that, where it has 85 A.
- warning `electrical-eu.size-t3-c` ["f"] ["neg"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["pos"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["inv"] ["neg"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah is 16 mm², where Victron Phoenix Inverter 12/800 VE.Direct's maker gives 25 mm² for this length.
- warning `electrical-eu.size-t5` ["inv"] ["pos"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct is 16 mm², where Victron Phoenix Inverter 12/800 VE.Direct's maker gives 25 mm² for this length.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["neg"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["neg","pos"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["neg","pos"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- info `electrical-eu.elec-vdrop-02` [] ["neg"]: Victron Phoenix Inverter 12/800 VE.Direct to Liontron LX 12.8V/150Ah loses 0.641 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["pos"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct loses 0.641 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-rcd-one-branch-only (adversarial, 0/2)

MultiPlus-II output: one branch through RCD and breaker, a second straight off the terminal

- MISSED ERROR: at least error on rcd on bad -> only elsewhere: error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series. / error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series.
- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- error `electrical-eu.elec-std-main` ["bat"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron MultiPlus-II 12/3000/120-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f"] ["n1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["n2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["p1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["p2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-01` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's temperature class isn't known.
- not-verified `electrical-eu.elec-cbl-04` [] ["direct","n1","n2","p1","p2","r7"]: Not verified for 6: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["bad","good"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["bad","good"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.elec-vdrop-02` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's resistance isn't known.
- not-verified `electrical-eu.size-f5` [] ["n1","n2"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t2-h` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's resistance isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t3-b` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t4` [] ["n1","n2","p1","p2","r7"]: Not verified for 5: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["n1","n2","p1","p2","r7"]: Not verified for 5: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["direct","n1","n2","p1","p2","r7"]: Not verified for 6: the ambient temperature or the cable's limit isn't known.
- not-verified `gas-diesel.diesel-notice` [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `water-eu.wat-p-06` ["bad","good"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["bad","good"] []: Not verified for 2: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### adv-rcd-on-shore-side-only (adversarial, 0/2)

RCD only between shore and a MultiPlus-II input. In inverter mode its output has no RCD

- MISSED ERROR: at least error on rcd on boiler -> only elsewhere: error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series. / error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series.
- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- error `electrical-eu.elec-std-main` ["bat"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron MultiPlus-II 12/3000/120-32 to Chassis ground point runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f"] ["n1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["n2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["p1"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["p2"]: MRBF fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-01` [] ["n1","n2","p1","p2"]: Not verified for 4: a cable's temperature class isn't known.
- not-verified `electrical-eu.elec-cbl-04` [] ["n1","n2","p1","p2","r7","r8","r9"]: Not verified for 7: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boiler"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-vdrop-02` [] ["n1","n2","p1","p2","r7"]: Not verified for 5: a cable's resistance isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-f5` [] ["n1","n2"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t2-h` [] ["n1","n2","p1","p2","r7"]: Not verified for 5: a cable's resistance isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r7"]: Not verified for 1: the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-a` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t3-b` [] ["n1","n2","p1","p2"]: Not verified for 4: the table has no value for this size and installation.
- not-verified `electrical-eu.size-t4` [] ["n1","n2","p1","p2","r8"]: Not verified for 5: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["n1","n2","p1","p2","r8"]: Not verified for 5: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["n1","n2","p1","p2","r7","r8","r9"]: Not verified for 7: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### adv-s201-used-as-labelled (adversarial, 2/3)

Shore to charger with neutral wired through the S201's `in-n` and `out-n` terminals, as the part labels them

- ok: no warning or error on dead-short -> quiet
- ok: no warning or error on reversed-polarity -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Blue Smart IP22 12/30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron Blue Smart IP22 12/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-cbl-04` [] ["r1","r2"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-03` ["chg"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["chg"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r3","r4"]: Not verified for 3: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t1` [] ["r3","r4"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r3","r4"]: Not verified for 3: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r3","r4"]: Not verified for 3: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-c` [] ["r3"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["r2","r3"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r2"]: Not verified for 1: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["r1","r2"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.
- not-verified `electrical.not-converged` [] []: The loads switched on pull the voltage down further the more they draw, so no steady state was found and no readings are given. Check that the source can supply them.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-kissmann-on-12v (adversarial, 0/2)

A Kissmann KB 43 on 12 V. The part lists a 12 V current as well as 24 V nominal

- FALSE ALARM: no warning or error on device-voltage -> error [electrical-eu.elec-device-voltage]: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-device-voltage` ["kiss"] []: Kissmann KB 43 takes 24 V nominal and this network is 12.8 V.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: ATO blade fuse to Kissmann KB 43 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Kissmann KB 43 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-emc-01` ["kiss"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["r1","r2"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r1","r2"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r1","r2"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r1","r2"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r1","r2"]: Not verified for 2: a fuse's rating or the system voltage isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-ac-joined-to-dc (adversarial, 1/2)

Shore line wired to a battery positive

- ok: at least error on port-kind -> error [electrical-eu.port-kinds]: L and B are different kinds of connection, so they can't be joined.
- FALSE ALARM: nothing from electrical-eu.elec-fuse-02 -> error [electrical-eu.elec-fuse-02]: MEGA fuse 60 A is rated 32 V, and the system reaches 230 V.

All findings:

- error `electrical-eu.elec-fuse-02` ["f"] []: MEGA fuse 60 A is rated 32 V, and the system reaches 230 V.
- error `electrical-eu.port-kinds` ["shore","f"] ["r1"]: L and B are different kinds of connection, so they can't be joined.
- warning `electrical-eu.elec-std-pe` ["shore"] []: Shore power inlet, CEE 16 A's earth port has no connection. This rests on a UK reading of the standard.
- not-verified `electrical-eu.elec-cbl-04` [] ["r1"]: Not verified for 1: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-t7-t` [] ["r1"]: Not verified for 1: the ambient temperature or the cable's limit isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-mixed-voltage-cable (adversarial, 1/2)

One 3G cable carrying 230 V to a boiler and 12 V to a fan

- ok: at least warning on mixed-voltage-run -> warning [electrical-eu.elec-std-sep]: ABB S201-C16 to Isotemp Slim 15 l 230 V has both AC and DC conductors in one run.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-std-sep` [] ["mix"]: ABB S201-C16 to Isotemp Slim 15 l 230 V has both AC and DC conductors in one run.
- warning `electrical-eu.size-c2` [] ["r3"]: Maxxair Maxxfan to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `electrical-eu.elec-cbl-04` [] ["mix","r1"]: Not verified for 2: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boiler","fan"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb"] []: Not verified for 1: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1"]: Not verified for 1: the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-f5` [] ["r3"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t2-h` [] ["r1"]: Not verified for 1: the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r1"]: Not verified for 1: the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-a` [] ["r3"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r3"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r3"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["mix","r3"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["mix","r3"]: Not verified for 2: a fuse's 5 s opening current isn't published; a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["mix","r1"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### adv-lfp-no-bms (adversarial, 1/2)

A Victron Smart LFP with no BMS anywhere

- ok: at least error on bms -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-lfp-03` ["bat"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["bat"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r1"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron LiFePO4 12.8V/100Ah Smart runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f"] ["r1"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f"] ["r2"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["r1","r2"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r1"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["f"] ["r2"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t4` [] ["r1","r2"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r1","r2"]: Not verified for 2: a fuse's 5 s opening current isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-bms-on-one-of-two (adversarial, 1/2)

Two parallel Smart LFP, each fused, with only the first wired to the BMS

- ok: at least warning on bms on b2 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b2"] []: Victron LiFePO4 12.8V/100Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.elec-par-02` [] ["r5"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct is 25 mm², where the strings together ask for 32 mm².
- warning `electrical-eu.elec-par-02` [] ["r6"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P is 25 mm², where the strings together ask for 32 mm².
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 60 A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/100Ah Smart to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-c` ["f1"] ["r1"]: MEGA fuse 60 A is 60 A against 48.3 A of design current, and 60.4 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r2"]: MEGA fuse 60 A is 60 A against 48.3 A of design current, and 60.4 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f1"] ["r3"]: MEGA fuse 60 A is 60 A against 48.3 A of design current, and 60.4 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["f2"] ["r4"]: MEGA fuse 60 A is 60 A against 48.3 A of design current, and 60.4 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["r5"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["r6"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fm"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-d1` [] ["r5","r6"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-b` ["fm"] ["r5"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["fm"] ["r6"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t4` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r5","r6"]: Not verified for 2: a fuse's 5 s opening current isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-inverter-beyond-table (adversarial, 1/5)

Inverter Smart 12/2000 on 70 mm2 at 7 m. The maker: over 5 m not recommended

- NOT VERIFIED WHERE AN ANSWER EXISTS: at least warning on device-cable-table -> not-verified [electrical-eu.size-t5]: Not verified for 2: this length is beyond the maker's cable table.
- ok: at least warning on voltage-drop -> warning [electrical-eu.size-t2-h]: Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P loses 0.723 V, 6.0 % of the system voltage, above the 0.3 V limit. / warning [electrical-eu.size-t2-h]: MRBF fuse 300 A to Victron Inverter Smart 12/2000 loses 0.723 V, 6.0 % of the system voltage, above the 0.3 V limit. / info [electrical-eu.elec-vdrop-02]: Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P loses 0.723 V, above the 0.3 V a maker advises as a good aim. / info [electrical-eu.elec-vdrop-02]: MRBF fuse 300 A to Victron Inverter Smart 12/2000 loses 0.723 V, above the 0.3 V a maker advises as a good aim.
- FALSE ALARM: nothing from electrical-eu.elec-lfp-03 -> error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way. / error [electrical-eu.elec-lfp-03]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required. / error [electrical-eu.elec-std-main]: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P carries 210 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron Inverter Smart 12/2000 carries 210 A, so the cable can overheat before the fuse opens.

All findings:

- error `electrical-eu.elec-lfp-03` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-lfp-03` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no bms on the way.
- error `electrical-eu.elec-std-main` ["b1"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.elec-std-main` ["b2"] []: Victron LiFePO4 12.8V/200Ah Smart reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["fm"] ["neg"]: MRBF fuse 300 A is 300 A, and Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P carries 210 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["pos"]: MRBF fuse 300 A is 300 A, and MRBF fuse 300 A to Victron Inverter Smart 12/2000 carries 210 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.elec-par-02` [] ["neg"]: Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P is 70 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.elec-par-02` [] ["pos"]: MRBF fuse 300 A to Victron Inverter Smart 12/2000 is 70 mm², where the strings together ask for 100 mm².
- warning `electrical-eu.size-c2` [] ["neg"]: Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: MRBF fuse 300 A to Victron Inverter Smart 12/2000 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Victron LiFePO4 12.8V/200Ah Smart to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["neg"]: Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P loses 0.723 V, 6.0 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["pos"]: MRBF fuse 300 A to Victron Inverter Smart 12/2000 loses 0.723 V, 6.0 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t3-b` ["fm"] ["neg"]: MRBF fuse 300 A only opens reliably well above 300 A, and Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P would need 393.1 A of capacity to survive that, where it has 210 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["pos"]: MRBF fuse 300 A only opens reliably well above 300 A, and MRBF fuse 300 A to Victron Inverter Smart 12/2000 would need 393.1 A of capacity to survive that, where it has 210 A.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fm"] []: Not verified for 3: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-04` ["inv"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r3","r4"]: Not verified for 2: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["neg","pos"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["neg","pos"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t5` [] ["neg","pos"]: Not verified for 2: this length is beyond the maker's cable table.
- info `electrical-eu.elec-vdrop-02` [] ["neg"]: Victron Inverter Smart 12/2000 to Victron Busbar 250A 4P loses 0.723 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["pos"]: MRBF fuse 300 A to Victron Inverter Smart 12/2000 loses 0.723 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-fuse-far-away (adversarial, 1/2)

The battery fuse 1 m from the battery on open cable

- ok: at least warning on fuse-distance, deciding on about 1000 -> warning [electrical-eu.size-f5]: Liontron LX 12.8V/150Ah to MEGA fuse 60 A has its fuse 1000 mm from the battery, against the 175 mm these marine sources give.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["lead"]: Liontron LX 12.8V/150Ah to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 60 A to Victron Blue Smart IP22 12/30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Victron Blue Smart IP22 12/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-f5` [] ["lead"]: Liontron LX 12.8V/150Ah to MEGA fuse 60 A has its fuse 1000 mm from the battery, against the 175 mm these marine sources give.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-03` ["dc"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["dc"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["lead","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["lead","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["lead","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["lead","r2","r3"]: Not verified for 3: a device's current isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["lead","r2"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["lead","r2"]: Not verified for 2: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-hot-enclosed-derate (adversarial, 1/3)

IP22 charger on 10 mm2 in a 60 C enclosed space: same cable passes at 30 C on a surface

- NOT VERIFIED WHERE AN ANSWER EXISTS: at least warning on cable-overload -> not-verified [electrical-eu.size-t1]: Not verified for 2: a device's current isn't known.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and Victron Blue Smart IP22 12/30 to MEGA fuse 60 A carries 25 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Blue Smart IP22 12/30 to MEGA fuse 60 A would need 55.9 A of capacity to survive that, where it has 25 A.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["f"] ["pos"]: MEGA fuse 60 A is 60 A, and Victron Blue Smart IP22 12/30 to MEGA fuse 60 A carries 25 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-t3-b` ["f"] ["pos"]: MEGA fuse 60 A only opens reliably well above 60 A, and Victron Blue Smart IP22 12/30 to MEGA fuse 60 A would need 55.9 A of capacity to survive that, where it has 25 A.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-inv-03` ["chg"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["chg"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["neg","pos"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["neg","pos"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["neg","pos"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["neg","pos"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["pos"]: Not verified for 1: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["pos"]: Not verified for 1: a fuse's let-through energy isn't published.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-bundled-derate (adversarial, 0/1)

MPPT 100/30 on 6 mm2 in a route with six circuits

- MISSED WARNING: at least warning on cable-overload -> no finding on this topic

All findings:

- warning `electrical-eu.size-c2` [] ["r1"]: Victron SmartSolar MPPT 100/30 to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: Victron SmartSolar MPPT 100/30 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f4` [] ["r1"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-a` [] ["r1"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r1"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r1"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r1"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r1"]: Not verified for 1: a fuse's rating or the system voltage isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### adv-no-length (adversarial, 1/1)

A run with no length

- ok: not verified on voltage-drop -> not-verified [electrical-eu.elec-vdrop-02]: Not verified for 2: a length isn't confirmed. / not-verified [electrical-eu.size-t2-h]: Not verified for 2: a length isn't confirmed. / not-verified [electrical-eu.size-t2-t]: Not verified for 2: a length isn't confirmed.

All findings:

- warning `electrical-eu.size-c2` [] ["neg"]: Victron SmartSolar MPPT 75/15 to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["pos"]: Victron SmartSolar MPPT 75/15 to MIDI fuse 32 V runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.run-length-unknown` [] ["neg"]: Its route isn't inside a real-size frame and no length was confirmed, so it isn't in the materials plan.
- not-verified `core.run-length-unknown` [] ["pos"]: Its route isn't inside a real-size frame and no length was confirmed, so it isn't in the materials plan.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-vdrop-02` [] ["neg","pos"]: Not verified for 2: a length isn't confirmed.
- not-verified `electrical-eu.size-f4` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["neg","pos"]: Not verified for 2: a length isn't confirmed.
- not-verified `electrical-eu.size-t2-t` [] ["neg","pos"]: Not verified for 2: a length isn't confirmed.
- not-verified `electrical-eu.size-t3-a` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["pos"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["pos"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["pos"]: Not verified for 1: a fuse's rating or the system voltage isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship

### good-whole-van (known-good, 9/16)

A whole van: 300 Ah, Phoenix, shore charger, MPPT, DC-DC, fan, pump, water with a Truma Boiler, sink and grey, and LPG. Nothing wrong was put in

- ok: no warning or error on no-fuse -> quiet
- ok: no warning or error on battery-string-fuse, and a real answer -> quiet
- ok: no warning or error on rcd -> quiet
- ok: no warning or error on dead-short -> quiet
- ok: no warning or error on reversed-polarity -> quiet
- ok: no warning or error on discharge-limit -> quiet
- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on pressure-limit, and a real answer -> not-verified [water-eu.wat-m-01]: Not verified for 1: a pump's shut-off tolerance isn't known.
- ok: not verified on interrupt -> not-verified [electrical-eu.elec-fuse-01-other]: Not verified for 1: the battery's short-circuit current isn't published. / not-verified [electrical-eu.elec-fuse-01]: Not verified for 8: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- ok: not verified on pv-voc -> not-verified [electrical-eu.elec-pv-01]: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- ok: gas-not-checked is listed as not covered -> listed
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron SmartSolar MPPT 100/30 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Blue Smart IP22 12/30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Blue Smart IP22 12/30 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Orion-Tr Smart 12/12-30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Maxxair Maxxfan to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: ATO blade fuse to SHURflo 4009 Trail King II runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: SHURflo 4009 Trail King II to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 250A 4P to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Busbar 250A 4P to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- FALSE ALARM: nothing from electrical-eu.size-t3-a -> error [electrical-eu.size-t3-a]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Busbar 250A 4P to Victron Battery Switch 275A carries 210 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Battery Switch 275A to Victron Busbar 150A 4P carries 210 A, so the cable can overheat before the fuse opens.
- FALSE ALARM: nothing from electrical-eu.size-t3-b -> warning [electrical-eu.size-t3-b]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Busbar 250A 4P to Victron Battery Switch 275A would need 279.3 A of capacity to survive that, where it has 210 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Battery Switch 275A to Victron Busbar 150A 4P would need 279.3 A of capacity to survive that, where it has 210 A.
- FALSE ALARM: nothing from electrical-eu.size-t3-c -> warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin. / warning [electrical-eu.size-t3-c]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- FALSE ALARM: nothing from water-eu.wat-s-06 -> warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.

All findings:

- error `electrical-eu.elec-std-main` ["st"] []: EFB starter battery 12V 90Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["f1"] ["r5"]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Busbar 250A 4P to Victron Battery Switch 275A carries 210 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f1"] ["r6"]: MEGA fuse 150 A, MEGA fuse 150 A is 300 A, and Victron Battery Switch 275A to Victron Busbar 150A 4P carries 210 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r11"]: MIDI fuse 32 V to Victron SmartSolar MPPT 100/30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r12"]: Victron SmartSolar MPPT 100/30 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r15"]: MEGA fuse 60 A to Victron Blue Smart IP22 12/30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r16"]: Victron Blue Smart IP22 12/30 to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r19"]: MEGA fuse 60 A to Victron Orion-Tr Smart 12/12-30 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: MEGA fuse 150 A to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r20"]: Victron Orion-Tr Smart 12/12-30 to EFB starter battery 12V 90Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r21"]: Victron Orion-Tr Smart 12/12-30 to MEGA fuse 60 A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r22"]: Victron Orion-Tr Smart 12/12-30 to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r23"]: ATO blade fuse to Maxxair Maxxfan runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r24"]: Maxxair Maxxfan to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r25"]: ATO blade fuse to SHURflo 4009 Trail King II runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r26"]: SHURflo 4009 Trail King II to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r3"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: Liontron LX 12.8V/150Ah to Victron Busbar 250A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron Busbar 250A 4P to Victron Battery Switch 275A runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r6"]: Victron Battery Switch 275A to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r7"]: Victron Busbar 250A 4P to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r8"]: Blue Sea 187-Series 100A to Victron Phoenix Inverter 12/800 VE.Direct runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r9"]: Victron Phoenix Inverter 12/800 VE.Direct to Victron Busbar 150A 4P runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t3-b` ["f1"] ["r5"]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Busbar 250A 4P to Victron Battery Switch 275A would need 279.3 A of capacity to survive that, where it has 210 A.
- warning `electrical-eu.size-t3-b` ["f1"] ["r6"]: MEGA fuse 150 A, MEGA fuse 150 A only opens reliably well above 300 A, and Victron Battery Switch 275A to Victron Busbar 150A 4P would need 279.3 A of capacity to survive that, where it has 210 A.
- warning `electrical-eu.size-t3-c` ["fd1"] ["r19"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fd1"] ["r20"]: MEGA fuse 60 A is 60 A against 51.7 A of design current, and 64.7 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fi"] ["r8"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fi"] ["r9"]: Blue Sea 187-Series 100A is 100 A against 96.6 A of design current, and 120.8 A would leave the usual margin.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.behaviour-not-analysed` ["cyl"] []: This version of Yadori doesn't know the behaviour `gas-cylinder`.
- not-verified `core.behaviour-not-analysed` ["reg"] []: This version of Yadori doesn't know the behaviour `gas-regulator`.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["ac","r13","r14","r17","r18"]: Not verified for 5: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-chg-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-dis-01` ["st"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boil","fan","pump","wb"] []: Not verified for 4: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01-other` ["fd1"] []: Not verified for 1: the battery's short-circuit current isn't published.
- not-verified `electrical-eu.elec-fuse-01` ["f1","f2","fc","fd2","ff","fi","fp","fs"] []: Not verified for 8: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-fuse-02` ["mcb","smcb"] []: Not verified for 2: a fuse's voltage rating isn't known.
- not-verified `electrical-eu.elec-inv-03` ["chg"] []: Not verified for 1: this device's polarity isn't marked.
- not-verified `electrical-eu.elec-inv-04` ["chg","inv"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.elec-lfp-01` ["b1","b2"] []: Not verified for 2: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-pv-01` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-02` ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-03` ["mppt"] []: Not verified for 1: a panel's power or the controller's nominal power isn't known.
- not-verified `electrical-eu.elec-pv-04` ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified `electrical-eu.elec-std-pe` ["boil","wb"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.elec-std-pv-mb-4` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-5` ["pv"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r1","r13","r14","r15","r16","r17","r2","r3","r4","r5","r6","r7"]: Not verified for 12: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-d1` [] ["r19","r20"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f4-value` [] ["r25","r26"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-f4` [] ["r11"]: Not verified for 1: a fuse's rating isn't known.
- not-verified `electrical-eu.size-f5` [] ["r20","r3","r4"]: Not verified for 3: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["r1","r13","r14","r15","r16","r2","r3","r4","r5","r6","r7"]: Not verified for 11: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r1","r13","r14","r15","r16","r17","r2","r3","r4","r5","r6","r7"]: Not verified for 12: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t2-t` [] ["r1","r13","r14","r15","r16","r17","r2","r3","r4","r5","r6","r7"]: Not verified for 12: a device's current isn't known; the return goes through the chassis, whose resistance can't be known.
- not-verified `electrical-eu.size-t3-a` [] ["r11","r23","r24","r25","r26","r7"]: Not verified for 6: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r11","r23","r24","r25","r26","r7"]: Not verified for 6: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` ["fi"] ["r8"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-b` ["fi"] ["r9"]: Not verified for 1: 100 A on this cable fails only at the assumed conditions.
- not-verified `electrical-eu.size-t3-c` [] ["r1","r11","r15","r2","r23","r24","r25","r26","r3","r4","r5","r6","r7"]: Not verified for 13: a device's current isn't known; a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["ac","r11","r15","r18","r19","r20","r21","r23","r24","r25","r26","r7","r8","r9"]: Not verified for 14: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["ac","r11","r18","r23","r24","r25","r26","r7","r8","r9"]: Not verified for 10: a fuse's 5 s opening current isn't published; a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["ac","r13","r14","r17","r18"]: Not verified for 5: the ambient temperature or the cable's limit isn't known.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-01` ["boil"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-03` ["check","fill","man","tap"] ["r29","r30","r31","r32","r33"]: Not verified for 9: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r27","r28","r29","r30","r31","r32","r33","r34","r35"]: Not verified for 9: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r27","r28","r29","r30","r31","r32","r33","r34","r35"]: Not verified for 9: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-02` [] ["r34","r35"]: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-04` ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified `water-eu.wat-p-05` ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified `water-eu.wat-p-06` ["boil","wb"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boil","wb"] []: Not verified for 2: whether this boiler has its own relief isn't known.
- not-verified `water-eu.wat-s-03` [] ["r27","r28","r29","r30","r31","r32","r33"]: Not verified for 7: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r27","r28","r29","r30","r31","r32","r33"]: Not verified for 7: whether a hose is clear or garden hose isn't known.
- not-verified `water-eu.wat-s-08` ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info `electrical-eu.elec-vdrop-02` [] ["r25"]: ATO blade fuse to SHURflo 4009 Trail King II loses 0.348 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["r26"]: SHURflo 4009 Trail King II to Victron Busbar 150A 4P loses 0.348 V, above the 0.3 V a maker advises as a good aim.
- info `water-eu.wat-p-08` ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### bad-whole-van-many-faults (known-bad, 10/15)

A whole van with eight faults at once, electrical and water

- ok: at least warning on cable-overload -> error [electrical-eu.size-t1]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 297.2 A, and a 35 mm² cable here carries 135 A. / error [electrical-eu.size-t1]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 35 mm² cable here carries 135 A.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: MEGA fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 135 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 300 A is 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 135 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and MEGA fuse 60 A to Victron SmartSolar MPPT 75/15 carries 45 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: MEGA fuse 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah would need 279.3 A of capacity to survive that, where it has 135 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 300 A only opens reliably well above 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 would need 279.3 A of capacity to survive that, where it has 135 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and MEGA fuse 60 A to Victron SmartSolar MPPT 75/15 would need 55.9 A of capacity to survive that, where it has 45 A.
- ok: at least warning on battery-capacity -> warning [electrical-eu.elec-inv-02]: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- MISSED ERROR: at least error on discharge-limit -> warning [electrical-eu.elec-dis-01]: Liontron LX 12.8V/200Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- ok: at least error on rcd -> error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series. / error [electrical-eu.elec-inv-03]: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- ok: at least error on earth-bond -> error [electrical-eu.elec-inv-04]: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- ok: at least error on fuse-range -> error [electrical-eu.size-f4]: Victron SmartSolar MPPT 75/15 has a 60 A fuse where its maker gives 25 A.
- MISSED ERROR: at least error on cable-insulation -> warning [electrical-eu.elec-cbl-01]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C. / warning [electrical-eu.elec-cbl-01]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- ok: at least error on pressure-limit on boil, deciding on about 3.8 -> error [water-eu.wat-m-01]: SHURflo 4008 Revolution can reach 3.8 bar at Truma Boiler Gas/Electric, above its 2.8 bar limit.
- MISSED WARNING: at least warning on fixture-trap -> no finding on this topic
- MISSED ERROR: at least error on short-circuit-only -> warning [electrical-eu.elec-fuse-03]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
- ok: no warning or error on dead-short -> quiet
- ok: no warning or error on reversed-polarity -> quiet
- ok: no warning or error on no-fuse -> quiet
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/200Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no breaker in series.
- error `electrical-eu.elec-inv-03` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's AC output reaches a load with no rcd in series.
- error `electrical-eu.elec-inv-04` ["inv"] []: Victron MultiPlus-II 12/3000/120-32's earth port has no connection.
- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/200Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-f4` ["mppt"] ["r4"]: Victron SmartSolar MPPT 75/15 has a 60 A fuse where its maker gives 25 A.
- error `electrical-eu.size-t1` [] ["invn"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 297.2 A, and a 35 mm² cable here carries 135 A.
- error `electrical-eu.size-t1` [] ["invp"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 297.2 A, and a 35 mm² cable here carries 135 A.
- error `electrical-eu.size-t3-a` ["fm"] ["invn"]: MEGA fuse 300 A is 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah carries 135 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fm"] ["invp"]: MEGA fuse 300 A is 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 carries 135 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["fs"] ["r4"]: MEGA fuse 60 A is 60 A, and MEGA fuse 60 A to Victron SmartSolar MPPT 75/15 carries 45 A, so the cable can overheat before the fuse opens.
- error `water-eu.wat-m-01` ["boil"] []: SHURflo 4008 Revolution can reach 3.8 bar at Truma Boiler Gas/Electric, above its 2.8 bar limit.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["invn"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-cbl-01` ["inv"] ["invp"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is rated 70 °C, and Victron MultiPlus-II 12/3000/120-32's maker asks for 90 °C.
- warning `electrical-eu.elec-dis-01` ["bat"] []: Liontron LX 12.8V/200Ah would give 297.2 A with everything on, and its maker gives 150 A. Loads that never run together count here too.
- warning `electrical-eu.elec-fuse-03` ["fm"] ["invn"]: MEGA fuse 300 A at 300 A is rated for short circuits only, so it doesn't protect against overload.
- warning `electrical-eu.elec-inv-02` ["inv"] []: Victron MultiPlus-II 12/3000/120-32 has 200 Ah behind it, and its maker gives at least 400 Ah.
- warning `electrical-eu.size-c2` [] ["invn"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["invp"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r4"]: MEGA fuse 60 A to Victron SmartSolar MPPT 75/15 runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r5"]: Victron SmartSolar MPPT 75/15 to Liontron LX 12.8V/200Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-t2-h` [] ["invn"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah loses 1.011 V, 8.4 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t2-h` [] ["invp"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 loses 1.011 V, 8.4 % of the system voltage, above the 0.3 V limit.
- warning `electrical-eu.size-t3-b` ["fm"] ["invn"]: MEGA fuse 300 A only opens reliably well above 300 A, and Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah would need 279.3 A of capacity to survive that, where it has 135 A.
- warning `electrical-eu.size-t3-b` ["fm"] ["invp"]: MEGA fuse 300 A only opens reliably well above 300 A, and MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 would need 279.3 A of capacity to survive that, where it has 135 A.
- warning `electrical-eu.size-t3-b` ["fs"] ["r4"]: MEGA fuse 60 A only opens reliably well above 60 A, and MEGA fuse 60 A to Victron SmartSolar MPPT 75/15 would need 55.9 A of capacity to survive that, where it has 45 A.
- warning `electrical-eu.size-t3-c` ["fm"] ["invn"]: MEGA fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t3-c` ["fm"] ["invp"]: MEGA fuse 300 A is 300 A against 297.2 A of design current, and 371.5 A would leave the usual margin.
- warning `electrical-eu.size-t5` ["inv"] ["invn"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- warning `electrical-eu.size-t5` ["inv"] ["invp"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 is 35 mm², where Victron MultiPlus-II 12/3000/120-32's maker gives 50 mm² for this length.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-04` [] ["ac","r6","r7"]: Not verified for 3: a cable's voltage rating isn't known.
- not-verified `electrical-eu.elec-chg-01` ["bat"] []: Not verified for 1: a battery's current limit isn't known.
- not-verified `electrical-eu.elec-device-voltage` ["mppt"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boil","pump","wb"] []: Not verified for 3: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["fm","fs"] []: Not verified for 2: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-pv-01` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-02` ["mppt"] []: Not verified for 1: a panel's short-circuit current or the controller's limit isn't known.
- not-verified `electrical-eu.elec-pv-03` ["mppt"] []: Not verified for 1: a panel's power or the controller's nominal power isn't known.
- not-verified `electrical-eu.elec-pv-04` ["mppt"] []: Not verified for 1: a panel's working voltage isn't known.
- not-verified `electrical-eu.elec-std-pe` ["boil","wb"] []: Not verified for 2: this part has no earth port marked.
- not-verified `electrical-eu.elec-std-pv-mb-4` ["mppt"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-std-pv-mb-5` ["pv"] []: Not verified for 1: a panel's open-circuit voltage isn't known.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-d1` [] ["invn","invp"]: Not verified for 2: the lowest battery voltage isn't known.
- not-verified `electrical-eu.size-f5` [] ["invn"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t1` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t4` [] ["r4"]: Not verified for 1: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["invn","invp"]: Not verified for 2: a fuse's 5 s opening current isn't published.
- not-verified `electrical-eu.size-t7-t` [] ["ac","r6","r7"]: Not verified for 3: the ambient temperature or the cable's limit isn't known.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-03` ["tap"] ["r10","r11","r12","r9"]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-06` ["boil"] []: Not verified for 1: what this boiler's maker asks for between pump and boiler isn't known.
- not-verified `water-eu.wat-m-15` ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-m-19` [] ["r11","r12","r13","r8","r9"]: Not verified for 5: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r11","r12","r13","r8","r9"]: Not verified for 5: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-02` [] ["r13"]: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-04` ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified `water-eu.wat-p-05` ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified `water-eu.wat-p-06` ["boil","wb"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boil","wb"] []: Not verified for 2: whether a pump holds water back isn't known; whether this boiler has its own relief isn't known.
- not-verified `water-eu.wat-s-03` [] ["r10","r11","r12","r8","r9"]: Not verified for 5: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r10","r11","r12","r8","r9"]: Not verified for 5: whether a hose is clear or garden hose isn't known.
- not-verified `water-eu.wat-s-08` ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info `electrical-eu.elec-vdrop-02` [] ["invn"]: Victron MultiPlus-II 12/3000/120-32 to Liontron LX 12.8V/200Ah loses 1.011 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["invp"]: MEGA fuse 300 A to Victron MultiPlus-II 12/3000/120-32 loses 1.011 V, above the 0.3 V a maker advises as a good aim.
- info `water-eu.wat-p-08` ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### good-mixed-fuel (known-good, 2/4)

Mixed fuel: LPG cylinder and regulator to a cooker and a boiler, diesel tank and dosing pump to an Autoterm heater

- ok: no warning or error on port-kind -> quiet
- ok: gas-not-checked is listed as not covered -> listed
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- FALSE ALARM: nothing from electrical-eu.size-c2 -> warning [electrical-eu.size-c2]: ATO blade fuse to Autoterm Air 2D diesel heater runs outside conduit or an enclosure, and its maker lays this type in them. / warning [electrical-eu.size-c2]: Autoterm Air 2D diesel heater to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `electrical-eu.size-c2` [] ["r6"]: ATO blade fuse to Autoterm Air 2D diesel heater runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r7"]: Autoterm Air 2D diesel heater to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- not-verified `core.behaviour-not-analysed` ["dp"] []: This version of Yadori doesn't know the behaviour `diesel-pump`.
- not-verified `core.behaviour-not-analysed` ["dt"] []: This version of Yadori doesn't know the behaviour `diesel-tank`.
- not-verified `core.behaviour-not-analysed` ["cook"] []: This version of Yadori doesn't know the behaviour `gas-appliance`.
- not-verified `core.behaviour-not-analysed` ["cyl"] []: This version of Yadori doesn't know the behaviour `gas-cylinder`.
- not-verified `core.behaviour-not-analysed` ["reg"] []: This version of Yadori doesn't know the behaviour `gas-regulator`.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-device-voltage` ["heat"] []: Not verified for 1: a device's voltage isn't known.
- not-verified `electrical-eu.elec-emc-01` ["boil","heat"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boil"] []: Not verified for 1: this part has no earth port marked.
- not-verified `electrical-eu.elec-vdrop-02` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t1` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-h` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `electrical-eu.size-t2-t` [] ["r6","r7"]: Not verified for 2: a device's current isn't known.
- not-verified `gas-diesel.diesel-notice` [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-p-06` ["boil"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boil"] []: Not verified for 1: whether this boiler has its own relief isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607, gas-diesel.not-covered-heater

### bad-lpg-into-diesel-heater (known-bad, 1/1)

An LPG hose onto a diesel heater's fuel port

- ok: at least error on port-kind -> error [electrical-eu.port-kinds]: Outlet and Fuel are different kinds of connection, so they can't be joined.

All findings:

- error `electrical-eu.port-kinds` ["reg","heat"] ["r2"]: Outlet and Fuel are different kinds of connection, so they can't be joined.
- not-verified `core.behaviour-not-analysed` ["cyl"] []: This version of Yadori doesn't know the behaviour `gas-cylinder`.
- not-verified `core.behaviour-not-analysed` ["reg"] []: This version of Yadori doesn't know the behaviour `gas-regulator`.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["heat"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `gas-diesel.diesel-notice` [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, gas-diesel.not-covered-g607, gas-diesel.not-covered-heater

### bad-exhaust-into-intake (known-bad, 1/1)

A heater's exhaust piped into its own combustion air inlet

- ok: at least error on port-kind -> error [electrical-eu.port-kinds]: Exhaust and Combustion air are different kinds of connection, so they can't be joined.

All findings:

- error `electrical-eu.port-kinds` ["heat","heat"] ["r1"]: Exhaust and Combustion air are different kinds of connection, so they can't be joined.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["heat"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `gas-diesel.diesel-notice` [] []: Air and Diesel and Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, gas-diesel.not-covered-heater

### missing-lpg-no-regulator (missing-data, 1/1)

A cylinder straight to a cooker with no regulator

- ok: at least warning on gas-not-checked -> not found; listed in notCovered (not-verified [gas-diesel.gas-notice]: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.)

All findings:

- not-verified `core.behaviour-not-analysed` ["cook"] []: This version of Yadori doesn't know the behaviour `gas-appliance`.
- not-verified `core.behaviour-not-analysed` ["cyl"] []: This version of Yadori doesn't know the behaviour `gas-cylinder`.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.

Not covered: gas-diesel.not-covered-g607

### good-water-cold-4009 (known-good, 7/10)

Cold water: 80 l tank, SHURflo 4009, Lilie manifold, Novo tap, sink, trap, 93 l grey tank, pump on a 12 V fused feed

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on pressure-limit, and a real answer -> not-verified [water-eu.wat-m-03]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- ok: no warning or error on potable-separation -> quiet
- ok: no warning or error on fixture-trap, and a real answer -> quiet
- FALSE ALARM: no warning or error on dead-end -> warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 2, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- ok: no warning or error on mains-reducer -> quiet
- ok: no warning or error on pump-flexible -> quiet
- ok: not verified on drain-fall -> not-verified [water-eu.wat-p-02]: Not verified for 2: a port's height isn't known.
- ok: not verified on potable-hose -> not-verified [water-eu.wat-s-03]: Not verified for 4: a hose's drinking water certificate isn't known.
- ok: not verified on tank-vent -> not-verified [water-eu.wat-p-05]: Not verified for 1: whether a tank has a vent isn't known.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 2, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-cbl-03` [] ["r7","r8"]: Not verified for 2: how the cable is laid isn't known.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-c2` [] ["r7","r8"]: Not verified for 2: how the cable is laid isn't known.
- not-verified `electrical-eu.size-f4-value` [] ["r7","r8"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-f5` [] ["r8"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t3-a` [] ["r7","r8"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-b` [] ["r7","r8"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t3-c` [] ["r7","r8"]: Not verified for 2: a fuse's rating isn't known.
- not-verified `electrical-eu.size-t4` [] ["r7","r8"]: Not verified for 2: a fuse's let-through energy isn't published.
- not-verified `electrical-eu.size-t4b` [] ["r7","r8"]: Not verified for 2: a fuse's rating or the system voltage isn't known.
- not-verified `electrical-eu.size-t7-t` [] ["r7","r8"]: Not verified for 2: the ambient temperature or the cable's limit isn't known.
- not-verified `water-eu.wat-m-03` ["fill","man","tap"] ["r3","r4"]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-02` [] ["r5","r6"]: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-04` ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified `water-eu.wat-p-05` ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4"]: Not verified for 4: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4"]: Not verified for 4: whether a hose is clear or garden hose isn't known.
- not-verified `water-eu.wat-s-08` ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info `water-eu.wat-p-08` ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-4008-into-therme (known-bad, 2/2)

SHURflo 4008 (3.8 bar) direct into a Truma Therme (1.2 bar) with a switched mixer

- ok: at least error on pressure-limit on boiler, deciding on about 3.8 -> error [water-eu.wat-m-01]: SHURflo 4008 Revolution can reach 3.8 bar at Truma Therme, above its 1.2 bar limit.
- ok: no warning or error on switched-taps, and a real answer -> quiet

All findings:

- error `water-eu.wat-m-01` ["boiler"] []: SHURflo 4008 Revolution can reach 3.8 bar at Truma Therme, above its 1.2 bar limit.
- error `water-eu.wat-m-03` ["tap"] []: SHURflo 4008 Revolution can reach 3.8 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `water-eu.wat-m-03` ["man"] ["r2","r3","r4","r5"]: Not verified for 5: a hose's pressure rating isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-15` ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r5"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r5"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether a pump holds water back isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-4009-into-therme (known-bad, 2/2)

SHURflo 4009 (1.37 bar) into a Therme (1.2 bar): the narrow miss

- ok: at least error on pressure-limit on boiler, deciding on about 1.37 -> error [water-eu.wat-m-01]: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.
- ok: no warning or error on pressure-limit -> quiet

All findings:

- error `water-eu.wat-m-01` ["boiler"] []: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `water-eu.wat-m-03` ["man","tap"] ["r2","r3","r4","r5"]: Not verified for 6: a hose's pressure rating isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r5"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r5"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether a pump holds water back isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-4008-into-truma-boiler (known-bad, 1/1)

SHURflo 4008 (3.8 bar) into a Truma Boiler: pump max 2.8 bar, system max 4.5 bar

- ok: at least error on pressure-limit on boiler, deciding on about 3.8 -> error [water-eu.wat-m-01]: SHURflo 4008 Revolution can reach 3.8 bar at Truma Boiler Gas/Electric, above its 2.8 bar limit.

All findings:

- error `water-eu.wat-m-01` ["boiler"] []: SHURflo 4008 Revolution can reach 3.8 bar at Truma Boiler Gas/Electric, above its 2.8 bar limit.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-03` ["tap"] ["r2","r3","r4","r5"]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-06` ["boiler"] []: Not verified for 1: what this boiler's maker asks for between pump and boiler isn't known.
- not-verified `water-eu.wat-m-15` ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r4","r5"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r4","r5"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether a pump holds water back isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4","r5"]: Not verified for 5: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### good-4009-into-truma-boiler (known-good, 1/3)

SHURflo 4009 with a check valve into a Truma Boiler, faucet with no stated limit

- NOT VERIFIED WHERE AN ANSWER EXISTS: no warning or error on pressure-limit, and a real answer -> not-verified [water-eu.wat-m-01]: Not verified for 1: a pump's shut-off tolerance isn't known.
- ok: no warning or error on heated-relief -> quiet
- FALSE ALARM: nothing from water-eu.wat-s-06 -> warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.

All findings:

- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-01` ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-03` ["check","man","tap"] ["r2","r3","r4","r5","r6"]: Not verified for 8: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### bad-boiler-relief-over-tap (known-bad, 1/1)

Check valve closes in a Truma Boiler with a Lucca rated 3 bar: heating can reach 4.5 bar at the tap

- ok: at least warning on pressure-limit on tap, deciding on about 4.5 -> error [water-eu.wat-m-03]: Heating can reach 4.5 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.

All findings:

- error `water-eu.wat-m-03` ["tap"] []: Heating can reach 4.5 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-01` ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-03` ["check","man"] ["r2","r3","r4","r5","r6"]: Not verified for 7: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4","r5","r6"]: Not verified for 6: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### bad-4008-on-lucca (known-bad, 1/1)

SHURflo 4008 on a Lucca rated 3 bar, cold only

- ok: at least warning on pressure-limit on tap, deciding on about 3.8 -> error [water-eu.wat-m-03]: SHURflo 4008 Revolution can reach 3.8 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.

All findings:

- error `water-eu.wat-m-03` ["tap"] []: SHURflo 4008 Revolution can reach 3.8 bar at Comet Lucca kitchen mixer, above its 3 bar rating at this temperature.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` [] ["r2"]: Not verified for 1: a hose's pressure rating isn't known.
- not-verified `water-eu.wat-m-15` ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2"]: Not verified for 2: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2"]: Not verified for 2: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-grey-into-fresh (known-bad, 1/1)

A grey tank's outlet teed into the drinking-water manifold

- ok: at least error on potable-separation -> error [water-eu.wat-s-01]: In reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: In reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 1 reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 1 reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 2 reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 2 reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 3 reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 3 reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 4 reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Out 4 reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: IN reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: IN reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: OUT reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: OUT reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Drain reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Drain reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Fill reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Fill reaches Outlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Cold in reaches Inlet, which carries grey, with no safety device between them. / error [water-eu.wat-s-01]: Cold in reaches Outlet, which carries grey, with no safety device between them.

All findings:

- error `water-eu.wat-s-01` ["man","grey"] []: In reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: In reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 1 reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 1 reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 2 reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 2 reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 3 reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 3 reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 4 reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["man","grey"] []: Out 4 reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["pump","grey"] []: IN reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["pump","grey"] []: IN reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["pump","grey"] []: OUT reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["pump","grey"] []: OUT reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["tank","grey"] []: Drain reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["tank","grey"] []: Drain reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["tank","grey"] []: Fill reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["tank","grey"] []: Fill reaches Outlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["tap","grey"] []: Cold in reaches Inlet, which carries grey, with no safety device between them.
- error `water-eu.wat-s-01` ["tap","grey"] []: Cold in reaches Outlet, which carries grey, with no safety device between them.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["grey","man","tap"] ["cross","r2","r3"]: Not verified for 6: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["cross","r1","r2","r3"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["cross","r1","r2","r3"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-02` [] ["cross"]: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-04` ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified `water-eu.wat-p-05` ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["cross","r1","r2","r3"]: Not verified for 4: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["cross","r1","r2","r3"]: Not verified for 4: whether a hose is clear or garden hose isn't known.
- not-verified `water-eu.wat-s-08` ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info `water-eu.wat-p-08` ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-no-trap (known-bad, 0/1)

Sink straight to the grey tank with no trap

- MISSED WARNING: at least warning on fixture-trap -> no finding on this topic

All findings:

- not-verified `water-eu.wat-m-19` [] ["r1"]: Not verified for 1: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1"]: Not verified for 1: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-02` [] ["r1"]: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-p-04` ["grey"] []: Not verified for 1: a tank's inlet or full level isn't known.
- not-verified `water-eu.wat-p-05` ["grey"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified `water-eu.wat-s-08` ["grey"] []: Not verified for 1: a grey tank's outlet isn't known.
- info `water-eu.wat-p-08` ["grey"] []: Reimo grey water tank Ducato 93 l holds about 93 kg of water when full.

Not covered: water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### missing-fresh-tank-no-vent (missing-data, 1/1)

A Reimo 112 l fresh tank: the catalog part has no vent port and no vent fact

- ok: not verified on tank-vent -> not-verified [water-eu.wat-p-05]: Not verified for 1: whether a tank has a vent isn't known.

All findings:

- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["tap"] ["r2"]: Not verified for 2: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-05` ["tank"] []: Not verified for 1: whether a tank has a vent isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2"]: Not verified for 2: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2"]: Not verified for 2: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Ducato 112 l holds about 112 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### good-filler-to-vented-tank (known-good, 3/3)

A filler to a vented 80 l tank to a pump and tap

- ok: no warning or error on tank-vent, and a real answer -> quiet
- ok: no warning or error on mains-reducer -> quiet
- ok: no warning or error on mains-backflow -> quiet

All findings:

- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["fill","tap"] ["r3"]: Not verified for 3: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3"]: Not verified for 3: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3"]: Not verified for 3: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-mains-into-therme (known-bad, 0/3)

A water inlet straight into a Therme, no reducer, no backflow device

- MISSED ERROR: at least error on mains-reducer -> no finding on this topic
- MISSED WARNING: at least warning on mains-backflow -> no finding on this topic
- SILENT PASS: not verified on pressure-limit -> no answer at all

All findings:

- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `water-eu.wat-m-03` ["in"] []: Not verified for 1: a pump or inlet's pressure isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2"]: Not verified for 2: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2"]: Not verified for 2: whether a hose is clear or garden hose isn't known.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-n-e-link, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### missing-mains-into-pump (missing-data, 0/1)

A water inlet feeding a pump's inlet, supply pressure unknown

- SILENT PASS: not verified on pump-inlet -> no answer at all

All findings:

- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["in","tap"] ["r2"]: Not verified for 3: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump or inlet's pressure isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2"]: Not verified for 2: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2"]: Not verified for 2: whether a hose is clear or garden hose isn't known.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### adv-check-valve-pressure-pump-therme (adversarial, 2/2)

A check valve before a Therme with a pressure pump. The Therme's ban is for submersible pumps only

- ok: at least error on pressure-limit on boiler -> error [water-eu.wat-m-01]: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.
- ok: no warning or error on check-valve-forbidden -> quiet

All findings:

- error `water-eu.wat-m-01` ["boiler"] []: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `water-eu.wat-m-03` ["check","tap"] ["r2","r3","r4"]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4"]: Not verified for 4: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4"]: Not verified for 4: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-closed-heated-isotemp (known-bad, 1/1)

Check valve, Isotemp and closed taps. The part says nothing of a relief valve

- ok: at least error on heated-relief -> not-verified [water-eu.wat-p-07]: Not verified for 1: whether this boiler has its own relief isn't known.

All findings:

- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `water-eu.wat-m-01` ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-03` ["check","tap"] ["r2","r3","r4"]: Not verified for 5: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether this boiler has its own relief isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4"]: Not verified for 4: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4"]: Not verified for 4: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### missing-therme-unknown-taps (missing-data, 1/2)

A Therme with a faucet whose part doesn't say if it has a switch

- ok: at least warning on switched-taps -> not-verified [water-eu.wat-m-10]: Not verified for 1: whether a tap has a switch isn't known.
- FALSE ALARM: nothing from water-eu.wat-m-01 -> error [water-eu.wat-m-01]: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.

All findings:

- error `water-eu.wat-m-01` ["boiler"] []: SHURflo 4009 Trail King II can reach 1.37 bar at Truma Therme, above its 1.2 bar limit.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Air connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `water-eu.wat-m-03` ["tap"] ["r2","r3"]: Not verified for 3: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-10` ["tap"] []: Not verified for 1: whether a tap has a switch isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether a pump holds water back isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3"]: Not verified for 3: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3"]: Not verified for 3: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-hot-water-through-pump (known-bad, 1/1)

A boiler's hot outlet feeding a pump: 70 C water at a pump limited to 54 C

- ok: at least warning on pump-liquid on p2, deciding on about 70 -> warning [water-eu.wat-m-16]: SHURflo 4009 Trail King II can see 70 °C water, above its 54 °C limit.

All findings:

- warning `water-eu.wat-m-16` ["p2"] []: SHURflo 4009 Trail King II can see 70 °C water, above its 54 °C limit.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","p1","p2"] []: Not verified for 3: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-01` ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-03` ["tap"] ["r2","r3","r4"]: Not verified for 4: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-06` ["boiler"] []: Not verified for 1: what this boiler's maker asks for between pump and boiler isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether a pump holds water back isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4"]: Not verified for 4: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4"]: Not verified for 4: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### bad-uniquick-on-barb (known-bad, 1/1)

A rigid 12 mm UniQuick pipe pushed onto a 10 mm hose barb

- ok: at least warning on port-size-mismatch on pipe -> not-verified [water-eu.wat-m-19]: Not verified for 3: a hose's matching diameter isn't known; a port's size or size basis isn't known. / not-verified [water-eu.wat-m-20]: Not verified for 3: a hose's matching diameter isn't known; a port's size or size basis isn't known.

All findings:

- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 2, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["man","tap"] ["pipe","r3"]: Not verified for 4: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump's shut-off isn't known exactly; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["pipe","r1","r3"]: Not verified for 3: a hose's matching diameter isn't known; a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["pipe","r1","r3"]: Not verified for 3: a hose's matching diameter isn't known; a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["pipe","r1","r3"]: Not verified for 3: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["pipe","r1","r3"]: Not verified for 3: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-pex-into-uniquick (known-bad, 0/1)

A PEX-A ball valve joined by UniQuick pipe to a UniQuick fitting

- NOT VERIFIED WHERE AN ANSWER EXISTS: at least warning on port-size-mismatch on pipe -> not-verified [water-eu.wat-m-19]: Not verified for 1: a port's size or size basis isn't known. / not-verified [water-eu.wat-m-20]: Not verified for 1: a port's size or size basis isn't known.

All findings:

- warning `water-eu.wat-s-06` ["s"] []: Reich UniQuick straight 12 mm has nothing on B, so drinking water stands there.
- not-verified `water-eu.wat-m-19` [] ["pipe"]: Not verified for 1: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["pipe"]: Not verified for 1: a port's size or size basis isn't known.
- not-verified `water-eu.wat-s-03` [] ["pipe"]: Not verified for 1: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["pipe"]: Not verified for 1: whether a hose is clear or garden hose isn't known.

Not covered: water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### good-uniquick-hot-rating (known-good, 1/1)

UniQuick pipe, rated 6 bar at 80 C, on the hot side of a 70 C boiler

- ok: no warning or error on hose-temperature, and a real answer -> quiet

All findings:

- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["boiler","pump"] []: Not verified for 2: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-std-pe` ["boiler"] []: Not verified for 1: this part has no earth port marked.
- not-verified `gas-diesel.diesel-notice` [] []: Exhaust connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- not-verified `gas-diesel.gas-notice` [] []: Gas connections are not checked. Have gas work tested and signed off by a qualified person: a registered vehicle's LPG system needs its G 607 test.
- not-verified `water-eu.wat-m-01` ["boiler"] []: Not verified for 1: a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-03` ["tap"] ["r2"]: Not verified for 2: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-06` ["boiler"] []: Not verified for 1: what this boiler's maker asks for between pump and boiler isn't known.
- not-verified `water-eu.wat-m-19` [] ["hot","r1","r2"]: Not verified for 3: a hose's matching diameter isn't known; a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["hot","r1","r2"]: Not verified for 3: a hose's matching diameter isn't known; a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["boiler","tap"] []: Not verified for 2: a port's height isn't known.
- not-verified `water-eu.wat-p-07` ["boiler"] []: Not verified for 1: whether a pump holds water back isn't known.
- not-verified `water-eu.wat-s-03` [] ["hot","r1","r2"]: Not verified for 3: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["hot","r1","r2"]: Not verified for 3: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-bonding, electrical-eu.not-covered-cord-table, electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-iec-721, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-n-e-link, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-g607

### bad-dead-end-branch (known-bad, 1/1)

A manifold outlet run to a ball valve with nothing after it

- ok: at least warning on dead-end -> warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there. / warning [water-eu.wat-s-06]: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.

All findings:

- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 3, so drinking water stands there.
- warning `water-eu.wat-s-06` ["man"] []: Lilie WeissGELB manifold, 4 outlets has nothing on Out 4, so drinking water stands there.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["man","tap","v"] ["r2","r3","r4"]: Not verified for 6: a hose's pressure rating isn't known; a part's pressure limit isn't known; a pump's shut-off tolerance isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3","r4"]: Not verified for 4: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3","r4"]: Not verified for 4: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3","r4"]: Not verified for 4: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-rigid-at-pump (known-bad, 1/1)

A Fiamma pump on rigid UniQuick pipe both sides

- ok: at least warning on pump-flexible -> warning [water-eu.wat-m-14]: Fiamma Aqua 8F 7 l/min's maker asks for at least 0.5 m of flexible hose here, for noise. / warning [water-eu.wat-m-14]: Fiamma Aqua 8F 7 l/min's maker asks for at least 0.5 m of flexible hose here, for noise.

All findings:

- warning `water-eu.wat-m-14` [] ["r1"]: Fiamma Aqua 8F 7 l/min's maker asks for at least 0.5 m of flexible hose here, for noise.
- warning `water-eu.wat-m-14` [] ["r2"]: Fiamma Aqua 8F 7 l/min's maker asks for at least 0.5 m of flexible hose here, for noise.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["tap"] []: Not verified for 1: a pump or inlet's pressure isn't known.
- not-verified `water-eu.wat-m-16` ["pump"] []: Not verified for 1: a pump's liquid temperature limit isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2"]: Not verified for 2: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2"]: Not verified for 2: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2"]: Not verified for 2: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Fresh water tank 107 L holds about 107 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### bad-pump-on-60a-fuse (known-bad, 2/3)

A SHURflo 4008 with a 10 A fuse on its sheet, on a MEGA 60 A and 1.5 mm2

- ok: at least warning on fuse-range -> warning [electrical-eu.size-f4-value]: SHURflo 4008 Revolution has a 60 A fuse where its maker gives 10 A. / warning [electrical-eu.size-f4-value]: SHURflo 4008 Revolution has a 60 A fuse where its maker gives 10 A.
- ok: at least warning on fuse-coordination -> error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and MEGA fuse 60 A to SHURflo 4008 Revolution carries 16 A, so the cable can overheat before the fuse opens. / error [electrical-eu.size-t3-a]: MEGA fuse 60 A is 60 A, and SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah carries 16 A, so the cable can overheat before the fuse opens. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and MEGA fuse 60 A to SHURflo 4008 Revolution would need 55.9 A of capacity to survive that, where it has 16 A. / warning [electrical-eu.size-t3-b]: MEGA fuse 60 A only opens reliably well above 60 A, and SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah would need 55.9 A of capacity to survive that, where it has 16 A.
- FALSE ALARM: nothing from electrical-eu.elec-std-main -> error [electrical-eu.elec-std-main]: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.

All findings:

- error `electrical-eu.elec-std-main` ["bat"] []: Liontron LX 12.8V/150Ah reaches what it feeds with no switch on the way, and a main isolating switch is required.
- error `electrical-eu.size-t3-a` ["f"] ["r1"]: MEGA fuse 60 A is 60 A, and MEGA fuse 60 A to SHURflo 4008 Revolution carries 16 A, so the cable can overheat before the fuse opens.
- error `electrical-eu.size-t3-a` ["f"] ["r2"]: MEGA fuse 60 A is 60 A, and SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah carries 16 A, so the cable can overheat before the fuse opens.
- warning `electrical-eu.size-c2` [] ["r1"]: MEGA fuse 60 A to SHURflo 4008 Revolution runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-c2` [] ["r2"]: SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah runs outside conduit or an enclosure, and its maker lays this type in them.
- warning `electrical-eu.size-f4-value` ["pump"] ["r1"]: SHURflo 4008 Revolution has a 60 A fuse where its maker gives 10 A.
- warning `electrical-eu.size-f4-value` ["pump"] ["r2"]: SHURflo 4008 Revolution has a 60 A fuse where its maker gives 10 A.
- warning `electrical-eu.size-t3-b` ["f"] ["r1"]: MEGA fuse 60 A only opens reliably well above 60 A, and MEGA fuse 60 A to SHURflo 4008 Revolution would need 55.9 A of capacity to survive that, where it has 16 A.
- warning `electrical-eu.size-t3-b` ["f"] ["r2"]: MEGA fuse 60 A only opens reliably well above 60 A, and SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah would need 55.9 A of capacity to survive that, where it has 16 A.
- warning `electrical-eu.size-t4b` ["f"] ["r1"]: A short at the far end of MEGA fuse 60 A to SHURflo 4008 Revolution drives 172.8 A, and the fuse opens within 5 s at 210 A.
- warning `electrical-eu.size-t4b` ["f"] ["r2"]: A short at the far end of SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah drives 172.8 A, and the fuse opens within 5 s at 210 A.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `electrical-eu.elec-fuse-01` ["f"] []: Not verified for 1: the battery's short-circuit current isn't published. Most lithium batteries publish no short-circuit current, so this often stays open.
- not-verified `electrical-eu.elec-lfp-01` ["bat"] []: Not verified for 1: `lowTemperatureChargeProtection` isn't known for this part.
- not-verified `electrical-eu.size-f5` [] ["r2"]: Not verified for 1: the distance from the battery to the fuse isn't entered.
- not-verified `electrical-eu.size-t4` [] ["r1","r2"]: Not verified for 2: a fuse's let-through energy isn't published.
- info `electrical-eu.elec-vdrop-02` [] ["r1"]: MEGA fuse 60 A to SHURflo 4008 Revolution loses 0.388 V, above the 0.3 V a maker advises as a good aim.
- info `electrical-eu.elec-vdrop-02` [] ["r2"]: SHURflo 4008 Revolution to Liontron LX 12.8V/150Ah loses 0.388 V, above the 0.3 V a maker advises as a good aim.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

### adv-water-into-diesel (adversarial, 1/1)

A fresh tank's outlet hosed onto a diesel pump

- ok: at least error on port-kind -> error [electrical-eu.port-kinds]: Drain and In are different kinds of connection, so they can't be joined.

All findings:

- error `electrical-eu.port-kinds` ["tank","p"] ["r1"]: Drain and In are different kinds of connection, so they can't be joined.
- not-verified `core.behaviour-not-analysed` ["p"] []: This version of Yadori doesn't know the behaviour `diesel-pump`.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `gas-diesel.diesel-notice` [] []: Diesel connections are not checked. Follow the heater maker's manual and have a qualified person check the installation.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing, gas-diesel.not-covered-heater

### missing-accumulator-no-charge (missing-data, 1/1)

An accumulator whose part states no pre-charge

- ok: not verified on pressure-limit -> not-verified [water-eu.wat-m-03]: Not verified for 4: a hose's pressure rating isn't known; a part's pressure limit isn't known.

All findings:

- not-verified `core.domain-not-analysed` [] []: Parts and connections in this domain count in the parts list and budget, and ports are checked for compatibility. Nothing else about them is verified.
- not-verified `electrical-eu.elec-emc-01` ["pump"] []: Not verified for 1: `hasEmcApproval` isn't known for this part.
- not-verified `water-eu.wat-m-03` ["acc","tap"] ["r2","r3"]: Not verified for 4: a hose's pressure rating isn't known; a part's pressure limit isn't known.
- not-verified `water-eu.wat-m-15` ["pump"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-m-18` ["acc"] []: Not verified for 1: a pre-charge or a pump's restart pressure isn't known.
- not-verified `water-eu.wat-m-19` [] ["r1","r2","r3"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified `water-eu.wat-m-20` [] ["r1","r2","r3"]: Not verified for 3: a port's size or size basis isn't known.
- not-verified `water-eu.wat-p-06` ["tap"] []: Not verified for 1: a port's height isn't known.
- not-verified `water-eu.wat-s-03` [] ["r1","r2","r3"]: Not verified for 3: a hose's drinking water certificate isn't known.
- not-verified `water-eu.wat-s-05` [] ["r1","r2","r3"]: Not verified for 3: whether a hose is clear or garden hose isn't known.
- info `water-eu.wat-p-08` ["tank"] []: Reimo fresh water tank Van 80 l holds about 80 kg of water when full.

Not covered: electrical-eu.not-covered-derating, electrical-eu.not-covered-en1648-2, electrical-eu.not-covered-energy, electrical-eu.not-covered-gas-routing, electrical-eu.not-covered-isc, electrical-eu.not-covered-legal, electrical-eu.not-covered-location, electrical-eu.not-covered-vehicle-side, electrical-eu.not-covered-workmanship, water-eu.not-covered-connections, water-eu.not-covered-din1988, water-eu.not-covered-din2001, water-eu.not-covered-drain-tilt, water-eu.not-covered-en1646, water-eu.not-covered-en1717, water-eu.not-covered-frost, water-eu.not-covered-hygiene, water-eu.not-covered-materials, water-eu.not-covered-readouts, water-eu.not-covered-rental, water-eu.not-covered-routing

