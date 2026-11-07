---
id: battery-banks
title: Series and parallel batteries
summary: Series adds voltage, parallel adds capacity, and each brings its own fusing and cable rules.
group: Batteries and devices
related:
  - lithium-bms
  - short-circuit
  - interrupt-rating
  - fuse-placement
placeholders:
  bankCurrent:
    label: Bank current
    value: 134.4
    unit: A
    working: bank
  strings:
    label: Strings
    value: 2
    unit: null
    working: strings
  stringCurrent:
    label: Current per string
    value: 67.2
    unit: A
    working: design current
  stringArea:
    label: String cable
    value: 25
    unit: mm2
    working: cross-section
  mainArea:
    label: Least main cable
    value: 50
    unit: mm2
    working: needed
sources:
  - title: Lithium Smart battery manual, rev 21
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Lithium_Battery_Smart/15958-Manual_Lithium_Smart_Battery-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Energy Unlimited
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Book-Energy-Unlimited-EN.pdf
    date: null
    access: public
    reading: read
---

# Series and parallel batteries

Batteries in series add their voltage. Batteries in parallel add their capacity. A bank with two strings of two 12 V batteries is written 2S2P and makes 24 V with twice the capacity of one string.

```formula
Current per string = bank current / strings
Main cable area ≥ string cable area × strings
```

## Worked example

A bank needs {{bankCurrent}} from {{strings}} strings, so each string carries {{stringCurrent}}. If the string cables are {{stringArea}}, the main cable has to be at least {{mainArea}}.

## Why it matters

Parallel strings can each feed a fault in another, so each one needs its own fuse. In series, cells drift apart, so they need balancing.

## What makers ask for

Victron's rules for its Lithium Smart batteries:

- Up to four 12.8 V or two 25.6 V in series. Up to 20 in parallel.
- Charge and balance before connecting in series, and don't connect midpoints.
- In series, use the same capacity and the same part number.
- Fuse each string on its positive, and connect the bank diagonally.
- Cable area for the system at least the string area times strings.

Victron's book advises at most 3 or 4 strings for lead-acid, and no loads taken from a midpoint. Lead-acid banks at 24 and 48 V use balancers.

## What the app assumes

A battery's limits come from its own part data. A bank whose strings have different lengths of cable to where it's taken off is reported, which diagonal connection or equal cables to busbars avoid. A bank mixing chemistries is reported as a warning: Victron's Lithium Smart manual asks for one capacity, age and model where it can be, and for a charge profile matching the chemistry, though it doesn't name mixed chemistries and no other source read does. A battery that needs a BMS and has none is reported. One wired to a BMS by its cable answers not verified on whether the BMS controls the loads and chargers, as a drawing can't show that. String current is simply shared equally. No public figure for imbalance was found, so the 25 % fuse margin is the only allowance. Mixed voltages in a bank are reported as a problem.

## What it doesn't cover

Whether your particular battery allows series or parallel at all. Check its manual. Batteries with their own BMS each may behave differently from these rules, which are specific to one product line.

## Where to read more

[Lithium Smart battery manual, rev 21](https://www.victronenergy.com/upload/documents/Lithium_Battery_Smart/15958-Manual_Lithium_Smart_Battery-pdf-en.pdf) sections 4.5.3 to 4.5.5. [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) pages 16 and 20.
