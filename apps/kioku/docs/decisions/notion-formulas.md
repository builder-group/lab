# Formulas Are Notion's

Date: 2026-11-29
Last reviewed: 2026-11-29
Status: accepted

## Context

A `formula` property in `database.yaml` is an expression the index works out per query. People moving from Notion bring hundreds of formulas, written in Notion's formulas 2.0 and the older forms it still reads: `dateAdd`, `formatDate(…, "w")`, `map(prop("People"), format(current))`, `prop("Name").upper()`. A formula Kioku can't read is imported as its last values and stops following its inputs.

## Options Considered

### Kioku's own small language

A few functions of Kioku's choosing, with its own rules. Easy to keep, but every Notion formula outside it arrives dead, and where names match, different semantics give different answers without saying so.

### A general expression language, such as JavaScript

Powerful, but runs code from files, which [how pages are written](../../crates/kioku-markdown/DESIGN.md#borrow-before-inventing) rules out, and Notion's formulas still need translating.

### Notion's language, with Notion's semantics

The syntax and functions Notion documents, read by a parser in Rust and computed without running code. Where Notion's rules differ from what one might expect, such as `empty(0)` being true or `round(-4.5)` being -4, Notion's hold.

This is the current fit.

## Decision

Formulas are Notion's formulas 2.0, with the functions, methods, lists, `let`, `current` and `index` listed in [rollups and formulas](../../crates/kioku-format/SPEC.md#74-rollups-and-formulas), in `src-tauri/src/modules/database/formula/`. A function Kioku doesn't have is a parse error, so the importer keeps such a formula as values and the report names it. `formatDate` takes Moment's English tokens, as Notion does.

## Consequences

- Formulas copied from Notion work unless they use a function Kioku doesn't have yet, and agents can write them from Notion's documentation.
- What Notion adds later needs adding here, function by function, with tests of its semantics.
- Styles and links that `style` and `link` add aren't shown; cells show their text.
- A formula written before this that relied on `empty(0)` being false now reads 0 as empty.
