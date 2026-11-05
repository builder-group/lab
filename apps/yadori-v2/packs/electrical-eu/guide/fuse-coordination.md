---
id: fuse-coordination
title: Fuse and cable coordination
summary: The fuse has to open before the cable gets too hot, so the cable decides how large the fuse can be.
group: Fuses
related:
  - fuse-margin
  - fuse-families
  - current-capacity
  - cable-sizing
  - short-circuit-withstand
placeholders:
  designCurrent:
    label: Design current
    value: 30
    unit: A
    working: design current
  rating:
    label: Fuse rating
    value: 40
    unit: A
    working: rating
  k2:
    label: Opening factor
    value: 1.35
    unit: null
    working: opening factor
  capacity:
    label: Capacity here
    value: 52
    unit: A
    working: capacity here
  openingCurrent:
    label: Current that opens the fuse
    value: 54
    unit: A
    working: current that opens the fuse
  cableLimit:
    label: Overload the cable tolerates
    value: 75.4
    unit: A
    working: overload the cable tolerates
sources:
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
  - title: Electrical Installation Guide, practical values for a protective scheme
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Practical_values_for_a_protective_scheme
    date: null
    access: public
    reading: read
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
  - title: ISO 10133:2012, withdrawn marine standard, public preview of clauses 1 to 9
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/45867/0dceabde692c42a2abe7f580f3b099ff/ISO-10133-2012.pdf
    date: "2012"
    access: public
    reading: read-part
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Lithium Smart battery manual, rev 21
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Lithium_Battery_Smart/15958-Manual_Lithium_Smart_Battery-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: DIN VDE 0100-430, protection against overcurrent
    publisher: DIN Media
    link: null
    date: "2010-10"
    access: paid
    reading: not-read
---

# Fuse and cable coordination

A fuse protects the cable, so it has to be the weakest part. The fuse rating must sit between the current the circuit needs and the current the cable can carry. A second test covers the current at which the fuse is sure to open.

```formula
Ib ≤ In ≤ Iz
k2 × In ≤ 1.45 × Iz
```

`Ib` is the [design current](guide:design-current), `In` the fuse rating and `Iz` the [cable's capacity](guide:current-capacity). `k2` says how far above its rating the fuse is sure to open within its test time.

## Worked example

A circuit needs {{designCurrent}} and has a {{rating}} fuse of a family with `k2` of {{k2}}, on a cable that carries {{capacity}}.

```formula
{{k2}} × {{rating}} = {{openingCurrent}}, and 1.45 × {{capacity}} = {{cableLimit}}
```

## Why it matters

A fuse doesn't open exactly at its rating. It may need 1.35 to 1.6 times that, within a test time that can be long. The cable has to survive that overload. The rule still allows some heating during a long overload just below the opening point, and the standards accept that.

## Where it comes from

This rule is from DIN VDE 0100-430 and IEC 60364-4-43, as ABB and Schneider report them. The standards themselves are paid and weren't read. They're written for buildings, so using them on vehicle DC is an analogy. A withdrawn marine standard states the first half in its own words.

## Where sources differ

Makers' fuse tables often fail this rule. Victron pairs 300 A with 50 mm² at 24 V, and Votronic 50 A with 6 mm². VW prints 300 A on 50 mm² at 240 A continuous, for its own cable. The app applies the rule and shows the maker's pair next to it, flagged. Where a maker's fuse is larger than the app's, a smaller one isn't a fault, though it may open on surge.

## What the app assumes

Where a family publishes no opening point, the app assumes a `k2` of 1.9, the top of Schneider's range, and says so. That holds the fuse to about 76 % of the cable's capacity. Published values used: 1.35 for blade, MAXI and MEGA from 40 to 250 A, 1.5 for 32 V MIDI up to 125 A, 1.6 for NH type gG, and 1.45 for circuit breakers.

Class T also uses 1.35, with low confidence, from a Bussmann document whose time limit wasn't read.

Some fuses only protect against short circuits: see [fuse families](guide:fuse-families).

## What it doesn't cover

A load that can't overload, such as a current-limited charger, may not need overload protection under the building rules. The exact wording wasn't read, so the app doesn't use this. It's a likely reason a maker's table looks generous.

## Where to read more

- [Electrical Installation Guide, practical values for a protective scheme](https://www.electrical-installation.org/enwiki/Practical_values_for_a_protective_scheme) explains the rule.
- [ElektroSpicker on cable sizing, reporting DIN VDE 0298-4 and 0100-430 in German](https://library.e.abb.com/public/6983e9b09999403e8fc73a64422e87cd/9AKK107991A7511_Rev_C_16_Kabel_und_Leitungsdimensionierung_DE_ElektroSpicker_032021.pdf) is the German version.
