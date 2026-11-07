---
id: worst-pressure
title: Pressure limits on devices
summary: The worst pressure is the pump's shut-off plus its tolerance, and every device on that line has to take it.
group: Water
related:
  - pumps
  - check-valves
  - fittings
  - hose-size
placeholders:
  shutOff:
    label: Shut-off
    value: 1.4
    unit: bar
  tolerance:
    label: Tolerance
    value: 0.4
    unit: bar
  worst:
    label: Worst pressure
    value: 1.8
    unit: bar
    working: worst pressure
  limit:
    label: Device limit
    value: 1.2
    unit: bar
    working: limit
sources:
  - title: Trail King 7 product sheet 2095-204-112
    publisher: SHURflo
    link: https://shurflo.eu/wp-content/uploads/2023/03/shurflo2095_204_412.pdf
    date: "2001-08"
    access: public
    reading: read
  - title: 4009-101-A65 pump data sheet
    publisher: SHURflo
    link: https://www.pentair.com/content/dam/extranet/web/nam/shurflo/data-sheets/pds-4009-101-A65.pdf
    date: null
    access: public
    reading: read
  - title: Therme installation instructions, dealer copy
    publisher: Truma
    link: https://www.jacksonsleisure.com/content/pdf/truma/Therme/truma-watersystems-therme-installation-de-gb-fr-it-nl-dk-se.pdf
    date: null
    access: public
    reading: read
  - title: Combi and Combi E installation instructions, dealer copy
    publisher: Truma
    link: https://vancore.fr/wp-content/uploads/Mode-emploi-montage-Combi-Truma.pdf
    date: null
    access: public
    reading: read
  - title: Combi and Combi E operating instructions, dealer copy
    publisher: Truma
    link: https://cdn.shopify.com/s/files/1/0590/9879/2085/files/truma-heating-combi-e-operating-en.pdf
    date: null
    access: public
    reading: read
  - title: Technical data sheet 2057 for LLDPE tube
    publisher: John Guest
    link: https://punchout.flowtech.co.uk/storage/app/media/TECHSHEETS/TS2057.pdf
    date: "2018-04-27"
    access: public
    reading: read
---

# Pressure limits on devices

A pump stops at its shut-off pressure, and that figure has a tolerance. The highest pressure your line can see is the top of that tolerance. Every part on the line has to be rated for it at the temperature it runs at.

```formula
Worst pressure = shut-off + tolerance
Worst pressure ≤ device limit
```

## Worked example

A pump shuts off at {{shutOff}} with a tolerance of {{tolerance}}, so the worst pressure is {{worst}}. The device's limit is {{limit}}. This example doesn't fit, and a pressure reducer between them is the usual answer.

## Limits differ by device

| Device | Limit, from its own manual |
| --- | --- |
| Truma Therme | Designed pressure-free. At or below 1.2 bar with a reducer |
| Truma Combi, Combi E | Pumps up to 2.8 bar. The system can reach 4.5 bar before its valve opens |
| John Guest LLDPE tube | 10 bar at 20 °C, 6 bar at 65 °C |

So the same pump can be fine for one heater and too much for another. Pressure ratings also fall with temperature, which is why they come in pairs. A system's rating is its lowest-rated part.

Older Truma documents give other figures, 3.5 and 3.8 bar, and that's only known second-hand. So a limit has to be pinned to a document and model.

## A sheet that disagrees with itself

The SHURflo 4009-101-A65 sheet prints its shut-off as both 3.0 bar and 55 PSI, and 55 PSI is 3.8 bar. The installation manual it names wasn't read. So the app treats this as unresolved and says not verified, rather than picking the kinder figure.

## What the app assumes

Pressure passes through reducers and check valves as they'd work in the part's data. If a pump's tolerance isn't known, the result is marked as an estimate. A missing limit gives not verified.

## What it doesn't cover

Pressure spikes from water hammer, or a mains connection's real pressure. Any mains inlet feeding a heater needs a reducer, and the app looks for one.

## Where to read more

- [Therme installation instructions, dealer copy](https://www.jacksonsleisure.com/content/pdf/truma/Therme/truma-watersystems-therme-installation-de-gb-fr-it-nl-dk-se.pdf)
- [Combi and Combi E installation instructions, dealer copy](https://vancore.fr/wp-content/uploads/Mode-emploi-montage-Combi-Truma.pdf)
