---
id: fuse-families
title: Fuse families
summary: Fuses differ in the voltage they handle, the fault current they can stop, and whether they protect against overload at all.
group: Fuses
related:
  - interrupt-rating
  - fuse-coordination
  - fuse-placement
  - system-voltage
sources:
  - title: Quick guide to fuse types, retailer copy
    publisher: Blue Sea Systems
    link: https://theboatwarehouse.com.au/content/blue-sea-systems/blue-sea-systems-guide-to-fuse-types.pdf
    date: null
    access: public
    reading: read
  - title: Littelfuse 298 MEGA fuse datasheet, distributor copy
    publisher: Littelfuse
    link: https://www.enika.cz/data/files/produkty/komponenty/jisteni/298.pdf
    date: null
    access: public
    reading: read
  - title: Bussmann JJN-300 Class T specification, distributor copy
    publisher: Eaton
    link: https://www.master-instruments.com.au/file/68006/1/Bussmann-JJN-300%20CLASS%20T.pdf
    date: null
    access: public
    reading: read
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Electrical Installation Guide, practical values for a protective scheme
    publisher: Schneider Electric
    link: https://www.electrical-installation.org/enwiki/Practical_values_for_a_protective_scheme
    date: null
    access: public
    reading: read
---

# Fuse families

A fuse has three limits beyond its rating: the highest voltage it can handle, the largest fault current it can stop, and how it behaves on a small overload. Check all three for your system.

## The common families

| Family | Highest DC voltage | Stops up to | Note |
| --- | --- | --- | --- |
| Blade, Mini, MAXI | 32 V | 1000 A | Everyday branches |
| MIDI, 32 V | 32 V | 1000 to 5000 A by source | Above 125 A, short circuit only |
| MEGA, 32 V | 32 V | 2000 A | From 300 A, short circuit only |
| MRBF | 58 V | 10000 A at 14 V, 5000 A at 32 V, 2000 A at 58 V | Terminal mounted |
| ANL | 32 to 80 V by maker | 2700 to 6000 A by source | Sources disagree |
| Class T | 160 V | 20 kA | Fast, with no intentional delay |
| NH gG | 250 to 440 V by maker | 25 kA reported | Larger body |

These are read from makers' sheets and guides, and each part in the catalog carries its own figures.

## Why it matters

**Voltage.** A fuse's voltage must be at or above the highest voltage in the circuit, which is the charge voltage and not the nominal one. A 48 V Victron system reaches 57.6 V, which leaves 58 V fuses 0.4 V to spare and rules out 32 V ones.

**Short circuit only.** MEGA fuses from 300 A and MIDI fuses above 125 A aren't meant to protect against overload. Using one as the only protection is an error, because a long overload may never open it.

**Speed.** Inverters and motors want slow types, as Victron advises. The fuses that stop the largest fault currents, like Class T, are fast. For the first fuse on a lithium bank, the app puts fault current first, and marks surge as not verified.

## Where sources differ

- **MIDI** at 32 V: 1000 A on an older Littelfuse sheet, 2000 A from a distributor, 5000 A from Blue Sea.
- **ANL**: 2700 A DC from Bussmann, 6000 A at 32 V from Blue Sea, 6000 A at 80 V in Victron's book.
- **Class T**: Victron's book lists Eaton at 160 V and 200 kA. Eaton's own sheet gives 200 kA at 300 V AC and 20 kA at 160 V DC. The app uses Eaton's.

For a generic family with no named part, the app uses the lowest figure at or above the system voltage.

## What it doesn't cover

Below 30 A at 48 V, the public options found are Class T from 15 A or a DC breaker rated above 57.6 V. 58 V blade fuses exist, but no datasheet was read. Some DC breakers are polarised, so their wiring direction matters.

## Where to read more

[Quick guide to fuse types, retailer copy](https://theboatwarehouse.com.au/content/blue-sea-systems/blue-sea-systems-guide-to-fuse-types.pdf) compares families, and [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) explains selection from page 34.
