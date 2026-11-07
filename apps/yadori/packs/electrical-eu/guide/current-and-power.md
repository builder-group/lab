---
id: current-and-power
title: Current and power
summary: How watts, volts and amps relate, and why the same device draws twice the current at half the voltage.
group: Electrical basics
related:
  - design-current
  - voltage-drop
  - system-voltage
placeholders:
  power:
    label: Power
    value: 60
    unit: W
  voltage:
    label: System voltage
    value: 12
    unit: V
  current:
    label: Current
    value: 5
    unit: A
  hours:
    label: Time
    value: 5
    unit: h
  amphours:
    label: Charge used
    value: 25
    unit: Ah
sources:
  - title: Wiring Unlimited, rev 04
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf
    date: "2026-08"
    access: public
    reading: read
  - title: Energy Unlimited
    publisher: Victron Energy
    link: https://www.victronenergy.com/upload/documents/Book-Energy-Unlimited-EN.pdf
    date: null
    access: public
    reading: read
---

# Current and power

Power is what a device does, voltage is the pressure of the system, and current is what flows through the cable. Cables and fuses are sized for current, so that's the number that matters most.

```formula
I = P / V
```

`I` is the current in amperes, `P` the power in watts and `V` the voltage in volts.

## Worked example

A {{power}} device on a {{voltage}} system draws {{current}}. On twice the voltage it draws half the current, which is why large systems often use 24 V or 48 V.

For energy, multiply power by time and divide by the voltage. {{power}} for {{hours}} on {{voltage}} uses {{amphours}} from the battery.

## Why it matters

Heat in a cable and the voltage lost along it both grow with current, not with power. The same power at a low voltage needs a much thicker cable.

## What the app assumes

The app works in the units a part's data gives. A watt figure becomes a current only when the voltage is known. If the voltage is unknown, the app says so and suggests nothing.

## What it doesn't cover

The checks don't work out a daily energy budget or how long a battery lasts. That depends on your habits, the season and how far you drive.

## Where to read more

- [Wiring Unlimited, rev 04](https://www.victronenergy.com/upload/documents/Wiring-Unlimited.pdf) is the best single free reference on DC systems.
- [Energy Unlimited](https://www.victronenergy.com/upload/documents/Book-Energy-Unlimited-EN.pdf) covers batteries and energy.
