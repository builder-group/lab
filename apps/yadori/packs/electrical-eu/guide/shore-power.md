---
id: shore-power
title: 230 V in a vehicle
summary: Mains voltage can kill, so a vehicle needs an RCD, bonding and a proper inlet, and the work belongs with a qualified electrician.
group: 230 V and earthing
related:
  - earthing
  - inverters
  - main-switch
  - qualified-check
  - law-germany
placeholders:
  length:
    label: Cord length
    value: 25
    unit: m
  area:
    label: Cross-section
    value: 2.5
    unit: mm2
  drop:
    label: Voltage drop
    value: 7.323
    unit: V
  percent:
    label: Share of 230 V
    value: 3.18
    unit: percent
sources:
  - title: Electrical installations in caravan parks, caravans and motor caravans, UK
    publisher: IET Wiring Matters
    link: https://electrical.theiet.org/media/1187/electrical-installations-in-caravan-camping-parks-caravans-and-motor-caravans.pdf
    date: null
    access: public
    reading: read
  - title: IEC 60364-7-721, public preview of scope and first clause
    publisher: VDE Verlag
    link: https://www.vde-verlag.de/iec-normen/preview-pdf/info_iec60364-7-721%7Bed2.0%7Db.pdf
    date: "2017"
    access: public
    reading: read-part
  - title: DIN VDE 0100-721, publisher description, in German
    publisher: VDE Verlag
    link: https://vde-verlag.de/standards/0100540/din-vde-0100-721-vde-0100-721-2019-10.html
    date: "2019-10"
    access: paid
    reading: read-part
  - title: DIN VDE 0100-721, shop entry, in German
    publisher: DIN Media
    link: https://www.dinmedia.de/de/norm/din-vde-0100-721/310450194
    date: "2019-10"
    access: paid
    reading: read-part
  - title: MultiPlus-II 230 V manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German
    publisher: TÜV Media
    link: https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf
    date: "2025-08-11"
    access: public
    reading: read-part
  - title: Camper conversion tips, in German
    publisher: ADAC Württemberg
    link: https://www.adac.de/der-adac/regionalclubs/wuerttemberg/camperausbau-adac-tipps/
    date: null
    access: public
    reading: read
  - title: Electrical Installation Guide, maximum voltage drop
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Maximum_voltage_drop
    date: null
    access: public
    reading: read
---

# 230 V in a vehicle

230 V in a metal vehicle is dangerous in ways low voltage isn't, and the vehicle has no earth stake. Have this work done or checked by a qualified electrician.

## What protects you

- **RCD.** It breaks the circuit when current leaks to earth. A rating of at most 30 mA is reported as the requirement, breaking all live conductors.
- **Bonding.** All touchable metal connects together and to the protective conductor, so a fault can't leave the body at 230 V.
- **Protective conductor.** It runs to the inlet, exposed metal parts and every socket.
- **Breaker.** It protects the cable from overload.

## Shore power and inverters

The two sources behave differently. On shore power, the van relies on the earth from the shore supply. On an inverter there's no shore earth, so a relay in the inverter/charger links neutral to chassis. Without that link, the RCD can't work, and its test button proves nothing, as Victron explains.

The RCD goes after the inverter. If it's only on the shore side, there's no earth protection in inverter mode. Victron's MultiPlus-II also asks for its case bonded to the chassis, AC input protected at 32 A or lower, and accepts a type A RCD because of its transformer. High-frequency inverters need their own maker's statement.

## Worked example

A 16 A shore supply through a {{length}} cord of H07RN-F, loop of twice that length, in air at 40 °C. On {{area}} the estimate is {{drop}}, or {{percent}} of 230 V. On 4 mm² it's 4.375 V. So the upper limit of 5 % is met and the 3 % target asks for the thicker cord. With a cold resistance figure, 2.5 mm² gives 5.50 V, or 2.4 %, and passes. Only the hot estimate fails it.

## Where this comes from

This is the weakest-sourced area in the Guide. The clauses of DIN VDE 0100-721 are paid and weren't read. The RCD, bonding, inlet and cord details come from a UK article on the same European document, and they may not match the German text word for word. It reports an inlet at most 1.8 m above ground with IP44 or better, and a cord of 25 m ± 2 m. The cord size table itself wasn't read. No clause on inverters could be read either.

Treatment of neutral-to-earth switching in VDE 0100-721 wasn't read, so that part relies on Victron alone.

## What the app does

It looks for an RCD and breaker in the path, a protective conductor, and a maker's limit on the AC input. It labels what's second-hand. It can't check bonding of the vehicle's metal, or the work itself, and lists those as not covered.

## Where to read more

- [DIN VDE 0100-721, publisher description, in German](https://vde-verlag.de/standards/0100540/din-vde-0100-721-vde-0100-721-2019-10.html) describes the German standard.
- [Electrical installations in caravan parks, caravans and motor caravans, UK](https://electrical.theiet.org/media/1187/electrical-installations-in-caravan-camping-parks-caravans-and-motor-caravans.pdf) is the UK reading.
- [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) pages 60 to 66.
- [TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German](https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf) says a contractor's confirmation can't be demanded but is recommended.
