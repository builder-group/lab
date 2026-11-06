---
id: not-verified
title: Not verified
summary: A check marked not verified couldn't run because something it needs is unknown, and that's never a pass.
group: About the app
related:
  - what-checks-mean
  - estimated-lengths
  - short-circuit
  - source-labels
sources: []
---

# Not verified

Not verified means a check couldn't run, because something it needs is unknown. It isn't a pass, and it doesn't mean anything is wrong. Nobody has looked yet.

## Common reasons

- A part has no known size, so any length touching it can't be trusted.
- A length is drawn but not confirmed.
- A fact is missing from a part, such as its maximum current.
- A maker doesn't publish the figure. Lithium short-circuit current is the common case, so you'll often see this one: see [short-circuit current](guide:short-circuit).
- A kind of connection has no checks in any loaded pack, such as gas.

## How to clear one

The working names what's missing. Type the value, confirm the length or choose the part, and the check runs again. If the value can't be had, the answer stays not verified, and that's the honest result.

## Assumptions are different

Some unknowns don't stop a check. An unknown air temperature counts as 50 °C, for example. The app takes the cautious side and names the assumption in the working. Enter the real value for a better answer.
