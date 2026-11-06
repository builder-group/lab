---
id: shunts
title: Shunts and where they go
summary: A shunt measures all the current in and out of the battery, so everything except the battery has to connect on its far side.
group: Batteries and devices
related:
  - voltage-drop
  - earthing
  - current-and-power
placeholders:
  resistance:
    label: Shunt resistance
    value: 0.1
    unit: mOhm
  current:
    label: Current
    value: 100
    unit: A
  drop:
    label: Voltage drop
    value: 0.01
    unit: V
sources:
  - title: BMV and SmartShunt manual, rev 20
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/BMV-712_Smart/9172-Manual_BMV_and_SmartShunt-pdf-en.pdf
    date: "2026-10"
    access: public
    reading: read
  - title: SmartShunt datasheet
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Datasheet-SmartShunt-EN.pdf
    date: "2024-10"
    access: public
    reading: read
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
---

# Shunts and where they go

A shunt is a small precise resistor that a battery monitor uses to measure current. It goes in the negative, between the battery and everything else. All system negatives connect to its load side, or the monitor misses that current.

```formula
ΔV = I × Rshunt / 1000
```

## Worked example

A {{resistance}} shunt carrying {{current}} loses {{drop}}. The app counts this in [voltage drop](guide:voltage-drop) when a shunt is present.

## Why it matters

A load or charger connected straight to the battery negative bypasses the shunt. The state of charge then drifts, with no warning.

A second shunt on one branch, such as a fridge's, measures that branch and isn't the bank's monitor. The app tells them apart from the wiring: one with more on its battery side than past it, or with another shunt nearer the bank, is a branch's.

## What makers say

Victron's 500 A SmartShunt has M10 studs. One is the battery side, and all other negatives go on the load side. It's marked with a direction. Its small supply wire goes to the battery positive.

The 0.10 mΩ value is Victron's example in Wiring Unlimited, not a limit.

## What the app assumes

Shunt ports have a direction in the part data, so reversing one is visible. The app doesn't prove that every negative passes through it.

## What it doesn't cover

Other monitors may differ, so follow your own device's manual.

## Where to read more

[BMV and SmartShunt manual, rev 20](https://www.victronenergy.com/upload/documents/BMV-712_Smart/9172-Manual_BMV_and_SmartShunt-pdf-en.pdf) covers wiring, and [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) page 10 covers resistance.
