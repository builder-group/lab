---
id: accumulators
title: Accumulators
summary: An accumulator smooths pressure and stops a pump cycling, but it stores far less water than its size suggests.
group: Water
related:
  - pumps
  - worst-pressure
placeholders:
  on:
    label: Cut-in pressure
    value: 1.4
    unit: bar
  off:
    label: Cut-off pressure
    value: 2.8
    unit: bar
  ceiling:
    label: Stored share, ceiling
    value: 37
    unit: percent
sources:
  - title: 182 accumulator manual 911-731
    publisher: SHURflo
    link: https://cdn.shopify.com/s/files/1/0582/1644/8061/files/911-731.pdf
    date: null
    access: public
    reading: read
  - title: 181-201 accumulator manual
    publisher: SHURflo
    link: https://images.kleen-ritecorp.com/Documents/Manuals/SHURflo/SF181201/Shurflo%20181-201%20Butyl%20Accumulator%20Tank%20Manual%202002.pdf
    date: "2002"
    access: public
    reading: read
  - title: Trail King II manual 911-1038, for the 4029 and 4009 series
    publisher: SHURflo
    link: https://cdn.shopify.com/s/files/1/2528/9006/files/8000040_manual.pdf
    date: null
    access: public
    reading: read
---

# Accumulators

An accumulator is a small tank with an air cushion on the pressure side of the pump. It stops the pump switching on and off rapidly at low flow. Set the air pressure to the pump's cut-in pressure, with the pump off and a tap open.

```formula
Stored share, at most = 1 − (P on + 1) / (P off + 1)
```

Pressures are in bar above atmosphere. The result is an upper limit from the gas law.

## Worked example

Pre-charged to {{on}}, between {{on}} and {{off}}, the limit is {{ceiling}} of its volume. SHURflo's own figures are much lower: about 15 % on the 181-201, and 60 to 120 ml of 620 ml on the 182. Why they fall short isn't stated. So use the maker's figure, and treat the sum as a ceiling.

## When you need one

SHURflo defines rapid cycling as an off time under 2 seconds at low flow, and says by-pass pumps need no accumulator. That statement names the 4009 series, so don't assume it for all by-pass pumps.

## What the app checks

It compares pre-charge with the pump's restart pressure, using the part's data, and warns if they differ. Too much pre-charge stores less water.

## What it doesn't cover

Pre-charge drifts, so check it with a gauge. Don't let one freeze.

## Where to read more

[182 accumulator manual 911-731](https://cdn.shopify.com/s/files/1/0582/1644/8061/files/911-731.pdf)
