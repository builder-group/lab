# Classification of the first run

Every failure in `first-run.md`, in one class. Only (c) has a correction, in `corrections.json`, each with source wording. A separate reader reviews them. (a) and (b) stay failures in the corrected column.

| Class | Failures | Root causes |
| --- | --- | --- |
| (a) The check is wrong | 55 | 17 |
| (b) A part's facts are missing | 65 | 4 |
| (c) This test is wrong | 173 | 15 |

All failures: 293.

## Where I'd want the reader to push

- The largest (c) is 82 false alarms on H07V-K laid on a surface. It turned all my known-good systems into systems with a warning the maker's sheet supports. The sentence quoted limits unprotected laying to signal and control circuits, read from the data sheet in German.
- The main switch's severity: I wrote error from a summary, then corrected it to warning because the clause is unread. Error stays accepted, so only the check's warning moves to right.
- Mapping `fuse-distance` to size-t3-a was added after the run. It helps only the far-end fuse case.
- The harness counts a figure as given if it's anywhere in a finding's working or sentence. That is lenient: of the 16 pairs that check a figure, 13 give it, but most of those figures are also a part's rating, such as a fuse's amps.

## (a) The check is wrong

### 17: The fuse is the one the device's maker names (5 A on the Shurflo, 60 A on the Orion), and the margin rule warns on it anyway. A maker's own figure and a VW table's ratio disagree, and the warning doesn't say so.

- `adv-charge-only-in-sum/unexpected:electrical-eu.size-t3-c`
- `adv-check-valve-backwards/unexpected:electrical-eu.size-t3-c`
- `adv-maker-pair-fails-coordination/unexpected:electrical-eu.size-t3-c`
- `alternator-direct-lfp-without/unexpected:electrical-eu.size-t3-c`
- `boiler-no-check-valve-without/unexpected:electrical-eu.size-t3-c`
- `boiler-no-drain-valve-without/unexpected:electrical-eu.size-t3-c`
- `dcdc-cable-table-without/unexpected:electrical-eu.size-t3-c`
- `good-charging/unexpected:electrical-eu.size-t3-c`
- `good-water-combi/unexpected:electrical-eu.size-t3-c`
- `good-water-mains-heater/unexpected:electrical-eu.size-t3-c`
- `good-whole-van/unexpected:electrical-eu.size-t3-c`
- `grey-into-fresh-without/unexpected:electrical-eu.size-t3-c`
- `missing-alternator-rating/unexpected:electrical-eu.size-t3-c`
- `missing-hose-rating/unexpected:electrical-eu.size-t3-c`
- `missing-tank-vent/unexpected:electrical-eu.size-t3-c`
- `pump-over-combi-without/unexpected:electrical-eu.size-t3-c`
- `pump-over-therme-without/unexpected:electrical-eu.size-t3-c`

### 12: fixture_trap treats every drain outlet as the start of a drain, so the outlet after a grey tank gets 'drains to its tank with no trap', when a trap is there at the sink and an outlet needs none.

- `adv-check-valve-backwards/unexpected:water-eu.wat-s-09`
- `boiler-no-check-valve-without/unexpected:water-eu.wat-s-09`
- `boiler-no-drain-valve-without/unexpected:water-eu.wat-s-09`
- `good-water-combi/unexpected:water-eu.wat-s-09`
- `good-water-mains-heater/unexpected:water-eu.wat-s-09`
- `grey-into-fresh-without/unexpected:water-eu.wat-s-09`
- `missing-hose-rating/unexpected:water-eu.wat-s-09`
- `missing-pump-shut-off/unexpected:water-eu.wat-s-09`
- `missing-tank-vent/unexpected:water-eu.wat-s-09`
- `pump-no-strainer-without/unexpected:water-eu.wat-s-09`
- `pump-over-combi-without/unexpected:water-eu.wat-s-09`
- `pump-over-therme-without/unexpected:water-eu.wat-s-09`

### 6: terminal_limit checks every run in a device's circuit against that device's terminal, so a 50 mm² cable from the battery to the bar fails the inverter's 25 mm² terminal without touching it.

- `adv-discharge-only-in-sum/unexpected:electrical-eu.size-t6`
- `floating-inverter-no-link-without/unexpected:electrical-eu.size-t6`
- `inverter-not-bonded-without/unexpected:electrical-eu.size-t6`
- `inverter-reversed-with/unexpected:electrical-eu.size-t6`
- `inverter-reversed-without/unexpected:electrical-eu.size-t6`
- `missing-rcd-figures/unexpected:electrical-eu.size-t6`

### 3: No rule. Only a not-covered line or notice discloses the area, so the fault isn't found.

- `floating-inverter-no-link-with/flag:neutral-earth-link`
- `gas-no-regulator-with/flag:gas-regulator`
- `heater-no-fuel-pump-with/flag:heater-fuel-pump`

### 3: No rule covers this. The fault passes silently.

- `ground-cable-too-thin-with/flag:ground-cable`
- `load-bypasses-shunt-with/flag:shunt-bypass`
- `pv-negative-grounded-with/flag:pv-grounded`

### 3: The fan is on, behind a converter that is on, and its state is no-supply with 0 A. The output of a common-negative converter isn't fed in the solver.

- `fan-on-24v-without/number:current@r-fan-pos2`
- `good-24v-agm/number:current@r-fan-pos2`
- `series-midpoint-tap-without/number:current@r-fan-pos2`

### 1: No rule reads a one-way part against the flow.

- `adv-check-valve-backwards/flag:flow-direction`

### 1: No rule asks for a fuse at the battery when each load has its own, so the cable from battery to bar stays unprotected with nothing said.

- `main-fuse-missing-with/flag:main-fuse`

### 1: The fuse distance entered on the cable between battery and fuse isn't read. The check skips a run with no protection, then asks for the figure on the battery's return cable (rneg).

- `main-fuse-far-away-with/flag:fuse-distance`

### 1: The check lowers it to a warning for resting on a UK reading. Wiring Unlimited p.63 says 'compulsory in all AC installations', with no such doubt.

- `shore-no-rcd-with/flag:rcd-missing`

### 1: The check lowers it to a warning for resting on a UK reading, and the wording read says 'must'. Nothing else I read makes it softer, so it stays a failure.

- `shore-no-protective-conductor-with/flag:shore-pe`

### 1: The manual's wording is an imperative with a named rating. The check treats a single value as an upper limit at warning.

- `heater-wrong-fuse-with/flag:maker-fuse`

### 1: The finding is the same at 1.2 m and 2.5 m and never gives the length, so it doesn't express the maker's limit.

- `adv-phoenix-long-no-extra-fuse/flag:maker-external-fuse`

### 1: The maker allows up to 1.5 m on the internal fuse, and the part states hasInternalFuse. The check calls it an error regardless of length.

- `adv-phoenix-short-no-extra-fuse/quiet:maker-external-fuse`

### 1: A gravity fill inlet is read as a mains supply reaching a tap.

- `grey-into-fresh-with/unexpected:water-eu.wat-s-02`

### 1: No rule compares a DC-DC charger's draw with an alternator that states no rating, and nothing says so.

- `missing-alternator-rating/unverified:alternator-capacity`

### 1: A panel counted as an RCD with no residual current passes without a word about it.

- `missing-rcd-figures/unverified:rcd-residual`

## (b) A part's facts are missing

### 61: The Kissmann part states nominalVoltage 24 and ratedCurrent 1.67, with its 12 V use only in a note and in current12V, a fact no check reads. So on 12 V it reads as an error and at half its real current. One part: my use of it in many systems multiplies this count.

- `adv-24v-fridge-on-12v/number:current@r-fr-pos`
- `adv-24v-fridge-on-12v/quiet:load-voltage-mismatch`
- `adv-discharge-only-in-sum/unexpected:electrical-eu.elec-device-voltage`
- `adv-drop-only-round-the-loop/flag:voltage-drop`
- `adv-drop-only-round-the-loop/number:current@r-fr-pos`
- `adv-drop-only-round-the-loop/unexpected:electrical-eu.elec-device-voltage`
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.elec-device-voltage`
- `adv-fuse-only-in-return/unexpected:electrical-eu.elec-device-voltage`
- `adv-tapped-above-main-fuse/number:current@r-fr-pos`
- `adv-tapped-above-main-fuse/unexpected:electrical-eu.elec-device-voltage`
- `branch-fuse-missing-without/number:current@r-fr-pos`
- `branch-fuse-missing-without/unexpected:electrical-eu.elec-device-voltage`
- `fuse-above-cable-without/number:current@r-fr-pos`
- `fuse-above-cable-without/unexpected:electrical-eu.elec-device-voltage`
- `good-charging/number:current@r-fr-pos`
- `good-charging/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-charging/unexpected:electrical-eu.elec-device-voltage`
- `good-five-parts/number:current@r-fr-pos`
- `good-five-parts/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-five-parts/unexpected:electrical-eu.elec-device-voltage`
- `good-fuse-block/number:current@r-fb-pos`
- `good-fuse-block/number:current@r-fr-pos`
- `good-fuse-block/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-fuse-block/unexpected:electrical-eu.elec-device-voltage`
- `good-gas-and-diesel/number:current@r-fr-pos`
- `good-gas-and-diesel/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-gas-and-diesel/unexpected:electrical-eu.elec-device-voltage`
- `good-inverter/number:current@r-fr-pos`
- `good-inverter/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-inverter/unexpected:electrical-eu.elec-device-voltage`
- `good-shore/number:current@r-fr-pos`
- `good-shore/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-shore/unexpected:electrical-eu.elec-device-voltage`
- `good-small-dc/number:current@r-fr-pos`
- `good-small-dc/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-small-dc/quiet:load-voltage-mismatch`
- `good-whole-van/number:current@r-fr-pos`
- `good-whole-van/number:voltageDrop@r-fr-pos+r-fr-neg`
- `good-whole-van/unexpected:electrical-eu.elec-device-voltage`
- `ground-cable-too-thin-without/number:current@r-fr-pos`
- `ground-cable-too-thin-without/unexpected:electrical-eu.elec-device-voltage`
- `load-bypasses-shunt-without/number:current@r-fr-pos`
- `load-bypasses-shunt-without/unexpected:electrical-eu.elec-device-voltage`
- `main-fuse-far-away-without/unexpected:electrical-eu.elec-device-voltage`
- `main-fuse-missing-without/number:current@r-fr-pos`
- `main-fuse-missing-without/unexpected:electrical-eu.elec-device-voltage`
- `main-switch-missing-without/number:current@r-fr-pos`
- `main-switch-missing-without/unexpected:electrical-eu.elec-device-voltage`
- `missing-cable-choice/unexpected:electrical-eu.elec-device-voltage`
- `missing-fuse-rating/number:current@r-fr-pos`
- `missing-fuse-rating/unexpected:electrical-eu.elec-device-voltage`
- `missing-lfp-short-circuit/unexpected:electrical-eu.elec-device-voltage`
- `missing-run-length/unexpected:electrical-eu.elec-device-voltage`
- `parallel-no-fuse-each-without/number:current@r-fr-pos`
- `parallel-no-fuse-each-without/unexpected:electrical-eu.elec-device-voltage`
- `series-not-allowed-without/number:current@r-fr-pos`
- `series-not-allowed-without/unexpected:electrical-eu.elec-device-voltage`
- `voltage-drop-long-thin-with/flag:voltage-drop`
- `voltage-drop-long-thin-without/number:current@r-fr-pos`
- `voltage-drop-long-thin-without/number:voltageDrop@r-fr-pos+r-fr-neg`
- `voltage-drop-long-thin-without/unexpected:electrical-eu.elec-device-voltage`

### 2: No catalog valve is a safety or drain valve. l-port-valve and ball-valve-pex-a state valveType shutoff, so the rule can't be met from the catalog at all.

- `boiler-no-check-valve-without/unexpected:water-eu.wat-m-07`
- `boiler-no-drain-valve-without/quiet:boiler-drain-valve`

### 1: h07v-k-6 states no standard, so 'a cable's standard isn't known'. Its cableType names it as H07V-K, so the fact is implied but not stated.

- `pv-outside-on-h07vk-with/flag:pv-exterior-cable`

### 1: water-source has no behaviour and no pressure, so no check sees it as a supply.

- `missing-mains-pressure/unverified:pump-over-heater`

## (c) This test is wrong

### 82: My systems lay H07V-K on a surface. Lapp's sheet allows that only for non-safety signal and control circuits, so these warnings are right and my 'good' systems weren't, by this wording. Open point for the owner: Victron forbids closed conduit for battery cables, so H07V-K on an inverter has no right answer.

- `ac-input-over-limit-without/unexpected:electrical-eu.size-c2`
- `adv-24v-fridge-on-12v/unexpected:electrical-eu.size-c2`
- `adv-32v-fuse-at-24v/unexpected:electrical-eu.size-c2`
- `adv-charge-only-in-sum/unexpected:electrical-eu.size-c2`
- `adv-check-valve-backwards/unexpected:electrical-eu.size-c2`
- `adv-discharge-only-in-sum/unexpected:electrical-eu.size-c2`
- `adv-drop-only-round-the-loop/unexpected:electrical-eu.size-c2`
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.size-c2`
- `adv-fuse-only-in-return/unexpected:electrical-eu.size-c2`
- `adv-maker-pair-fails-coordination/unexpected:electrical-eu.size-c2`
- `adv-multiplus-needs-no-link/unexpected:electrical-eu.size-c2`
- `adv-phoenix-long-no-extra-fuse/unexpected:electrical-eu.size-c2`
- `adv-phoenix-short-no-extra-fuse/unexpected:electrical-eu.size-c2`
- `adv-tapped-above-main-fuse/unexpected:electrical-eu.size-c2`
- `adv-two-cables-each-way/unexpected:electrical-eu.size-c2`
- `alternator-direct-lfp-with/unexpected:electrical-eu.size-c2`
- `alternator-direct-lfp-without/unexpected:electrical-eu.size-c2`
- `battery-below-maker-minimum-without/unexpected:electrical-eu.size-c2`
- `boiler-no-check-valve-without/unexpected:electrical-eu.size-c2`
- `boiler-no-drain-valve-without/unexpected:electrical-eu.size-c2`
- `branch-fuse-missing-without/unexpected:electrical-eu.size-c2`
- `charge-current-vs-cable-without/unexpected:electrical-eu.size-c2`
- `dcdc-cable-table-without/unexpected:electrical-eu.size-c2`
- `derating-in-insulation-without/unexpected:electrical-eu.size-c2`
- `fan-on-24v-without/unexpected:electrical-eu.size-c2`
- `floating-inverter-no-link-without/unexpected:electrical-eu.size-c2`
- `fuse-above-cable-without/unexpected:electrical-eu.size-c2`
- `fuse-voltage-48v-without/unexpected:electrical-eu.size-c2`
- `good-24v-agm/unexpected:electrical-eu.size-c2`
- `good-charging/unexpected:electrical-eu.size-c2`
- `good-five-parts/unexpected:electrical-eu.size-c2`
- `good-fuse-block/unexpected:electrical-eu.size-c2`
- `good-gas-and-diesel/unexpected:electrical-eu.size-c2`
- `good-inverter/unexpected:electrical-eu.size-c2`
- `good-shore/unexpected:electrical-eu.size-c2`
- `good-small-dc/unexpected:electrical-eu.size-c2`
- `good-water-combi/unexpected:electrical-eu.size-c2`
- `good-water-mains-heater/unexpected:electrical-eu.size-c2`
- `good-whole-van/unexpected:electrical-eu.size-c2`
- `grey-into-fresh-without/unexpected:electrical-eu.size-c2`
- `ground-cable-too-thin-without/unexpected:electrical-eu.size-c2`
- `heater-no-fuel-pump-without/unexpected:electrical-eu.size-c2`
- `heater-wrong-fuse-without/unexpected:electrical-eu.size-c2`
- `inverter-cable-in-conduit-without/unexpected:electrical-eu.size-c2`
- `inverter-no-rcd-without/unexpected:electrical-eu.size-c2`
- `inverter-not-bonded-without/unexpected:electrical-eu.size-c2`
- `inverter-reversed-without/unexpected:electrical-eu.size-c2`
- `load-bypasses-shunt-without/unexpected:electrical-eu.size-c2`
- `main-fuse-far-away-without/unexpected:electrical-eu.size-c2`
- `main-fuse-missing-without/unexpected:electrical-eu.size-c2`
- `main-switch-missing-without/unexpected:electrical-eu.size-c2`
- `mcb-above-ac-cable-without/unexpected:electrical-eu.size-c2`
- `missing-alternator-rating/unexpected:electrical-eu.size-c2`
- `missing-cable-choice/unexpected:electrical-eu.size-c2`
- `missing-cable-temperature/unexpected:electrical-eu.size-c2`
- `missing-fuse-rating/unexpected:electrical-eu.size-c2`
- `missing-hose-rating/unexpected:electrical-eu.size-c2`
- `missing-lfp-short-circuit/unexpected:electrical-eu.size-c2`
- `missing-panel-voc/unexpected:electrical-eu.size-c2`
- `missing-pump-shut-off/unexpected:electrical-eu.size-c2`
- `missing-rcd-figures/unexpected:electrical-eu.size-c2`
- `missing-run-length/unexpected:electrical-eu.size-c2`
- `missing-tank-vent/unexpected:electrical-eu.size-c2`
- `mppt-fuse-range-without/unexpected:electrical-eu.size-c2`
- `parallel-no-fuse-each-with/unexpected:electrical-eu.size-c2`
- `parallel-no-fuse-each-without/unexpected:electrical-eu.size-c2`
- `pump-no-strainer-without/unexpected:electrical-eu.size-c2`
- `pump-over-combi-without/unexpected:electrical-eu.size-c2`
- `pump-over-therme-without/unexpected:electrical-eu.size-c2`
- `pv-negative-grounded-with/unexpected:electrical-eu.size-c2`
- `pv-negative-grounded-without/unexpected:electrical-eu.size-c2`
- `pv-outside-on-h07vk-with/unexpected:electrical-eu.size-c2`
- `pv-outside-on-h07vk-without/unexpected:electrical-eu.size-c2`
- `series-midpoint-tap-with/unexpected:electrical-eu.size-c2`
- `series-midpoint-tap-without/unexpected:electrical-eu.size-c2`
- `series-not-allowed-with/unexpected:electrical-eu.size-c2`
- `series-not-allowed-without/unexpected:electrical-eu.size-c2`
- `shore-no-protective-conductor-without/unexpected:electrical-eu.size-c2`
- `shore-no-rcd-without/unexpected:electrical-eu.size-c2`
- `two-inverters-one-fuse-with/unexpected:electrical-eu.size-c2`
- `two-inverters-one-fuse-without/unexpected:electrical-eu.size-c2`
- `voltage-drop-long-thin-without/unexpected:electrical-eu.size-c2`

### 37: One 2/0 cable carries the whole bank where the maker's table asks two, or a single cable follows two fused strings. My system is thin there.

- `ac-input-over-limit-without/unexpected:electrical-eu.elec-par-02`
- `ac-input-over-limit-without/unexpected:electrical-eu.size-t1`
- `ac-input-over-limit-without/unexpected:electrical-eu.size-t3-a`
- `ac-input-over-limit-without/unexpected:electrical-eu.size-t3-b`
- `ac-input-over-limit-without/unexpected:electrical-eu.size-t5`
- `adv-charge-only-in-sum/unexpected:electrical-eu.size-t1`
- `adv-charge-only-in-sum/unexpected:electrical-eu.size-t5`
- `adv-multiplus-needs-no-link/unexpected:electrical-eu.elec-par-02`
- `adv-multiplus-needs-no-link/unexpected:electrical-eu.size-t1`
- `adv-multiplus-needs-no-link/unexpected:electrical-eu.size-t3-a`
- `adv-multiplus-needs-no-link/unexpected:electrical-eu.size-t3-b`
- `adv-multiplus-needs-no-link/unexpected:electrical-eu.size-t5`
- `adv-two-cables-each-way/quiet:device-cable-table`
- `adv-two-cables-each-way/unexpected:electrical-eu.elec-par-02`
- `adv-two-cables-each-way/unexpected:electrical-eu.size-t1`
- `adv-two-cables-each-way/unexpected:electrical-eu.size-t3-a`
- `adv-two-cables-each-way/unexpected:electrical-eu.size-t3-b`
- `inverter-cable-in-conduit-without/unexpected:electrical-eu.elec-par-02`
- `inverter-cable-in-conduit-without/unexpected:electrical-eu.size-t3-a`
- `inverter-cable-in-conduit-without/unexpected:electrical-eu.size-t3-b`
- `inverter-no-rcd-without/unexpected:electrical-eu.elec-par-02`
- `inverter-no-rcd-without/unexpected:electrical-eu.size-t1`
- `inverter-no-rcd-without/unexpected:electrical-eu.size-t3-a`
- `inverter-no-rcd-without/unexpected:electrical-eu.size-t3-b`
- `inverter-no-rcd-without/unexpected:electrical-eu.size-t5`
- `missing-cable-temperature/unexpected:electrical-eu.elec-par-02`
- `missing-cable-temperature/unexpected:electrical-eu.size-t1`
- `missing-cable-temperature/unexpected:electrical-eu.size-t3-a`
- `missing-cable-temperature/unexpected:electrical-eu.size-t3-b`
- `missing-cable-temperature/unexpected:electrical-eu.size-t5`
- `parallel-no-fuse-each-with/unexpected:electrical-eu.elec-par-02`
- `parallel-no-fuse-each-without/unexpected:electrical-eu.elec-par-02`
- `parallel-no-fuse-each-without/unexpected:electrical-eu.size-t3-a`
- `parallel-no-fuse-each-without/unexpected:electrical-eu.size-t3-b`
- `series-not-allowed-without/unexpected:electrical-eu.elec-par-02`
- `series-not-allowed-without/unexpected:electrical-eu.size-t3-a`
- `series-not-allowed-without/unexpected:electrical-eu.size-t3-b`

### 27: A real consequence of the fault or of a choice in my system, on a subject I didn't list.

- `adv-discharge-only-in-sum/unexpected:electrical-eu.elec-std-main`
- `adv-discharge-only-in-sum/unexpected:electrical-eu.size-t1`
- `adv-discharge-only-in-sum/unexpected:electrical-eu.size-t4`
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.size-t3-a`
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.size-t3-b`
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.size-t4`
- `adv-fuse-at-the-far-end/unexpected:electrical-eu.size-t4b`
- `adv-fuse-only-in-return/unexpected:electrical-eu.size-t3-a`
- `adv-fuse-only-in-return/unexpected:electrical-eu.size-t3-b`
- `adv-fuse-only-in-return/unexpected:electrical-eu.size-t4`
- `adv-fuse-only-in-return/unexpected:electrical-eu.size-t4b`
- `adv-tapped-above-main-fuse/unexpected:electrical-eu.elec-std-main`
- `alternator-direct-lfp-with/unexpected:electrical-eu.elec-bank-chemistry`
- `alternator-direct-lfp-with/unexpected:electrical-eu.elec-bank-mismatch`
- `alternator-direct-lfp-with/unexpected:electrical-eu.elec-par-02`
- `alternator-direct-lfp-with/unexpected:electrical-eu.elec-par-04`
- `alternator-direct-lfp-with/unexpected:electrical-eu.size-f5`
- `alternator-direct-lfp-with/unexpected:electrical-eu.size-t3-a`
- `alternator-direct-lfp-with/unexpected:electrical-eu.size-t3-b`
- `branch-fuse-missing-with/unexpected:electrical-eu.size-t3-a`
- `branch-fuse-missing-with/unexpected:electrical-eu.size-t3-b`
- `branch-fuse-missing-with/unexpected:electrical-eu.size-t4`
- `branch-fuse-missing-with/unexpected:electrical-eu.size-t4b`
- `grey-into-fresh-with/unexpected:water-eu.wat-s-01`
- `two-inverters-one-fuse-with/unexpected:electrical-eu.size-t1`
- `two-inverters-one-fuse-with/unexpected:electrical-eu.size-t3-a`
- `two-inverters-one-fuse-with/unexpected:electrical-eu.size-t3-b`

### 10: No maker names this fuse, and I chose it close to design current. The method's margin applies.

- `adv-discharge-only-in-sum/unexpected:electrical-eu.size-t3-c`
- `battery-below-maker-minimum-without/unexpected:electrical-eu.size-t3-c`
- `floating-inverter-no-link-without/unexpected:electrical-eu.size-t3-c`
- `good-inverter/unexpected:electrical-eu.size-t3-c`
- `inverter-not-bonded-without/unexpected:electrical-eu.size-t3-c`
- `inverter-reversed-with/unexpected:electrical-eu.size-t3-c`
- `inverter-reversed-without/unexpected:electrical-eu.size-t3-c`
- `missing-rcd-figures/unexpected:electrical-eu.size-t3-c`
- `two-inverters-one-fuse-with/unexpected:electrical-eu.size-t3-c`
- `two-inverters-one-fuse-without/unexpected:electrical-eu.size-t3-c`

### 4: worstPressure is a run reading, and I asked for it on a port. My harness read the wrong place.

- `good-water-combi/number:worstPressure@heater.cold-in`
- `good-water-mains-heater/number:worstPressure@heater.cold-in`
- `pump-over-combi-without/number:worstPressure@heater.cold-in`
- `pump-over-therme-without/number:worstPressure@heater.cold-in`

### 3: I put 2.5 mm² on a 70 A converter's output with the fuse after it. Its design current is its rated output, so this is right.

- `fan-on-24v-without/unexpected:electrical-eu.size-t1`
- `good-24v-agm/unexpected:electrical-eu.size-t1`
- `series-midpoint-tap-without/unexpected:electrical-eu.size-t1`

### 2: The stretch from the inlet to the MultiPlus-II has no RCD. Mine sat only on its output.

- `ac-input-over-limit-without/unexpected:electrical-eu.elec-std-rcd`
- `adv-charge-only-in-sum/unexpected:electrical-eu.elec-std-rcd`

### 1: The fuse at the far end is expressed by the main fuse being too large for that cable (size-t3-a). My mapping left it out.

- `adv-fuse-at-the-far-end/flag:fuse-distance`

### 1: The clause is unread and only a publisher's summary states it, so 'must' isn't established. The check's warning, which says this, is fair.

- `main-switch-missing-with/flag:main-switch`

### 1: I added the boiler for its load and gave it no drain valve.

- `adv-discharge-only-in-sum/unexpected:water-eu.wat-m-07`

### 1: I took two cables as 420 A. The method counts mutual heating, so 347 A against a 400 A fuse: the maker's pair fails coordination, as the notes warn.

- `adv-two-cables-each-way/quiet:fuse-above-cable`

### 1: 2.5 m of 25 mm² at the inverter's design current is really 0.34 V.

- `adv-phoenix-long-no-extra-fuse/unexpected:electrical-eu.size-t2-h`

### 1: My filter sits 0.3 m from a pump asking 0.5 m of flexible hose.

- `missing-pump-shut-off/unexpected:water-eu.wat-m-14`

### 1: This case has no breaker, so the finding is right.

- `missing-rcd-figures/unexpected:electrical-eu.elec-inv-03`

### 1: Two 800 W inverters at their rating, by the method, are 193 A against 150 A. I judged it by the heaters they feed.

- `two-inverters-one-fuse-without/unexpected:electrical-eu.elec-dis-01`
