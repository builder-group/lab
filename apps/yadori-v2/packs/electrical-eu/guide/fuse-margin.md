---
id: fuse-margin
title: Fuse margin
summary: Fuses are not meant to run at their full rating for hours, so the app leaves 25 % spare.
group: Fuses
related:
  - fuse-coordination
  - fuse-families
  - design-current
placeholders:
  designCurrent:
    label: Design current
    value: 30
    unit: A
    working: design current
  minimum:
    label: Lowest rating with the margin
    value: 37.5
    unit: A
    working: needed
  rating:
    label: Fuse rating
    value: 40
    unit: A
    working: rating
sources:
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/installation.html
    date: null
    access: public
    reading: read
  - title: Statement on the VCC 1212-30 booster, in German
    publisher: Votronic
    link: https://www.votronic.de/wp-content/uploads/2024/03/Statement-VCC_1212-30_2024.pdf
    date: "2024-04"
    access: public
    reading: read
  - title: ElektroSpicker on cable sizing, reporting DIN VDE 0298-4 and 0100-430 in German
    publisher: ABB
    link: https://library.e.abb.com/public/6983e9b09999403e8fc73a64422e87cd/9AKK107991A7511_Rev_C_16_Kabel_und_Leitungsdimensionierung_DE_ElektroSpicker_032021.pdf
    date: "2021-03"
    access: public
    reading: read
---

# Fuse margin

Some fuses are only guaranteed to carry their full rating for a few hours, and one running close to its rating can open when nothing is wrong. So the app picks a fuse at least 25 % above the design current, then rounds up to the next rating the family comes in.

```formula
In ≥ 1.25 × Ib
```

## Worked example

A design current of {{designCurrent}} needs at least {{minimum}}. The next rating in the family is {{rating}}.

## Where it comes from

No standard gives this number in what was read. It comes from makers' data. Every row of VW's Crafter table has exactly this ratio, and Littelfuse only guarantees MEGA fuses from 40 to 250 A for 4 hours at full rating. Circuit breakers to EN 60898 carry their rating indefinitely, so they use no margin.

## Where sources differ

| Source | Fuse over current |
| --- | --- |
| VW Crafter table | Exactly 1.25 |
| Victron MPPT range | 1.17 to 1.33 |
| Votronic booster | 40 A on a 39 A limit, so 1.03 |

If a device's maker sets a range or a single value, that limit comes first. If it stops the margin being met, the app says so. This is a warning about nuisance blowing. It doesn't mean the cable is unprotected.

## What it doesn't cover

A hot fuse opens early. Makers publish curves for this as images, and the app doesn't use them. The error is on the side of a blown fuse.

## Where to read more

[Littelfuse 298 MEGA fuse datasheet, distributor copy](https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf) shows how a maker states these figures.
