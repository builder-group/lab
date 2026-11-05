---
id: solar
title: Solar strings and cold voltage
summary: Panels make more voltage in the cold, and that voltage must stay under the charge controller's limit.
group: Batteries and devices
related:
  - design-current
  - system-voltage
  - law-germany
  - fuse-placement
placeholders:
  panels:
    label: Panels in series
    value: 2
    unit: null
  voc:
    label: Open-circuit voltage
    value: 46
    unit: V
  beta:
    label: Temperature coefficient
    value: -0.003
    unit: null
  coldest:
    label: Coldest temperature
    value: -20
    unit: degC
  coldVoltage:
    label: Cold voltage
    value: 104.4
    unit: V
  limit:
    label: Controller's limit
    value: 100
    unit: V
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 datasheet
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Datasheet-SmartSolar-charge-controller-MPPT-100-30-&-100-50-EN.pdf
    date: null
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/installation.html
    date: null
    access: public
    reading: read
  - title: TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German
    publisher: TÜV Media
    link: https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf
    date: "2025-08-11"
    access: public
    reading: read-part
---

# Solar strings and cold voltage

Panels in series add their voltage. In the cold they make more than the figure on the sheet. On a cold bright morning the total must still stay under the controller's maximum, or the controller can be damaged.

```formula
V = n × Voc × (1 + β × (Tmin − 25))
```

`n` is the panels in series, `Voc` the open-circuit voltage at 25 °C, `β` the module's temperature coefficient, and `Tmin` the coldest temperature you expect.

## Worked example

{{panels}} panels of {{voc}} with `β` of {{beta}} per degree, at {{coldest}}.

```formula
V = {{panels}} × {{voc}} × (1 + {{beta}} × ({{coldest}} − 25)) = {{coldVoltage}}
```

The string makes 92 V on the sheet, which seems fine against a limit of {{limit}}. In the cold it goes over.

## What the app checks

- Cold voltage against the controller's maximum, and `Isc` against its limit. Going over `Isc` may damage it.
- Too much panel power only clips, so that's information.
- A hot string must stay above battery voltage plus 5 V for Victron's controllers to start.
- TÜV Merkblatt 769: outside cable to EN 50618, a cable that can carry the possible `Isc`, the regulator's fuse near the storage, a notice above 60 V, and a manual disconnect above 100 V. That last clause was only partly read.

## Where sources differ

Many sources quote `Isc × 1.25` for cable sizing. No source read supports that factor. Merkblatt 769 only asks that the cable isn't overloaded at the possible `Isc`. The app shows both and uses the stricter, labelled unverified.

## What the app assumes

The limit is from Victron's documents. The cold correction is standard solar practice, but IEC 62548 wasn't read, so that formula's source is general engineering. No German design value for `Tmin` was found. An often quoted −10 °C is unverified, so you enter it. Without `β` or `Tmin`, the cold check says not verified.

Voltage drop on the solar side uses 2.5 % of the working voltage, applying Victron's general advice. No limit specific to solar was read.

## What it doesn't cover

Don't ground the positive or negative with a non-isolated controller, as Victron warns. Yield, shading and roof fixing aren't checked.

## Where to read more

[Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) page 45 onward. [TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German](https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf) is the inspector's note.
