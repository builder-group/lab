---
id: hose-size
title: Hose size and what 10 mm means
summary: The number on a hose can mean the inside or the outside, and the difference changes both fit and flow.
group: Water
related:
  - fittings
  - pumps
  - worst-pressure
placeholders:
  flow:
    label: Flow
    value: 5
    unit: L/min
  length:
    label: Length
    value: 6
    unit: m
  bore:
    label: Bore
    value: 9
    unit: mm
  loss:
    label: Loss without fittings
    value: 0.18
    unit: bar
  lossFittings:
    label: Loss with fittings
    value: 0.39
    unit: bar
sources:
  - title: Technical data sheet 2057 for LLDPE tube
    publisher: John Guest
    link: https://punchout.flowtech.co.uk/storage/app/media/TECHSHEETS/TS2057.pdf
    date: "2018-04-27"
    access: public
    reading: read
  - title: Therme installation instructions, dealer copy
    publisher: Truma
    link: https://www.jacksonsleisure.com/content/pdf/truma/Therme/truma-watersystems-therme-installation-de-gb-fr-it-nl-dk-se.pdf
    date: null
    access: public
    reading: read
  - title: Combi and Combi E installation instructions, dealer copy
    publisher: Truma
    link: https://vancore.fr/wp-content/uploads/Mode-emploi-montage-Combi-Truma.pdf
    date: null
    access: public
    reading: read
  - title: Slurry Transport, chapter 3.2 on the Darcy-Weisbach friction factor, open textbook
    publisher: Miedema, LibreTexts
    link: https://eng.libretexts.org/Bookshelves/Civil_Engineering/Slurry_Transport_%28Miedema%29/03%3A_Pressure_Losses_with_Homogeneous_Liquid_Flow/3.02%3A_The_Darcy-Weisbach_Friction_Factor
    date: null
    access: public
    reading: read
---

# Hose size and what 10 mm means

"10 mm" doesn't say what it measures. A 10 mm hose has 10 mm inside. A 10 mm push-fit tube has 10 mm outside and only 7 mm inside. They don't connect to each other, and the tube has much less room for water.

## Sizes in common use

| Name | What the number measures | Inside |
| --- | --- | --- |
| 10 mm hose | Inside | 10 mm |
| 12 × 9 tube | Outside | 9 mm |
| 10 × 7 tube | Outside | 7 mm |

## Why the inside matters

```formula
Δp = (λ × L / D + K) × ρ × v² / 2
```

Pressure lost in a hose grows quickly as the bore shrinks. `L` is length, `D` the inside diameter, `v` the water's speed, `ρ` its density, `λ` a friction factor and `K` the fittings.

## Worked example

Water at 10 °C at {{flow}} through {{length}} of {{bore}} bore loses about {{loss}} in the straight hose. With a total `K` of 24 for fittings, it's {{lossFittings}}. Fittings can matter as much as the hose in a short van run.

## What the app assumes

Each port records what its size measures. If a port doesn't say, the check says not verified. The app doesn't compute this loss as a check, because no push-fit or barb maker read here publishes `K` or inside bore. Results that tight would be a guess.

## What it doesn't cover

At 2 l/min, flow in these hoses sits between smooth and rough behaviour, where the formula isn't reliable. Standard hose ratings vary widely by product, reported from 3.5 to 20 bar.

## Where to read more

[Slurry Transport, chapter 3.2 on the Darcy-Weisbach friction factor, open textbook](https://eng.libretexts.org/Bookshelves/Civil_Engineering/Slurry_Transport_%28Miedema%29/03%3A_Pressure_Losses_with_Homogeneous_Liquid_Flow/3.02%3A_The_Darcy-Weisbach_Friction_Factor) explains the method. [Technical data sheet 2057 for LLDPE tube](https://punchout.flowtech.co.uk/storage/app/media/TECHSHEETS/TS2057.pdf) gives sizes and ratings for one tube range.
