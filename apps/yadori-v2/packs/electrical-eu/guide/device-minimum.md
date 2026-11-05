---
id: device-minimum
title: Device minimum and terminal limit
summary: A device's maker can ask for at least a certain cable, and its terminal only takes up to a certain size.
group: Cables
related:
  - cable-sizing
  - cable-types
  - fuse-coordination
placeholders:
  length:
    label: One-way length
    value: 2
    unit: m
    working: one-way length
  sumsSize:
    label: Size from the other tests
    value: 25
    unit: mm2
    working: asked for
  makerSize:
    label: Maker's size
    value: 35
    unit: mm2
    working: maker's size for this length
sources:
  - title: Orion-Tr Smart installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/installation.html
    date: null
    access: public
    reading: read
  - title: MultiPlus-II 230 V manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/installation.html
    date: null
    access: public
    reading: read
  - title: BD35F compressor datasheet
    publisher: Secop
    link: https://secop.com/fileadmin/user_upload/SEPS/datasheets/en/bd35f_101z0204_r134a_12-24vdc_09-2024_desd100p822.pdf
    date: "2024-09"
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 datasheet
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Datasheet-SmartSolar-charge-controller-MPPT-100-30-&-100-50-EN.pdf
    date: null
    access: public
    reading: read
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
---

# Device minimum and terminal limit

Makers often publish the cable they want for a given length. The app follows that even when the sums allow less. The device's terminal also sets a ceiling, because a screw terminal only takes so much.

```formula
A ≥ size in the maker's table for this length
A ≤ largest size the terminal takes
```

The app picks the row for the next length at or above yours.

## Worked example

A 48 V inverter on a {{length}} run. The current and fuse tests ask for {{sumsSize}}, and the maker's table asks for {{makerSize}}. The maker's size decides.

## Why it matters

A maker may know things a formula doesn't, such as ripple or how the device behaves at the end of a long run. Following the table keeps your warranty position clear.

## When the terminal is too small

- If only the voltage drop target wants more, the suggestion stops at the terminal size and says the target isn't met.
- If a heat or fuse test wants more, there's no suggestion. The options are another route, a higher-temperature cable where that helps, or a smaller fuse that's still above the design current.

## Where sources differ

A maker's table is a device limit. It's not proof that the cable is protected. Victron's Orion table pairs 60 A with 6 mm² at 0.5 m. That passes the maker's table and fails the coordination rule, so the app shows both.

## What it doesn't cover

A table can only be used if it's in the part's data. Without it, the check says not verified.

## Where to read more

[Orion-Tr Smart installation chapter](https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/installation.html) and [BD35F compressor datasheet](https://secop.com/fileadmin/user_upload/SEPS/datasheets/en/bd35f_101z0204_r134a_12-24vdc_09-2024_desd100p822.pdf) are good examples of such tables.
