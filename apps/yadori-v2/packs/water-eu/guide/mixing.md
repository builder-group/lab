---
id: mixing
title: Hot and cold mixing
summary: Mixed temperature is a weighted average of the hot and cold flows.
group: Water
related:
  - check-valves
  - pumps
  - potable
placeholders:
  mixed:
    label: Mixed temperature
    value: 38
    unit: degC
  hot:
    label: Hot
    value: 70
    unit: degC
  cold:
    label: Cold
    value: 10
    unit: degC
  share:
    label: Hot share
    value: 47
    unit: percent
sources:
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
  - title: Therme installation instructions, dealer copy
    publisher: Truma
    link: https://www.jacksonsleisure.com/content/pdf/truma/Therme/truma-watersystems-therme-installation-de-gb-fr-it-nl-dk-se.pdf
    date: null
    access: public
    reading: read
---

# Hot and cold mixing

When hot and cold water meet at a tap, the result is the average, weighted by how much of each flows.

```formula
Hot share = (T mixed − T cold) / (T hot − T cold)
```

## Worked example

For {{mixed}} at the tap, from {{hot}} hot and {{cold}} cold, the hot share is {{share}}.

## Why it matters

It tells you how fast a heater's stored water goes. Truma's Combi holds 10 l and takes about 23 minutes to heat from 15 to 60 °C.

Hot water also matters where it can reach. These SHURflo pumps take liquid up to 54 °C. Hot water flowing back towards one is a problem, see [check valves](guide:check-valves). Truma's Combi lines must take +80 °C at 4.5 bar. A Therme with several single taps needs a pre-mixing valve for each, as Truma says.

## What it doesn't cover

A scald limit. No source was found to stand behind a number for vans, so the app gives none. Choose a thermostatic mixer if you're unsure.

## Where to read more

[Combi and Combi E operating instructions, dealer copy](https://cdn.shopify.com/s/files/1/0590/9879/2085/files/truma-heating-combi-e-operating-en.pdf)
