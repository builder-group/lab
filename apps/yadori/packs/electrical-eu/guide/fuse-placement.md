---
id: fuse-placement
title: Fuse placement
summary: The cable before the fuse has no protection, so keep it short, but no German distance could be traced to a source.
group: Fuses
related:
  - fuse-coordination
  - fuse-families
  - battery-banks
  - paid-standards
sources:
  - title: EN 1648-2:2018, public preview of scope, foreword, contents and references
    publisher: Slovak standards office
    link: https://normy.normoff.gov.sk/norma/126666/nahlad
    date: "2018"
    access: public
    reading: read-part
  - title: ISO 10133:2012, withdrawn marine standard, public preview of clauses 1 to 9
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/45867/0dceabde692c42a2abe7f580f3b099ff/ISO-10133-2012.pdf
    date: "2012"
    access: public
    reading: read-part
  - title: Excerpts of ABYC E-11, a summary with US marine values, read in a third-party copy
    publisher: Blue Sea Systems
    link: null
    date: "2010"
    access: public
    reading: read
  - title: Electrical Installation Guide, location of protective devices
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Location_of_protective_devices
    date: null
    access: public
    reading: read
  - title: TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German
    publisher: TÜV Media
    link: https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf
    date: "2025-08-11"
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
---

# Fuse placement

The cable between the battery and its fuse has no protection. Put the fuse as close to the battery as you can, on the positive side.

## What the sources say

| Source | Distance | Status |
| --- | --- | --- |
| EN 1648-2:2018 | A distance exists, added in that edition | The text wasn't read, so the value is unknown |
| Older EN 1648 text | "As close as possible", as a device manual reports | Second-hand |
| TÜV Merkblatt 769 | As close as possible to the storage, for the regulator's circuit | Read, solar only |
| ISO 10133:2012 | 200 mm. 1 m if sheathed. 1.8 m if on a battery and sheathed | Withdrawn, marine |
| ABYC E-11, summary | 175 mm. 1 m if sheathed. 1.8 m on a battery and sheathed | US marine |
| IEC 60364-4-43, via Schneider | Up to 3 m under conditions | Buildings |

## The popular 300 mm

You'll see "within 300 mm of the battery" in shops and forums. No primary source for it could be found, even after a targeted search. So the app doesn't show it as a rule.

## What the app does

It warns on an open conductor above 175 mm. Sheathed, it allows 1 m, or 1.8 m on a battery terminal. It labels these as marine values from outside Germany, and they stay warnings. An unknown distance gives not verified.

## Other placement rules from makers

- Fuse every load on the positive, and put a main fuse at the battery.
- Fuse each battery or string on the positive.
- Fuse each inverter on its own with the same type. One large fuse for several inverters may not open on a fault.
- A fuse in the negative isn't preferred, though it's allowed where required.

## What it doesn't cover

The real value in EN 1648-2:2018. It's the most useful single thing to read in a paid standard here. See [paid standards](guide:paid-standards).

## Where to read more

- [Electrical Installation Guide, location of protective devices](https://www.electrical-installation.org/enwiki/Location_of_protective_devices) explains the principle.
- [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) page 33.
