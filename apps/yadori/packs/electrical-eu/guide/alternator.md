---
id: alternator
title: DC-DC chargers and alternators
summary: A DC-DC charger draws more than it delivers, and an alternator can overheat when a lithium battery asks for everything.
group: Batteries and devices
related:
  - design-current
  - lithium-bms
  - fuse-margin
  - voltage-drop
placeholders:
  power:
    label: Output power
    value: 430
    unit: W
  efficiency:
    label: Efficiency
    value: 0.88
    unit: null
  lowVoltage:
    label: Lowest input voltage
    value: 10
    unit: V
  current:
    label: Input current
    value: 48.9
    unit: A
sources:
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
  - title: Orion-Tr Smart installation chapter
    publisher: Victron Energy
    link: https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/installation.html
    date: null
    access: public
    reading: read
  - title: Statement on the VCC 1212-30 booster, in German
    publisher: Votronic
    link: https://www.votronic.de/wp-content/uploads/2024/03/Statement-VCC_1212-30_2024.pdf
    date: "2024-04"
    access: public
    reading: read
  - title: Smart BMS CL 12/100 manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Smart_BMS_CL_12-100/28949-Smart_BMS_-_Manual-en.pdf
    date: null
    access: public
    reading: read
  - title: Van manual and drawing, Smart BMS CL 12/100 with MultiPlus, US 120 V version
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/US-Van-Manual-&-Drawing-Smart-BMS-CL12_100-MultiPlus-3kVA-12V-120V-60Hz.pdf
    date: null
    access: public
    reading: read
  - title: ISO 10133:2012, withdrawn marine standard, public preview of clauses 1 to 9
    publisher: iTeh Standards
    link: https://cdn.standards.iteh.ai/samples/45867/0dceabde692c42a2abe7f580f3b099ff/ISO-10133-2012.pdf
    date: "2012"
    access: public
    reading: read-part
---

# DC-DC chargers and alternators

A DC-DC charger takes power from the vehicle and charges the house battery. It draws more current than it delivers, and more again when the starter side voltage sags.

```formula
Iin = Pout / (η × Vin)
```

## Worked example

A charger delivers {{power}} at {{efficiency}} efficiency, from an input that can sag to {{lowVoltage}}. It can draw {{current}}. A weak cable makes things worse: the voltage falls, the control raises the current, and an internal fuse can blow. Votronic names this failure, and has limited input current on one model since 2020.

## Why alternators need care

Lithium batteries accept all the current an alternator can give. Victron warns that most 12 V alternators overheat and fail at full output for more than 5 minutes. So a lithium bank needs a current-limiting device between it and the alternator, and the app warns if it finds none.

Victron's BMS manual says its unit limits to about 90 % of the fuse rating. The drawing for the same product shows an 80 A fuse giving about 60 A, which is 75 %. So take the figure from your own device.

## What a vehicle maker can ask

For a VW Crafter:

- A second battery only through a separation relay and fuse, and lithium through a DC-DC charger.
- Different continuous limits by option: 60 A on some, 200 A on another, and a charge balance that stays positive with a suitable alternator.
- No tapping into existing wires or used fuses.

Mercedes and Fiat guides couldn't be read. A body builder's guide applies to your vehicle, and TÜV's inspector note tells converters to follow it.

## What the app assumes

The DC-DC input counts as a general load for voltage drop: 0.8 V at 12 V for the suggestion, with 2.5 % shown as advice. Makers' tables work at about this figure. Votronic's cable table comes out at 0.8 V.

## What it doesn't cover

The alternator's spare current, which you rarely know. Vehicle-side wiring gets no suggestion: for an alternator cable the figures differ strongly, with VW allowing 50 mm² for up to 240 A with its own cable and routing. A withdrawn marine standard also exempts short sheathed alternator cables from overcurrent protection. The app doesn't apply that.

## Where to read more

[Crafter body builder guideline, electrical chapter, in German](https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf) pages 104 to 108. [Orion-Tr Smart installation chapter](https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/installation.html) for a maker's table.
