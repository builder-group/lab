---
id: far-end-fault
title: Far-end fault
summary: On a long thin cable, a short at the far end may not push enough current to open the fuse quickly.
group: Fuses
related:
  - short-circuit-withstand
  - fuse-coordination
  - voltage-drop
placeholders:
  rating:
    label: Fuse rating
    value: 15
    unit: A
    working: rating
  m5:
    label: Opening multiple
    value: 2
    unit: null
    working: opening multiple
  length:
    label: One-way length
    value: 12
    unit: m
    working: one-way length
  area:
    label: Cross-section
    value: 1.5
    unit: mm2
    working: cross-section
  lowVoltage:
    label: Low voltage
    value: 9
    unit: V
    working: voltage here
  resistance:
    label: Hot resistance
    value: 15.9
    unit: mΩ/m
    working: resistance
  fault:
    label: Fault current
    value: 23.6
    unit: A
    working: fault current
  needed:
    label: Needed to open in 5 s
    value: 30
    unit: A
    working: opens within 5 s at
sources:
  - title: Electrical Installation Guide, location of protective devices
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Location_of_protective_devices
    date: null
    access: public
    reading: read
  - title: Electrical Installation Guide, withstand of cables under short circuit
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Verification_of_the_withstand_capabilities_of_cables_under_short-circuit_conditions
    date: null
    access: public
    reading: read
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
---

# Far-end fault

A long thin cable has enough resistance to limit the fault current. If a short at its far end draws too little, the fuse may take a long time to open while the cable heats up.

```formula
Ifar = Vlow / (2 × L × r / 1000)
Ifar ≥ m5 × In
```

`Vlow` is the low battery voltage, `L` the one-way length and `r` the cable's resistance when hot, in mΩ per metre. `m5` is the multiple of its rating at which the fuse is sure to open within 5 seconds.

## Worked example

A {{rating}} blade fuse with `m5` of {{m5}} on {{length}} of {{area}} cable, with {{lowVoltage}} at the battery and {{resistance}} when hot.

```formula
Ifar = {{lowVoltage}} / (2 × {{length}} × {{resistance}} / 1000) = {{fault}}
```

It needs {{needed}}. So here the fuse may not open in time, and a thicker cable or a smaller fuse fixes it.

## Where it comes from

Schneider explains the principle of a minimum short-circuit current. The 5 seconds is the limit of the [withstand formula](guide:short-circuit-withstand). The app leaves out the battery's own resistance, which slightly overstates the current. This check is a warning.

## What the app assumes

Published multiples are 3.5 for MEGA fuses from 40 to 250 A, read from the sheet, and 2 for blade fuses, from a search result on Littelfuse's data. Other families have no value, so the check says not verified. It also needs a confirmed length.

## Where to read more

[Electrical Installation Guide, location of protective devices](https://www.electrical-installation.org/enwiki/Location_of_protective_devices) covers this for buildings.
