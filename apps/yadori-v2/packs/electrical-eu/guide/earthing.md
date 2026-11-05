---
id: earthing
title: Earthing and chassis negative
summary: There is no single answer on connecting the negative to the chassis, because sources focus on different things.
group: 230 V and earthing
related:
  - shore-power
  - shunts
  - law-germany
sources:
  - title: EN 1648-2:2005, public preview of a superseded edition
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/20769/96b0baeddf0242e4ac97329326ce705d/SIST-EN-1648-2-2005.pdf
    date: "2005"
    access: public
    reading: read-part
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: MultiPlus-II 230 V manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf
    date: null
    access: public
    reading: read
---

# Earthing and chassis negative

Whether and where to connect the low-voltage negative to the chassis has no single answer. The sources read here each focus on something else, so check them against your own vehicle.

## What the sources say

- **EN 1648-2, 2004 text.** The negative of low-voltage consumers is part of the bonding, and chassis return is allowed if voltage drop doesn't increase. Protective conductors from 230 V must not carry low-voltage current. This is a superseded edition.
- **VW Crafter guide.** Vehicle-side consumers connect their negative at body ground and not at the battery pole, because of battery sensing. Chargers go to a vehicle earth point.
- **Victron.** DC ground goes close to the battery, sized for a fault current at least equal to the DC fuse. A MultiPlus-II case is bonded to the chassis in a mobile installation.

## Why it matters

A chassis connection affects shock protection on the 230 V side, fault paths and sensing in the vehicle. The older EN 1648-2 text keeps low-voltage current off protective conductors, and VW wants vehicle-side negatives at body ground because of battery sensing.

## What the app does

A chassis return can't be measured, so voltage drop on it says not verified. The app looks for the earth connection a maker requires, where the part's data names it. It can't tell you the right scheme for your van.

## What it doesn't cover

Solar brings its own rule: don't ground the positive or negative with a non-isolated controller. VDE 0100-721 has a section on protective conductors, which is paid and unread.

## Where to read more

[Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) page 66, [Crafter body builder guideline, electrical chapter, in German](https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf) pages 107 and 124.
