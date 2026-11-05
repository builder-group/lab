---
id: system-voltage
title: System voltage
summary: Why 12, 24 and 48 V systems differ, and which documents cover which.
group: Electrical basics
related:
  - current-and-power
  - law-germany
  - fuse-families
sources:
  - title: EN 1648-2:2018, public preview of scope, foreword, contents and references
    publisher: Slovak standards office
    link: https://normy.normoff.gov.sk/norma/126666/nahlad
    date: "2018"
    access: public
    reading: read-part
  - title: DIN EN 1648-2, shop entry with scope
    publisher: DIN Media
    link: https://www.dinmedia.de/de/norm/din-en-1648-2/279194421
    date: "2018-04"
    access: paid
    reading: read-part
  - title: prEN 1648-2 revision, listing
    publisher: Genorma
    link: https://genorma.com/en/standards/pren-1648-2-rev
    date: "2026-02-05"
    access: public
    reading: second-hand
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
  - title: EN 1648-2:2012, public preview of a superseded edition
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/32406/3bb723d55d6e4bef909692d1849d35be/SIST-EN-1648-2-2012-EN-.pdf
    date: "2012"
    access: public
    reading: read-part
---

# System voltage

The app works with 12, 24 and 48 V systems. Higher voltage means less current for the same power, so thinner cable, but fewer fuses and devices to choose from.

## Which document covers what

- **EN 1648-2:2018** covers 12 V only, and only installations connected to the base vehicle's system. It doesn't cover a 24 V system.
- **A revision for 12, 24 and 48 V** was approved as a project on 5 February 2026, as a listing reports. No draft text or date was found.
- **DIN VDE 0100-721** and IEC 60364-7-721 allow DC up to 48 V. With a 48 V source, the AC side may not exceed 48 V rms, per the publisher's summary.
- **Above 60 V DC or 30 V AC**, TÜV's solar note stresses that VDE rules apply, so watch solar strings: see [solar](guide:solar).

## Why it matters

The nearest standard changes with your voltage, so a rule quoted online may not apply to your van. It also changes the parts: at 48 V, charge voltage reaches 57.6 V on Victron gear, which rules out 32 V blade, MAXI, MIDI and MEGA fuses.

## What the app assumes

The system voltage comes from your parts. If it's unknown, the app makes no suggestion.

## What it doesn't cover

Two voltages in one van, such as a 12 V cab and a 24 V house system, need a converter or an isolated DC-DC charger. The app checks each side by its own voltage, but not whether the design makes sense as a whole.

## Where to read more

[EN 1648-2:2018, public preview of scope, foreword, contents and references](https://normy.normoff.gov.sk/norma/126666/nahlad) shows the scope. [DIN VDE 0100-721, publisher description, in German](https://vde-verlag.de/standards/0100540/din-vde-0100-721-vde-0100-721-2019-10.html) summarises the 2019 changes.
