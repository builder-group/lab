---
id: inverters
title: Inverters and low-voltage cut-off
summary: An inverter draws its highest current just before it switches off on a low battery, so the cable is sized for that moment.
group: Batteries and devices
related:
  - design-current
  - cable-sizing
  - fuse-families
  - shore-power
placeholders:
  power:
    label: Continuous power
    value: 2400
    unit: W
  efficiency:
    label: Efficiency
    value: 0.94
    unit: null
  cutOff:
    label: Cut-off voltage
    value: 19
    unit: V
  designCurrent:
    label: Design current
    value: 134.4
    unit: A
  nominal:
    label: System voltage
    value: 24
    unit: V
  dropCurrent:
    label: Current for voltage drop
    value: 106.4
    unit: A
  peak:
    label: Peak power
    value: 5500
    unit: W
  peakCurrent:
    label: Peak current
    value: 308
    unit: A
sources:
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
---

# Inverters and low-voltage cut-off

An inverter keeps its output power steady, so as the battery falls, it pulls more amps. The most current flows just before it switches off.

```formula
Ib = Pcont / (η × Vcut)
```

`Pcont` is continuous power in watts, `η` the efficiency and `Vcut` the low-voltage cut-off.

## Worked example

A 3000 VA inverter on 24 V makes {{power}} continuously at 25 °C, with {{efficiency}} efficiency, and cuts off at {{cutOff}}.

```formula
Ib = {{power}} / ({{efficiency}} × {{cutOff}}) = {{designCurrent}}
```

At the nominal {{nominal}} the current is {{dropCurrent}}, which is what the voltage drop test uses. Peak power of {{peak}} at cut-off gives {{peakCurrent}}. That's used for the fuse and not for heating.

## Watts, not VA

VA and continuous watts aren't the same: this 3000 VA inverter makes {{power}} at 25 °C. The app uses the highest watt figure the maker publishes, because a cable can sit somewhere hotter than the inverter. If only VA is known, it uses that and flags it.

## Why it matters

Too much voltage drop brings the cut-off forward at peak load, and ripple rises with drop. Victron says ripple shortens battery and inverter life.

## Where sources differ

Victron's fuse and cable tables are recommendations, and its manual says local rules apply. For this inverter it lists 50 mm² with 300 A up to 5 m. The app suggests 70 mm² with 200 A in the same conditions, from the [coordination rule](guide:fuse-coordination), and shows Victron's pair next to it. The 200 A fuse may open sooner on surge. Victron's own pair fails only the coordination test, and a fuse smaller than the table is fine for the cable.

The app flags a fuse above the maker's table or a cable below it. It doesn't flag every difference.

## What the app assumes

Maximum efficiency is used where full-load efficiency isn't stated, which understates current slightly. Peak duration isn't published, so the surge check is usually not verified. If efficiency is unknown it assumes 85 %.

## What it doesn't cover

An inverter's lower power when hot isn't checked. AC-side protection is in [230 V in a vehicle](guide:shore-power). No public clause on inverters in VDE 0100-721 could be read.

## Where to read more

[MultiPlus-II 230 V manual](https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf) sections 4.3 and 7. [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) pages 11 to 13.
