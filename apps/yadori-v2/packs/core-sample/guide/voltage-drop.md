---
group: Electrical
---

# Voltage drop

Every cable resists current a little, so the voltage at the far end is lower than at the start. Too much loss and a pump runs slowly or a fridge cuts out.

```formula
ΔV = I · (2 · L · r + ΣRc) / 1000
```

The 2 counts the way there and back, because the return usually runs the same route. `I` is the current in amperes, `L` the one-way length in metres, `r` the cable's resistance in mΩ per metre at its working temperature, and `ΣRc` the resistance of its connections in mΩ. The result is in volts.

## The resistance gets higher as the cable warms up

A table gives `r` at 20 °C. A cable carrying current is warmer, and copper resists more when warm, by about 0.39% per degree:

```
r(θ) = R20 · (1 + 0.00393 · (θ − 20))
```

The conductor temperature `θ` is an estimate from the current and the cable's rating, not a measurement. Where it matters, the working shows it.

## Why a limit at all

Equipment keeps working within a small range. A low-voltage system has little to spare, because a tenth of a volt is a larger share of 12 V than of 230 V.

Voltage drop is a matter of how well things work, more than of fire. A cable can pass this test and still be too thin for its current or its fuse, which are separate tests, so the largest size any test asks for is what counts.

## When a length isn't confirmed

The length on the canvas is drawn, not measured. Until you confirm it, this test answers *not verified*: see [what not verified means](guide:not-verified).

## Sources

- [Schneider Electric, maximum voltage drop](https://www.electrical-installation.org/enwiki/Maximum_voltage_drop)
