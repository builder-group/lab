---
id: check-valves
title: Check valves
summary: Whether you need a check valve depends on the heater, and two common heaters give opposite answers.
group: Water
related:
  - worst-pressure
  - pumps
  - frost
  - mixing
placeholders:
  volume:
    label: Heater volume
    value: 10
    unit: L
  growth:
    label: Water to shed
    value: 0.17
    unit: L
sources:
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
  - title: Trail King II manual 911-1038, for the 4029 and 4009 series
    publisher: SHURflo
    link: https://cdn.shopify.com/s/files/1/2528/9006/files/8000040_manual.pdf
    date: null
    access: public
    reading: read
  - title: Trail King 7 product sheet 2095-204-112
    publisher: SHURflo
    link: https://shurflo.eu/wp-content/uploads/2023/03/shurflo2095_204_412.pdf
    date: "2001-08"
    access: public
    reading: read
  - title: Combi and Combi E operating instructions, dealer copy
    publisher: Truma
    link: https://cdn.shopify.com/s/files/1/0590/9879/2085/files/truma-heating-combi-e-operating-en.pdf
    date: null
    access: public
    reading: read
---

# Check valves

A check valve lets water go one way. It can stop hot water flowing backwards, but it can also trap pressure in a heater. So the right answer depends on the device, and the app reads it from each part.

## Opposite answers from one maker

| Heater, with a submersible pump | What Truma says |
| --- | --- |
| Therme | No check valve in the cold line, so heating pressure can escape |
| Combi, Combi E | A check valve is required between the pump and the first branch |

A Truma mixing valve has its own backflow preventer, and it doesn't count as breaking the Therme's rule.

## With a pressure pump

With a pump that has large switching hysteresis, hot water can flow back through the cold tap. Truma recommends a check valve between the cold tap's branch and the safety valve on the Combi. SHURflo recommends one between pump and heater on the Trail King II. Some pump switches include one already, as on the Trail King 7.

## Heated water needs somewhere to go

```formula
Water growth from 10 to 60 °C ≈ 1.7 %
```

A closed {{volume}} heater has to shed about {{growth}} when it heats up. If a check valve and closed taps trap it, the pressure climbs, and Truma states it can reach 4.5 bar before its valve opens on the Combi. The app looks for a relief path. That rule is derived from the physics. Only the 4.5 bar is from the manual.

## What it doesn't cover

How the Therme's "switched taps only" rule applies with a pressure-switch pump isn't stated. Check with the maker.

## Where to read more

[Therme installation instructions, dealer copy](https://www.jacksonsleisure.com/content/pdf/truma/Therme/truma-watersystems-therme-installation-de-gb-fr-it-nl-dk-se.pdf) and [Combi and Combi E installation instructions, dealer copy](https://vancore.fr/wp-content/uploads/Mode-emploi-montage-Combi-Truma.pdf).
