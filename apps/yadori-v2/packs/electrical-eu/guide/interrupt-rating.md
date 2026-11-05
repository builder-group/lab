---
id: interrupt-rating
title: Interrupt rating
summary: The largest fault current a fuse can stop without failing, which has to reach what the battery can deliver.
group: Fuses
related:
  - short-circuit
  - fuse-families
  - lithium-bms
  - not-verified
placeholders:
  isc:
    label: Short-circuit current
    value: 2100
    unit: A
    working: fault current
  interrupt:
    label: Interrupt rating
    value: 2000
    unit: A
    working: interrupt rating
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
  - title: Quick guide to fuse types, retailer copy
    publisher: Blue Sea Systems
    link: https://theboatwarehouse.com.au/content/blue-sea-systems/blue-sea-systems-guide-to-fuse-types.pdf
    date: null
    access: public
    reading: read
  - title: Bussmann JJN-300 Class T specification, distributor copy
    publisher: Eaton
    link: https://www.master-instruments.com.au/file/68006/1/Bussmann-JJN-300%20CLASS%20T.pdf
    date: null
    access: public
    reading: read
  - title: Calculating LiFePO4 short circuit current, private author, US marine view
    publisher: Marine How To
    link: https://marinehowto.com/calculating-lifepo4-short-circuit-current/
    date: null
    access: public
    reading: read
  - title: BG-121000NB 12 V 100 Ah AGM battery sheet, distributor copy
    publisher: SIC Components
    link: https://datasheet.sic-components.com/bg-121000nb-technical-specification-sheet.pdf
    date: null
    access: public
    reading: read
---

# Interrupt rating

When a battery is shorted, the current can reach thousands of amps. A fuse only stops that if it's built for it. Above its interrupt rating, it can fail catastrophically.

```formula
Interrupt rating ≥ Isc
```

`Isc` is the [short-circuit current](guide:short-circuit) the bank can deliver at that point. Victron calls this mandatory for at least one fuse in a lithium DC line.

## Worked example

A 100 Ah AGM battery with a published {{isc}}, and a fuse rated to stop {{interrupt}}. The fuse falls short. MRBF and Class T fuses both reach this, and the 32 V MEGA doesn't, though it's a good fit in many other places.

## Why it often says not verified

Most lithium battery makers don't publish a short-circuit current. The app won't invent one, so the check says not verified. It doesn't mean the fuse is wrong. [Short-circuit current](guide:short-circuit) explains why.

## What the app assumes

- `Isc` counts only if the part has a published value, or you enter a measured internal resistance, shown as your data.
- A path passes if any fuse in series can stop the current. That's Victron's "at least one fuse". The app marks the smaller one as backed up, and says the cascade isn't tested. No test evidence was found on how an under-rated branch fuse behaves when a larger one upstream clears.
- For lithium with unknown `Isc`, the app suggests Class T or NH for the first device on the bank, following Victron. That's guidance. It doesn't claim 20 kA is enough for a large parallel bank, where theory can reach beyond it.

## What it doesn't cover

Class T ratings are published at 160 V DC. No public rating at 12 or 24 V was found. Lower voltage should make the job easier, but no test confirms that.

## Where to read more

[Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) pages 36 and 37 list ratings by product line and voltage.
