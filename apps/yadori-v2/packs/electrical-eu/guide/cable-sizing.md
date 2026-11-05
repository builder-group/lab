---
id: cable-sizing
title: How a cable size is chosen
summary: Each test asks for a size, the largest wins, and the app names the test that decided.
group: Cables
related:
  - current-capacity
  - voltage-drop
  - fuse-coordination
  - short-circuit-withstand
  - far-end-fault
  - device-minimum
  - cable-types
placeholders:
  current:
    label: Design current
    value: 30
    unit: A
    working: design current
  length:
    label: One-way length
    value: 1.5
    unit: m
    working: one-way length
  fuse:
    label: Fuse rating
    value: 40
    unit: A
    working: fuse
  currentSize:
    label: Size for current capacity
    value: 6
    unit: mm2
    working: size for current
  dropSize:
    label: Size for voltage drop
    value: 6
    unit: mm2
    working: size for voltage drop
  fuseSize:
    label: Size for fuse coordination
    value: 10
    unit: mm2
    working: suggested size
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Electrical Installation Guide, sizing and protection of conductors
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Sizing_and_protection_of_conductors
    date: null
    access: public
    reading: read
  - title: Electrical Installation Guide, conductors in parallel
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Conductors_in_parallel
    date: null
    access: public
    reading: read
  - title: SmartSolar MPPT 100/30 and 100/50 installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/installation.html
    date: null
    access: public
    reading: read
  - title: MultiPlus-II 230 V manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/MultiPlus-II_230V/32424-MultiPlus-II___Quattro-II-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
---

# How a cable size is chosen

A cable has to pass several tests, and each one asks for a size on its own. The app takes the largest and tells you which test decided. If a test can't run, it says so.

```formula
Size = largest of all the tests
```

## The tests

| Test | The question it asks |
| --- | --- |
| [Current capacity](guide:current-capacity) | Will the cable overheat? |
| [Voltage drop](guide:voltage-drop) | How much voltage is lost on the way? |
| [Fuse coordination](guide:fuse-coordination) | Will the fuse open before the cable gets too hot? |
| [Short-circuit withstand](guide:short-circuit-withstand) | Does the cable survive until the fuse opens? |
| [Far-end fault](guide:far-end-fault) | Does a short at the far end open the fuse quickly? |
| [Device minimum](guide:device-minimum) | What does the device's maker ask for? |

The terminal limit works the other way: it's the largest cable the device's terminal takes.

## Worked example

A solar charge controller's battery cable on 24 V: {{current}}, {{length}}, a {{fuse}} fuse, cable rated 70 °C clipped to a panel at 40 °C.

| Test | Asks for |
| --- | --- |
| Current capacity | {{currentSize}} |
| Voltage drop | {{dropSize}} |
| Fuse coordination | {{fuseSize}} |

The suggestion is {{fuseSize}}, and fuse coordination decided. With 90 °C cable the same run needs only 6 mm², because hot air costs that cable less.

## Two sizes

The app can show a suggested size and a minimum size. The suggested size meets every target. The minimum passes the current and fuse tests and the upper voltage drop limit, with more voltage lost. They differ only when voltage drop decides. Thicker costs more and weighs more, so the choice is yours.

## When the sources disagree

The app applies the stricter rule and shows the maker's pair beside it. The clearest case is the MultiPlus-II 24/3000: Victron's manual recommends 50 mm² with a 300 A fuse, while the highest continuous rating found for 50 mm² is 285 A, for welding cable in free air at 25 °C. With 90 °C cable in free air at 40 °C the app suggests 70 mm² and 200 A. Victron's manual calls its table a recommendation and says local rules apply. Victron also writes that a fuse has to suit the lower of the consumer and the cable.

## Two cables side by side

Above 120 mm², or when a terminal won't take the size, the app offers two equal cables in parallel. They must have the same size, length and material. If one is damaged, the other can overheat below the fuse rating, so the app flags it. Some rules want each cable fused or able to carry the full load.

## What it doesn't cover

Vehicle-side wiring gets no suggestion, because each base vehicle has its own rules. The workmanship of crimps and terminals is also out of reach.

## Where to read more

[Electrical Installation Guide, sizing and protection of conductors](https://www.electrical-installation.org/enwiki/Sizing_and_protection_of_conductors) explains the same logic for buildings, and [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) for DC.
