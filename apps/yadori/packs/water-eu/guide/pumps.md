---
id: pumps
title: Pump flow and pressure
summary: A pump gives less flow as the pressure rises, and the real flow is where its curve meets the losses in your hoses.
group: Water
related:
  - worst-pressure
  - hose-size
  - accumulators
  - check-valves
placeholders:
  height:
    label: Height
    value: 1
    unit: m
  pressure:
    label: Pressure for that height
    value: 0.098
    unit: bar
sources:
  - title: Trail King 7 product sheet 2095-204-112
    publisher: SHURflo
    link: https://shurflo.eu/wp-content/uploads/2023/03/shurflo2095_204_412.pdf
    date: "2001-08"
    access: public
    reading: read
  - title: 4009-101-A65 pump data sheet
    publisher: SHURflo
    link: https://www.pentair.com/content/dam/extranet/web/nam/shurflo/data-sheets/pds-4009-101-A65.pdf
    date: null
    access: public
    reading: read
  - title: Trail King II manual 911-1038, for the 4029 and 4009 series
    publisher: SHURflo
    link: https://cdn.shopify.com/s/files/1/2528/9006/files/8000040_manual.pdf
    date: null
    access: public
    reading: read
---

# Pump flow and pressure

A pump's rated flow is only for an open outlet with no resistance. As pressure rises, flow falls. What you get at a tap is where the pump's curve meets the height to lift and the losses in your hoses.

```formula
Pressure for height = 0.098 bar per metre
```

## Worked example

From SHURflo's sheet for one Trail King 7, a sheet dated August 2001:

| Pressure | Flow | Current at 12 V |
| --- | --- | --- |
| 0 bar | 7.0 l/min | 1.5 A |
| 0.7 bar | 5.6 l/min | 2.5 A |
| 1.4 bar | 4.7 l/min | 3.3 A |

A tap {{height}} above the pump uses {{pressure}} for height alone.

## How makers' figures compare

- **Prime height.** The most a pump can lift when dry: 2.7 m for this Trail King 7, and 1.82 m for the 4009-101-A65.
- **Distance from the tank.** The Trail King II manual recommends within 1.8 m for best performance. That's advice, not a limit.
- **Pipe at the pump.** The 4029 and 4009 series ask for at least 13 mm inside. That rules out 10 mm hose at the pump, for those series only. Whether it applies to the Trail King 7 wasn't established.
- **Strainer.** Required on the Trail King II, 50 mesh, or the warranty is void.
- **Flexible hose.** At least 0.5 m on both ports of those pumps, to reduce noise. Not a safety limit.
- **Liquid and inlet.** Up to 54 °C of liquid and 2.1 bar at the inlet on this Trail King 7.

Check your pump's own sheet. Each limit lives on its part.

## What the app does

It compares your pump's data with these limits, part by part, and warns when one isn't met. Missing data gives not verified. It doesn't give a flow figure at each tap. That needs fitting losses no maker publishes.

## Where to read more

- [Trail King 7 product sheet 2095-204-112](https://shurflo.eu/wp-content/uploads/2023/03/shurflo2095_204_412.pdf)
- [Trail King II manual 911-1038, for the 4029 and 4009 series](https://cdn.shopify.com/s/files/1/2528/9006/files/8000040_manual.pdf)
