# Classification

Every one of the 111 failures in `first-run.md`. Written after the first run, and after reading analysis code only to classify. `first-run.md` isn't changed. What's in (c) goes in `corrections.json` with source wording; (a) and (b) stay failures in `corrected-run.md`.

## (a) The check is wrong or missing: 20

**1.** `wat-m-12` walks out from the pump's inlet and passes through the pump itself, so a filter after the pump counts as before it (fluid.rs, `pump_installation`). A real gap that a wiring order hides.

- `strainer-after-pump.with/flag:strainer`

**1.** No rule looks at which side of a pump an accumulator sits. The one accumulator rule is about pre-charge.

- `accumulator-suction-side.with/flag:accumulator-side`

**1.** The pack says warning and the source says "needs". It stays a failure by the letter of the rule, though the pack's reason is fair: it read a publisher's summary, not the clause, and doesn't know if it reaches 12 V.

- `no-main-switch.with/flag:main-switch`

**1.** The rule says error, and its source says "avoid", with no must and no number. Above the source's wording.

- `shared-inverter-fuse.with/flag:shared-inverter-fuse`

**1.** It answers not verified because a signal wire to the BMS might control the loads. The drawing shows the fan's path doesn't pass through the BMS. Not verified is safe here, and a person is told. Still no answer.

- `adversarial.bms-bypassed/flag:bms`

**10.** The check adds the string fuses, finds the sum above the cable after them, and ignores the main fuse in series with that same cable. Every amp through `sys` also passes the main fuse. S LOC-IEC: "The protective device may sit part way along a conductor".

- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.size-t3-a`
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.size-t3-b`
- `good.parallel-bank/unexpected:electrical-eu.size-t3-a`
- `good.parallel-bank/unexpected:electrical-eu.size-t3-b`
- `parallel-no-string-fuses.without/unexpected:electrical-eu.size-t3-a`
- `parallel-no-string-fuses.without/unexpected:electrical-eu.size-t3-b`
- `system-cable-area.with/unexpected:electrical-eu.size-t3-a`
- `system-cable-area.with/unexpected:electrical-eu.size-t3-b`
- `system-cable-area.without/unexpected:electrical-eu.size-t3-a`
- `system-cable-area.without/unexpected:electrical-eu.size-t3-b`

**1.** The cable before a 10 A breaker is taken as carrying the inlet's 16 A. S SIZE-IB-13 says "Rating of the inlet breaker". Nothing past that 10 A breaker can draw 16 A. Small, and the conservative side.

- `good.hot-water-shore/unexpected:electrical-eu.size-t1`

**4.** `inv.starter` is the Compact's small output to a starter battery, `side: starter`. The check treats that cable as the inverter's own input, at 147 A. Four loud findings on a correct 1.5 mm² lead.

- `good.whole-van/unexpected:electrical-eu.size-t1`
- `good.whole-van/unexpected:electrical-eu.size-t2-h`
- `good.whole-van/unexpected:electrical-eu.size-t3-c`
- `good.whole-van/unexpected:electrical-eu.size-t5`

## (b) A part's facts are missing or mislead: 22

**3.** `reimo-61054-grey-93`'s `outlet` port doesn't state `purpose: drain`, so the check can't tell it's the outlet. The part's fact is missing.

- `good.cold-water/quiet:grey-closable`
- `grey-no-closable-outlet.with/flag:grey-closable`
- `grey-no-closable-outlet.without/quiet:grey-closable`

**19.** `ball-valve-pex-a`'s ports say `medium: potable-cold`, and it's the only closing valve in the catalog, so the check calls a valve on a waste line drinking water meeting grey. It reports one valve up to 12 times. A real ball valve on a waste line is ordinary. In `grey-into-fresh.with` and `frost-drain-into-grey.with` this key also holds real findings, and the valve's remain.

- `good.cold-water/quiet:cross-connection`
- `good.cold-water/unexpected:water-eu.wat-s-01`
- `good.hot-water-shore/unexpected:water-eu.wat-s-01`
- `good.whole-van/unexpected:water-eu.wat-s-01`
- `missing-data.drain-no-heights/unexpected:water-eu.wat-s-01`
- `combi-pressure.with/unexpected:water-eu.wat-s-01`
- `combi-pressure.without/unexpected:water-eu.wat-s-01`
- `no-drain-valve.with/unexpected:water-eu.wat-s-01`
- `no-drain-valve.without/unexpected:water-eu.wat-s-01`
- `grey-into-fresh.with/unexpected:water-eu.wat-s-01`
- `grey-into-fresh.without/quiet:cross-connection`
- `grey-into-fresh.without/unexpected:water-eu.wat-s-01`
- `no-trap.with/unexpected:water-eu.wat-s-01`
- `no-trap.without/unexpected:water-eu.wat-s-01`
- `mains-no-reducer.with/unexpected:water-eu.wat-s-01`
- `mains-no-reducer.without/unexpected:water-eu.wat-s-01`
- `frost-drain-into-grey.with/unexpected:water-eu.wat-s-01`
- `frost-drain-into-grey.without/unexpected:water-eu.wat-s-01`
- `grey-no-closable-outlet.without/unexpected:water-eu.wat-s-01`

## (c) My test was wrong: 69

**3.** `elec-fuse-04-neg` needs the device's only fuse to be in its negative, and here the 80 A main is in the positive. `size-t3-a` says what's wrong: the positive cable has only 80 A behind it. I wrote the topic too narrowly. A reader may disagree, because the words never say the fuse is on the wrong side.

- `adversarial.fuse-in-negative/flag:positive-unfused`
- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t3-a`
- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t3-b`

**1.** `wat-s-01` fires on the boiler: its cold feed reaches grey water through the drain. I didn't map it, and it's a right answer to this fault, for a stronger reason than mine.

- `frost-drain-into-grey.with/flag:frost-drain-outside`

**2.** I set error. The notes' wording is "minimum cable" and "Recommended", which isn't must. By my own severity rule it's a warning.

- `half-drawn.inverter-no-ac-yet/flag:device-cable-table`
- `orion-cable-table.with/flag:device-cable-table`

**3.** I wrote that every input is stated. The Seaflo states no tolerance, so not verified is what the rules ask, even with 3.8 bar against 7. Only the tolerance is unknown; a person may think that over-careful.

- `adversarial.strong-pump-right-heater/quiet:heater-pressure`
- `good.hot-water-shore/quiet:heater-pressure`
- `good.whole-van/quiet:heater-pressure`

**1.** I wrote that every input is stated. The fridge on that run has no table.

- `good.step-up-24v/quiet:device-cable-table`

**1.** I wrote that every input is stated. `w4` and `w6` are hoses with no rating.

- `tap-pressure.without/quiet:component-pressure`

**1.** `water-source` states `isSupplyUnstated`, and no other part is city water. Not verified is right for this part. The fault can't be tested with parts that exist.

- `mains-no-reducer.with/flag:mains-reducer`

**3.** A 3 m run of 1.5 mm² under an 80 A fuse doesn't clear in 5 s. It follows from the fault. The check is right.

- `adversarial.fuse-in-negative/unexpected:electrical-eu.size-t4b`
- `adversarial.fuse-at-far-end/unexpected:electrical-eu.size-t4b`
- `upstream-fuse-only.with/unexpected:electrical-eu.size-t4b`

**2.** Four strings on 70 mm², and unequal paths through two hubs. I drew both. The check is right.

- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.elec-par-02`
- `adversarial.bank-over-inverter-max/unexpected:electrical-eu.elec-par-04`

**1.** 12.63 A on 4 m of 1.5 mm² does drop 0.8 V. I missed it.

- `adversarial.feeder-hidden-by-scenario/unexpected:electrical-eu.size-t2-h`

**17.** My base bonds a 35 mm² earth with a fuse above what 35 mm² carries. The check is right.

- `half-drawn.inverter-no-ac-yet/unexpected:electrical-eu.elec-earth-02`
- `missing-data.panel-contents-unstated/unexpected:electrical-eu.elec-earth-02`
- `missing-data.cable-type-unstated/unexpected:electrical-eu.elec-earth-02`
- `parallel-no-string-fuses.with/unexpected:electrical-eu.elec-earth-02`
- `no-rcd-on-inverter.with/unexpected:electrical-eu.elec-earth-02`
- `no-rcd-on-inverter.without/unexpected:electrical-eu.elec-earth-02`
- `inverter-not-bonded.with/unexpected:electrical-eu.elec-earth-02`
- `inverter-not-bonded.without/unexpected:electrical-eu.elec-earth-02`
- `floating-neutral.with/unexpected:electrical-eu.elec-earth-02`
- `floating-neutral.without/unexpected:electrical-eu.elec-earth-02`
- `ac-in-breaker-limit.with/unexpected:electrical-eu.elec-earth-02`
- `ac-in-breaker-limit.without/unexpected:electrical-eu.elec-earth-02`
- `shared-inverter-fuse.with/unexpected:electrical-eu.elec-earth-02`
- `shared-inverter-fuse.without/unexpected:electrical-eu.elec-earth-02`
- `short-circuit-only-fuse.with/unexpected:electrical-eu.elec-earth-02`
- `short-circuit-only-fuse.without/unexpected:electrical-eu.elec-earth-02`
- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-earth-02`

**1.** 16 mm² under an inverter does drop over 0.3 V. I missed it.

- `half-drawn.inverter-no-ac-yet/unexpected:electrical-eu.size-t2-h`

**5.** My system: a MultiPlus 12/3000 on a 200 Ah battery and a 70 mm² feed, so its own feed earns these. The two unknown cables did get not verified. I should have named only them.

- `missing-data.cable-type-unstated/unexpected:electrical-eu.elec-dis-01`
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t1`
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t3-c`
- `missing-data.cable-type-unstated/unexpected:electrical-eu.size-t5`
- `missing-data.cable-type-unstated/unverified:insulation-temperature`

**1.** Two 35 mm² strings on a 35 mm² feeder, which the extra battery causes. The check is right.

- `charger-bank-range.with/unexpected:electrical-eu.elec-par-02`

**2.** The fault joins a starter battery and a lithium bank directly. These say so. The check is right.

- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-bank-chemistry`
- `alternator-direct-lfp.with/unexpected:electrical-eu.elec-bank-mismatch`

**7.** My water base gives the 4009 a 10 A fuse. Its part says 5 A. The check is right.

- `combi-pressure.without/unexpected:electrical-eu.size-f4-value`
- `no-drain-valve.with/unexpected:electrical-eu.size-f4-value`
- `no-drain-valve.without/unexpected:electrical-eu.size-f4-value`
- `mains-no-reducer.with/unexpected:electrical-eu.size-f4-value`
- `mains-no-reducer.without/unexpected:electrical-eu.size-f4-value`
- `frost-drain-into-grey.with/unexpected:electrical-eu.size-f4-value`
- `frost-drain-into-grey.without/unexpected:electrical-eu.size-f4-value`

**1.** `size-t1` answers it: "a device's current isn't known". I mapped the wrong rules.

- `missing-data.pump-no-figures/unverified:load-current`

**15.** It's a reading on the run, not on a port. I read the harness's comment and not the type.

- `adversarial.strong-pump-right-heater/number:worstPressure@boiler.cold-in`
- `adversarial.low-pump-still-over-therme/number:worstPressure@boiler.cold-in`
- `good.cold-water/number:worstPressure@tap.in`
- `good.hot-water-shore/number:worstPressure@boiler.cold-in`
- `good.whole-van/number:worstPressure@heater.cold-in`
- `combi-pressure.with/number:worstPressure@boiler.cold-in`
- `combi-pressure.without/number:worstPressure@boiler.cold-in`
- `tap-pressure.with/number:worstPressure@tap.cold-in`
- `tap-pressure.without/number:worstPressure@tap.cold-in`
- `no-drain-valve.without/number:worstPressure@boiler.cold-in`
- `grey-into-fresh.without/number:worstPressure@tap.in`
- `no-trap.without/number:worstPressure@tap.in`
- `mains-no-reducer.without/number:worstPressure@boiler.cold-in`
- `frost-drain-into-grey.without/number:worstPressure@boiler.cold-in`
- `grey-no-closable-outlet.without/number:worstPressure@tap.in`

**2.** I left the converter off. The fan at 0 A is right.

- `good.agm-24v-converter/number:current@fan`
- `good.agm-24v-converter/number:voltage@pos12.t1`

## The real gaps, most important first

1. A filter after a pump counts as before it, so `wat-m-12` passes a strainer on the wrong side.
2. A valve labelled potable on a waste line gives up to 12 errors about drinking water meeting grey, on 19 failing lines across 17 systems. It stops a correct drain from being clean, and it's the only closing valve in the catalog.
3. Parallel string fuses are added up against the cable after them, and the main fuse in series with that cable is ignored: an error on a correct bank.
4. A MultiPlus Compact's starter output is taken as the inverter's own input, at 147 A: four loud findings on a correct lead.
5. Nothing looks at which side of a pump an accumulator sits.
6. A BMS that's drawn with a load before it answers not verified, though the path is on the canvas.
7. `reimo-61054-grey-93` doesn't say its outlet is one, so a grey tank without a valve is not verified.
8. `elec-fuse-05` is an error where its source says avoid.
9. `elec-fuse-04-neg` doesn't fire when an upstream main fuse is in the positive. `size-t3-a` still catches the danger, without saying the fuse is on the wrong side.
10. The cable before a 10 A breaker is sized at the inlet's 16 A.

What the checks found that I got wrong: the earth cable under a large fuse, the 4009's 5 A fuse, the system cable after parallel strings in my own drawings, and unequal paths in a bank.

## What this run couldn't test

- No catalog pump is submersible, so `wat-m-04` and `wat-m-05` can't fire. No fuse fault above 32 V is possible without a 16S bank, so fuse voltage wasn't tested.
- No part is city water with a stated pressure, and no part is a reducer. `mains-no-reducer` was moved to not verified and left out of the corrected differential, which is why that column has 34 pairs.
- No catalog hose states 13 mm of flexible bore. The 4009 pairs tolerate `wat-m-13` on the pump's runs, and the numbers above are no test of that rule in them.
- No diesel fault could be sourced from the notes, and the fetch tool failed for Wiring Unlimited and the Autoterm manual, so every quote is from the research notes and not the maker's own page. A quote's `read` label is the notes' own label for that row.
- `heater-fuse` is the only diesel case, and gas is one pair and one finished system.

## For the reader

69 of the 111 failures went to (c). 17 are readings I asked for in the wrong place or with a converter off. The mappings most open to challenge are `positive-unfused` to `size-t3-a` and `frost-drain-outside` to `wat-s-01`, and both change a miss into a pass. The valve-label findings stay failures, so any system with that valve can't be fully correct in either column.

Before answers were committed I read `tests/accuracy-blind/judge.rs` and `model.rs`, because `main.rs` needs them and the list named only the `tests/accuracy/` copies. They hold no rule or case. I read the rule files' IDs and titles after the answers were committed. At classification I read part of `fluid.rs` and the parameters of 11 rules.
