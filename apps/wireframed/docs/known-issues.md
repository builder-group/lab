# Known issues

What the sizing and fuse engine does today that is unsafe or wrong, most severe first. The examples are small diagrams run through the current engine, at 75 or 90 °C insulation as noted.

**Standards clauses are unverified.** Every clause below was cited from memory and has not been checked against the published text, so each is marked *(verify)*. ABYC E-11 numbers are the least certain. Check the clause before relying on it or changing a rule because of it.

Rule names in quotes are the titles the validation panel shows. Paths are under `engine/core/src`.

## Critical: a cable can overheat with no warning

### 1. A battery main cable is sized to its load, not its fuse

`battery-main` and `inverter-continuous` circuits, their mirrored negatives and inverter earth size to design current and treat the fuse as short-circuit protection only. Nothing checks the cable against the fuse.

Example: leisure battery → Lynx Class T → busbar → 15 A load gives a **225 A fuse with 2.5 mm² (25 A) and 1.5 mm² (18 A) cable**. "Battery without primary fuse", "Potentially undersized cable", "Fuse/cable mismatch", "Main battery fuse undersized" and "Undersized wire" all stay silent. A `class-t-fuse` set to 225 A behaves the same. At higher current, a 186 A load gets 70 mm² (205 A) on the 225 A fuse, with no issue.

Why it's a problem: the cable can carry about nine times its rating without the fuse opening. Fault-only protection is defensible only where overload can't happen, and a bus with loads on it can overload.

References *(verify)*: BS 7671 433.1.1 (Ib ≤ In ≤ Iz, I2 ≤ 1.45 Iz) and 433.3. NEC 240.4, with (B) allowing the next size up only. ABYC E-11 §11.10, 150% of ampacity at most, sub-clause uncertain.

### 2. The main battery fuse only comes in four sizes

`size_main_battery_fuse_at_node` picks from 225, 250, 350 and 400 A, though a 17-rung Class T ladder exists elsewhere.

Example: a bank feeding 0.5 A gets 225 A. A bank feeding 15 A gets 225 A.

Why it's a problem: this is what makes issue 1 so bad, because even a tiny system gets a fuse that can't protect small cable. Past 400 A the rating stays at 400 A with nothing in the result to say so.

### 3. Inverter circuits assume nominal voltage and aren't checked against the fuse

Inverter current is `watts / nominal volts × 1.1`, and "Fuse/cable mismatch" skips these wires (`validation/cable_rules.rs:276`).

Example: 3 kW on 12 V gives 275 A and 150 mm² (275 A) on a 400 A fuse, with no issue. Under the NEC it gives 300 kcmil, which is reported as 310 A where the table says 285 A.

Why it's a problem: at 10.5 V and 90% efficiency the inverter draws about 317 A, and 397 A with a 125% continuous factor. The cable is at its limit before low battery voltage is counted.

References *(verify)*: NEC 690.8(A)(4), lowest input voltage, in the editions recalled. NEC 215.2, the 125%.

### 4. A DC+ wire to a shunt can be sized as a sense wire

A DC+ wire to a shunt port with no main role counts as a sense wire and isn't sized. That includes any port with no role at all, and any port id the shunt doesn't have.

Example: battery → shunt → 150 A load gives **1 mm², 1 A**. Settling skips the wire, and the only message is "DC cable size not specified" at `info` severity.

Why it's a problem: missing data fails towards the smallest cable. Reach is narrow, since catalogue shunts sit on DC-, but the failure is severe where it happens.

### 5. An unknown current offers a one-click 2.5 mm² cable

"DC cable size not specified" offers 2.5 mm² as a fix for any DC cable whose current can't be worked out, or that no size in the table can carry. Its sizes come from the default standard's table whatever standard is in use, and are always mm², even in an AWG diagram.

Example: battery → a part stating nothing, or → a custom port on a 150 A load: unsized, the fix is 2.5 mm², severity `info`.

Why it's a problem: one click puts a small cable on a battery, and "Potentially undersized cable" then has no current to object with.

## High: a safety check is missing or wrong

### 6. Returns can be smaller than their feed, and have no length

Sizing a return doesn't follow its feed. A return that runs straight between two devices has no run length, so it gets no voltage drop (`voltageDropPercent: null`), and the drop on the feed assumes the feed's size both ways.

Example: 48 V DC-DC on a 10 A breaker at 90 °C gives a 10 AWG feed and an 18 AWG return (at 75 °C, 10 AWG and 14 AWG). In another case drop reads about 3.35% against a 3% limit, and roughly 7.7% on the return alone for a 12 V inverter at 20 m.

Why it's a problem: the return carries the same current and isn't protected at its own ampacity. Voltage drop is under-counted. Ampacity held in every case tried, so this is about protection and drop.

References *(verify)*: NEC 240.4(D) limits 18 AWG to 7 A. ABYC E-11 is recalled as wanting negatives sized like positives, clause uncertain.

### 7. The NEC DC path has no small-conductor or termination limit

The AC path applies NEC 110.14(C). The DC path applies neither that nor the small-conductor limits.

Example, at 90 °C, the app's default:

| Breaker | Cable | NEC limit for that cable *(verify)* |
|---|---|---|
| 10 A | 18 AWG | 7 A |
| 15 A | 16 AWG | 10 A |
| 20 A | 14 AWG | 15 A |
| 25 A | 12 AWG | 20 A |

Why it's a problem: the cable passes on its 90 °C ampacity while being over the limit the chosen standard sets for it. Whether the NEC governs a vehicle is arguable, but the user chose the NEC.

References *(verify)*: NEC 240.4(D), 110.14(C).

### 8. Hot ambients keep the last derating factor

Under IEC and ABYC, an ambient past the table holds the last factor, and one table serves every insulation rating. The NEC gives 0 and refuses.

Example: 60 °C insulation at 150 °C ambient on a 103 A circuit: IEC 150 mm², ABYC 95 mm², NEC refuses with "A 60 °C conductor may not be used at this ambient". At 50 °C, ABYC gives 35 mm² for 60 °C insulation where IEC gives 95 mm² and the NEC 120 mm².

Why it's a problem: the insulation is past its limit and the engine still offers a size.

References *(verify)*: BS 7671 Table 4B1 gives no factor there. The code uses 0.82 at 50 °C for every ABYC rating, where E-11 Table VI-B is recalled as giving 0.58 for 60 °C insulation.

### 9. Generic solar panels turn off the cold-weather voltage check

`key_capabilities` (`capabilities.rs`) doesn't count the generic panels, including `rigid-solar-panel` and `flexible-solar-panel`, as solar panels, though their archetype rows say so.

Example: a catalogue panel on a 30 V controller raises "String Voc 31.9 V exceeds controller's 30 V max PV input" under "PV voltage exceeds controller limit". Swap the panel for `rigid-solar-panel` and the message disappears. String analysis goes too: the wire falls back to the controller's rating (10 mm² at 38 A against 2.5 mm² at 19 A).

Why it's a problem: the check silently goes away, which risks the controller.

References *(verify)*: NEC 690.7(A).

### 10. A real power cable can go unsized and unchecked

`should_auto_size_wire` is false for `connectionType: "direct"`, for any wire with a custom port on either end, and for a signal or sense port joined to a DC rail. None of these get a size, and none raise anything beyond the `info` message in issue 5.

Example: battery → custom port gives no size, no current and no settle result.

Why it's a problem: a real power cable on a custom port goes unchecked.

### 11. Drawing a wire twice halves the current each is sized for

`effective_parallel_count` counts every wire between the same two ports as parallel, reversed ones included. A stated count is floored, and a wire that doesn't count itself among the wires still gets its stated count.

Example: the same wire drawn twice gets 16 mm² each (51.5 A) on a 100 A fuse, and no issue while unsized.

Why it's a problem: an accidental duplicate reads as a deliberate parallel run. It also wasn't confirmed whether "Parallel conductor smaller than NEC minimum (1/0 AWG)" fires once sizes are written back.

References *(verify)*: NEC 310.10 wants 1/0 and up for parallel conductors.

### 12. A wire can take the highest fuse rating near it

`wire_protection` takes the lowest rated of two inline fuses at a wire's ends, but the highest rated of the candidates from boards at or beyond its ends, and the highest of several ways on one board.

A wire sharing its port on a board with another wire gets no rating from that board's way, though the protector is still named, so a doubled-up way reads as unrated.

Why it's a problem: a wire is limited by its weakest fuse, so the board rule looks backwards. Two wires on one fuse-box way were not successfully tested, and may hide more.

### 13. AC demand can lose loads

In `wire_sizing/ac_demand.rs`, when a walk reaches a switch with separate throws, everything already found is dropped and only the heaviest throw counts. The walk stops after 64 nodes without saying so. A breaker's rating of 0 or none makes it pass through.

Why it's a problem: loads ahead of a selector vanish from the wire's demand, so the feed can be sized under what it carries.

### 14. "Comb busbar overloaded" only sees direct links

The rule fires only on `connectionType: "direct"` links. It shuts off every other AC wire on the comb before walking from it.

Why it's a problem: a comb wired with ordinary wires never fires, which is a real gap in a safety rule. A board built the way the app joins combs to modules is covered.

### 15. A neutral can be smaller than what it carries

A neutral or earth at an AC load, alone on its port, takes the smaller of its own demand and the largest line's at that load.

Why it's a problem: on single phase the neutral carries the line current.

References *(verify)*: BS 7671 524.2.1 wants a full-size neutral on single phase.

### 16. A temperature rating outside four values is dropped

`tempRatingOverride` is ignored unless it's 60, 75, 90 or 105.

Example: 70 under a 90 default sizes on the 90 column, 25 mm², where 60 gives 70 mm².

Why it's a problem: 70 °C PVC is common under BS 7671 *(verify)*. Whether the UI can offer 70 hasn't been confirmed.

### 17. A length with the wrong or no unit reads wrong

No unit means centimetres. Units other than `cm`, `inch` and `feet` are taken as metres, so `ft` and `in` are read wrong.

Example: `wireLength: 10` with no unit reads as 0.1 m, so 16 mm² against 70 mm² at 10 m. `ft` gives the same 70 mm² as metres, where `feet` gives 25 mm².

Why it's a problem: the no-unit case can leave a cable far too small for its voltage drop. Unknown units err large.

### 18. "Fuse/cable mismatch" allows 15% and skips some wires

The rule lets a fuse sit up to 15% over the cable's derated ampacity, doesn't look at wires between a leisure battery and a board at all (leaving those to "Main battery fuse undersized"), and lets off any fuse larger than what plain sizing took its rating from.

Why it's a problem: the allowance rests on the tables being conservative. That is true of the IEC rows, which look like method A1 despite citing Method C *(verify)*. It isn't true of the NEC and ABYC rows, which are the published columns.

### 19. "Main battery fuse undersized" only checks one fuse

Only the first fuse a bank's DC+ wires lead to is checked, and it speaks for the whole bank.

Why it's a problem: a second path off the bank isn't compared with anything.

### 20. Switch paths fail open

Empty or absent ids and unmapped or surplus ports all count as connected.

Why it's a problem: this is conservative for demand, but could hide a missing isolator or fuse path. No case has been built to show it.

## Medium: a figure or message misleads

### 21. An unknown standard id silently becomes IEC

Any unknown id gets IEC, including `"NEC"` in capitals.

Example, on 103 A: `nec` gives 3 AWG at 130 A, and `NEC` gives 3 AWG at 133 A. `abyc` gives 4 AWG, and `ABYC` gives 3 AWG. A 20 A AC breaker gives 14 AWG on `nec` and 12 AWG on `NEC`.

Why it's a problem: citations are then wrong, and the AC path loses 110.14(C). DC samples never gave a smaller cable. The app sends lower case. An error would be better.

### 22. AWG cables report a metric figure

A cable sized in AWG reports its ampacity from the metric table at the next metric size up, so `ampacity` isn't the figure the gauge was chosen by.

Example: 8 AWG (8.37 mm²) reports 10 mm²'s ampacity. 300 kcmil reads 310 A where NEC says 285 A *(verify)*.

Why it's a problem: the size is right but the reported figure isn't. Separately, IEC AWG rows mostly repeat NEC figures under a BS 7671 citation, so the numbers aren't dangerous but the citation is untrue.

### 23. Size units are ignored when reading a cable

"Parallel conductor smaller than NEC minimum" reads a size as a bare number whatever its unit says, so 4 AWG reads as 4 mm² and fires, and a size in kcmil reads as that many mm². "Inverter ground bond undersized" does the same with kcmil. "Undersized wire" compares with the suggested size in the wire's stated number, ignoring its unit, and reads `wireSize: null` as 0 mm².

Why it's a problem: the message can be false in either direction.

### 24. Upgrades come from the wrong standard

"Potentially undersized cable" and "Fuse/cable mismatch" name an upgrade from the default standard's tables when sizing hasn't suggested one, whichever standard is in use. On a size no table reaches, "Fuse/cable mismatch" tells the user to upgrade the cable to the size it already is.

Why it's a problem: following the message may not fix the issue, and may not comply with the chosen standard.

### 25. Stepped-down breakers keep only the raw draw

A stepped-down breaker is sized without the buffer.

Why it's a problem: it gives up the 125% of NEC 210.20(A) *(verify)*. The likely result is nuisance trips, since the cable follows the breaker.

### 26. A 6 V bank reports 12 V

`get_system_voltage` answers 12 on a 6 V battery, though the effective voltage reads 6 V.

Why it's a problem: figures worked out from watts and that voltage would be half.

### 27. An AC voltage of 0 gives a minimum cable

An inverter's AC voltage row of 0 drops the AC wire to the 4 mm² minimum with no current and no warning.

Why it's a problem: a bad data row looks like a sized cable.

### 28. `stringVoc` has no cold correction

The string summary reports plain Voc: two 50 V panels read 100 V. "PV voltage exceeds controller limit" applies the cold factor where panels are recognised (see issue 9).

Why it's a problem: the summary can mislead.

### 29. The IEC minimum may be wrong

`dc_minimum_mm2` uses 1.0 mm² for IEC and cites Table 52.3, where 1.5 mm² is recalled for power circuits *(verify)*. Its note is always in mm², even in AWG ("Minimum wire size: upgraded to 1mm²"), and the suggested size then isn't a gauge's area.

### 30. "Raised to" can state something untrue

"Raised to {rating}A so {name}'s start-up peak does not trip it" is written even when the ladder ran out and the rating is well under the peak.

### 31. Fuses over their family's limit can go unreported

A slot's rating doesn't report the family's limit being passed for a group, only for one part: a group over the top of the ladder gets the top rung and no `familyCapExceeded`. Past the top of the range, over capacity clears the fuse's `model` and `modelName` but keeps the suggested rating, so the part ends up at a rating its range doesn't have.

### 32. Some assumptions about fuse boxes and converters are built in

A fuse box wired to a slot counts as 40 A if it has no figure of its own, whatever's behind it. A slot's converter takes 0.87 efficiency on its input side, while its output side has no allowance at all, and a fuse wired to both sides is treated as on the input. The Victron table takes the nearest row within 20% of the VA, so a rating between two rows can pick a smaller fuse than the larger row, and a device outside every row is sized as if it weren't Victron's.

### 33. System voltage isn't used consistently

`recalculate_all_inline_fuses` ignores `systemVoltage` and works it out from the diagram, though `auto_size_fuse_on_connection` honours it, so the two can size the same fuse differently. `recalculate_main_battery_fuses` and the two slot rating exports ignore it too, and size at the first leisure battery's stated system voltage or 12 V, whatever else says the system is 24 V or 48 V.

### 34. The first answer for a ground wire can differ from later ones

`size_wire` on a wire that only reaches GND through junctions, on a device with a stated current: a fresh session gives no size and an unknown current, and every later call gives 2.5 mm² as a DC ground. The first call reads the ends before the voltage has built the netlist. One answer should be chosen.

### 35. Not settling can pass unnoticed

After 4 rounds of settling, the last round's changes are in the answer with `settled: false`. The app throws on that, but `settleFuses` in `wire-sizing.ts` doesn't check it.

### 36. An over-limit AC wire can hide being undersized

`Below suggested AC cable size` is only said if nothing else was, so a wire over its voltage drop limit and undersized reads only as the first. On a non-NEC AC wire `ampacity` is `null`.

## Open questions

- Two wires on one fuse-box way never produced a rating in testing, so that case is untested (see issue 12).
- What `is_inline_fuse` reading `autoSize` is for.
- Exact clause numbers throughout, especially ABYC E-11.
