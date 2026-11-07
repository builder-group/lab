---
id: polarity
title: Reversed polarity
summary: A device connected the wrong way round can be damaged, and the app reports it when the drawing shows it.
group: 230 V and earthing
related:
  - short-circuit
  - shunts
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: BMV and SmartShunt manual, rev 20
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/BMV-712_Smart/9172-Manual_BMV_and_SmartShunt-pdf-en.pdf
    date: "2026-10"
    access: public
    reading: read
---

# Reversed polarity

DC devices have a positive and a negative. When your drawing connects a source to a device the wrong way round, the app reports the voltage it would see in reverse. This is plain circuit logic and doesn't rest on any standard.

## Why it matters

A reversed connection can damage a device. Some breakers and shunts have a direction too, so it's not only about the obvious loads.

## What the app assumes

It reads polarity from each port. If a port has no stated polarity, it can't compare them, and says not verified.

## What it doesn't cover

Only what's drawn. Label your cables, and measure with a meter before connecting.

## Where to read more

[Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) page 34 notes that some breakers are polarised.
