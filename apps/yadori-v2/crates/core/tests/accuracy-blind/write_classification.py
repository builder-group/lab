#!/usr/bin/env python3
"""Writes classification.md and corrections.json from first-run.md, which it never changes.

Every failure gets one class: (a) the check is wrong, (b) a part's facts are missing, (c) this test is wrong. Only (c) can
become a correction, and only with quoted source wording. The rest stay failures in the corrected column.
"""

import json
import os
import re
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = open(f"{HERE}/first-run.md").read()
FAILS = TEXT[TEXT.index("## Every failure") : TEXT.index("## Each system")]

LFP = "Victron Lithium Smart battery manual, 4.5.4, p.20"
LAPP = "Lapp H07V-K data sheet (hosted by mercateo.com)"
SIZING = "sizing-method.md"

# What each (c) rests on: source and under 15 words of its wording
Q = {
    "lapp": (LAPP, "nicht-sicherheitsrelevante Signal- und Steuerstromkreise im Kleinspannungsbereich"),
    "margin": (f"{SIZING} T3, from the VW Crafter guide p.118", "In ≥ 1.25 · Ib for automotive fuses and thermal breakers"),
    "feeder": (LFP, "the cross-sectional area of the system cable is equal to"),
    "parallel": (f"{SIZING} 6.5", "Iz = n · Iz(A) · fP"),
    "converter": (f"{SIZING} SIZE-IB-08", "Pmax / Vout, or rated output A"),
    "inverter-ib": (f"{SIZING} SIZE-IB-03", "Pcont / (η · Vcut), where Pcont is watts, not VA"),
    "abb": ("DIN VDE 0100-430 as reported by ABB, in electrical.md ENG-FUSE-01", "Ib ≤ In ≤ Iz and I2 ≤ 1.45·Iz, from DIN VDE 0100-430"),
    "main": ("VDE Verlag summary of DIN VDE 0100-721, in electrical.md REG-VDE721-CHANGES", "own main isolating switch on all live conductors, readily accessible"),
    "main-unread": ("electrical.md, What I could not read", "VDE 0100-721 and IEC 60364-7-721 beyond 721.313.1.101."),
    "drop": ("Victron Wiring Unlimited rev 04, p.13", "we advise aiming for a voltage drop no bigger than 2.5%"),
    "flex": ("Fiamma Aqua 8 instructions, through the part's source", "min. 0.5mt. and diameter 1/2"),
    "breaker": ("Victron MultiPlus-II 230V manual, p.18", "a fuse or circuit breaker rated to support the expected load"),
    "rcd": ("IET Wiring Matters on BS 7671 Section 721, p.5", "interrupting all live conductors is required to be provided"),
    "drain": ("Truma BG 10 / BGE 10 installation instructions, through the part's source", "the drain valve (14) must always be used"),
    "reading": ("crates/core/src/analysis/fluid.rs, flows.runs", 'run_id: hose.run_id.clone(), name: "worstPressure"'),
    "trinkwv": ("TrinkwV 2023 § 13(3), in water-gas.md WATER-TRINKWV-13", "A connection to a non-potable system requires a safety device."),
    "bank": ("Victron Lithium Smart battery manual, 4.5.4, p.20", "Fuse the positive main cable going to the battery bank"),
    "fuse-far": ("DIN VDE 0100-430 as reported by ABB, in electrical.md ENG-FUSE-01", "Ib ≤ In ≤ Iz and I2 ≤ 1.45·Iz, from DIN VDE 0100-430"),
}

CORRECTIONS = []


def correct(case, op, topic, why, **fields):
    source, quote = Q[why]
    entry = {"case": case, "op": op, "topic": topic, "quote": quote, "source": source}
    entry.update(fields)
    CORRECTIONS.append(entry)


def tolerate(cases, topic, why):
    for case in cases:
        correct(case, "tolerate", topic, why)


for topic, rules, why in [
    ("c-cable-laying", ["electrical-eu.size-c2"], "lapp"),
    ("c-margin", ["electrical-eu.size-t3-c"], "margin"),
    ("c-feeder", ["electrical-eu.size-t1", "electrical-eu.size-t3-a", "electrical-eu.size-t3-b", "electrical-eu.elec-par-02", "electrical-eu.size-t5"], "feeder"),
    ("c-converter-output", ["electrical-eu.size-t1"], "converter"),
    ("c-follows", ["electrical-eu.size-t1", "electrical-eu.size-t3-a", "electrical-eu.size-t3-b", "electrical-eu.size-t3-c", "electrical-eu.size-t4", "electrical-eu.size-t4b", "electrical-eu.elec-par-02", "electrical-eu.elec-bank-chemistry", "electrical-eu.elec-bank-mismatch", "electrical-eu.elec-par-04", "electrical-eu.size-f5", "electrical-eu.elec-std-main", "water-eu.wat-s-01"], "abb"),
    ("c-discharge", ["electrical-eu.elec-dis-01"], "inverter-ib"),
    ("c-drop", ["electrical-eu.size-t2-h", "electrical-eu.size-t2-t"], "drop"),
    ("c-flex", ["water-eu.wat-m-14"], "flex"),
    ("c-breaker", ["electrical-eu.elec-inv-03"], "breaker"),
    ("c-rcd", ["electrical-eu.elec-std-rcd"], "rcd"),
    ("c-boiler", ["water-eu.wat-m-07"], "drain"),
]:
    for rule in rules:
        correct("*", "map", topic, why, ruleId=rule)

correct("*", "tolerate", "c-cable-laying", "lapp")
correct("*", "map", "fuse-distance", "fuse-far", ruleId="electrical-eu.size-t3-a")

MARGIN_MINE = ["adv-discharge-only-in-sum", "good-inverter", "missing-rcd-figures", "inverter-reversed-with", "inverter-reversed-without", "battery-below-maker-minimum-without", "inverter-not-bonded-without", "floating-inverter-no-link-without", "two-inverters-one-fuse-with", "two-inverters-one-fuse-without"]
tolerate(MARGIN_MINE, "c-margin", "margin")
FEEDER = ["adv-two-cables-each-way", "adv-multiplus-needs-no-link", "missing-cable-temperature", "inverter-no-rcd-without", "ac-input-over-limit-without", "adv-charge-only-in-sum", "series-not-allowed-without", "parallel-no-fuse-each-without", "parallel-no-fuse-each-with", "inverter-cable-in-conduit-without"]
tolerate(FEEDER, "c-feeder", "feeder")
tolerate(["adv-discharge-only-in-sum"], "c-feeder", "inverter-ib")
tolerate(["good-24v-agm", "fan-on-24v-without", "series-midpoint-tap-without"], "c-converter-output", "converter")
FOLLOWS = ["adv-fuse-only-in-return", "adv-fuse-at-the-far-end", "branch-fuse-missing-with", "two-inverters-one-fuse-with", "alternator-direct-lfp-with", "adv-discharge-only-in-sum"]
tolerate(FOLLOWS, "c-follows", "abb")
tolerate(["adv-tapped-above-main-fuse"], "c-follows", "main")
tolerate(["grey-into-fresh-with"], "c-follows", "trinkwv")
tolerate(["two-inverters-one-fuse-without"], "c-discharge", "inverter-ib")
tolerate(["adv-phoenix-long-no-extra-fuse"], "c-drop", "drop")
tolerate(["missing-pump-shut-off"], "c-flex", "flex")
tolerate(["missing-rcd-figures"], "c-breaker", "breaker")
tolerate(["adv-charge-only-in-sum", "ac-input-over-limit-without"], "c-rcd", "rcd")
tolerate(["adv-discharge-only-in-sum"], "c-boiler", "drain")
correct("adv-two-cables-each-way", "on", "device-cable-table", "feeder", on=["r-inv-pos-1", "r-inv-pos-2", "r-inv-neg-1", "r-inv-neg-2"])
correct("adv-two-cables-each-way", "remove-quiet", "fuse-above-cable", "parallel")
correct("main-switch-missing-with", "severity", "main-switch", "main-unread", severity="warning", alsoRight=["error"])
for case in ["good-water-combi", "good-water-mains-heater", "pump-over-combi-without", "pump-over-therme-without"]:
    correct(case, "reading-run", "worstPressure", "reading", on=["w-heater"])

WHY_A = {
    "converter": "The fan is on, behind a converter that is on, and its state is no-supply with 0 A. The output of a common-negative converter isn't fed in the solver.",
    "trap": "fixture_trap treats every drain outlet as the start of a drain, so the outlet after a grey tank gets 'drains to its tank with no trap', when a trap is there at the sink and an outlet needs none.",
    "maker-margin": "The fuse is the one the device's maker names (5 A on the Shurflo, 60 A on the Orion), and the margin rule warns on it anyway. A maker's own figure and a VW table's ratio disagree, and the warning doesn't say so.",
    "terminal": "terminal_limit checks every run in a device's circuit against that device's terminal, so a 50 mm² cable from the battery to the bar fails the inverter's 25 mm² terminal without touching it.",
    "wat-s-02": "A gravity fill inlet is read as a mains supply reaching a tap.",
    "no-rule": "No rule covers this. The fault passes silently.",
    "disclosed": "No rule. Only a not-covered line or notice discloses the area, so the fault isn't found.",
    "main-fuse": "No rule asks for a fuse at the battery when each load has its own, so the cable from battery to bar stays unprotected with nothing said.",
    "fuse-distance": "The fuse distance entered on the cable between battery and fuse isn't read. The check skips a run with no protection, then asks for the figure on the battery's return cable (rneg).",
    "severity-rcd": "The check lowers it to a warning for resting on a UK reading. Wiring Unlimited p.63 says 'compulsory in all AC installations', with no such doubt.",
    "severity-pe": "The check lowers it to a warning for resting on a UK reading, and the wording read says 'must'. Nothing else I read makes it softer, so it stays a failure.",
    "severity-fuse": "The manual's wording is an imperative with a named rating. The check treats a single value as an upper limit at warning.",
    "fuse-04": "The maker allows up to 1.5 m on the internal fuse, and the part states hasInternalFuse. The check calls it an error regardless of length.",
    "fuse-04-value": "The finding is the same at 1.2 m and 2.5 m and never gives the length, so it doesn't express the maker's limit.",
    "flow": "No rule reads a one-way part against the flow.",
    "alternator": "No rule compares a DC-DC charger's draw with an alternator that states no rating, and nothing says so.",
    "rcd-silent": "A panel counted as an RCD with no residual current passes without a word about it.",
}
WHY_B = {
    "fridge": "The Kissmann part states nominalVoltage 24 and ratedCurrent 1.67, with its 12 V use only in a note and in current12V, a fact no check reads. So on 12 V it reads as an error and at half its real current. One part: my use of it in many systems multiplies this count.",
    "standard": "h07v-k-6 states no standard, so 'a cable's standard isn't known'. Its cableType names it as H07V-K, so the fact is implied but not stated.",
    "drain-valve": "No catalog valve is a safety or drain valve. l-port-valve and ball-valve-pex-a state valveType shutoff, so the rule can't be met from the catalog at all.",
    "source": "water-source has no behaviour and no pressure, so no check sees it as a supply.",
}
WHY_C = {
    "lapp": "My systems lay H07V-K on a surface. Lapp's sheet allows that only for non-safety signal and control circuits, so these warnings are right and my 'good' systems weren't, by this wording. Open point for the owner: Victron forbids closed conduit for battery cables, so H07V-K on an inverter has no right answer.",
    "margin": "No maker names this fuse, and I chose it close to design current. The method's margin applies.",
    "feeder": "One 2/0 cable carries the whole bank where the maker's table asks two, or a single cable follows two fused strings. My system is thin there.",
    "parallel": "I took two cables as 420 A. The method counts mutual heating, so 347 A against a 400 A fuse: the maker's pair fails coordination, as the notes warn.",
    "converter": "I put 2.5 mm² on a 70 A converter's output with the fuse after it. Its design current is its rated output, so this is right.",
    "follows": "A real consequence of the fault or of a choice in my system, on a subject I didn't list.",
    "discharge": "Two 800 W inverters at their rating, by the method, are 193 A against 150 A. I judged it by the heaters they feed.",
    "drop": "2.5 m of 25 mm² at the inverter's design current is really 0.34 V.",
    "flex": "My filter sits 0.3 m from a pump asking 0.5 m of flexible hose.",
    "breaker": "This case has no breaker, so the finding is right.",
    "rcd": "The stretch from the inlet to the MultiPlus-II has no RCD. Mine sat only on its output.",
    "boiler": "I added the boiler for its load and gave it no drain valve.",
    "reading": "worstPressure is a run reading, and I asked for it on a port. My harness read the wrong place.",
    "main-severity": "The clause is unread and only a publisher's summary states it, so 'must' isn't established. The check's warning, which says this, is fair.",
    "mapping": "The fuse at the far end is expressed by the main fuse being too large for that cable (size-t3-a). My mapping left it out.",
}


def classify(key, answered):
    case, rest = key.split("/", 1)
    if rest.startswith("number:"):
        if "worstPressure" in rest:
            return "c", WHY_C["reading"]
        if "r-fan-pos2" in rest:
            return "a", WHY_A["converter"]
        return "b", WHY_B["fridge"]
    if rest.startswith("unexpected:"):
        rule = rest.split(".", 1)[1]
        if rule == "size-c2":
            return "c", WHY_C["lapp"]
        if rule == "elec-device-voltage":
            return "b", WHY_B["fridge"]
        if rule == "wat-s-09":
            return "a", WHY_A["trap"]
        if rule == "size-t6":
            return "a", WHY_A["terminal"]
        if rule == "wat-s-02":
            return "a", WHY_A["wat-s-02"]
        if rule == "size-t3-c":
            return ("c", WHY_C["margin"]) if case in MARGIN_MINE else ("a", WHY_A["maker-margin"])
        if rule == "wat-m-07":
            return ("c", WHY_C["boiler"]) if case == "adv-discharge-only-in-sum" else ("b", WHY_B["drain-valve"])
        if rule == "elec-dis-01":
            return "c", WHY_C["discharge"]
        if rule == "size-t2-h":
            return "c", WHY_C["drop"]
        if rule == "wat-m-14":
            return "c", WHY_C["flex"]
        if rule == "elec-inv-03":
            return "c", WHY_C["breaker"]
        if rule == "elec-std-rcd":
            return "c", WHY_C["rcd"]
        if case in FOLLOWS or case in ("adv-tapped-above-main-fuse", "grey-into-fresh-with"):
            return "c", WHY_C["follows"]
        if rule == "size-t1" and case in ("good-24v-agm", "fan-on-24v-without", "series-midpoint-tap-without"):
            return "c", WHY_C["converter"]
        if case in FEEDER:
            return "c", WHY_C["feeder"]
        raise SystemExit(f"unclassified: {key}")
    table = {
        "floating-inverter-no-link-with/flag:neutral-earth-link": ("a", WHY_A["disclosed"]),
        "gas-no-regulator-with/flag:gas-regulator": ("a", WHY_A["disclosed"]),
        "heater-no-fuel-pump-with/flag:heater-fuel-pump": ("a", WHY_A["disclosed"]),
        "pv-negative-grounded-with/flag:pv-grounded": ("a", WHY_A["no-rule"]),
        "load-bypasses-shunt-with/flag:shunt-bypass": ("a", WHY_A["no-rule"]),
        "ground-cable-too-thin-with/flag:ground-cable": ("a", WHY_A["no-rule"]),
        "main-fuse-missing-with/flag:main-fuse": ("a", WHY_A["main-fuse"]),
        "main-fuse-far-away-with/flag:fuse-distance": ("a", WHY_A["fuse-distance"]),
        "adv-fuse-at-the-far-end/flag:fuse-distance": ("c", WHY_C["mapping"]),
        "adv-check-valve-backwards/flag:flow-direction": ("a", WHY_A["flow"]),
        "adv-drop-only-round-the-loop/flag:voltage-drop": ("b", WHY_B["fridge"]),
        "voltage-drop-long-thin-with/flag:voltage-drop": ("b", WHY_B["fridge"]),
        "shore-no-rcd-with/flag:rcd-missing": ("a", WHY_A["severity-rcd"]),
        "shore-no-protective-conductor-with/flag:shore-pe": ("a", WHY_A["severity-pe"]),
        "heater-wrong-fuse-with/flag:maker-fuse": ("a", WHY_A["severity-fuse"]),
        "main-switch-missing-with/flag:main-switch": ("c", WHY_C["main-severity"]),
        "adv-phoenix-long-no-extra-fuse/flag:maker-external-fuse": ("a", WHY_A["fuse-04-value"]),
        "adv-phoenix-short-no-extra-fuse/quiet:maker-external-fuse": ("a", WHY_A["fuse-04"]),
        "pv-outside-on-h07vk-with/flag:pv-exterior-cable": ("b", WHY_B["standard"]),
        "adv-24v-fridge-on-12v/quiet:load-voltage-mismatch": ("b", WHY_B["fridge"]),
        "boiler-no-drain-valve-without/quiet:boiler-drain-valve": ("b", WHY_B["drain-valve"]),
        "adv-two-cables-each-way/quiet:device-cable-table": ("c", WHY_C["feeder"]),
        "adv-two-cables-each-way/quiet:fuse-above-cable": ("c", WHY_C["parallel"]),
        "missing-alternator-rating/unverified:alternator-capacity": ("a", WHY_A["alternator"]),
        "missing-mains-pressure/unverified:pump-over-heater": ("b", WHY_B["source"]),
        "missing-rcd-figures/unverified:rcd-residual": ("a", WHY_A["rcd-silent"]),
    }
    if key in table:
        return table[key]
    if rest == "quiet:load-voltage-mismatch":
        return "b", WHY_B["fridge"]
    raise SystemExit(f"unclassified: {key}")


items = re.findall(r"- `([^`]+)`\n  - expected: (.*)\n  - answered: (.*)\n", FAILS)
groups = defaultdict(lambda: defaultdict(list))
for key, _, answered in items:
    cls, why = classify(key, answered)
    groups[cls][why].append(key)

NAMES = {"a": "(a) The check is wrong", "b": "(b) A part's facts are missing", "c": "(c) This test is wrong"}
lines = [
    "# Classification of the first run",
    "",
    "Every failure in `first-run.md`, in one class. Only (c) has a correction, in `corrections.json`, each with source wording. A separate reader reviews them. (a) and (b) stay failures in the corrected column.",
    "",
    "| Class | Failures | Root causes |",
    "| --- | --- | --- |",
]
for cls in "abc":
    lines.append(f"| {NAMES[cls]} | {sum(len(v) for v in groups[cls].values())} | {len(groups[cls])} |")
lines += ["", f"All failures: {len(items)}.", ""]
lines += [
    "## Where I'd want the reader to push",
    "",
    "- The largest (c) is 82 false alarms on H07V-K laid on a surface. It turned all my known-good systems into systems with a warning the maker's sheet supports. The sentence quoted limits unprotected laying to signal and control circuits, read from the data sheet in German.",
    "- The main switch's severity: I wrote error from a summary, then corrected it to warning because the clause is unread. Error stays accepted, so only the check's warning moves to right.",
    "- Mapping `fuse-distance` to size-t3-a was added after the run. It helps only the far-end fuse case.",
    "- The harness counts a figure as given if it's anywhere in a finding's working or sentence. That is lenient: of the 16 pairs that check a figure, 13 give it, but most of those figures are also a part's rating, such as a fuse's amps.",
    "",
]
for cls in "abc":
    lines += [f"## {NAMES[cls]}", ""]
    for why, keys in sorted(groups[cls].items(), key=lambda kv: -len(kv[1])):
        lines += [f"### {len(keys)}: {why}", ""]
        lines += [f"- `{k}`" for k in sorted(keys)]
        lines.append("")

open(f"{HERE}/classification.md", "w").write("\n".join(lines))
with open(f"{HERE}/corrections.json", "w") as handle:
    json.dump(CORRECTIONS, handle, indent=1, ensure_ascii=False)
    handle.write("\n")
print({c: sum(len(v) for v in groups[c].values()) for c in "abc"}, "corrections", len(CORRECTIONS))
