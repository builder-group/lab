---
id: design-current
title: Design current
summary: The current a cable has to carry for a long time, chosen for the worst moment and not the average one.
group: Electrical basics
related:
  - current-and-power
  - current-capacity
  - voltage-drop
  - inverters
  - alternator
  - solar
placeholders:
  power:
    label: Continuous power
    value: 430
    unit: W
    working: power
  efficiency:
    label: Efficiency
    value: 0.88
    unit: null
    working: efficiency
  lowVoltage:
    label: Lowest voltage
    value: 10
    unit: V
    working: lowest voltage
  designCurrent:
    label: Design current
    value: 48.9
    unit: A
    working: design current
  nominal:
    label: System voltage
    value: 12
    unit: V
    working: system voltage
  dropCurrent:
    label: Current for voltage drop
    value: 40.7
    unit: A
    working: current for voltage drop
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Orion-Tr Smart installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/installation.html
    date: null
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 datasheet
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Datasheet-SmartSolar-charge-controller-MPPT-100-30-&-100-50-EN.pdf
    date: null
    access: public
    reading: read
  - title: MultiPlus-II 230 V manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German
    publisher: TÜV Media
    link: https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf
    date: "2025-08-11"
    access: public
    reading: read-part
  - title: ISO 10133:2012, withdrawn marine standard, public preview of clauses 1 to 9
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/45867/0dceabde692c42a2abe7f580f3b099ff/ISO-10133-2012.pdf
    date: "2012"
    access: public
    reading: read-part
---

# Design current

The design current is the most current a cable will carry for a long time. A constant-power device pulls more amps as the battery runs down, so the app sizes for the lowest voltage and not the nominal one.

```formula
Ib = P / (η × Vmin)
```

`P` is the highest continuous power the maker publishes, `η` the efficiency, and `Vmin` the lowest voltage the device still runs at. The voltage drop test uses a second figure, with the nominal voltage in place of `Vmin`.

## Worked example

A DC-DC charger takes {{power}} at {{efficiency}} efficiency and keeps running down to {{lowVoltage}}.

```formula
Ib = {{power}} / ({{efficiency}} × {{lowVoltage}}) = {{designCurrent}}
```

At the nominal {{nominal}} the same device draws {{dropCurrent}}. That's the figure the voltage drop test uses.

## By circuit type

| Circuit | What the app uses for heating |
| --- | --- |
| Plain DC load | The current on its nameplate |
| Constant-power load or DC-DC input | Power over efficiency and lowest voltage |
| Inverter, DC side | Continuous watts over efficiency and cut-off voltage |
| Mains charger, MPPT battery side, DC-DC output | The rated output current |
| Solar side of an MPPT | Short-circuit current times strings, see [solar](guide:solar) |
| One string of a parallel battery bank | The bank current divided by strings |
| Feeder to a fuse panel | The sum of its branches, with no discount |

## What the app assumes

- If the efficiency is unknown, it assumes 85 %. This is the app's own choice. No public default exists, and assuming 100 % would understate the current.
- If the lowest voltage is unknown, it assumes 75 % of nominal, which is 9, 18 or 36 V. That figure comes from a withdrawn marine standard, not a German source.
- A feeder gets no allowance for loads not running at once, because no public figure for vans was found. You can override it, and the override shows as an assumption.

## What it doesn't cover

A device's surge is not part of the design current. Surge matters for the fuse, and most makers don't say how long it lasts.

## Where to read more

[Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) works through this method around page 9.
