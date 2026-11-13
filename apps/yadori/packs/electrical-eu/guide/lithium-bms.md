---
id: lithium-bms
title: BMS requirements for lithium
summary: A lithium battery needs something that can stop charge and load, and the rules depend on the battery's design.
group: Batteries and devices
related:
  - battery-banks
  - alternator
  - short-circuit
  - law-germany
sources:
  - title: Lithium Smart battery manual, rev 21
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Lithium_Battery_Smart/15958-Manual_Lithium_Smart_Battery-pdf-en.pdf
    date: null
    access: public
    reading: read
  - title: 12.8 and 25.6 V Lithium Smart datasheet
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Datasheet-12,8-&-25,6-Volt-Lithium-Iron-Phosphate-Batteries-Smart-EN.pdf
    date: null
    access: public
    reading: read
  - title: Smart BMS CL 12/100 manual
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Smart_BMS_CL_12-100/28949-Smart_BMS_-_Manual-en.pdf
    date: null
    access: public
    reading: read
  - title: Crafter body builder guideline, electrical chapter, in German
    publisher: Volkswagen
    link: https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf
    date: "2024-11"
    access: public
    reading: read-part
  - title: TÜV-Verband Merkblatt FZMO 769, free sample of pages 1 to 5, in German
    publisher: TÜV Media
    link: https://tuev-media.de/media/pdf/d8/68/36/Leseprobe_MB-FZMO-769_2025-08-11.pdf
    date: "2025-08-11"
    access: public
    reading: read-part
  - title: Calculating LiFePO4 short circuit current, private author, US marine view
    publisher: Marine How To
    link: https://marinehowto.com/calculating-lifepo4-short-circuit-current/
    date: null
    access: public
    reading: read
---

# BMS requirements for lithium

Lithium iron phosphate cells must stay within limits on voltage and temperature. A battery management system, or BMS, watches them and must be able to stop charging and stop the loads.

## Why it matters

Cells can be damaged by overcharging, deep discharge or charging below freezing. A BMS is what prevents that. It isn't a fuse. A BMS trip figure doesn't tell you the fault current, and it doesn't replace a fuse: see [short-circuit current](guide:short-circuit).

## What Victron asks of its Smart batteries

These batteries have no internal BMS, so they need an external one. Don't assume the same for a battery with its own BMS. Check its manual.

- Charge only from +5 to +50 °C. Discharge from −20 to +50 °C.
- 20 mm clear on all four sides, not terminals down, secured against a crash, in a dry indoor place.
- A continuous discharge of at most 1C is recommended, with a higher limit by model.
- Usable capacity falls in the cold, to about 80 % at 0 °C and 50 % at −20 °C.

## What a vehicle maker can ask

On a VW Crafter, lithium needs a monitored second battery option, a DC-DC charger in place of a relay, and a networked battery. Non-networked lithium isn't allowed, and none in the engine bay. Other makers' rules weren't read.

## What the app does

It reports a lithium battery with no required device on its path, and applies a part's own limits when the part has them. When the charge inhibit path can't be determined, it says not verified. Whether a BMS really cuts the alternator's path is disputed in what was read.

## What it doesn't cover

No German document on lithium house batteries in vans was found from CIVD, VDE, DGUV, ZDK or DEKRA. TÜV Merkblatt 769 has a section on energy storage, section 3.4, which is paid and unread. That's a gap in the sources, not proof of absence.

## Where to read more

[Lithium Smart battery manual, rev 21](https://www.victronenergy.com/upload/documents/Lithium_Battery_Smart/15958-Manual_Lithium_Smart_Battery-pdf-en.pdf) for Victron's rules. [Crafter body builder guideline, electrical chapter, in German](https://umbauportal.volkswagen-nutzfahrzeuge.ch/download/Technische%20Informationen/Aufbaurichtlinien/Crafter/Aufbaurichtlinie-Crafter-DE-48-2024.pdf) for one vehicle's rules.
