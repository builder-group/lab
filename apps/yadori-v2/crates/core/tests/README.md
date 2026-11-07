# Core tests

The `.rs` files here are the core's integration tests: analysis, electrical and fluid solving, sizing, validation, bundled packs and properties that every rule must hold. `packs/` holds small packs the tests use, and `fixtures/` holds project files. `cargo test --workspace` runs them all.

The `accuracy*` folders measure whether the checks can be trusted. Each case is one small system with the answers the checks should give, written from the sources rather than from the rules. A case passes or fails one expectation at a time, so a report can count missed problems, false alarms and "not verified" separately, per rule.

## Suites

| Suite | What it holds | How to read it |
| --- | --- | --- |
| `accuracy` | Known-good, known-bad, adversarial and missing-data systems for electrical and water, plus sizing and pack-agnostic cases. Parts come from `library.json`. | A gate. It stays green: every expectation that fails must be on `ignored.json` with the reason, and an entry that starts passing must come off it. |
| `accuracy-catalog` | Systems built only from real catalog parts in the bundled packs, with no facts added or changed. | A measurement. Its expected answers include ones the checks are known to miss, so its tests only hold the cases to their own rules. |
| `accuracy-faults` | Fault pairs (the same system with and without one fault), known-good, adversarial and missing-data systems from catalog parts. | A measurement, read as for `accuracy-catalog`. |
| `accuracy-half-drawn` | As `accuracy-faults`, plus half-drawn systems, and a check that no port is left open unless the case allows it. | A measurement, read as for `accuracy-catalog`. |

In the measurement suites, `the_cases_are_sound` and `every_system_loads` always run. A failure there means a case breaks its own rules, such as naming a port the part doesn't have, not that a check gave a wrong answer. The score comes from the ignored writers, and it is meant to be compared between runs, not held at 100 %.

Each measurement suite keeps its expected answers as written. Mistakes found in a suite's own expectations go in `corrections.json`, each with source wording, and the writers score with and without them. `second-read.json` holds a separate reading of those corrections. The catalog suite's `topics-mapped.json` maps topics to rules, and `no-longer-load.json` lists systems that stopped loading once a part's facts were corrected. Edit the case JSON files directly.

## Running

From `apps/yadori-v2`:

```sh
# The gate, also part of test:rust
pnpm test:accuracy

# The gate's report: systems fully correct, failures by kind and by rule
pnpm accuracy:report

# A measurement suite's reports
cargo test -p yadori-core --test accuracy-catalog write_result -- --ignored --exact
cargo test -p yadori-core --test accuracy-faults write_ -- --ignored
cargo test -p yadori-core --test accuracy-half-drawn write_ -- --ignored
```

Reports are written under `target/tmp/accuracy-reports/<suite>/`, which git ignores, and each writer prints its path. Add `--nocapture` to see it. `accuracy:report` also takes `YADORI_ACCURACY_EXPORT=<folder>` to write each system as a `.yadori` file, and `YADORI_ACCURACY_DUMP=<file>` to write the answers as JSON. The catalog suite takes `YADORI_CATALOG_TOPICS=topics-mapped.json` and `YADORI_CATALOG_CORRECTIONS=corrections.json`.

When a rule or a check changes, run the gate and compare the measurement reports with the last ones. A check fixed against a measurement suite's failures is no longer measured blind by that suite.
