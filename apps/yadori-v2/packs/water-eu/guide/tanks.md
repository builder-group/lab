---
id: tanks
title: Tanks and water weight
summary: Water weighs about 1 kg per litre, and no public rule says how big a tank should be.
group: Water
related:
  - venting
  - drains
  - grey-water
  - potable
placeholders:
  capacity:
    label: Capacity
    value: 100
    unit: L
  mass:
    label: Mass
    value: 100
    unit: kg
  use:
    label: Use per person per day
    value: 10
    unit: L
  people:
    label: People
    value: 2
    unit: null
  days:
    label: Days
    value: 5
    unit: null
sources:
  - title: DIN EN 1646-1, shop entry and contents
    publisher: DIN Media
    link: https://www.dinmedia.de/de/norm/din-en-1646-1/397051637
    date: "2026-03"
    access: paid
    reading: read-part
---

# Tanks and water weight

A litre of water weighs about a kilogram. A full tank is real payload, and it moves the vehicle's weight forward or back.

```formula
Mass ≈ litres × 1 kg
Days = capacity / (use per person × people)
```

## Worked example

A {{capacity}} tank adds about {{mass}}. At {{use}} per person per day for {{people}} people, it lasts {{days}} days. The use is your own figure.

## How big

No public rule for sizing fresh or grey tanks was found. EN 1646-1 has sections on tanks. They're paid and unread. So this is arithmetic from your own inputs, and the app doesn't call any size right or wrong.

## What the app checks

It shows the mass of a tank with known capacity. Weight distribution and your permitted axle load aren't checked.

## Where to read more

[DIN EN 1646-1, shop entry and contents](https://www.dinmedia.de/de/norm/din-en-1646-1/397051637)
