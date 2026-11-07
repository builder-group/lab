---
id: short-circuit-withstand
title: Short-circuit withstand
summary: In a dead short the cable has to survive the moment until the fuse opens.
group: Fuses
related:
  - fuse-coordination
  - far-end-fault
  - short-circuit
  - cable-types
placeholders:
  letThrough:
    label: Energy let through
    value: "168000 A²s"
    unit: null
  k:
    label: k value
    value: 93
    unit: null
    working: k
  needed:
    label: Smallest size
    value: 4.4
    unit: mm2
    working: smallest size
sources:
  - title: Electrical Installation Guide, withstand of cables under short circuit
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Verification_of_the_withstand_capabilities_of_cables_under_short-circuit_conditions
    date: null
    access: public
    reading: read
  - title: Catalogue tables T12, in German
    publisher: Lapp
    link: https://contentmedia.lappcdn.com/e/lapp/fuk2Jf1cPlV6EesaZZFavA~~
    date: "2021"
    access: public
    reading: read
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
  - title: H01N2-D welding cable sheet
    publisher: Top Cable
    link: https://www.topcable.com/downloads/pdf/ENG/TopCable_H01N2_D_ENG_900010012209.pdf
    date: "2025"
    access: public
    reading: read
---

# Short-circuit withstand

During a short, huge current flows for a moment. The cable heats so fast that it can't lose any of it. The fuse lets through a known amount of energy, and the cable has to be thick enough to absorb it.

```formula
A ≥ √(I²t) / k
k = 226 × √(ln(1 + (θf − θi) / (234.5 + θi)))
```

`I²t` is the energy the fuse lets through, from its datasheet. `k` depends on the copper and the insulation, with `θi` the cable's working limit and `θf` the highest temperature it can take for a moment.

## Worked example

A fuse with an `I²t` of {{letThrough}} on cable with `k` of {{k}}.

```formula
A ≥ √{{letThrough}} / {{k}} = {{needed}}
```

## Why it matters

This test rarely decides, but it matters when a large fuse protects a thin branch. A 300 A MEGA fuse on 4 mm² fails.

## Where it comes from

Schneider reports the form used in IEC 60364-4-43, for up to 5 seconds. The constants come from memory of IEC 60949, which wasn't read. They're accepted because they reproduce the public `k` values: 115, 109 and 93 for the cases Schneider and Lapp print.

## What the app assumes

- Flexible PVC ends at 150 °C, per Lapp's table. Lapp's H07V-K sheet says 160 °C, and the app takes the stricter one.
- FLRY uses 150 °C as an assumption, giving 80.
- Welding cable uses 250 °C, giving 146. Rubber uses 200 °C, giving 141.

## What it doesn't cover

Littelfuse publishes `I²t` per rating for its MEGA fuses. No value was found for other families. Without one, the check says not verified.

## Where to read more

[Electrical Installation Guide, withstand of cables under short circuit](https://www.electrical-installation.org/enwiki/Verification_of_the_withstand_capabilities_of_cables_under_short-circuit_conditions) explains the method.
