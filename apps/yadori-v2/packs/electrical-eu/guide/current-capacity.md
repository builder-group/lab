---
id: current-capacity
title: Cable current capacity
summary: How much current a cable can carry for hours where it actually runs, after temperature and bundling.
group: Cables
related:
  - cable-sizing
  - cable-types
  - fuse-coordination
  - design-current
placeholders:
  area:
    label: Cross-section
    value: 2.5
    unit: mm2
  maxTemperature:
    label: Cable limit
    value: 70
    unit: degC
  ambient:
    label: Air temperature
    value: 40
    unit: degC
  base:
    label: Table value
    value: 15
    unit: A
  tempFactor:
    label: Temperature factor
    value: 0.866
    unit: null
  groupFactor:
    label: Bundling factor
    value: 0.8
    unit: null
  capacity:
    label: Capacity here
    value: 10.4
    unit: A
sources:
  - title: Electrical Installation Guide, general method for cable sizing
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/General_method_for_cable_sizing
    date: null
    access: public
    reading: read
  - title: Electrical Installation Guide, simplified approach for cable sizing
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Recommended_simplified_approach_for_cable_sizing
    date: null
    access: public
    reading: read
  - title: ElektroSpicker on cable sizing, reporting DIN VDE 0298-4 and 0100-430 in German
    publisher: ABB
    link: https://library.e.abb.com/public/6983e9b09999403e8fc73a64422e87cd/9AKK107991A7511_Rev_C_16_Kabel_und_Leitungsdimensionierung_DE_ElektroSpicker_032021.pdf
    date: "2021-03"
    access: public
    reading: read
  - title: Technical information on cable sizing, reporting DIN VDE 0298-4 in German
    publisher: ABB
    link: https://library.e.abb.com/public/ec62e498b4c94dee8d395ae3772ead26/2CDC401002D0106_viewfile.pdf
    date: null
    access: public
    reading: read
  - title: Catalogue tables T12, in German
    publisher: Lapp
    link: https://contentmedia.lappcdn.com/e/lapp/fuk2Jf1cPlV6EesaZZFavA~~
    date: "2021"
    access: public
    reading: read
  - title: Excerpts of ABYC E-11, a summary with US marine values, read in a third-party copy
    publisher: Blue Sea Systems
    link: null
    date: "2010"
    access: public
    reading: read
  - title: FLRY-A and FLRY-B datasheet
    publisher: Eland Cables
    link: https://www.elandcables.com/media/oa3nc3sn/flry-b-cables-datasheet.pdf
    date: null
    access: public
    reading: read
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
  - title: What the capacity of cables and conductors depends on
    publisher: Helukabel
    link: https://www.helu.com/vn-en/what-is-the-capacity-of-cables-and-conductors-dependent-upon.html
    date: null
    access: public
    reading: read
  - title: DIN VDE 0298-4, current ratings of cables
    publisher: DIN Media
    link: null
    date: "2023-06"
    access: paid
    reading: not-read
  - title: DIN/TS 70112-3, planned method for road vehicle wires, project entry
    publisher: DIN
    link: https://din.de/en/wdc-proj:din21:372449557
    date: null
    access: public
    reading: read-part
---

# Cable current capacity

A cable warms up as current flows, and it has a temperature it mustn't pass. How much current that allows depends on how well the cable can lose heat. The same cable carries far less in a closed sleeve than in open air.

```formula
Iz = Ibase × fT × fG
fT = √((θmax − Ta) / (θmax − 30))
```

`Ibase` comes from a table, per size and way of laying. `fT` lowers it for hot air, using the cable's own limit `θmax` and the air temperature `Ta`. `fG` lowers it for cables that heat each other. The cable must carry at least the [design current](guide:design-current).

## Worked example

A {{area}} cable rated {{maxTemperature}}, in a closed sleeve, in air at {{ambient}}. The table gives {{base}}. The temperature factor is {{tempFactor}}, and two circuits in the sleeve give a factor of {{groupFactor}}.

```formula
Iz = {{base}} × {{tempFactor}} × {{groupFactor}} = {{capacity}}
```

## Why it matters

This test is about heat. A cable carrying more than this for hours can damage its insulation long before anything looks wrong.

## How it gets hotter

- **Temperature.** Hot air leaves less room for the cable's own heat. The factor is capped at 1, so a cold van gives no extra current.
- **Bundling.** Bunched or enclosed circuits run at 80 % for two, 70 % for three and 57 % for six. Cables touching in one layer lose less, and spaced ones lose little.
- **Enclosed runs.** Going from free air to inside insulation costs about 40 %. It's the largest effect and the one people know least about. Victron advises against running battery cable in closed conduit.

## Where the numbers come from

Public figures for the same cable differ by a factor of 2.5. For 2.5 mm² they run from 15 A to 38 A, because the conditions differ. VW lists 24 A for a Crafter's own harness with cable above 105 °C. Welding cable ratings assume one conductor in open air.

The base current comes from Yadori's own table. It takes the lowest public value per size and way of laying, then rounds down. It's deliberately cautious, so sizes can look heavy next to a maker's table. If you have a rating from the cable's maker with its conditions stated, enter it. The app shows both, and the stricter sets the suggestion.

Higher-temperature cable gets no higher base current here. It gains only through `fT`, which helps most in hot places.

No public table was found for vans. All the European values are for fixed wiring in buildings, so using them here is an analogy.

## What the app assumes

Anything unknown takes the cautious side, and the working names it:

- Air temperature: 50 °C. The presets are cabin 40 °C, closed locker 50 °C and engine bay 85 °C. They are the app's own values, as no public design value for van interiors was found.
- Bundling: 6 circuits.
- Way of laying: inside insulation.
- Cable: 70 °C copper, fine stranded.

## What it doesn't cover

Aluminium conductors, and a cable's maker saying something other than its datasheet. DIN VDE 0298-4 is the German table and it's paid, so it wasn't read or copied. DIN/TS 70112-3 is a planned method for vehicle wires, with no public text yet.

## Where to read more

- [Electrical Installation Guide, general method for cable sizing](https://www.electrical-installation.org/enwiki/General_method_for_cable_sizing) explains the method for buildings.
- [What the capacity of cables and conductors depends on](https://www.helu.com/vn-en/what-is-the-capacity-of-cables-and-conductors-dependent-upon.html) explains the ways of laying.
