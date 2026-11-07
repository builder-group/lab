---
id: cable-types
title: Cable types
summary: What the common cables are made for, and what a maker can ask for beyond the size.
group: Cables
related:
  - current-capacity
  - device-minimum
  - cable-sizing
sources:
  - title: Catalogue tables T12, in German
    publisher: Lapp
    link: https://contentmedia.lappcdn.com/e/lapp/fuk2Jf1cPlV6EesaZZFavA~~
    date: "2021"
    access: public
    reading: read
  - title: FLRY cable datasheet
    publisher: Helukabel
    link: https://assets-cdn.helukabel.com/suppliers/Helukabel/documents/db/1DB_28484_en.pdf
    date: null
    access: public
    reading: read
  - title: FLRY-A and FLRY-B datasheet
    publisher: Eland Cables
    link: https://www.elandcables.com/media/oa3nc3sn/flry-b-cables-datasheet.pdf
    date: null
    access: public
    reading: read
  - title: H01N2-D welding cable sheet
    publisher: Lapp
    link: https://products.lappgroup.com/artno=2210704PDF
    date: null
    access: public
    reading: read
  - title: H01N2-D welding cable sheet
    publisher: Top Cable
    link: https://www.topcable.com/downloads/pdf/ENG/TopCable_H01N2_D_ENG_900010012209.pdf
    date: "2025"
    access: public
    reading: read
  - title: MultiPlus-II 230 V manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: Orion-Tr Smart installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/installation.html
    date: null
    access: public
    reading: read
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
  - title: EN 1648-2:2005, public preview of a superseded edition
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/20769/96b0baeddf0242e4ac97329326ce705d/SIST-EN-1648-2-2005.pdf
    date: "2005"
    access: public
    reading: read-part
---

# Cable types

Size is only part of a cable. Its insulation sets how hot it can get, its stranding sets how well it takes vibration and terminals, and its voltage rating sets where it belongs.

## The common types

| Cable | Made for | Limit the app uses | Worth knowing |
| --- | --- | --- | --- |
| H07V-K | Fixed, protected laying in conduit and cabinets | 70 °C | A single layer of insulation, so Lapp limits unprotected use |
| H07V2-K | The same, with heat-resistant PVC | 90 °C | Reported from listings, not a sheet |
| FLRY | Vehicle harnesses, thin wall | 105 °C | Helukabel says up to 24 V, other sheets 60 V |
| H01N2-D | Welding leads, very flexible | 85 °C | 100 V rating, and its current ratings assume open air |
| H07RN-F | Rubber flexible, used for shore cords | 60 °C | |

## Why it matters

Hotter-rated cable holds up better in a hot place. It doesn't carry more in normal conditions unless its maker says so, as [current capacity](guide:current-capacity) explains.

## Makers' requirements

Victron asks for 90 °C copper on inverter and DC-DC cables. As written, H07V-K at 70 °C and welding cable at 85 °C don't meet that, and the app reports it. VW asks for insulation above 105 °C on a Crafter's vehicle-side cables.

Victron's Orion manual asks for fine strands, at most 0.4 mm, class 5 or higher, on battery leads. The same section lists class 2 as usable at its screw terminals, and the rule comes from that one product's manual. So the app doesn't treat stranding as a general rule.

## Where sources differ

- **Protected laying.** Lapp's H07V-K sheet limits laying it unprotected on or under plaster and in openable trunking to signal and control circuits, as it has no outer sheath. The sheet is about buildings and doesn't mention vehicles, and the standards' clauses on this weren't read. It also allows direct laying as a bonding conductor. So the app asks once whether cables are protected along their way, by a sheath, conduit or closed locker, and only says more where you say they aren't. How a cable is laid for heat doesn't answer this.
- **H07V-K.** The harmonised limit is 70 °C. Lapp's sheet gives 80 °C for fixed cable without vibration. The app uses 70 °C, because a van vibrates.
- **FLRY voltage.** The app warns at 48 V and uses the strictest printed value until you confirm your cable's sheet.
- **Welding cable.** For 35 mm² at full duty, Lapp lists 216 A at 30 °C, Eland 225 A at 25 °C and Top Cable 245 A at 25 °C.

## What the app assumes

An unknown cable counts as 70 °C fine-stranded copper. Short-circuit limits use 150 °C for PVC, stricter than the 160 °C on Lapp's H07V-K sheet. For FLRY no value was found, so 150 °C is an assumption.

## What it doesn't cover

Mechanical protection, sharp edges, support spacing and how a cable is fixed. An older edition of EN 1648-2 gave spacings, but the current text wasn't read.

## Where to read more

[Catalogue tables T12, in German](https://contentmedia.lappcdn.com/e/lapp/fuk2Jf1cPlV6EesaZZFavA~~) has the German tables, and [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) explains why stranding matters.
