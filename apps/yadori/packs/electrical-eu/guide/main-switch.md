---
id: main-switch
title: Main switch
summary: A main isolating switch lets you cut the installation, and the current German standard asks for one per independent installation.
group: Batteries and devices
related:
  - shore-power
  - fuse-placement
  - law-germany
sources:
  - title: DIN VDE 0100-721, publisher description, in German
    publisher: VDE Verlag
    link: https://vde-verlag.de/standards/0100540/din-vde-0100-721-vde-0100-721-2019-10.html
    date: "2019-10"
    access: paid
    reading: read-part
  - title: DIN VDE 0100-721, shop entry, in German
    publisher: DIN Media
    link: https://www.dinmedia.de/de/norm/din-vde-0100-721/310450194
    date: "2019-10"
    access: paid
    reading: read-part
  - title: Electrical installations in caravan parks, caravans and motor caravans, UK
    publisher: IET Wiring Matters
    link: https://electrical.theiet.org/media/1187/electrical-installations-in-caravan-camping-parks-caravans-and-motor-caravans.pdf
    date: null
    access: public
    reading: read
  - title: Series 187 thermal circuit breaker sheet, third-party copy
    publisher: Cooper Bussmann
    link: https://plaisance-pratique.com/IMG/pdf/BUS_Tns_Series_187_MRCB.pdf
    date: null
    access: public
    reading: read
---

# Main switch

A main switch lets you cut an installation off from its source quickly. The 2019 edition of DIN VDE 0100-721 asks for one per independent installation, breaking all live conductors and easy to reach, as the publisher's summary says.

## Why it matters

You want one obvious place to cut the power in a fault, or while you work on the system.

## What the app does

It reports a battery that feeds an installation with no main switch on the way, as a warning. This comes from a publisher's summary and not the clause itself, because the standard is paid, so whether it reaches a 12 V battery isn't known. Victron's Wiring Unlimited says an isolator may not even be necessary. A UK article on the same European document also mentions a notice at the isolator.

A breaker whose part says it can be switched by hand counts as the switch, and one whose part doesn't say answers not verified. A switch in the negative counts too, as it opens the same loop. The vehicle's own starter battery is left out, since the standard is about the living installation and not the vehicle's circuits.

## What it doesn't cover

Where it should be, what rating it needs and whether it must break the negative too. Check a switch's current and voltage rating against your system. A breaker can act as a switch, but its rating and fault current still need checking. The common 187 type is rated 48 V DC, which is below a 48 V system's 57.6 V charge voltage, so the app doesn't suggest it there unless its maker confirms.

## Where to read more

[DIN VDE 0100-721, publisher description, in German](https://vde-verlag.de/standards/0100540/din-vde-0100-721-vde-0100-721-2019-10.html) lists the changes in 2019.
