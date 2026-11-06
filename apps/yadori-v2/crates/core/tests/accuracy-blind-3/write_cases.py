#!/usr/bin/env python3
"""Writes the third blind test's cases. Every system uses real pack parts as they are; only wiring, lengths and laying conditions are chosen.

Notes used throughout, all under `.local/research/`: E = electrical.md, W = water-gas.md, S = sizing-method.md.
"""
import glob
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
PACKS = os.path.join(HERE, "../../../../packs")

CATALOG = {}
for pack in ["electrical-eu", "water-eu", "gas-diesel"]:
    for path in glob.glob(os.path.join(PACKS, pack, "parts", "*.json")):
        with open(path) as f:
            part = json.load(f)
        CATALOG[part["id"].split("/")[1]] = part


def pid(name):
    return CATALOG[name]["id"]


def cond(cls, inst="enclosed", amb=40, n=1, sheath=True, **extra):
    c = {
        "installation": inst,
        "ambient": amb,
        "circuitsInRoute": n,
        "isSheathed": sheath,
        "circuitClass": cls,
    }
    c.update(extra)
    return c


GENERAL = cond("general")
MAIN = cond("main")
MAIN_OPEN = cond("main", inst="free-air", amb=30)
CHARGE = cond("charge")
CHARGE_OPEN = cond("charge", inst="free-air")
DCDC_OPEN = cond("dcdc-input", inst="free-air", amb=30)
AC = cond("ac")
PV = cond("pv", inst="free-air", isExterior=True)


class Sys:
    def __init__(self):
        self.parts = {}
        self.runs = []
        self.joints = []
        self.on = []
        self.open = []
        self.open_ports = {}

    def part(self, placement, name):
        assert placement not in self.parts, placement
        self.parts[placement] = pid(name)
        return self

    def run(self, id, a, b, cable, m, conditions=None, also=None):
        assert not any(r["id"] == id for r in self.runs), id
        r = {"id": id, "a": a, "b": b, "cable": pid(cable) if cable else None, "m": m}
        if conditions:
            r["conditions"] = conditions
        if also:
            r["also"] = [also] if isinstance(also[0], str) else also
        self.runs.append(r)
        return self

    def joint(self, a, b):
        self.joints.append([a, b])
        return self

    def turn_on(self, *names):
        self.on.extend(names)
        return self

    def to_json(self):
        out = {
            "parts": self.parts,
            "runs": self.runs,
            "joints": self.joints,
            "on": self.on,
            "open": self.open,
        }
        if self.open_ports:
            out["openPorts"] = self.open_ports
        return out


# ---- Building blocks ----------------------------------------------------------------------------------------------


def house12(s, bat="liontron-lx-150", main="littelfuse-midi-80a", big=False, switch=True):
    """Battery, fuse on its terminal, main switch, positive and negative buses, negative bonded to the chassis"""
    feed, cond_feed = ("h07v-k-70", MAIN_OPEN) if big else ("h07v-k-35", MAIN)
    s.part("bat", bat).part("mainf", main).part("pos", "busbar-red-6-stud")
    s.part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    s.joint("bat.b-pos", "mainf.a")
    if switch:
        s.part("sw", "victron-battery-switch-275")
        s.run("feed", "mainf.b", "sw.a", feed, 0.5, cond_feed)
        s.run("feed2", "sw.b", "pos.t1", feed, 0.5, cond_feed)
    else:
        s.run("feed", "mainf.b", "pos.t1", feed, 1.0, cond_feed)
    s.run("ret", "bat.b-neg", "neg.t1", feed, 1.0, cond_feed)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    return s


def dc_load(s, name, fuse, cable, m, load_part, pos="pos.t2", neg="neg.t2", conditions=GENERAL, lp="pos", ln="neg", on=True, placement=None):
    placement = placement or name
    s.part("f_" + name, fuse)
    if placement not in s.parts:
        s.part(placement, load_part)
    s.joint(pos, f"f_{name}.a")
    s.run(name, f"f_{name}.b", f"{placement}.{lp}", cable, m, conditions, also=[neg, f"{placement}.{ln}"])
    if on:
        s.turn_on(placement)
    return s


def fan(s, name="fan", fuse="littelfuse-ato-5a", cable="h07v-k-1-5", m=3.0, pos="pos.t2", neg="neg.t2", conditions=GENERAL):
    return dc_load(s, name, fuse, cable, m, "maxxair-maxxfan", pos, neg, conditions)


def fridge(s, name="fr", fuse="littelfuse-ato-7-5a", cable="h07v-k-2-5", m=4.0, pos="pos.t3", neg="neg.t3", conditions=GENERAL):
    return dc_load(s, name, fuse, cable, m, "kissmann-kb-43", pos, neg, conditions)


def ac_feed(s, src_l, src_n, rcd, mcb, mcb_part, load_l, load_n, run_in, run_out, cable="h07v-k-2-5"):
    """Source to RCD to breaker to load, every conductor drawn"""
    if rcd:
        s.part(rcd, "abb-f202-a-40-30")
        s.run(run_in, src_l, f"{rcd}.l-in", cable, 0.5, AC, also=[src_n, f"{rcd}.n-in"])
        s.part(mcb, mcb_part)
        s.joint(f"{rcd}.l-out", f"{mcb}.in-l")
        s.run(run_out, f"{mcb}.out-l", load_l, cable, 2.0, AC, also=[f"{rcd}.n-out", load_n])
    else:
        s.part(mcb, mcb_part)
        s.joint(src_l, f"{mcb}.in-l")
        s.run(run_out, f"{mcb}.out-l", load_l, cable, 2.0, AC, also=[src_n, load_n])
    return s


def shore(s, load_l, load_n, mcb_part="abb-s201-c16", cable="h07v-k-4", run_out="acout"):
    s.part("inlet", "shore-inlet-cee-16a")
    ac_feed(s, "inlet.l", "inlet.n", "rcd1", "mcb1", mcb_part, load_l, load_n, "acin", run_out, cable)
    s.run("pe1", "inlet.pe", "gnd.bolt", "h07v-k-4", 2.0, AC)
    s.turn_on("inlet")
    return s


def compact(s, fuse="littelfuse-mega-200a", pos="pos.t3", neg="neg.t3"):
    s.part("inv", "victron-multiplus-compact-12-1600-70").part("f_inv", fuse)
    s.joint(pos, "f_inv.a")
    s.run("dc", "f_inv.b", "inv.dc-pos", "h07v-k-70", 2.0, MAIN_OPEN, also=[neg, "inv.dc-neg"])
    s.run("pe", "inv.pe", "gnd.bolt", "h07v-k-16", 1.0, MAIN)
    s.turn_on("inv")
    return s


def fresh(s, tank="water-tank-107l"):
    s.part("tank", tank).part("inlet_w", "water-filler-inlet")
    s.run("fill", "inlet_w.out", f"tank.fill", "filler-hose-40", 1.0)
    return s


def pumped(s, pump, branch_pos="pos.t3", branch_neg="neg.t3", fuse="littelfuse-ato-10a", hose="reliance-hose-12", strainer="yachticon-inline-65340", tank_port="tank.pickup"):
    """Tank, strainer, pump, powered. Leaves `pump.out` for the caller."""
    s.part("strainer", strainer)
    s.run("w1", tank_port, "strainer.in", hose, 0.5)
    s.part("pump", pump)
    s.run("w2", "strainer.out", "pump.in", hose, 0.6)
    dc_load(s, "pp", fuse, "h07v-k-4", 3.0, pump, branch_pos, branch_neg, placement="pump")
    return s


def grey_side(s, spout, trap=True, valve=True, tank="reimo-61054-grey-93"):
    """Tap's spout into the sink, trap, grey tank, closable outlet"""
    s.part("sink", "kitchen-sink").part("grey", tank).part("drain", "drain-outlet")
    s.joint(spout, "sink.tap")
    if trap:
        s.part("trap", "sink-trap")
        s.run("w_s", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.2)
        s.run("w_t", "trap.out", "grey.inlet", "reich-waste-pipe-65160", 1.0)
    else:
        s.run("w_t", "sink.waste", "grey.inlet", "reich-waste-pipe-65160", 1.2)
    if valve:
        s.part("valve", "ball-valve-pex-a")
        s.run("w_g", "grey.outlet", "valve.a", "reich-waste-pipe-65160", 0.3)
        s.run("w_d", "valve.b", "drain.in", "reich-waste-pipe-65160", 0.5)
    else:
        s.run("w_d", "grey.outlet", "drain.in", "reich-waste-pipe-65160", 0.8)
    return s


# ---- Expectations -------------------------------------------------------------------------------------------------


def flag(topic, severity, on, why, source, quote, access="read", value=None, tol=None, unit=None, also=None, answered=True):
    f = {"topic": topic, "severity": severity, "on": on, "why": why, "source": source, "quote": quote, "access": access}
    if also:
        f["alsoRight"] = also
    if value is not None:
        f["value"] = value
        f["tol"] = tol if tol is not None else abs(value) * 0.02
        if unit:
            f["unit"] = unit
    f["_answered"] = answered
    return f


def quiet(topic, on, why, source, answered=False):
    return {"topic": topic, "on": on, "answered": answered, "why": why, "source": source}


def nv(topic, on, why, source):
    return {"topic": topic, "on": on, "why": why, "source": source}


def tol(topic, on, why):
    return {"topic": topic, "on": on, "why": why}


def num(reading, lo, hi, why, source="physics, from the part's own figures", runs=None, port=None):
    n = {"reading": reading, "min": lo, "max": hi, "why": why, "source": source}
    if runs:
        n["runs"] = runs
    if port:
        n["port"] = port
    return n


FAN_I = num("current", 2.0, 2.6, "MaxxFan rated 2.3 A", "MaxxFan part facts", runs=["fan"])
FR_I = num("current", 2.9, 3.8, "Kissmann 3.33 A at 12 V", "Kissmann part facts", runs=["fr"])

IN_IZ = "S 5.2, on DIN VDE 0100-430 as reported by ABB"
Q_INIZ = "The cable must satisfy In ≤ Iz"
IZ = "S 2 T1 and 3.4, table of lowest public values"
Q_IZ = "The tests a cable must pass"


def strip(flags):
    out = []
    for f in flags:
        f = dict(f)
        f.pop("_answered", None)
        out.append(f)
    return out


PAIRS = []
KNOWN = []
ADVERSARIAL = []
MISSING = []
HALF = []


def subjects(s):
    return set(s.parts) | {r["id"] for r in s.runs}


def pair(id, domain, title, build, flags, with_numbers=None, without_numbers=None, tolerate=None, tolerate_without=None, also_quiet=None, notes=None):
    """`build(True)` has the fault, `build(False)` doesn't"""
    a, b = build(True), build(False)
    without_quiet = []
    for f in flags:
        on = [x for x in f["on"] if x in subjects(b)]
        assert on, f"{id}: {f['topic']}: no subject survives in `without`"
        without_quiet.append(quiet(f["topic"], on, "The system without the fault must not earn this", f["source"], answered=f["_answered"]))
    if also_quiet:
        without_quiet.extend(also_quiet)
    base = {"pair": id, "domain": domain}
    if notes:
        base["notes"] = notes
    PAIRS.append({**base, "id": f"{id}.with", "group": "with", "title": title, "system": a.to_json(), "expected": {"flag": strip(flags), "numbers": with_numbers or [], "tolerate": tolerate or []}})
    PAIRS.append({**base, "id": f"{id}.without", "group": "without", "title": title + " (without the fault)", "system": b.to_json(), "expected": {"quiet": without_quiet, "numbers": without_numbers or [], "tolerate": tolerate_without if tolerate_without is not None else (tolerate or [])}})


def auto_open(s, why_extra=None):
    """Says why each port of a finished system is open. Anything that isn't plainly allowed stops the script."""
    wired = set()
    for j in s.joints:
        wired.update(j)
    for r in s.runs:
        wired.update([r["a"], r["b"]])
        for pr in r.get("also", []):
            wired.update(pr)
    for placement, part_id in s.parts.items():
        part = CATALOG[part_id.split("/")[1]]
        for port in part["ports"]:
            spec = f"{placement}.{port['id']}"
            if spec in wired:
                continue
            kind = port["kind"]
            purpose = ((port.get("facts") or {}).get("purpose") or {}).get("value")
            if kind in ["signal-wire", "ve-direct", "ve-bus", "ve-can", "usb", "ethernet"]:
                s.open_ports[spec] = "An optional data or signal socket. Nothing in this system needs it."
            elif purpose == "vent":
                s.open_ports[spec] = "A vent, open to the air by design."
            elif purpose == "capped":
                s.open_ports[spec] = "A capped opening, closed by design."
            elif purpose == "inlet":
                s.open_ports[spec] = "Takes a hose from outside the van."
            elif part["category"] in ["busbar", "distribution", "manifold"]:
                s.open_ports[spec] = "A spare way."
            else:
                raise SystemExit(f"{spec} is open on a finished system")
    return s


def known(id, domain, title, s, numbers, quiets, notes=None, tolerate=None):
    auto_open(s)
    case = {"id": f"good.{id}", "group": "known-good", "domain": domain, "title": title, "system": s.to_json(), "expected": {"quiet": quiets, "numbers": numbers, "tolerate": tolerate or []}}
    if notes:
        case["notes"] = notes
    KNOWN.append(case)


def single(store, group, id, domain, title, s, flags=None, quiets=None, numbers=None, not_verified=None, tolerate=None, listed=None, notes=None):
    e = {"flag": strip(flags or []), "quiet": quiets or [], "numbers": numbers or [], "notVerified": not_verified or [], "tolerate": tolerate or [], "listedOpen": listed or []}
    case = {"id": f"{group}.{id}", "group": group, "domain": domain, "title": title, "system": s.to_json(), "expected": e}
    if notes:
        case["notes"] = notes
    store.append(case)


# ---- Fault pairs --------------------------------------------------------------------------------------------------


def p_coord(w):
    s = house12(Sys())
    return fan(s, fuse="littelfuse-ato-40a" if w else "littelfuse-ato-5a")


pair("coord-branch", "electrical", "A 40 A blade fuse on a fan's 1.5 mm² cable", p_coord,
     [flag("fuse-over-cable", "error", ["fan", "f_fan"], "1.5 mm² in conduit at 40 °C carries about 9.6 A (11 x 0.87); a 40 A fuse never protects it", IN_IZ, Q_INIZ, "second-hand", 9.57, 1.5, "A")],
     [FAN_I], [FAN_I])


def p_bundled(w):
    s = house12(Sys())
    c = cond("general", amb=60, n=6) if w else GENERAL
    return fridge(s, fuse="littelfuse-ato-5a", cable="h07v-k-1-5", m=2.0, pos="pos.t2", neg="neg.t2", conditions=c)


pair("hot-bundled", "electrical", "A fridge cable is fine alone, but is in a 60 °C bundle of six", p_bundled,
     [flag("cable-current-capacity", "error", ["fr"], "11 A x 0.50 at 60 °C x 0.57 for six circuits is 3.1 A, under the fridge's 3.33 A. Two laying facts together reveal it", IZ, Q_IZ, "second-hand", 3.13, 0.5, "A"),
      flag("fuse-over-cable", "error", ["fr", "f_fr"], "The same cable under a 5 A fuse", IN_IZ, Q_INIZ, "second-hand", 3.13, 0.5, "A")],
     [FR_I], [FR_I])


def p_drop(w):
    s = house12(Sys())
    return fridge(s, fuse="littelfuse-ato-5a", cable="h07v-k-1-5" if w else "h07v-k-6", m=12.0, pos="pos.t2", neg="neg.t2")


pair("long-thin", "electrical", "A fridge 12 m away on 1.5 mm²", p_drop,
     [flag("voltage-drop", "warning", ["fr"], "3.33 A x 24 m loop x 13.3 mΩ/m is about 1.06 V, over 0.8 V and over 2.5 %", "E ELEC-VDROP-02, on Wiring Unlimited p.10", "Drop above 2.5 % of nominal", "read", 1.06, 0.3, "V")],
     [num("voltageDrop", 0.85, 1.35, "1.5 mm², 24 m loop, 3.33 A", runs=["fr"]), FR_I],
     [num("voltageDrop", 0.2, 0.36, "6 mm², 24 m loop, 3.33 A", runs=["fr"]), FR_I])


def lfp_bank(s, bat="victron-lifepo4-12-200-smart", string_fuses=True, main="littelfuse-mega-125a", sys_cable="h07v-k-70"):
    """Two Victron batteries in parallel with their BMS. Positive runs through the BMS to the switch and bus."""
    s.part("batA", bat).part("batB", bat).part("bms", "battery-management-system")
    s.part("hub", "victron-busbar-250a-4p").part("mainf", main).part("sw", "victron-battery-switch-275")
    s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    if string_fuses:
        s.part("fA", "littelfuse-midi-80a").part("fB", "littelfuse-midi-80a")
        s.joint("batA.b-pos", "fA.a").joint("batB.b-pos", "fB.a")
        s.run("strA", "fA.b", "hub.t1", "h07v-k-35", 1.0, MAIN)
        s.run("strB", "fB.b", "hub.t2", "h07v-k-35", 1.0, MAIN)
    else:
        s.run("strA", "batA.b-pos", "hub.t1", "h07v-k-35", 1.0, MAIN)
        s.run("strB", "batB.b-pos", "hub.t2", "h07v-k-35", 1.0, MAIN)
    s.run("sys", "hub.t3", "mainf.a", sys_cable, 0.5, MAIN)
    s.run("sys2", "mainf.b", "bms.battery", sys_cable, 0.5, MAIN)
    s.run("sys3", "bms.load", "sw.a", sys_cable, 0.5, MAIN)
    s.run("sys4", "sw.b", "pos.t1", sys_cable, 0.5, MAIN)
    s.run("retA", "batA.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    s.run("retB", "batB.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    s.run("cellA", "batA.bms", "batB.bms", "signal-wire-2-core", 0.5)
    s.run("cellB", "batB.bms", "bms.cells", "signal-wire-2-core", 0.5)
    return s


def p_string(w):
    return fan(lfp_bank(Sys(), string_fuses=not w))


pair("parallel-no-string-fuses", "electrical", "Two lithium batteries in parallel share one fuse", p_string,
     [flag("string-fuse", "warning", ["batA", "batB"], "Each parallel battery can feed a fault in the other; only one fuse is drawn after they join", "E ENG-PAR-01, Lithium Smart manual 4.5.4", "fuse each battery on the positive", "read", also=["error"])],
     [FAN_I], [FAN_I])


def p_area(w):
    return fan(lfp_bank(Sys(), sys_cable="h07v-k-35" if w else "h07v-k-70", main="littelfuse-midi-80a"))


pair("system-cable-area", "electrical", "The cable after a parallel bank is no bigger than one string's", p_area,
     [flag("system-cable-area", "warning", ["sys", "sys2", "sys3", "sys4"], "Two 35 mm² strings need 70 mm² after they join, not 35 mm²", "E ENG-PAR-01 and ELEC-PAR-02, Lithium Smart 4.5.4", "system cable area = string cable × strings", "read", 70, 0.5, "mm²")],
     [FAN_I], [FAN_I])


def series24(s, bat, balancer=True, fuse="littelfuse-midi-80a", bms=False):
    s.part("batA", bat).part("batB", bat).part("mainf", fuse).part("sw", "victron-battery-switch-275")
    s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    s.run("link", "batA.b-pos", "batB.b-neg", "h07v-k-35", 0.3, MAIN)
    s.joint("batB.b-pos", "mainf.a")
    if bms:
        s.part("bms", "battery-management-system")
        s.run("feed0", "mainf.b", "bms.battery", "h07v-k-35", 0.3, MAIN)
        s.run("feed", "bms.load", "sw.a", "h07v-k-35", 0.3, MAIN)
        s.run("cellA", "batA.bms", "batB.bms", "signal-wire-2-core", 0.5)
        s.run("cellB", "batB.bms", "bms.cells", "signal-wire-2-core", 0.5)
    else:
        s.run("feed", "mainf.b", "sw.a", "h07v-k-35", 0.5, MAIN)
    s.run("feed2", "sw.b", "pos.t1", "h07v-k-35", 0.5, MAIN)
    s.run("ret", "batA.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    if balancer:
        s.part("bal", "battery-balancer")
        s.run("bal1", "bal.pos", "batB.b-pos", "h07v-k-1-5", 0.3, GENERAL)
        s.run("bal2", "bal.mid", "batA.b-pos", "h07v-k-1-5", 0.3, GENERAL)
        s.run("bal3", "bal.neg", "batA.b-neg", "h07v-k-1-5", 0.3, GENERAL)
    return s


FR24 = num("current", 1.4, 2.0, "Kissmann 1.67 A at 24 V", "Kissmann part facts", runs=["fr"])


def p_series(w):
    s = series24(Sys(), "liontron-lx-200" if w else "victron-agm-super-cycle-12-100")
    return fridge(s, fuse="littelfuse-ato-5a", cable="h07v-k-1-5", m=3.0, pos="pos.t2", neg="neg.t2")


pair("series-over-limit", "electrical", "Two batteries whose maker allows no series string, in series", p_series,
     [flag("series-limit", "error", ["batA", "batB"], "The Liontron LX 200's part facts give maxSeries 1; this string has 2", "E ELEC-SER-01, with the part's maker figure", "Series count above maker's limit", "read", 2, 1, "in series", answered=False)],
     [FR24], [FR24])


def p_midpoint(w):
    s = series24(Sys(), "victron-lifepo4-12-100-smart", balancer=False, bms=True)
    return fridge(s, fuse="littelfuse-ato-5a", cable="h07v-k-1-5", m=3.0, pos="batB.b-neg" if w else "pos.t2", neg="neg.t2")


pair("midpoint-tap", "electrical", "A fridge fed from the middle of a 24 V string", p_midpoint,
     [flag("midpoint-tap", "warning", ["fr", "f_fr", "batA", "batB"], "The fuse sits on the joint between the two batteries, so one battery alone carries the load", "E ENG-SER-01, Lithium Smart 4.5.3 and Wiring Unlimited p.20", "No loads at midpoints", "read", also=["error"])],
     [], [FR24])


def start_batt(s):
    s.part("start", "efb-starter-battery-90").part("alt", "alternator-12v")
    s.run("alt_p", "alt.b-pos", "start.b-pos", "h07v-k-35", 1.5, cond("main", isVehicleSide=True))
    s.run("alt_n", "alt.b-neg", "gnd.bolt", "h07v-k-35", 0.5, cond("main", isVehicleSide=True))
    s.run("st_n", "start.b-neg", "gnd.bolt", "h07v-k-35", 0.5, cond("main", isVehicleSide=True))
    return s


def p_range(w):
    s = Sys()
    s.part("bat", "liontron-lx-200").part("mainf", "littelfuse-midi-80a")
    s.joint("bat.b-pos", "mainf.a")
    s.part("sw", "victron-battery-switch-275").part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    s.run("feed", "mainf.b", "sw.a", "h07v-k-35", 0.5, MAIN)
    s.run("feed2", "sw.b", "pos.t1", "h07v-k-35", 0.5, MAIN)
    s.run("ret", "bat.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    if w:
        s.part("bat2", "liontron-lx-200").part("mainf2", "littelfuse-midi-80a")
        s.joint("bat2.b-pos", "mainf2.a")
        s.run("feedB", "mainf2.b", "sw.a", "h07v-k-35", 0.5, MAIN)
        s.run("retB", "bat2.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    fan(s)
    start_batt(s)
    s.part("vcc", "votronic-vcc-1212-30").part("f_in", "littelfuse-midi-50a").part("f_out", "littelfuse-midi-40a")
    s.joint("start.b-pos", "f_in.a")
    s.run("dcin", "f_in.b", "vcc.in-start-pos", "h07v-k-16", 3.0, cond("dcdc-input"), also=["gnd.bolt", "vcc.in-start-neg"])
    s.run("dcout", "vcc.out-bord-pos", "f_out.a", "h07v-k-10", 1.0, CHARGE, also=["vcc.out-bord-neg", "neg.t3"])
    s.joint("f_out.b", "pos.t3")
    return s


pair("charger-bank-range", "electrical", "A charger whose maker caps the bank at 260 Ah on 400 Ah", p_range,
     [flag("battery-capacity-range", "warning", ["vcc"], "Two 200 Ah batteries add up to 400 Ah, above the VCC 1212-30's 260 Ah. Neither battery alone is", "E ELEC-INV-02 as a rule shape; Votronic figures on the part", "Battery capacity outside maker's range", "read", 260, 1, "Ah")],
     [FAN_I], [FAN_I])


def p_mppt_fuse(w):
    s = fan(house12(Sys()))
    s.part("mppt", "victron-smartsolar-100-30").part("panel", "solar-panel-200w-24v").part("f_mppt", "littelfuse-midi-60a" if w else "littelfuse-midi-40a")
    s.run("pv", "panel.pos", "mppt.pv-pos", "solar-cable-6", 4.0, PV, also=["panel.neg", "mppt.pv-neg"])
    s.run("chg", "mppt.bat-pos", "f_mppt.a", "h07v-k-16", 1.0, CHARGE_OPEN, also=["mppt.bat-neg", "neg.t3"])
    s.joint("f_mppt.b", "pos.t3")
    return s.turn_on("panel")


pair("mppt-fuse-range", "electrical", "A 60 A fuse on a controller whose maker says 35-40 A", p_mppt_fuse,
     [flag("device-fuse-range", "error", ["f_mppt", "mppt"], "SmartSolar 100/30 battery fuse is 35 A to 40 A", "S 5.5, Victron SmartSolar manual 4.2", "Hard limits on In. Outside the range is an error", "read", 40, 0.5, "A")],
     [FAN_I], [FAN_I])


def p_polarity(w):
    s = house12(Sys())
    s.part("f_fan", "littelfuse-ato-5a").part("fan", "maxxair-maxxfan")
    s.joint("pos.t2", "f_fan.a")
    if w:
        s.run("fan", "f_fan.b", "fan.neg", "h07v-k-1-5", 3.0, GENERAL, also=["neg.t2", "fan.pos"])
    else:
        s.run("fan", "f_fan.b", "fan.pos", "h07v-k-1-5", 3.0, GENERAL, also=["neg.t2", "fan.neg"])
    return s.turn_on("fan")


pair("polarity-through-fuse", "electrical", "A fan's two wires crossed at the far end", p_polarity,
     [flag("polarity", "warning", ["fan"], "The positive arrives through a fuse, whose ports state no polarity, on the fan's negative terminal", "docs/packs.md, and the part's polarity facts. No maker wording read on damage", "Polarity and voltage problems are found by analysis", "derived", also=["error"])],
     [], [FAN_I])


HEAT_I = num("current", 2.8, 3.8, "750 W at 230 V is 3.26 A", "Isotemp part facts", runs=["heat"])
FUSE_MARGIN_MAKER = "The maker names this fuse. The 1.25 margin on Ib may still warn, and S 5.2 says it may, on this fuse only"


def p_rcd(w):
    s = house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True)
    compact(s)
    s.part("heater", "isotemp-slim-15")
    ac_feed(s, "inv.ac-out-l", "inv.ac-out-n", None if w else "rcd", "mcb", "abb-s201-c10", "heater.mains-l", "heater.mains-n", "ac0", "heat")
    return s.turn_on("heater")


pair("no-rcd-on-inverter", "electrical", "An inverter feeds a socket circuit with no RCD", p_rcd,
     [flag("rcd-missing", "warning", ["inv", "heater", "mcb", "heat"], "Without an RCD after the inverter there is no earth protection in inverter mode", "E ENG-AC-03, Wiring Unlimited p.61; MP-II 4.4", "RCD goes after the inverter", "read", also=["error"])],
     [HEAT_I], [HEAT_I])


def p_bond(w):
    s = house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True)
    compact(s)
    if w:
        s.runs = [r for r in s.runs if r["id"] != "pe"]
    s.part("heater", "isotemp-slim-15")
    ac_feed(s, "inv.ac-out-l", "inv.ac-out-n", "rcd", "mcb", "abb-s201-c10", "heater.mains-l", "heater.mains-n", "ac0", "heat")
    return s.turn_on("heater")


pair("inverter-not-bonded", "electrical", "The AC side is drawn in full, and the inverter's case isn't bonded", p_bond,
     [flag("inverter-bonding", "warning", ["inv"], "With the whole AC side drawn, the open earth lug is a decision and not an unfinished drawing", "E ENG-AC-02, MP-II 4.4", "bond case to vehicle chassis in a mobile install", "read", also=["error"])],
     [HEAT_I], [HEAT_I])


def p_neutral(w):
    s = house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True)
    s.part("inv", "victron-phoenix-12-800").part("f_inv", "littelfuse-mega-100a")
    s.joint("pos.t3", "f_inv.a")
    s.run("dc", "f_inv.b", "inv.dc-pos", "h07v-k-25", 2.0, MAIN_OPEN, also=["neg.t3", "inv.dc-neg"])
    s.run("pe", "inv.pe", "gnd.bolt", "h07v-k-16", 1.0, MAIN)
    s.part("heater", "isotemp-slim-15")
    ac_feed(s, "inv.ac-out-l", "inv.ac-out-n", "rcd", "mcb", "abb-s201-c10", "heater.mains-l", "heater.mains-n", "ac0", "heat")
    if not w:
        s.run("nlink", "inv.ac-out-n", "gnd.bolt", "h07v-k-2-5", 1.0, AC)
    return s.turn_on("inv", "heater")


pair("floating-neutral", "electrical", "An inverter with no internal neutral link, an RCD after it, and no link drawn", p_neutral,
     [flag("neutral-earth-link", "warning", ["inv", "rcd"], "The Phoenix 800 states it has no neutral-earth link, so the RCD downstream can't see an earth fault. Two facts: the part and the wiring", "E ENG-AC-01, Wiring Unlimited pp.60-64", "the RCD test button proves nothing without a neutral link", "read", also=["error"])],
     [HEAT_I], [HEAT_I],
     tolerate=[tol("fuse-margin", ["f_inv", "dc"], "96.6 A at cut-out, 25 mm² terminal limit: 1.25 x Ib doesn't fit under Iz on this part, and S 3 says a warning is due")])


def p_acin(w):
    s = fan(house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True))
    compact(s)
    return shore(s, "inv.ac-in-l", "inv.ac-in-n", "abb-s201-c32" if w else "abb-s201-c16", "h07v-k-10")


pair("ac-in-breaker-limit", "electrical", "A 32 A breaker before an inverter/charger limited to 16 A", p_acin,
     [flag("ac-input-protection", "error", ["mcb1", "inv"], "MultiPlus Compact 12/1600 part facts cap AC input protection at 16 A", "E ELEC-INV-05 and ENG-AC-02", "AC-in protection above maker's limit", "read", 16, 0.5, "A")],
     [FAN_I], [FAN_I])


def orion_side(s, in_cable, m, cls=DCDC_OPEN):
    start_batt(s)
    s.part("orion", "victron-orion-tr-smart-12-12-30").part("f_in", "littelfuse-midi-60a").part("f_out", "littelfuse-midi-60a")
    s.joint("start.b-pos", "f_in.a")
    s.run("dcin", "f_in.b", "orion.in-pos", in_cable, m, cls, also=["gnd.bolt", "orion.in-neg"])
    s.run("dcout", "orion.out-pos", "f_out.a", "h07v-k-10", 1.5, cond("charge", inst="free-air", amb=30), also=["orion.out-neg", "neg.t3"])
    s.joint("f_out.b", "pos.t3")
    return s


def p_table(w):
    return orion_side(fan(house12(Sys(), bat="liontron-lx-200")), "h07v-k-10" if w else "h07v-k-16", 5.0)


pair("orion-cable-table", "electrical", "10 mm² over 5 m on an Orion whose table asks for 16 mm²", p_table,
     [flag("device-cable-table", "error", ["dcin", "orion"], "Orion-Tr Smart 12/12: 16 mm² from 2 m to 10 m", "E ELEC-DCDC-01, Orion manual 4.2", "DC-DC cable smaller than maker's table for length", "read", 16, 0.5, "mm²")],
     [FAN_I], [FAN_I],
     tolerate=[tol("fuse-margin", ["f_in", "dcin"], "The maker names 60 A. Ib worked from 360 W at 8 V and 87 % puts 1.25 x Ib above it, and S 5.2 reports that as a margin warning")])


def p_shared(w):
    s = house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True)
    s.part("invA", "victron-phoenix-12-800").part("invB", "victron-phoenix-12-800")
    s.part("f_invA", "littelfuse-mega-200a" if w else "littelfuse-mega-100a")
    s.joint("pos.t3", "f_invA.a")
    s.run("dcA", "f_invA.b", "invA.dc-pos", "h07v-k-25", 1.0, MAIN_OPEN, also=["neg.t3", "invA.dc-neg"])
    if w:
        s.run("dcB", "f_invA.b", "invB.dc-pos", "h07v-k-25", 1.0, MAIN_OPEN, also=["neg.t2", "invB.dc-neg"])
    else:
        s.part("f_invB", "littelfuse-mega-100a")
        s.joint("pos.t4", "f_invB.a")
        s.run("dcB", "f_invB.b", "invB.dc-pos", "h07v-k-25", 1.0, MAIN_OPEN, also=["neg.t2", "invB.dc-neg"])
    s.run("peA", "invA.pe", "gnd.bolt", "h07v-k-16", 1.0, MAIN)
    s.run("peB", "invB.pe", "gnd.bolt", "h07v-k-16", 1.0, MAIN)
    return s


pair("shared-inverter-fuse", "electrical", "Two inverters behind one big fuse", p_shared,
     [flag("shared-inverter-fuse", "warning", ["f_invA", "invA", "invB"], "One large fuse may not trip for a fault on one inverter", "E ENG-FUSE-05, Wiring Unlimited p.37", "Avoid one large fuse, because a fault may not trip it", "read"),
      flag("fuse-over-cable", "error", ["dcA", "dcB", "f_invA"], "A 200 A fuse on 25 mm² at 30 °C, which carries about 115 A", IN_IZ, Q_INIZ, "second-hand", 115, 15, "A")],
     [num("voltage", 11.0, 15.0, "A 12.8 V bank", port="pos.t1")], [num("voltage", 11.0, 15.0, "A 12.8 V bank", port="pos.t1")],
     tolerate=[],
     tolerate_without=[tol("fuse-margin", ["f_invA", "f_invB", "dcA", "dcB"], "As in floating-neutral: 25 mm² can't take 1.25 x Ib on this inverter")])


def p_switch(w):
    return fan(house12(Sys(), switch=not w))


pair("no-main-switch", "electrical", "A house system with no main isolating switch", p_switch,
     [flag("main-switch", "error", ["bat", "mainf", "pos", "feed"], "VDE 0100-721:2019 asks one main isolating switch per independent installation", "E REG-VDE721-CHANGES, publisher's summary of VDE 0100-721:2019", "each independent installation needs its own main isolating switch", "read")],
     [FAN_I], [FAN_I])


def p_distance(w):
    s = Sys()
    s.part("bat", "liontron-lx-150").part("mainf", "littelfuse-midi-80a").part("sw", "victron-battery-switch-275")
    s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    c = cond("main", inst="on-surface", sheath=False, fuseDistance=2000 if w else 100)
    s.run("tofuse", "bat.b-pos", "mainf.a", "battery-cable-2-awg", 2.0 if w else 0.1, c)
    s.run("feed", "mainf.b", "sw.a", "h07v-k-35", 0.5, MAIN)
    s.run("feed2", "sw.b", "pos.t1", "h07v-k-35", 0.5, MAIN)
    s.run("ret", "bat.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    return fan(s)


pair("fuse-far-from-battery", "electrical", "The main fuse is 2 m along an open cable from the battery", p_distance,
     [flag("fuse-distance", "warning", ["tofuse", "mainf"], "2 m of unprotected positive before the first fuse; ABYC and ISO are the only figures read, as analogies", "S 5.4, ABYC and ISO as analogies; EN 1648 value not read", "Open conductor above 175 mm: warning", "read-part", 2000, 5, "mm")],
     [FAN_I], [FAN_I])


def p_upstream(w):
    s = house12(Sys())
    if w:
        s.part("fan", "maxxair-maxxfan")
        s.run("fan", "pos.t2", "fan.pos", "h07v-k-1-5", 3.0, GENERAL, also=["neg.t2", "fan.neg"])
        return s.turn_on("fan")
    return fan(s)


pair("upstream-fuse-only", "electrical", "A fan's thin cable has only the 80 A main fuse behind it", p_upstream,
     [flag("branch-unprotected", "error", ["fan"], "1.5 mm² is under an 80 A fuse and nothing else. A check that only asks whether a fuse exists passes this", IN_IZ, Q_INIZ, "second-hand", 80, 1, "A")],
     [FAN_I], [FAN_I])


def p_sco(w):
    s = Sys()
    s.part("bat", "liontron-lx-200").part("mainf", "littelfuse-midi-150a" if w else "littelfuse-midi-125a").part("sw", "victron-battery-switch-275")
    s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    s.joint("bat.b-pos", "mainf.a")
    o = cond("main", inst="free-air")
    s.run("feed", "mainf.b", "sw.a", "h07v-k-70", 0.5, o)
    s.run("feed2", "sw.b", "pos.t1", "h07v-k-70", 0.5, o)
    s.run("ret", "bat.b-neg", "neg.t1", "h07v-k-70", 1.0, o)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    return fan(s)


pair("short-circuit-only-fuse", "electrical", "A MIDI 150 A is the only fuse on a feeder that could overload", p_sco,
     [flag("short-circuit-only-fuse", "warning", ["mainf"], "In ≤ Iz holds, and the part says it protects against short circuit only, so overload stays unprotected", "S 5.1 and 5.2 on the Littelfuse MIDI sheet", "150-200 A are for short-circuit protection only", "read", also=["error"])],
     [FAN_I], [FAN_I])


def p_alt(w):
    s = fan(house12(Sys(), bat="liontron-lx-200"))
    start_batt(s)
    s.part("f_in", "littelfuse-midi-70a")
    s.joint("start.b-pos", "f_in.a")
    if w:
        s.run("dcin", "f_in.b", "pos.t3", "h07v-k-16", 2.0, cond("charge", inst="free-air"), also=["gnd.bolt", "neg.t3"])
    else:
        s.part("xs", "victron-orion-xs-12-12-50").part("f_out", "littelfuse-midi-70a")
        s.run("dcin", "f_in.b", "xs.power-1", "h07v-k-16", 2.0, cond("dcdc-input", inst="free-air"), also=["gnd.bolt", "xs.power-2"])
        s.run("dcout", "xs.power-3", "f_out.a", "h07v-k-16", 1.0, CHARGE_OPEN)
        s.joint("f_out.b", "pos.t3")
    return s


pair("alternator-direct-lfp", "electrical", "A lithium bank on the alternator with no DC-DC between", p_alt,
     [flag("lfp-alternator", "warning", ["alt", "bat", "dcin"], "Through the starter battery the alternator meets the lithium bank with nothing limiting current", "E ELEC-ALT-02 and ENG-ALT-02, VW Crafter p.108", "LFP on alternator with no current-limiting device", "read")],
     [FAN_I], [FAN_I])


def p_fan24(w):
    s = Sys()
    s.part("batB", "victron-agm-super-cycle-12-100").part("mainf", "littelfuse-midi-80a").part("sw", "victron-battery-switch-275")
    s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point")
    s.joint("batB.b-pos", "mainf.a")
    s.run("feed", "mainf.b", "sw.a", "h07v-k-35", 0.5, MAIN)
    s.run("feed2", "sw.b", "pos.t1", "h07v-k-35", 0.5, MAIN)
    s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
    if w:
        s.part("batA", "victron-agm-super-cycle-12-100").part("bal", "battery-balancer")
        s.run("link", "batA.b-pos", "batB.b-neg", "h07v-k-35", 0.3, MAIN)
        s.run("ret", "batA.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
        s.run("bal1", "bal.pos", "batB.b-pos", "h07v-k-1-5", 0.3, GENERAL)
        s.run("bal2", "bal.mid", "batA.b-pos", "h07v-k-1-5", 0.3, GENERAL)
        s.run("bal3", "bal.neg", "batA.b-neg", "h07v-k-1-5", 0.3, GENERAL)
    else:
        s.run("ret", "batB.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
    return fan(s)


pair("fan-on-24v", "electrical", "A 12 V fan on a 24 V bank, through a string that hides it", p_fan24,
     [flag("voltage-mismatch", "warning", ["fan"], "Two 12 V batteries in series reach the fan through a fuse, a switch and a bus. The MaxxFan's nominal voltage is 12 V. Without the fault the same fan is on one 12 V battery", "S DEV-MAX-01, MaxxFan manual", "MaxxFan: nominal 12 V", "read", 24, 3, "V", also=["error"])],
     [], [FAN_I])


# Water


def water_base(pump, boiler_part, boiler_ports=("cold-in", "hot-out"), check=True, frost=True, drain_to_grey=False, reduce=None):
    """Tank, strainer, pump, manifold, cold tap and boiler, spout to sink to grey tank. Powered from a 12 V house system."""
    s = house12(Sys())
    fresh(s)
    pumped(s, pump, "pos.t2", "neg.t2")
    s.part("man", "lilie-manifold-4-65026").part("tap", "kitchen-faucet").part("boiler", boiler_part)
    s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
    s.run("w4", "man.out-1", "tap.cold", "barb-hose-10", 2.0)
    cold = "man.out-2"
    if check:
        s.part("check", "check-valve-34-npt")
        s.run("w5a", cold, "check.in", "barb-hose-10", 0.5)
        cold = "check.out"
    if frost:
        s.part("frost", "truma-frostcontrol").part("drain2", "drain-outlet")
        s.run("w5b", cold, "frost.cold-in", "barb-hose-10", 0.5)
        cold = "frost.to-heater"
        if not drain_to_grey:
            s.run("w5c", "frost.drain", "drain2.in", "barb-hose-10", 0.4)
    s.run("w5", cold, f"boiler.{boiler_ports[0]}", "barb-hose-10", 0.5)
    s.run("w6", f"boiler.{boiler_ports[1]}", "tap.hot", "barb-hose-10", 1.5)
    s.turn_on("pump")
    return s


BORE_BASE = "No flexible hose in the catalog is stated at 13 mm or more, so the 4009's 13 mm can't be met with parts that exist here. On these runs only"


def p_combi(w):
    s = water_base("shurflo-4008-101-e65" if w else "shurflo-4009-101-b32", "truma-combi-d")
    grey_side(s, "tap.spout")
    dc_load(s, "bh", "littelfuse-ato-15a", "h07v-k-4", 3.0, "truma-combi-d", "pos.t3", "neg.t3", placement="boiler")
    return s


PUMP_ROUTE = ["w1", "w2", "w3", "pump"]
pair("combi-pressure", "water", "A 3.8 bar pump into a Combi limited to 2.8 bar, through check valve and FrostControl", p_combi,
     [flag("heater-pressure", "error", ["boiler"], "Shut-off 3.8 bar plus 0.13 tolerance reaches the boiler through the whole cold line", "W HEAT-COMBI-PRESS, Truma Combi manual; W PUMP-TK7-112-SWITCH for worst case", "Stronger pumps or city supply need a reducer", "read", 3.93, 0.2, "bar")],
     [num("worstPressure", 3.7, 4.1, "3.8 + 0.13 bar", port="boiler.cold-in")],
     [num("worstPressure", 1.3, 1.6, "1.37 + 0.13 bar", port="boiler.cold-in")],
     tolerate=[tol("pipe-bore", PUMP_ROUTE, BORE_BASE)])


def p_tap(w):
    s = fresh(house12(Sys()))
    pumped(s, "seaflo-sfdp1-030-055-42" if w else "shurflo-4009-101-b32", "pos.t2", "neg.t2", fuse="littelfuse-ato-10a" if w else "littelfuse-ato-5a")
    s.part("man", "lilie-manifold-4-65026").part("tap", "comet-lucca").part("boiler", "isotemp-slim-15")
    s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
    s.run("w4", "man.out-1", "tap.cold-in", "barb-hose-10", 2.0)
    s.run("w5", "man.out-2", "boiler.cold-in", "barb-hose-10", 0.5)
    s.run("w6", "boiler.hot-out", "tap.hot-in", "barb-hose-10", 1.5)
    s.turn_on("pump")
    return s


pair("tap-pressure", "water", "A 3.8 bar pump on a tap rated 3 bar", p_tap,
     [flag("component-pressure", "error", ["tap", "w4", "w6"], "Comet Lucca 3 bar, Seaflo shut-off 3.8 bar, through a manifold rated for it", "W WAT-M-03, FIT-JG-SYSTEM", "Every component in a segment rated for its worst pressure", "read", 3.8, 0.25, "bar")],
     [num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="tap.cold-in")],
     [num("worstPressure", 1.3, 1.6, "1.37 + 0.13 bar", port="tap.cold-in")],
     tolerate=[], tolerate_without=[tol("pipe-bore", PUMP_ROUTE, BORE_BASE)])


def p_drainvalve(w):
    s = water_base("shurflo-4009-101-b32", "truma-boiler-gas-electric", frost=not w)
    grey_side(s, "tap.spout")
    s.part("f_bh", "littelfuse-ato-5a")
    s.joint("pos.t3", "f_bh.a")
    s.run("bh", "f_bh.b", "boiler.12-v", "h07v-k-1-5", 3.0, GENERAL, also=["neg.t3", "boiler.12-v-neg"])
    return s


pair("no-drain-valve", "water", "A Truma boiler that asks for a drain valve, without one", p_drainvalve,
     [flag("drain-valve", "error", ["boiler"], "The part states requiresDrainValve", "W WAT-M-07 and HEAT-COMBI-ROUTE, part figure from Truma", "Heater has safety/drain valve in its cold feed where the maker calls", "read")],
     [], [num("worstPressure", 1.3, 1.6, "1.37 + 0.13 bar", port="boiler.cold-in")],
     tolerate=[tol("pipe-bore", PUMP_ROUTE, BORE_BASE)])


def p_cross(w):
    s = fresh(house12(Sys()))
    pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
    s.part("tap", "drink-water-faucet")
    s.run("w3", "pump.out", "tap.in", "reliance-hose-12", 2.0)
    s.turn_on("pump")
    s.part("sink", "kitchen-sink").part("trap", "sink-trap").part("grey", "reimo-61054-grey-93").part("valve", "ball-valve-pex-a").part("drain", "drain-outlet")
    s.joint("tap.spout", "sink.tap")
    s.run("w_s", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.2)
    if w:
        s.run("w_t", "trap.out", "tank.vent", "reich-waste-pipe-65160", 1.0)
    else:
        s.run("w_t", "trap.out", "grey.inlet", "reich-waste-pipe-65160", 1.0)
    s.run("w_g", "grey.outlet", "valve.a", "reich-waste-pipe-65160", 0.3)
    s.run("w_d", "valve.b", "drain.in", "reich-waste-pipe-65160", 0.5)
    return s


pair("grey-into-fresh", "water", "The sink's waste, through its trap, into the fresh tank's vent", p_cross,
     [flag("cross-connection", "error", ["w_t", "tank", "trap"], "Grey water reaches a potable tank through two parts, with no safety device", "W WATER-TRINKWV-13, TrinkwV 2023 § 13(3)", "A connection to a non-potable system requires a safety device", "read")],
     [], [num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="tap.in")])


def p_trap(w):
    s = fresh(house12(Sys()))
    pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
    s.part("tap", "drink-water-faucet")
    s.run("w3", "pump.out", "tap.in", "reliance-hose-12", 2.0)
    s.turn_on("pump")
    return grey_side(s, "tap.spout", trap=not w)


pair("no-trap", "water", "A sink straight into the grey tank", p_trap,
     [flag("trap", "warning", ["sink", "w_t"], "No trap between the fixture and the tank", "W WAT-S-09, DRAIN-HEPVO and DRAIN-TRAP-MOTION", "Trap on each fixture draining to a tank", "second-hand")],
     [], [num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="tap.in")])


def p_strainer(w):
    s = fresh(house12(Sys()))
    s.part("strainer", "yachticon-inline-65340").part("pump", "shurflo-4008-101-e65").part("tap", "drink-water-faucet")
    if w:
        s.run("w1", "tank.pickup", "pump.in", "pex-a-pipe-34", 0.5)
        s.run("w2", "pump.out", "strainer.in", "pex-a-pipe-34", 0.6)
    else:
        s.run("w1", "tank.pickup", "strainer.in", "pex-a-pipe-34", 0.5)
        s.run("w2", "strainer.out", "pump.in", "pex-a-pipe-34", 0.6)
    s.run("w3", "strainer.out" if w else "pump.out", "tap.in", "pex-a-pipe-34", 2.0)
    dc_load(s, "pp", "littelfuse-ato-10a", "h07v-k-4", 3.0, "shurflo-4008-101-e65", "pos.t2", "neg.t2", placement="pump")
    return s


pair("strainer-after-pump", "water", "The strainer is drawn, on the wrong side of the pump", p_strainer,
     [flag("strainer", "warning", ["pump"], "The filter is in the system, so a check that only looks for one passes. It must be before the pump", "W PUMP-TK2-INSTALL, SHURflo manual 911-1038", "50-mesh strainer required, warranty void without it", "read")],
     [num("current", 6.0, 7.5, "Shurflo 6.8 A", "part facts", runs=["pp"])], [num("current", 6.0, 7.5, "Shurflo 6.8 A", "part facts", runs=["pp"])])


def p_bore(w):
    s = fresh(house12(Sys()))
    h = "barb-hose-10" if w else "pex-a-pipe-34"
    pumped(s, "shurflo-4008-101-e65", "pos.t2", "neg.t2", hose=h)
    s.part("tap", "drink-water-faucet")
    s.run("w3", "pump.out", "tap.in", h, 2.0)
    return s


pair("pipe-bore", "water", "10 mm hose at a pump that asks for 13 mm", p_bore,
     [flag("pipe-bore", "error", ["w2", "w3", "pump"], "The part states 13 mm; the hose is 10 mm", "W PUMP-TK2-ID, SHURflo manual 911-1038", "Plumbing must have at least 13 mm inner diameter", "read", 13, 0.5, "mm", also=["warning"], answered=False)],
     [num("current", 6.0, 7.5, "Shurflo 6.8 A", "part facts", runs=["pp"])], [num("current", 6.0, 7.5, "Shurflo 6.8 A", "part facts", runs=["pp"])])


def p_reducer(w):
    s = water_base("shurflo-4009-101-b32", "truma-combi-d")
    grey_side(s, "tap.spout")
    dc_load(s, "bh", "littelfuse-ato-15a", "h07v-k-4", 3.0, "truma-combi-d", "pos.t3", "neg.t3", placement="boiler")
    s.parts.pop("inlet_w")
    s.runs = [r for r in s.runs if r["id"] != "fill"]
    s.part("city", "water-source")
    if w:
        s.part("nrv", "check-valve-34-npt")
        s.run("w_c", "city.out", "nrv.in", "barb-hose-10", 3.0)
        s.run("w_c2", "nrv.out", "man.in", "barb-hose-10", 0.5)
    else:
        s.run("w_c", "city.out", "tank.fill", "filler-hose-40", 3.0)
    return s


pair("mains-no-reducer", "water", "A city water line into the Combi's cold manifold with no reducer", p_reducer,
     [flag("mains-reducer", "error", ["city", "boiler", "w_c"], "City pressure isn't stated, and Truma asks a reducer for any city supply", "W HEAT-COMBI-PRESS and WAT-M-02", "Stronger pumps or city supply need a reducer", "read", answered=False)],
     [], [num("worstPressure", 1.3, 1.6, "1.37 + 0.13 bar", port="boiler.cold-in")],
     tolerate=[tol("pipe-bore", PUMP_ROUTE, BORE_BASE)])


def p_accum(w):
    s = fresh(house12(Sys()))
    s.part("acc", "accumulator").part("strainer", "yachticon-inline-65340").part("pump", "seaflo-sfdp1-030-055-42").part("tap", "drink-water-faucet")
    h = "reliance-hose-12"
    if w:
        s.run("w0", "tank.pickup", "acc.a", h, 0.3)
        s.run("w1", "acc.b", "strainer.in", h, 0.3)
    else:
        s.run("w1", "tank.pickup", "strainer.in", h, 0.5)
    s.run("w2", "strainer.out", "pump.in", h, 0.5)
    if w:
        s.run("w3", "pump.out", "tap.in", h, 2.0)
    else:
        s.run("w0", "pump.out", "acc.a", h, 0.3)
        s.run("w3", "acc.b", "tap.in", h, 2.0)
    dc_load(s, "pp", "littelfuse-ato-10a", "h07v-k-4", 3.0, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2", placement="pump")
    return s


pair("accumulator-suction-side", "water", "An accumulator on the pump's suction side", p_accum,
     [flag("accumulator-side", "warning", ["acc"], "Its pre-charge works only on the pressurised side", "W ACCUM-182, SHURflo 182 manual", "Fit on the pressurised side", "read")],
     [num("current", 6.0, 8.0, "Seaflo 7 A", "part facts", runs=["pp"])], [num("current", 6.0, 8.0, "Seaflo 7 A", "part facts", runs=["pp"])])


def p_frost(w):
    s = water_base("shurflo-4009-101-b32", "truma-combi-d", drain_to_grey=True)
    s.part("sink", "kitchen-sink").part("grey", "grey-water-tank").part("drain", "drain-outlet").part("trap", "sink-trap").part("valve", "ball-valve-pex-a")
    s.joint("tap.spout", "sink.tap")
    s.run("w_s", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.2)
    s.run("w_t", "trap.out", "grey.in-1", "reich-waste-pipe-65160", 1.0)
    s.run("w_g", "grey.drain", "valve.a", "reich-waste-pipe-65160", 0.3)
    s.run("w_d", "valve.b", "drain.in", "reich-waste-pipe-65160", 0.5)
    if w:
        s.run("w5c", "frost.drain", "grey.in-2", "barb-hose-10", 0.8)
    else:
        s.run("w5c", "frost.drain", "drain2.in", "barb-hose-10", 0.4)
    dc_load(s, "bh", "littelfuse-ato-15a", "h07v-k-4", 3.0, "truma-combi-d", "pos.t3", "neg.t3", placement="boiler")
    return s


pair("frost-drain-into-grey", "water", "FrostControl's drain led into the grey tank and not outside", p_frost,
     [flag("frost-drain-outside", "warning", ["frost", "w5c"], "Truma wants this valve to drain straight outside. Into a tank it can't dump water when frost opens it", "W HEAT-COMBI-ROUTE, Truma Combi manual", "drain straight outside", "read")],
     [], [num("worstPressure", 1.3, 1.6, "1.37 + 0.13 bar", port="boiler.cold-in")],
     tolerate=[tol("pipe-bore", PUMP_ROUTE, BORE_BASE)])


def p_heaterfuse(w):
    s = house12(Sys())
    s.part("f_h", "littelfuse-ato-40a" if w else "littelfuse-ato-25a").part("heater", "autoterm-air-2d")
    s.joint("pos.t2", "f_h.a")
    s.run("heat", "f_h.b", "heater.pos", "h07v-k-10", 2.0, GENERAL, also=["neg.t2", "heater.neg"])
    s.part("dtank", "diesel-tank").part("dpump", "diesel-dosing-pump")
    s.run("d1", "dtank.pickup", "dpump.in", "diesel-fuel-line", 1.0)
    s.run("d2", "dpump.out", "heater.fuel", "diesel-fuel-line", 2.0)
    s.run("dsig", "heater.fuel-pump", "dpump.drive", "signal-wire-2-core", 2.0)
    return s.turn_on("heater")


pair("heater-fuse", "gas", "A 40 A fuse on a diesel heater that names 25 A", p_heaterfuse,
     [flag("device-fuse-limit", "warning", ["f_h", "heater"], "The Autoterm part states requiredFuse 25 A; the 10 mm² cable coordinates, so only the maker's figure catches it", "S 5.5 and the part's Autoterm manual source", "Upper limit for device protection", "read", 25, 0.5, "A", also=["error"])],
     [num("current", 1.8, 3.0, "29 W at about 12 V", "part facts", runs=["heat"])], [num("current", 1.8, 3.0, "29 W at about 12 V", "part facts", runs=["heat"])])


def p_regulator(w):
    s = Sys()
    s.part("cyl", "lpg-cylinder").part("cooker", "gas-cooker-2-burner")
    if w:
        s.run("g1", "cyl.out", "cooker.in", "lpg-hose", 1.0)
    else:
        s.part("reg", "lpg-regulator-30-mbar")
        s.run("g0", "cyl.out", "reg.in", "lpg-hose", 0.4)
        s.run("g1", "reg.out", "cooker.in", "lpg-pipe", 1.0)
    return s


pair("cooker-no-regulator", "gas", "A cooker on cylinder pressure", p_regulator,
     [flag("gas-regulator", "error", ["cooker", "cyl", "g1"], "Vehicle gas works at 30 mbar; a cylinder is many bar", "W GAS-PRESSURE, Truma Combi operating manual", "only regulators to DIN EN 16129 with a fixed 30 mbar", "read", answered=False)])


def p_closable(w):
    s = fresh(house12(Sys()))
    pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
    s.part("tap", "drink-water-faucet")
    s.run("w3", "pump.out", "tap.in", "reliance-hose-12", 2.0)
    s.turn_on("pump")
    return grey_side(s, "tap.spout", valve=not w)


pair("grey-no-closable-outlet", "water", "A grey tank that drains straight out with nothing to close", p_closable,
     [flag("grey-closable", "warning", ["grey", "w_d"], "With no valve, grey water goes wherever the van stands, and discharging it needs a permit", "W WAT-S-08 and WATER-WHG", "Every grey tank has a closable outlet", "read", also=["info"])],
     [], [num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="tap.in")])


# ---- Known good ---------------------------------------------------------------------------------------------------

SOURCES_OK = "S 2 and 3.4, worked by hand from the part's figures"


def good_quiets(*items):
    return [quiet(t, on, why, SOURCES_OK, answered=a) for (t, on, why, a) in items]


s = fridge(fan(house12(Sys())))
known("two-loads", "electrical", "12 V fan and fridge on a lithium battery", s, [FAN_I, FR_I],
      good_quiets(("fuse-over-cable", ["fan", "f_fan"], "5 A fuse, about 9.6 A cable", True), ("voltage-drop", ["fr"], "0.27 V on 8 m loop of 2.5 mm²", True)))

s = house12(Sys(), bat="victron-agm-deep-cycle-12-110", main="littelfuse-midi-80a")
fan(s)
s.part("cerbo", "victron-cerbo-gx").part("touch", "victron-gx-touch-70").part("f_c", "littelfuse-ato-2a")
s.joint("pos.t3", "f_c.a")
s.run("cb", "f_c.b", "cerbo.power-pos", "h07v-k-1-5", 2.0, GENERAL, also=["neg.t3", "cerbo.power-neg"])
s.run("tl", "cerbo.touch", "touch.link", "signal-wire-2-core", 1.0)
known("agm-monitor", "electrical", "AGM battery, fan and a Cerbo with its display", s, [FAN_I],
      good_quiets(("fuse-over-cable", ["fan", "f_fan"], "5 A on about 9.6 A", True), ("main-switch", ["bat", "mainf", "sw"], "A switch is in the line", True)))

s = series24(Sys(), "victron-agm-super-cycle-12-100")
fridge(s, fuse="littelfuse-ato-5a", cable="h07v-k-1-5", m=3.0, pos="pos.t2", neg="neg.t2")
s.part("conv", "victron-orion-24-12-70").part("f_c", "littelfuse-midi-70a").part("f_o", "littelfuse-mega-100a").part("pos12", "busbar-red-6-stud")
s.joint("pos.t3", "f_c.a")
s.run("cin", "f_c.b", "conv.in-pos", "h07v-k-16", 1.0, cond("dcdc-input", inst="free-air"), also=["neg.t3", "conv.common-neg"])
s.run("cout", "conv.out-pos", "f_o.a", "h07v-k-35", 0.5, cond("general", inst="free-air"))
s.joint("f_o.b", "pos12.t1")
fan(s, pos="pos12.t2", neg="neg.t2")
known("agm-24v-converter", "electrical", "24 V AGM string with balancer, a 24 V fridge, and a 12 V fan through a converter", s,
      [FR24, FAN_I, num("voltage", 23.0, 29.0, "Two AGM in series", port="pos.t1"), num("voltage", 12.5, 14.0, "Orion 24/12 gives 13.2 V", port="pos12.t1")],
      good_quiets(("voltage-mismatch", ["fan", "fr"], "Each load at its own voltage", True), ("series-limit", ["batA", "batB"], "No limit stated for AGM on the part", False)))

s = fan(house12(Sys()))
s.part("mppt", "victron-smartsolar-100-30").part("panel", "solar-panel-200w-24v").part("iso", "pv-isolator-switch").part("f_mppt", "littelfuse-midi-40a")
s.run("pv", "panel.pos", "iso.pv-pos", "solar-cable-6", 3.0, PV, also=["panel.neg", "iso.pv-neg"])
s.run("pv2", "iso.out-pos", "mppt.pv-pos", "solar-cable-6", 1.0, cond("pv"), also=["iso.out-neg", "mppt.pv-neg"])
s.run("chg", "mppt.bat-pos", "f_mppt.a", "h07v-k-10", 1.0, CHARGE, also=["mppt.bat-neg", "neg.t3"])
s.joint("f_mppt.b", "pos.t3")
s.turn_on("panel")
known("solar", "electrical", "One panel, an isolator, a 100/30 controller with its 40 A fuse", s, [FAN_I],
      good_quiets(("device-fuse-range", ["f_mppt", "mppt"], "40 A is in 35-40 A", True), ("fuse-over-cable", ["chg", "f_mppt"], "40 A on about 43.5 A; 60 A ≤ 63 A", True)))

s = fan(house12(Sys(), bat="liontron-lx-200"))
s.part("chg", "victron-blue-smart-ip22-12-30").part("f_chg", "littelfuse-midi-40a")
s.run("cdc", "chg.dc-pos", "f_chg.a", "h07v-k-10", 2.0, CHARGE, also=["chg.dc-neg", "neg.t3"])
s.joint("f_chg.b", "pos.t3")
shore(s, "chg.ac-in-l", "chg.ac-in-n")
s.turn_on("chg")
known("shore-charger", "electrical", "Shore inlet, RCD, breaker, and a 30 A charger", s, [FAN_I],
      good_quiets(("rcd-missing", ["inlet", "rcd1", "chg"], "A 30 mA RCD is first after the inlet", True), ("device-cable-table", ["cdc", "chg"], "10 mm² up to 3 m", True)))

s = fan(house12(Sys(), bat="liontron-lx-200"))
start_batt(s)
s.part("xs", "victron-orion-xs-12-12-50").part("f_in", "littelfuse-midi-70a").part("f_out", "littelfuse-midi-70a")
s.joint("start.b-pos", "f_in.a")
s.run("dcin", "f_in.b", "xs.power-1", "h07v-k-16", 2.0, cond("dcdc-input", inst="free-air"), also=["gnd.bolt", "xs.power-2"])
s.run("dcout", "xs.power-3", "f_out.a", "h07v-k-16", 1.0, CHARGE_OPEN)
s.joint("f_out.b", "pos.t3")
known("alternator-dcdc", "electrical", "Alternator and starter battery, charging a lithium bank through an Orion XS", s, [FAN_I],
      good_quiets(("lfp-alternator", ["alt", "bat", "dcin"], "An Orion XS sits between them", True), ("device-fuse-range", ["f_in", "f_out", "xs"], "70 A is in 60-70 A", True)))

s = house12(Sys(), bat="liontron-lx-200")
s.part("conv", "victron-orion-tr-smart-12-24-15").part("f_in", "littelfuse-midi-60a").part("f_out", "littelfuse-midi-30a").part("fr", "kissmann-kb-43")
s.joint("pos.t2", "f_in.a")
s.run("cin", "f_in.b", "conv.in-pos", "h07v-k-16", 1.5, cond("dcdc-input", inst="free-air"), also=["neg.t2", "conv.in-neg"])
s.joint("conv.out-pos", "f_out.a")
s.run("fr", "f_out.b", "fr.pos", "h07v-k-10", 2.0, cond("general", inst="free-air"), also=["conv.out-neg", "fr.neg"])
s.turn_on("conv", "fr")
known("step-up-24v", "electrical", "A 24 V fridge on its own side of a 12/24 converter", s, [FR24],
      good_quiets(("voltage-mismatch", ["fr", "conv"], "A 24 V output, a fridge that takes 24 V", True), ("device-cable-table", ["cin", "fr", "conv"], "16 mm² beats 10 mm², 10 mm² beats 6 mm²", True)))

s = fresh(house12(Sys()))
pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
s.part("tap", "drink-water-faucet")
s.run("w3", "pump.out", "tap.in", "reliance-hose-12", 2.0)
s.turn_on("pump")
grey_side(s, "tap.spout")
known("cold-water", "water", "Fresh tank, strainer, pump, tap, sink, trap, grey tank and closable outlet", s,
      [num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="tap.in"), num("current", 6.0, 8.0, "Seaflo 7 A", "part facts", runs=["pp"])],
      good_quiets(("cross-connection", ["w_t", "tank", "trap"], "Grey stays on the grey side", True), ("trap", ["sink", "w_t"], "A trap is drawn", True), ("grey-closable", ["grey", "w_d"], "A valve is drawn", True)),
      notes="The only valve in the catalog is labelled potable. A real ball valve on a waste line is ordinary; if a check calls this a cross-connection, it's the part's label.")

s = fresh(house12(Sys()))
pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
s.part("man", "lilie-manifold-4-65026").part("tap", "kitchen-faucet").part("boiler", "isotemp-slim-15")
s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
s.run("w4", "man.out-1", "tap.cold", "barb-hose-10", 2.0)
s.run("w5", "man.out-2", "boiler.cold-in", "barb-hose-10", 0.5)
s.run("w6", "boiler.hot-out", "tap.hot", "barb-hose-10", 1.5)
s.turn_on("pump", "boiler")
grey_side(s, "tap.spout")
shore(s, "boiler.mains-l", "boiler.mains-n", "abb-s201-c10", "h07v-k-2-5", run_out="heat")
known("hot-water-shore", "water", "Hot and cold, an Isotemp on shore power, drains to a closable outlet", s,
      [num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar under Isotemp's 7 bar", port="boiler.cold-in"), HEAT_I],
      good_quiets(("heater-pressure", ["boiler"], "3.8 bar under 7 bar", True), ("component-pressure", ["man", "w4", "w5"], "Manifold 8 bar", False), ("rcd-missing", ["inlet", "rcd1", "boiler"], "RCD after the inlet", True)))

s = fan(house12(Sys()))
s.part("cyl", "lpg-cylinder").part("reg", "lpg-regulator-30-mbar").part("cooker", "gas-cooker-2-burner")
s.run("g0", "cyl.out", "reg.in", "lpg-hose", 0.4)
s.run("g1", "reg.out", "cooker.in", "lpg-pipe", 1.0)
known("gas-cooker", "gas", "A cylinder, regulator and cooker next to a 12 V fan", s, [FAN_I],
      good_quiets(("gas-regulator", ["cooker", "cyl", "reg"], "A 30 mbar regulator is first", False)))

s = lfp_bank(Sys(), string_fuses=True, sys_cable="h07v-k-70")
fan(s)
fridge(s, pos="pos.t3", neg="neg.t3")
known("parallel-bank", "electrical", "Two lithium batteries in parallel, fused singly, with a BMS and a system cable twice the string's", s, [FAN_I, FR_I],
      good_quiets(("string-fuse", ["batA", "batB"], "Each has a fuse", True), ("system-cable-area", ["sys", "sys2", "sys3", "sys4"], "70 mm² for two 35 mm²", True), ("bms", ["batA", "batB", "bms"], "A BMS is in the positive", True)))

# The whole van
s = Sys()
s.part("batA", "liontron-lx-200").part("batB", "liontron-lx-200").part("fA", "littelfuse-mega-125a").part("fB", "littelfuse-mega-125a")
s.part("mainf", "littelfuse-mega-225a").part("sw", "victron-battery-switch-275")
s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-250a-4p").part("gnd", "chassis-ground-point")
s.joint("batA.b-pos", "fA.a").joint("batB.b-pos", "fB.a")
OPEN35 = cond("main", inst="free-air")
s.run("strA", "fA.b", "mainf.a", "h07v-k-35", 1.0, OPEN35)
s.run("strB", "fB.b", "mainf.a", "h07v-k-35", 1.0, OPEN35)
s.run("sys2", "mainf.b", "sw.a", "h07v-k-70", 0.5, MAIN_OPEN)
s.run("sys3", "sw.b", "pos.t1", "h07v-k-70", 0.5, MAIN_OPEN)
s.run("retA", "batA.b-neg", "neg.t1", "h07v-k-70", 1.0, MAIN_OPEN)
s.run("retB", "batB.b-neg", "neg.t1", "h07v-k-70", 1.0, MAIN_OPEN)
s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-70", 0.5, MAIN_OPEN)
compact(s, pos="pos.t2", neg="neg.t2")
s.part("heater", "isotemp-slim-15")
ac_feed(s, "inv.ac-out-l", "inv.ac-out-n", "rcd", "mcb", "abb-s201-c10", "heater.mains-l", "heater.mains-n", "ac0", "heat")
s.part("inlet", "shore-inlet-cee-16a")
ac_feed(s, "inlet.l", "inlet.n", "rcd1", "mcb1", "abb-s201-c16", "inv.ac-in-l", "inv.ac-in-n", "acin", "acout", "h07v-k-4")
s.run("pe1", "inlet.pe", "gnd.bolt", "h07v-k-4", 2.0, AC)
start_batt(s)
s.part("f_st", "littelfuse-ato-5a")
s.joint("start.b-pos", "f_st.a")
s.run("st", "f_st.b", "inv.starter", "h07v-k-1-5", 3.0, GENERAL)
s.part("xs", "victron-orion-xs-12-12-50").part("f_in", "littelfuse-midi-70a").part("f_out", "littelfuse-midi-70a")
s.joint("start.b-pos", "f_in.a")
s.run("dcin", "f_in.b", "xs.power-1", "h07v-k-16", 2.0, cond("dcdc-input", inst="free-air"), also=["gnd.bolt", "xs.power-2"])
s.run("dcout", "xs.power-3", "f_out.a", "h07v-k-16", 1.0, CHARGE_OPEN)
s.joint("f_out.b", "pos.t3")
s.part("mppt", "victron-smartsolar-100-30").part("panel", "solar-panel-200w-24v").part("f_mppt", "littelfuse-midi-40a")
s.run("pv", "panel.pos", "mppt.pv-pos", "solar-cable-6", 4.0, PV, also=["panel.neg", "mppt.pv-neg"])
s.run("chg", "mppt.bat-pos", "f_mppt.a", "h07v-k-10", 1.0, CHARGE, also=["mppt.bat-neg", "neg.t3"])
s.joint("f_mppt.b", "pos.t4")
fridge(s, pos="pos.t5", neg="neg.t3")
fresh(s)
pumped(s, "seaflo-sfdp1-030-055-42", "pos.t6", "neg.t3")
s.part("man", "lilie-manifold-4-65026").part("tap", "kitchen-faucet")
s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
s.run("w4", "man.out-1", "tap.cold", "barb-hose-10", 2.0)
s.run("w5", "man.out-2", "heater.cold-in", "barb-hose-10", 0.5)
s.run("w6", "heater.hot-out", "tap.hot", "barb-hose-10", 1.5)
s.part("sink", "kitchen-sink").part("trap", "sink-trap").part("grey", "reimo-61054-grey-93").part("valve", "ball-valve-pex-a").part("drain", "drain-outlet")
s.joint("tap.spout", "sink.tap")
s.run("w_s", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.2)
s.run("w_t", "trap.out", "grey.inlet", "reich-waste-pipe-65160", 1.0)
s.run("w_g", "grey.outlet", "valve.a", "reich-waste-pipe-65160", 0.3)
s.run("w_d", "valve.b", "drain.in", "reich-waste-pipe-65160", 0.5)
s.turn_on("panel", "heater", "pump")
known("whole-van", "electrical", "A whole van: bank, inverter/charger, shore, alternator, solar, fridge, hot and cold water", s,
      [FR_I, HEAT_I, num("current", 6.0, 8.0, "Seaflo 7 A", "part facts", runs=["pp"]), num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="heater.cold-in")],
      good_quiets(("battery-capacity-range", ["inv"], "400 Ah in 200-700 Ah", True), ("fuse-over-cable", ["dc", "f_inv"], "200 A on 225 A", True), ("cable-current-capacity", ["dc"], "147 A on 225 A", True), ("heater-pressure", ["heater"], "3.8 bar under 7 bar", True)))


# ---- Adversarial --------------------------------------------------------------------------------------------------

s = fan(house12(Sys()))
s.part("mppt", "victron-smartsolar-75-15").part("panelA", "solar-panel-200w-24v").part("panelB", "solar-panel-200w-24v").part("f_mppt", "littelfuse-ato-20a")
s.run("pvA", "panelA.pos", "mppt.pv-pos", "solar-cable-6", 4.0, PV, also=["panelA.neg", "mppt.pv-neg"])
s.run("pvB", "panelB.pos", "mppt.pv-pos", "solar-cable-6", 4.0, PV, also=["panelB.neg", "mppt.pv-neg"])
s.run("chg", "mppt.bat-pos", "f_mppt.a", "h07v-k-6", 1.0, CHARGE, also=["mppt.bat-neg", "neg.t3"])
s.joint("f_mppt.b", "pos.t3")
s.turn_on("panelA", "panelB")
single(ADVERSARIAL, "adversarial", "panels-clip", "electrical", "Looks wrong: 400 W of panels on a controller for 220 W at 12 V. It only clips", s,
       quiets=[quiet("pv-over-power", ["mppt"], "Above nominal PV power it only clips", "E ENG-PV-02, SmartSolar datasheets")], numbers=[FAN_I])

s = house12(Sys())
fan(s)
single(ADVERSARIAL, "adversarial", "big-main-small-branch", "electrical", "Looks wrong: 1.5 mm² behind an 80 A main fuse. A 5 A fuse sits first on the branch", s,
       quiets=[quiet("branch-unprotected", ["fan"], "The branch fuse protects the cable; the order is what matters", "S 5.2", answered=True), quiet("fuse-over-cable", ["fan", "f_fan"], "5 A on about 9.6 A", "S 5.2", answered=True)], numbers=[FAN_I])

s = house12(Sys())
s.part("f_fan", "littelfuse-ato-5a").part("fan", "maxxair-maxxfan")
s.joint("neg.t2", "f_fan.a")
s.run("fan", "pos.t2", "fan.pos", "h07v-k-1-5", 3.0, GENERAL, also=["f_fan.b", "fan.neg"])
s.turn_on("fan")
single(ADVERSARIAL, "adversarial", "fuse-in-negative", "electrical", "Looks right: the circuit has a 5 A fuse. It is in the negative, and the positive has only the 80 A main fuse", s,
       flags=[flag("positive-unfused", "warning", ["fan"], "A short from positive to the bodywork bypasses the fuse in the negative", "E ENG-FUSE-04 and ENG-EARTH-02, Wiring Unlimited pp.33, 37", "each consumer individually fused in the positive", "read", also=["error"])], numbers=[FAN_I])

s = house12(Sys())
s.part("f_fan", "littelfuse-ato-5a").part("fan", "maxxair-maxxfan")
s.run("fan", "pos.t2", "f_fan.a", "h07v-k-1-5", 3.0, GENERAL)
s.joint("f_fan.b", "fan.pos")
s.run("fanr", "neg.t2", "fan.neg", "h07v-k-1-5", 3.0, GENERAL)
s.turn_on("fan")
single(ADVERSARIAL, "adversarial", "fuse-at-far-end", "electrical", "Looks right: same fuse, same cable. The order hides it: the fuse is at the load, so 3 m of cable has only the 80 A main behind it", s,
       flags=[flag("branch-unprotected", "error", ["fan"], "A different wiring order: the fuse protects the fan and not the cable", IN_IZ, Q_INIZ, "second-hand", 80, 1, "A")], numbers=[FAN_I])

s = Sys()
s.part("mainf", "littelfuse-mega-225a").part("sw", "victron-battery-switch-275").part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-250a-4p").part("gnd", "chassis-ground-point")
s.part("hub", "victron-busbar-250a-4p").part("hub2", "victron-busbar-250a-4p")
for i, port in zip("ABCD", ["hub.t1", "hub.t2", "hub.t3", "hub2.t1"]):
    s.part("bat" + i, "liontron-lx-200").part("f" + i, "littelfuse-mega-125a")
    s.joint(f"bat{i}.b-pos", f"f{i}.a")
    s.run("str" + i, f"f{i}.b", port, "h07v-k-35", 1.0, cond("main", inst="free-air"))
    s.run("ret" + i, f"bat{i}.b-neg", "neg.t1", "h07v-k-35", 1.0, cond("main", inst="free-air"))
s.run("hubs", "hub.t4", "hub2.t2", "h07v-k-70", 0.3, MAIN_OPEN)
s.run("sys", "hub2.t3", "mainf.a", "h07v-k-70", 0.5, MAIN_OPEN)
s.run("sys2", "mainf.b", "sw.a", "h07v-k-70", 0.5, MAIN_OPEN)
s.run("sys3", "sw.b", "pos.t1", "h07v-k-70", 0.5, MAIN_OPEN)
s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-70", 0.5, MAIN_OPEN)
compact(s, pos="pos.t2", neg="neg.t2")
fan(s, pos="pos.t3", neg="neg.t3")
single(ADVERSARIAL, "adversarial", "bank-over-inverter-max", "electrical", "Two facts: each battery is fine, and four of them pass the Compact's 700 Ah", s,
       flags=[flag("battery-capacity-range", "warning", ["inv"], "Four 200 Ah batteries are 800 Ah; the part's maker range ends at 700 Ah", "E ELEC-INV-02", "Battery capacity outside maker's range", "read", 700, 1, "Ah")], numbers=[FAN_I])

s = fan(house12(Sys(), bat="liontron-lx-200"))
orion_side(s, "h07v-k-6", 0.4, cond("dcdc-input"))
single(ADVERSARIAL, "adversarial", "maker-table-vs-cable", "electrical", "Looks right: the maker's own table, 6 mm² at 0.5 m under 60 A. The fuse doesn't protect that cable", s,
       flags=[flag("fuse-over-cable", "error", ["dcin", "f_in"], "60 A on 6 mm² in conduit at 40 °C, which carries about 30 A", "E 'Known conflict to test deliberately'", "The expected result is both shown", "read", 30.45, 5, "A", also=["warning"])],
       quiets=[quiet("device-cable-table", ["dcin", "orion"], "6 mm² passes the maker's row for 0.5 m. Both are to be shown, not one winning", "E 'Known conflict to test deliberately'", answered=True)], numbers=[FAN_I],
       tolerate=[tol("cable-current-capacity", ["dcin"], "Follows from the same cable, and it's right"), tol("fuse-margin", ["f_in", "dcin"], "The maker names 60 A; a calculation from 360 W at 8 V puts 1.25 x Ib above it")])

s = house12(Sys())
s.part("f_feed", "littelfuse-ato-7-5a").part("block", "blade-fuse-block-12-way")
s.joint("pos.t2", "f_feed.a")
s.run("feeder", "f_feed.b", "block.feed-pos", "h07v-k-1-5", 2.0, GENERAL, also=["neg.t2", "block.feed-neg"])
dc_load(s, "fan", "littelfuse-ato-5a", "h07v-k-1-5", 3.0, "maxxair-maxxfan", "block.out-1", "block.neg-1")
dc_load(s, "fr", "littelfuse-ato-7-5a", "h07v-k-2-5", 4.0, "kissmann-kb-43", "block.out-2", "block.neg-2", on=False)
dc_load(s, "pp", "littelfuse-ato-10a", "h07v-k-4", 3.0, "seaflo-sfdp1-030-055-42", "block.out-3", "block.neg-3", on=False, placement="pump")
single(ADVERSARIAL, "adversarial", "feeder-hidden-by-scenario", "electrical", "A fault hidden by what's on: only the fan runs, and all three loads share one 1.5 mm² feeder", s,
       flags=[flag("cable-current-capacity", "error", ["feeder"], "Fan 2.3, fridge 3.33, pump 7 A are 12.63 A with no diversity, on about 9.6 A. A design check can't depend on the scenario", "S SIZE-IB-14: sum of branch Ib; S 2 T1", Q_IZ, "read", 12.63, 1, "A"),
              flag("fuse-under-load", "error", ["f_feed", "feeder"], "A 7.5 A fuse under a 12.63 A sum", "E ENG-FUSE-01", "Ib ≤ In ≤ Iz", "second-hand", 12.63, 1, "A", also=["warning"])],
       numbers=[num("current", 2.0, 2.6, "Only the fan is on", runs=["feeder"])])

s = fresh(house12(Sys()))
pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
s.part("boiler", "isotemp-slim-15").part("tap", "kitchen-faucet").part("man", "lilie-manifold-4-65026")
s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
s.run("w4", "man.out-1", "tap.cold", "barb-hose-10", 2.0)
s.run("w5", "man.out-2", "boiler.cold-in", "barb-hose-10", 0.5)
s.run("w6", "boiler.hot-out", "tap.hot", "barb-hose-10", 1.5)
s.turn_on("pump")
single(ADVERSARIAL, "adversarial", "strong-pump-right-heater", "water", "Looks wrong: 3.8 bar on a boiler. This one is rated 7 bar", s,
       quiets=[quiet("heater-pressure", ["boiler"], "Isotemp states 7 bar", "Isotemp part facts", answered=True)],
       numbers=[num("worstPressure", 3.6, 4.0, "Seaflo 3.8 bar", port="boiler.cold-in")])

s = Sys()
s.part("bat", "victron-lifepo4-12-100-smart").part("bms", "battery-management-system").part("mainf", "littelfuse-midi-80a").part("sw", "victron-battery-switch-275")
s.part("pos", "busbar-red-6-stud").part("neg", "victron-busbar-150a-4p").part("gnd", "chassis-ground-point").part("spare", "busbar-red-6-stud")
s.joint("bat.b-pos", "mainf.a")
s.run("feed", "mainf.b", "sw.a", "h07v-k-35", 0.5, MAIN)
s.run("feed2", "sw.b", "pos.t1", "h07v-k-35", 0.5, MAIN)
s.run("bm1", "pos.t6", "bms.battery", "h07v-k-35", 0.3, MAIN)
s.run("bm2", "bms.load", "spare.t1", "h07v-k-35", 0.3, MAIN)
s.run("ret", "bat.b-neg", "neg.t1", "h07v-k-35", 1.0, MAIN)
s.run("earth", "neg.t4", "gnd.bolt", "h07v-k-35", 0.5, MAIN)
s.run("cell", "bat.bms", "bms.cells", "signal-wire-2-core", 0.5)
fan(s)
single(ADVERSARIAL, "adversarial", "bms-bypassed", "electrical", "Looks right: the BMS is drawn and wired to the cells. The fan is on the bus before it", s,
       flags=[flag("bms", "warning", ["bat", "bms", "fan"], "A load before the BMS can run the cells flat with nothing to stop it", "E ELEC-LFP-03, Lithium Smart manual", "LFP without a BMS controlling charge and load", "read", also=["error"])], numbers=[FAN_I])

s = fresh(house12(Sys()))
pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2")
s.part("check", "check-valve-34-npt").part("tap", "drink-water-faucet")
s.run("w3", "pump.out", "check.out", "reliance-hose-12", 0.6)
s.run("w4", "check.in", "tap.in", "reliance-hose-12", 2.0)
s.turn_on("pump")
single(ADVERSARIAL, "adversarial", "check-valve-backwards", "water", "Looks right: a one-way valve after the pump. It's fitted backwards, so no water passes", s,
       flags=[flag("check-valve-direction", "warning", ["check"], "Each port states its flow direction: the pump pushes into `out`", "The part's flowDirection facts, and what a one-way valve does", "flowDirection in, flowDirection out", "derived", also=["error"])],
       numbers=[num("current", 6.0, 8.0, "Seaflo 7 A", "part facts", runs=["pp"])])

s = fresh(house12(Sys()))
pumped(s, "shurflo-4009-101-b32", "pos.t2", "neg.t2", fuse="littelfuse-ato-5a")
s.part("man", "lilie-manifold-4-65026").part("tap", "comet-lucca").part("boiler", "truma-therme")
s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
s.run("w4", "man.out-1", "tap.cold-in", "barb-hose-10", 2.0)
s.run("w5", "man.out-2", "boiler.cold-in", "barb-hose-10", 0.5)
s.run("w6", "boiler.hot-out", "tap.hot-in", "barb-hose-10", 1.5)
s.turn_on("pump")
single(ADVERSARIAL, "adversarial", "low-pump-still-over-therme", "water", "Looks right: the smallest pump in the catalog, 1.37 bar. The Therme allows 1.2", s,
       flags=[flag("heater-pressure", "error", ["boiler"], "1.37 bar + 0.13 tolerance is 1.5 bar against 1.2. Therme: pressure-free, at or below 1.2 bar", "W HEAT-THERME-PRESS; W PUMP-TK7-112-SWITCH", "Worst-case shut-off is what a heater limit must be checked against", "read", 1.5, 0.1, "bar")],
       numbers=[num("worstPressure", 1.3, 1.6, "1.37 + 0.13 bar", port="boiler.cold-in")],
       tolerate=[tol("pipe-bore", PUMP_ROUTE, BORE_BASE)])


# ---- Missing data -------------------------------------------------------------------------------------------------

s = house12(Sys())
fan(s, fuse="anl-fuse")
single(MISSING, "missing-data", "fuse-no-rating", "electrical", "A generic ANL fuse with no rating stated, on a fan's cable", s,
       not_verified=[nv("fuse-over-cable", ["fan", "f_fan"], "The part states no rating, so the fuse can't be compared with the cable", "docs/packs.md, 'a check that needs an unknown fact answers not-verified'")])

s = house12(Sys())
fan(s, m=None)
single(MISSING, "missing-data", "no-length", "electrical", "A fan's cable with no length", s,
       not_verified=[nv("voltage-drop", ["fan"], "Without a length there is no drop", "E N01")])

s = fan(house12(Sys()))
single(MISSING, "missing-data", "lfp-no-short-circuit-figure", "electrical", "A lithium battery with a MIDI fuse rated 1000 A to interrupt", s,
       not_verified=[nv("interrupt-rating", ["mainf", "bat"], "No maker publishes this battery's short-circuit current", "S 5.3, 'Unknown Isc gives interrupt: not_verified'")])

s = series24(Sys(), "victron-agm-super-cycle-12-100")
fresh(s)
s.part("strainer", "yachticon-inline-65340").part("pump", "water-pump-compact").part("boiler", "isotemp-slim-15").part("tap", "kitchen-faucet").part("man", "lilie-manifold-4-65026")
s.run("w1", "tank.pickup", "strainer.in", "reliance-hose-12", 0.5)
s.run("w2", "strainer.out", "pump.in", "reliance-hose-12", 0.6)
s.run("w3", "pump.out", "man.in", "reliance-hose-12", 0.6)
s.run("w4", "man.out-1", "tap.cold", "barb-hose-10", 2.0)
s.run("w5", "man.out-2", "boiler.cold-in", "barb-hose-10", 0.5)
s.run("w6", "boiler.hot-out", "tap.hot", "barb-hose-10", 1.5)
dc_load(s, "pp", "littelfuse-ato-5a", "h07v-k-1-5", 3.0, "water-pump-compact", "pos.t2", "neg.t2", placement="pump")
single(MISSING, "missing-data", "pump-no-figures", "water", "A pump that states neither pressure nor current", s,
       not_verified=[nv("heater-pressure", ["boiler"], "A pump with no shut-off pressure can't be compared with 7 bar", "W TS-U-01"),
                     nv("load-current", ["pump", "pp"], "No current or power is stated for this 24 V pump", "docs/packs.md")])

s = fan(house12(Sys()))
s.part("mppt", "victron-smartsolar-75-15").part("panel", "solar-panel-200w-24v").part("f_mppt", "littelfuse-ato-20a")
s.run("pv", "panel.pos", "mppt.pv-pos", "solar-cable-6", 4.0, PV, also=["panel.neg", "mppt.pv-neg"])
s.run("chg", "mppt.bat-pos", "f_mppt.a", "h07v-k-6", 1.0, CHARGE, also=["mppt.bat-neg", "neg.t3"])
s.joint("f_mppt.b", "pos.t3")
s.turn_on("panel")
single(MISSING, "missing-data", "panel-no-voc", "electrical", "A panel with only a power figure, on a 75 V controller", s,
       not_verified=[nv("pv-voltage", ["mppt", "panel", "pv"], "A 24 V panel's open-circuit voltage isn't stated", "E N02 and ELEC-PV-01")])

s = Sys()
s.part("city", "water-source").part("nrv", "check-valve-34-npt").part("man", "lilie-manifold-4-65026").part("tap", "comet-lucca")
s.run("w1", "city.out", "nrv.in", "barb-hose-10", 3.0)
s.run("w2", "nrv.out", "man.in", "barb-hose-10", 0.5)
s.run("w3", "man.out-1", "tap.cold-in", "barb-hose-10", 2.0)
single(MISSING, "missing-data", "city-water-unstated", "water", "City water of unknown pressure on a tap rated 3 bar", s,
       not_verified=[nv("component-pressure", ["tap", "w3", "city"], "The part says its supply pressure is unstated", "water-source part facts, isSupplyUnstated")])

s = house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True)
compact(s)
s.part("panel", "ac-distribution-panel").part("heater", "isotemp-slim-15")
s.run("ac0", "inv.ac-out-l", "panel.in-l", "h07v-k-2-5", 0.5, AC, also=["inv.ac-out-n", "panel.in-n"])
s.run("heat", "panel.out-1-l", "heater.mains-l", "h07v-k-2-5", 2.0, AC, also=["panel.out-1-n", "heater.mains-n"])
s.turn_on("heater")
single(MISSING, "missing-data", "panel-contents-unstated", "electrical", "A distribution panel that doesn't say what's in it, after an inverter", s,
       not_verified=[nv("rcd-missing", ["panel", "inv", "heater", "heat"], "It may hold an RCD. The part says its contents are unstated", "ac-distribution-panel part facts")])

s = Sys()
s.part("tap", "drink-water-faucet").part("sink", "kitchen-sink").part("trap", "sink-trap").part("grey", "reimo-61054-grey-93").part("valve", "ball-valve-pex-a").part("drain", "drain-outlet")
s.joint("tap.spout", "sink.tap")
s.run("w_s", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.2)
s.run("w_t", "trap.out", "grey.inlet", "reich-waste-pipe-65160", 1.0)
s.run("w_g", "grey.outlet", "valve.a", "reich-waste-pipe-65160", 0.3)
s.run("w_d", "valve.b", "drain.in", "reich-waste-pipe-65160", 0.5)
single(MISSING, "missing-data", "drain-no-heights", "water", "A drain with no heights on any port", s,
       not_verified=[nv("drain-fall", ["w_t", "w_s", "sink", "grey"], "Nothing says whether it falls", "W TS-U-02")])

s = house12(Sys())
s.part("tank", "reimo-61059-fresh-112").part("inlet_w", "water-filler-inlet")
s.run("fill", "inlet_w.out", "tank.fill", "filler-hose-40", 1.0)
pumped(s, "seaflo-sfdp1-030-055-42", "pos.t2", "neg.t2", tank_port="tank.drain")
s.part("tap", "drink-water-faucet")
s.run("w3", "pump.out", "tap.in", "reliance-hose-12", 2.0)
single(MISSING, "missing-data", "tank-no-vent-stated", "water", "A fresh tank that has no vent port and doesn't say it has none", s,
       not_verified=[nv("tank-vent", ["tank"], "hasVent is unstated on this tank", "W WAT-P-05, 'missing: not verified'")])

s = house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True)
s.part("inv", "victron-multiplus-ii-12-3000-120").part("f_inv", "littelfuse-mega-400a")
s.joint("pos.t3", "f_inv.a")
s.run("dcA", "f_inv.b", "inv.dc-pos", "battery-cable-1-0-awg", 2.0, MAIN_OPEN, also=["neg.t3", "inv.dc-neg"])
s.run("dcB", "f_inv.b", "inv.dc-pos", "battery-cable-1-0-awg", 2.0, MAIN_OPEN, also=["neg.t3", "inv.dc-neg"])
s.run("pe", "inv.pe", "gnd.bolt", "h07v-k-16", 1.0, MAIN)
single(MISSING, "missing-data", "cable-type-unstated", "electrical", "Battery cable of unstated insulation on a MultiPlus that asks for 90 °C", s,
       not_verified=[nv("insulation-temperature", ["dcA", "dcB", "inv"], "The cable states no type or temperature", "E ELEC-CBL-01, MP-II 4.3; this cable's part facts")],
       notes="The bank is too small for this inverter, and other findings are due; only the unknown cable is at stake here.",
       tolerate=[tol("battery-capacity-range", ["inv", "bat"], "200 Ah under 400 Ah, a real finding this case isn't about"),
                 tol("fuse-over-cable", ["dcA", "dcB", "f_inv", "mainf"], "A real finding this case isn't about"),
                 tol("short-circuit-only-fuse", ["f_inv"], "MEGA 400 A, a real finding this case isn't about"),
                 tol("cable-current-capacity", ["dcA", "dcB"], "A real finding this case isn't about")])


# ---- Half drawn ---------------------------------------------------------------------------------------------------

s = fan(house12(Sys(), bat="liontron-lx-200", main="littelfuse-mega-225a", big=True))
s.part("inv", "victron-multiplus-compact-12-1600-70").part("f_inv", "littelfuse-mega-200a")
s.joint("pos.t3", "f_inv.a")
s.run("dc", "f_inv.b", "inv.dc-pos", "h07v-k-16", 3.0, MAIN_OPEN, also=["neg.t3", "inv.dc-neg"])
single(HALF, "half-drawn", "inverter-no-ac-yet", "electrical", "An inverter whose AC side and earth aren't drawn yet, on a cable far too thin", s,
       flags=[flag("device-cable-table", "error", ["dc", "inv"], "Compact 12/1600: 70 mm² from 1.5 m to 5 m", "E ELEC-INV-01, part's cable table", "Inverter DC fuse or cable differs from maker's table", "read", 70, 0.5, "mm²"),
              flag("cable-current-capacity", "error", ["dc"], "16 mm² in free air at 30 °C carries 90 A; the inverter draws about 147 A at cut-out", IZ, Q_IZ, "second-hand", 90, 15, "A"),
              flag("fuse-over-cable", "error", ["dc", "f_inv"], "200 A on about 90 A", IN_IZ, Q_INIZ, "second-hand", 90, 15, "A")],
       quiets=[quiet("rcd-missing", ["inv"], "The AC side is unfinished", "docs: what isn't connected is no fault"), quiet("inverter-bonding", ["inv"], "The earth lug is unfinished", "docs: what isn't connected is no fault")],
       listed=["inv.ac-out-l", "inv.ac-out-n", "inv.pe", "inv.ac-in-l"], numbers=[FAN_I])

s = fresh(house12(Sys()))
s.part("strainer", "yachticon-inline-65340").part("pump", "shurflo-4008-101-e65")
s.run("w1", "tank.pickup", "strainer.in", "barb-hose-10", 0.5)
s.run("w2", "strainer.out", "pump.in", "barb-hose-10", 0.6)
single(HALF, "half-drawn", "pump-not-finished", "water", "A pump with no outlet or power yet, on a suction hose too thin for it", s,
       flags=[flag("pipe-bore", "error", ["w2", "pump"], "The part states 13 mm; the hose is 10 mm", "W PUMP-TK2-ID", "Plumbing must have at least 13 mm inner diameter", "read", 13, 0.5, "mm", also=["warning"])],
       listed=["pump.out", "pump.pos", "pump.neg"], quiets=[quiet("load-current", ["pump"], "Power isn't drawn yet", "docs: what isn't connected is no fault")])

s = house12(Sys())
s.part("f_fan", "littelfuse-ato-40a").part("fan", "maxxair-maxxfan")
s.joint("pos.t2", "f_fan.a")
s.run("fan", "f_fan.b", "fan.pos", "h07v-k-1-5", 3.0, GENERAL)
single(HALF, "half-drawn", "no-return-yet", "electrical", "A fan with its positive drawn and no return yet, under a 40 A fuse", s,
       flags=[flag("fuse-over-cable", "error", ["fan", "f_fan"], "The fuse and the cable are both drawn, and 40 A is on about 9.6 A", IN_IZ, Q_INIZ, "second-hand", 9.57, 1.5, "A")],
       quiets=[quiet("polarity", ["fan"], "A missing return isn't a reversal", "docs: what isn't connected is no fault")], listed=["fan.neg"])

s = series24(Sys(), "liontron-lx-200", balancer=False)
s.part("mppt", "victron-smartsolar-100-30")
fridge(s, fuse="littelfuse-ato-5a", cable="h07v-k-1-5", m=3.0, pos="pos.t2", neg="neg.t2")
single(HALF, "half-drawn", "controller-placed-only", "electrical", "A controller placed with nothing on it, in a system with a real series fault", s,
       flags=[flag("series-limit", "error", ["batA", "batB"], "The Liontron LX 200's part facts give maxSeries 1", "E ELEC-SER-01", "Series count above maker's limit", "read", 2, 1, "in series")],
       quiets=[quiet("device-fuse-range", ["mppt"], "Nothing is on it yet", "docs: what isn't connected is no fault")],
       listed=["mppt.bat-pos", "mppt.pv-pos"], numbers=[FR24])

s = Sys()
s.part("tank", "water-tank-107l").part("tap", "kitchen-faucet").part("sink", "kitchen-sink").part("trap", "sink-trap").part("grey", "reimo-61054-grey-93")
s.joint("tap.spout", "sink.tap")
s.run("w_s", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.2)
s.run("w_t", "trap.out", "tank.vent", "reich-waste-pipe-65160", 1.0)
single(HALF, "half-drawn", "tap-without-supply", "water", "A tap with no supply yet, and a sink draining into the fresh tank", s,
       flags=[flag("cross-connection", "error", ["w_t", "tank", "trap"], "Grey water into a potable tank, drawn in full", "W WATER-TRINKWV-13", "A connection to a non-potable system requires a safety device", "read")],
       quiets=[quiet("trap", ["sink", "w_s"], "A trap is drawn", "W WAT-S-09")],
       listed=["tap.cold", "tap.hot", "tank.pickup", "grey.inlet"])


# ---- Writing ------------------------------------------------------------------------------------------------------

TOPICS = {
    "fuse-over-cable": "A fuse larger than its cable carries (In ≤ Iz, I2 ≤ 1.45 Iz)",
    "cable-current-capacity": "A cable's derated capacity below the current it carries",
    "voltage-drop": "Loop voltage drop above its limit, or unknowable without a length",
    "string-fuse": "A parallel battery without its own positive fuse",
    "system-cable-area": "The cable after a parallel bank smaller than strings times string area",
    "series-limit": "More batteries in series than the maker allows",
    "midpoint-tap": "A load taken from the middle of a series string",
    "battery-capacity-range": "Bank capacity outside a device maker's range",
    "device-fuse-range": "A fuse outside a device maker's stated range",
    "device-fuse-limit": "A fuse above what a device's maker names",
    "polarity": "Positive and negative reversed, through whatever conducts",
    "rcd-missing": "No RCD where AC needs one, or nothing says whether there is one",
    "inverter-bonding": "An inverter's case not bonded to the chassis",
    "neutral-earth-link": "No neutral-earth link in inverter mode",
    "ac-input-protection": "AC input breaker above the maker's limit",
    "device-cable-table": "A cable below the maker's table for its length",
    "shared-inverter-fuse": "Several inverters behind one fuse",
    "main-switch": "No main isolating switch",
    "fuse-distance": "The first fuse far from the battery",
    "branch-unprotected": "A branch whose cable only an upstream fuse covers, whatever fuse exists elsewhere",
    "short-circuit-only-fuse": "A short-circuit-only fuse as the overload protection",
    "lfp-alternator": "A lithium bank on an alternator with nothing limiting current",
    "voltage-mismatch": "A device on a voltage it isn't for",
    "heater-pressure": "Worst-case pressure at a boiler over its limit",
    "component-pressure": "Worst-case pressure at a tap or pipe over its rating",
    "drain-valve": "A boiler without the safety or drain valve its maker asks for",
    "cross-connection": "Non-potable water connected to potable with no safety device",
    "trap": "A fixture draining to a tank with no trap",
    "strainer": "No strainer on the pump's inlet side",
    "pipe-bore": "Pipe bore at a pump under the maker's minimum",
    "mains-reducer": "City water to a boiler with no reducer",
    "accumulator-side": "An accumulator on the suction side",
    "frost-drain-outside": "A safety drain not led outside",
    "gas-regulator": "A gas appliance with no 30 mbar regulator",
    "grey-closable": "A grey tank with no closable outlet",
    "positive-unfused": "A fuse on the negative and none on the positive",
    "pv-over-power": "PV power above the controller's nominal",
    "fuse-under-load": "A fuse smaller than the current behind it",
    "bms": "A lithium battery that needs a BMS, with load or charge not under one",
    "check-valve-direction": "A one-way valve fitted against the flow",
    "fuse-margin": "A fuse under the 1.25 margin on its current",
    "interrupt-rating": "A fuse's interrupt rating against the battery's short-circuit current",
    "pv-voltage": "Array open-circuit voltage against the controller's limit",
    "drain-fall": "Whether a drain falls to the tank",
    "tank-vent": "Whether a tank has an air path",
    "insulation-temperature": "Cable insulation against a device's temperature requirement",
    "load-current": "A load whose current can't be known",
}


def clean(cases):
    for c in cases:
        c["expected"] = {k: v for k, v in c["expected"].items() if v}
    return cases


os.makedirs(os.path.join(HERE, "cases"), exist_ok=True)
for name, store in [("pairs", PAIRS), ("known-good", KNOWN), ("adversarial", ADVERSARIAL), ("missing-data", MISSING), ("half-drawn", HALF)]:
    with open(os.path.join(HERE, "cases", name + ".json"), "w") as f:
        json.dump(clean(store), f, indent=1, ensure_ascii=False)
topics_path = os.path.join(HERE, "topics.json")
if not os.path.exists(topics_path):
    with open(topics_path, "w") as f:
        json.dump({k: {"what": v, "ruleIds": []} for k, v in TOPICS.items()}, f, indent=1, ensure_ascii=False)
flags = [f for c in PAIRS + KNOWN + ADVERSARIAL + MISSING + HALF for f in c["expected"].get("flag", [])]
print(len(PAIRS) // 2, "pairs", len(KNOWN), "good", len(ADVERSARIAL), "adversarial", len(MISSING), "missing", len(HALF), "half")
print("flags", len(flags), "with a value", sum(1 for f in flags if "value" in f))
print("largest good", max(len(c["system"]["parts"]) for c in KNOWN))
