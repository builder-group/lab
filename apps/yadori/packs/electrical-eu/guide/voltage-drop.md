---
id: voltage-drop
title: Voltage drop
summary: Every cable loses a little voltage, and too much makes devices run poorly or switch off.
group: Cables
related:
  - cable-sizing
  - current-capacity
  - design-current
  - device-minimum
  - estimated-lengths
placeholders:
  current:
    label: Current
    value: 6.85
    unit: A
    working: current
  length:
    label: One-way length
    value: 5
    unit: m
    working: one-way length
  area:
    label: Cross-section
    value: 4
    unit: mm2
    working: cross-section
  temperature:
    label: Conductor temperature
    value: 41.6
    unit: degC
    working: conductor temperature
  resistance:
    label: Resistance
    value: 5.37
    unit: mΩ/m
    working: resistance
  contacts:
    label: Connections
    value: 0.24
    unit: mOhm
    working: connections
  drop:
    label: Voltage drop
    value: 0.37
    unit: V
    working: voltage drop
  limit:
    label: Limit
    value: 0.8
    unit: V
    working: limit
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: EN 1648-2:2012, public preview of a superseded edition
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/32406/3bb723d55d6e4bef909692d1849d35be/SIST-EN-1648-2-2012-EN-.pdf
    date: "2012"
    access: public
    reading: read-part
  - title: IEC 60364-7-721, public preview of scope and first clause
    publisher: VDE Verlag
    link: https://www.vde-verlag.de/iec-normen/preview-pdf/info_iec60364-7-721%7Bed2.0%7Db.pdf
    date: "2017"
    access: public
    reading: read-part
  - title: ISO 10133:2012, withdrawn marine standard, public preview of clauses 1 to 9
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/45867/0dceabde692c42a2abe7f580f3b099ff/ISO-10133-2012.pdf
    date: "2012"
    access: public
    reading: read-part
  - title: Electrical Installation Guide, maximum voltage drop
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Maximum_voltage_drop
    date: null
    access: public
    reading: read
  - title: ElektroSpicker on cable sizing, reporting DIN VDE 0298-4 and 0100-430 in German
    publisher: ABB
    link: https://library.e.abb.com/public/6983e9b09999403e8fc73a64422e87cd/9AKK107991A7511_Rev_C_16_Kabel_und_Leitungsdimensionierung_DE_ElektroSpicker_032021.pdf
    date: "2021-03"
    access: public
    reading: read
---

# Voltage drop

Cable has resistance, so the voltage at the far end is lower than at the start. The app works out that loss for the whole way there and back, and compares it with a limit for that kind of circuit.

```formula
ΔV = I × (2 × L × r + Rc) / 1000
```

`I` is the current in amperes, `L` the one-way length in metres, `r` the cable's resistance in mΩ per metre at its working temperature, and `Rc` the resistance of its connections in mΩ. The 2 counts the way there and back.

## Worked example

A circuit carries {{current}} over {{length}} of {{area}} cable. At an estimated {{temperature}} the cable has {{resistance}}, and the connections add {{contacts}}.

```formula
ΔV = {{current}} × (2 × {{length}} × {{resistance}} + {{contacts}}) / 1000 = {{drop}}
```

The limit for this circuit is {{limit}}.

## Why it matters

Too much drop makes a compressor stop and restart, a charger undercharge, or an inverter cut out early. It's mostly a matter of how well things work. A cable can pass this test and still be too thin for its current, which is a separate test.

## Where the limits come from

The sources disagree, and the app shows which one it used.

- Victron advises 2.5 % of nominal, so 0.3 V at 12 V, and says opinions vary. Its own tables go past that, reaching 3.1 % on a 12 V inverter at 5 m.
- EN 1648-2 and IEC 60364-7-721 carry informative graphs at 0.8 V for fixed wiring and 0.3 V for battery cables, at 12 V. The clause on voltage drop itself wasn't read, and it may say more.
- A withdrawn marine standard allows 10 %, and 3 % for equipment that matters for safety.
- For 230 V, 3 % and 5 % are reported for a public supply.

## What the app assumes

| Circuit | Limit at 12 V | At 24 V | At 48 V |
| --- | --- | --- | --- |
| Battery, charging, critical | 0.3 V | 0.6 V | 1.2 V |
| General loads, DC-DC input | 0.8 V | 1.6 V | 3.2 V |
| Solar | 2.5 % of working voltage | Same | Same |
| 230 V | 3 %, and 5 % as the upper limit | | |

The 24 V and 48 V values for general loads are scaled from 12 V by the app. No European source gives them. For general loads and DC-DC inputs the 0.8 V figure sets the suggestion, and 2.5 % is shown as advice. A device's own limit always applies too.

Resistance uses maximum values for fine-stranded copper at 20 °C, raised for an estimated cable temperature. Each run counts four connections at 0.06 mΩ each. That's Victron's example figure, not a limit.

## What it doesn't cover

If the return runs through the chassis, the app can't know its resistance, so the check says not verified. A drawn length isn't enough either: see [estimated lengths](guide:estimated-lengths).

## Where to read more

- [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf), pages 9 to 13.
- [Electrical Installation Guide, maximum voltage drop](https://www.electrical-installation.org/enwiki/Maximum_voltage_drop) for 230 V.
- [EN 1648-2:2012, public preview of a superseded edition](https://cdn.standards.iteh.ai/samples/32406/3bb723d55d6e4bef909692d1849d35be/SIST-EN-1648-2-2012-EN-.pdf) shows the annex titles.
