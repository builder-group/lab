---
id: short-circuit
title: Short-circuit current
summary: How much current a battery can deliver into a fault, and why lithium is so often not verified.
group: Fuses
related:
  - interrupt-rating
  - short-circuit-withstand
  - battery-banks
  - lithium-bms
  - not-verified
placeholders:
  voc:
    label: Battery voltage
    value: 12.8
    unit: V
  resistance:
    label: Internal resistance
    value: 5
    unit: mOhm
  calculated:
    label: Calculated current
    value: 2560
    unit: A
  printed:
    label: Printed current
    value: 2100
    unit: A
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: 12.8 and 25.6 V Lithium Smart datasheet
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Datasheet-12,8-&-25,6-Volt-Lithium-Iron-Phosphate-Batteries-Smart-EN.pdf
    date: null
    access: public
    reading: read
  - title: Lithium Smart battery manual, rev 21
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Lithium_Battery_Smart/15958-Manual_Lithium_Smart_Battery-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: Calculating LiFePO4 short circuit current, private author, US marine view
    publisher: Marine How To
    link: https://marinehowto.com/calculating-lifepo4-short-circuit-current/
    date: null
    access: public
    reading: read
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
  - title: BG-121000NB 12 V 100 Ah AGM battery sheet, distributor copy
    publisher: SIC Components
    link: https://datasheet.sic-components.com/bg-121000nb-technical-specification-sheet.pdf
    date: null
    access: public
    reading: read
---

# Short-circuit current

A short circuit joins a source's positive to its negative with almost no resistance in between. The current is limited only by the battery and the cables. If your drawing joins them directly, the app reports it as a short.

```formula
Isc ≈ Voc / (Ri / strings + Rloop)
```

`Voc` is the battery's open voltage, `Ri` its internal resistance, `strings` the number in parallel, and `Rloop` the cable's resistance. Series adds voltage and resistance together, so a 24 V string has about the same fault current as one 12 V unit. Parallel strings add up.

## Worked example

A 100 Ah AGM battery at {{voc}} with {{resistance}} internal resistance, ignoring cable, gives {{calculated}}. [BG-121000NB 12 V 100 Ah AGM battery sheet, distributor copy](https://datasheet.sic-components.com/bg-121000nb-technical-specification-sheet.pdf) prints {{printed}}. So even a battery with published figures doesn't match the simple sum exactly.

## Why lithium is often not verified

Lithium iron phosphate has very low internal resistance, and the figures you can find don't settle how high the current goes.

- **Victron's** Lithium Smart documents give no short-circuit value.
- **Pack sheets** say "at most 10 mΩ at 1 kHz". That's an upper limit, so using it understates the current, by a lot.
- **Cell sheets** imply 2.3 to 19.6 kA for a 280 to 314 Ah 12 V pack, depending on which resistance you use, before terminals and busbars. The source for the top figure is a private author.
- **BMS figures** are trip settings. They aren't fault currents, and a MOSFET BMS may fail shorted, as that same author reports.

No public measurement of a complete van pack was found, with its method. So the app says not verified and never makes up a number. Ask the battery's maker in writing, and enter what they tell you.

## What the app assumes

It leaves the BMS out of the sum, and only uses a published value or a resistance you measured.

## What it doesn't cover

The formal methods are in IEC 61660-1, which wasn't read. The sum above is plain physics.

## Where to read more

[Calculating LiFePO4 short circuit current, private author, US marine view](https://marinehowto.com/calculating-lifepo4-short-circuit-current/) is a clear walk-through, with a US marine view. [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) page 36 covers the rule.
