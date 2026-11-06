---
id: drains
title: Drainage falls and traps
summary: Water only runs downhill, and parking on a slope can cancel the fall you built.
group: Water
related:
  - grey-water
  - venting
  - frost
  - tanks
placeholders:
  length:
    label: Length
    value: 2
    unit: m
    working: length
  slope:
    label: Slope
    value: 2
    unit: percent
  fall:
    label: Fall
    value: 40
    unit: mm
    working: fall
  angle:
    label: Angle
    value: "1.15°"
    unit: null
sources:
  - title: HepvO US RV plumbing applications, US guidance
    publisher: Wavin
    link: https://cdn.shopify.com/s/files/1/0398/5411/2925/files/HepvO-US-RV-Plumbing-Applications-June-2021.pdf
    date: "2021-06"
    access: public
    reading: read
  - title: Waste water tank guide, in German
    publisher: Promobil
    link: https://www.promobil.de/werkstatt/abwassertank-wohnwagen-ratgeber-funktionen/
    date: null
    access: public
    reading: second-hand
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
---

# Drainage falls and traps

A drain must fall all the way from the fixture to the tank. If it rises anywhere, or sits level, water stays in it. The app needs a height for each port to check this, and without one it says not verified.

```formula
Fall = slope × length
```

## Worked example

A {{length}} drain at a {{slope}} slope falls {{fall}}. That slope is {{angle}}, so parking on a slope of that size can cancel it.

| Slope | Angle |
| --- | --- |
| 1 % | 0.57° |
| 2 % | 1.15° |
| 5 % | 2.9° |

## What sources say

No European number for van drains was found. A US guide for one waterless trap asks for at least 1/8 inch per foot, about 1 %, when laid horizontally. That's a benchmark and not a rule here. Building rules, DIN EN 12056 and DIN 1986-100, set falls and trap depths. They weren't read and they aren't for vans. A widely quoted 50 mm seal depth isn't used.

## Traps

A trap stops smell from the tank. Water-seal traps can lose their seal while driving or standing, as Promobil reports. Waterless membrane traps avoid that.

The grey tank's inlet should sit above its full level, or water backs up. The app checks that and whether each fixture has a trap, as warnings. A trap counts on that fixture's own way to the tank, the right way round, and where the tank empties at a dump point none is asked for.

## What it doesn't cover

Parking tilt isn't checked as a number. No public figure was found, so it's your call. Truma's drain lines also have to fall to their valves.

## Where to read more

[HepvO US RV plumbing applications, US guidance](https://cdn.shopify.com/s/files/1/0398/5411/2925/files/HepvO-US-RV-Plumbing-Applications-June-2021.pdf) is US guidance on this kind of trap.
