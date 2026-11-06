#!/usr/bin/env python3
"""Writes cases/*.json and the topic list of the second blind test.

Every system uses catalog parts as they are: a case names a part ID and nothing else, so no fact can be added or changed.
Expected answers are written from the sources below, before the checks are run on any of these systems.
"""

import copy
import glob
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
PACKS = os.path.join(HERE, "../../../../packs")
PART_ID = {}
for pack in ["electrical-eu", "water-eu", "gas-diesel"]:
    for path in glob.glob(f"{PACKS}/{pack}/parts/*.json"):
        name = os.path.basename(path)[:-5]
        PART_ID[name] = f"{pack}/{name}"


def part(name):
    return PART_ID[name]


# ---------------------------------------------------------------------------------------------------------------------
# Sources: where each expectation comes from, with under 15 words of the source's own wording
# ---------------------------------------------------------------------------------------------------------------------

WU = "Victron Wiring Unlimited rev 04"
INV = "Victron Inverter VE.Direct, Smart and SUN manual rev 02"
MP2 = "Victron MultiPlus-II 230V manual"
LFP = "Victron Lithium Smart battery manual"
S = {
    "consumer": (f"{WU}, p.36", "Each individual consumer needs to have an individual fuse.", "read"),
    "positive": (f"{WU}, p.36", "The fuse is placed in the positive cable.", "read"),
    "mainfuse": (f"{WU}, p.36", "A DC circuit usually contains a main battery fuse", "read"),
    "interrupt": (f"{WU}, p.39", "at least one fuse in the DC line must have an interrupt rating", "read"),
    "drop": (f"{WU}, p.13", "we advise aiming for a voltage drop no bigger than 2.5%", "read"),
    "multi": (f"{WU}, p.40", "Each unit must be fused individually", "read"),
    "rcd": (f"{WU}, p.63", "The use of an RCD is compulsory in all AC installations.", "read"),
    "dcground": (f"{WU}, p.69", "able to carry a fault current at least equal to the DC fuse rating", "read"),
    "pvground": (f"{WU}, p.69", "Do not ground the positive or negative of the PV array.", "read"),
    "isolator": (f"{WU}, p.40", "make sure that the isolator switch is rated to the currents", "read"),
    "inv15": (f"{INV}, p.7", "an additional fuse or DC circuit breaker must be added to the battery cable", "read"),
    "invclose": (f"{INV}, p.7", "located close to the battery", "read"),
    "invn": (f"{INV}, p.8", "an internal or external neutral to ground connection needs to be made", "read"),
    "invchassis": (f"{INV}, p.3", "The chassis must be grounded.", "read"),
    "invreverse": (f"{INV}, p.7", "will cause damage to the inverter", "read"),
    "invinternal": (f"{INV}, internal fuse table, through the part's source", "12/800 16mm² 25mm² 150A, 32V, MIDI Yes", "read"),
    "mp2acin": (f"{MP2}, p.18", "The AC input must be protected by a fuse or magnetic circuit breaker", "read"),
    "mp2rcd": (f"{MP2}, p.18", "must be included in series with the output", "read"),
    "mp2relay": (f"{MP2}, p.18", "automatically connects the Neutral output to the chassis", "read"),
    "mp2table": (f"{MP2}, section 4.3, through the part's source", "12/3000/120 400 - 1200Ah 400A 2x 50 mm2 2x 70 mm2", "read"),
    "mp2temp": (f"{MP2}, section 4.3, through the part's source", "DC cables should be copper, with a 90ºC (194ºF) rating", "read"),
    "conduit": (f"{INV}, through the part's source", "Do not locate battery cables in a closed conduit", "read"),
    "midpoint": (f"{LFP}, 4.5.5, p.20", "Do not interconnect midpoints nor connect anything else at the DC system midpoints.", "read"),
    "parallel": (f"{LFP}, 4.5.4, p.20", "Fuse each battery on the positive side.", "read"),
    "shunt": ("Victron BMV and SmartShunt manual rev 20, p.11", "there should be no other connections on this side of the shunt", "read"),
    "orion": ("Victron Orion-Tr Smart manual, 4.2 Cable and fuse recommendations", "Minimum cable gauge", "read"),
    "orionfuse": ("Victron Orion-Tr Smart manual, 4.2, with electrical.md known conflict", "12V 60A 6mm", "read"),
    "ietrcd": ("IET Wiring Matters on BS 7671 Section 721, p.5", "interrupting all live conductors is required to be provided", "read"),
    "ietcpc": ("IET Wiring Matters on BS 7671 Section 721, p.5", "The wiring system must include a circuit protective conductor", "read"),
    "main": ("VDE Verlag summary of DIN VDE 0100-721, in electrical.md REG-VDE721-CHANGES", "own main isolating switch on all live conductors, readily accessible", "second-hand"),
    "abb": ("DIN VDE 0100-430 as reported by ABB, in electrical.md ENG-FUSE-01", "Ib ≤ In ≤ Iz and I2 ≤ 1.45·Iz, from DIN VDE 0100-430", "second-hand"),
    "autopump": ("Autoterm Air manual 2023, p.4", "Fuel is supplied by a separate fuel pump", "read"),
    "autofuse": ("Autoterm Air manual 2023, p.5", "Do not use fuses rated differently from indicated on the electric circuit diagram.", "read"),
    "combi": ("Truma Dealer Catalog 2025, Combi D, through the part's source", "Maximum pressure when using a pressure pump for water Max. 2.8 bar", "read"),
    "therme": ("Truma Dealer Catalog 2025, Therme, through the part's specs", "Pump pressure max 1.2 bar", "read"),
    "nrv": ("Truma BG 10 / BGE 10 installation instructions, through the part's source", "We recommend installing a non-return valve", "read"),
    "drainvalve": ("Truma BG 10 / BGE 10 installation instructions, through the part's source", "the drain valve (14) must always be used", "read"),
    "trinkwv": ("TrinkwV 2023 § 13(3), in water-gas.md WATER-TRINKWV-13", "A connection to a non-potable system requires a safety device.", "read"),
    "strainer": ("Pentair SHURFLO 4008 manual, through the part's source", "must use an adequate 50-mesh strainer", "second-hand"),
    "ltseries": ("Liontron LX 150 datasheet, through the part's specs", "Parallel allowed, series not allowed", "read"),
    "ltdischarge": ("Liontron LX 150 datasheet, through the part's specs", "Continuous discharge 150 A", "read"),
    "ltcharge": ("Liontron LX 150 datasheet, through the part's specs", "Charge max 150 A", "read"),
    "gasreg": ("Truma Combi manual and G 607 extract, in water-gas.md GAS-PRESSURE", "only regulators to DIN EN 16129 with a fixed 30 mbar", "read"),
    "mpptfuse": ("Victron SmartSolar 100/30 manual rev 13, through the part", "Battery fuse 35-40 A", "read"),
    "mb769": ("TÜV-Verband MB FZMO 769 3.1.2, in electrical.md ELEC-STD-PV-MB-3", "Exterior cable not EN 50618, or not flexible", "read-part"),
    "alternator": ("Victron van drawing, in electrical.md ENG-ALT-02", "most 12 V alternators overheat and fail at maximum output", "read"),
    "compact": ("Victron MultiPlus Compact manual, through the part", "Battery 200-700 Ah", "read"),
    "maxx": ("MaxxFan operating guide, in sizing-method.md DEV-MAX-01", "MaxxFan: nominal 12 V", "read"),
    "mega": ("Littelfuse MEGA data sheet, through the part's source", "MEGA and MEGA Clear Top Fuse Rated 32V", "read"),
    "kissmann": ("Owner's note on the part, no maker sheet found", "12V 3,33A, or 24V 1,67A", "read"),
    "flow": ("The part's own port facts", "flowDirection in, flowDirection out", "read"),
}
MISSING = {
    "drop": "electrical.md N01: a cable with no length leaves voltage drop not verified",
    "voc": "electrical.md N02 and the part: solar-panel-200w-24v states no open-circuit voltage",
    "temp": "MultiPlus-II manual 4.3 asks 90 C copper; battery-cable parts state no temperature",
    "isc": "electrical.md N03 and ENG-ISC-05: the Liontron part states no internal resistance or short-circuit current",
    "alt": "electrical.md ELEC-ALT-01: spare current rarely known; alternator-12v states no rated current",
    "unrated": "The part `anl-fuse` says rating not chosen",
    "fiamma": "The part: Fiamma gives no shut-off for this code (isShutOffUnresolved)",
    "vent": "water-gas.md WAT-P-05; reimo-61059-fresh-112 states no vent",
    "hose": "water-gas.md TS-U-03 and HEAT-COMBI-LINES: 4.5 bar and +80 C are required; the hose states no rating",
    "source": "water-gas.md TS-U-01 pattern; water-source states no pressure",
    "rcdpanel": "IET p.5 asks 30 mA; ac-distribution-panel states no residual current",
    "undecided": "electrical.md section 4: every result with a missing input is not verified",
}

TOPICS = {
    "load-voltage-mismatch": "A load on a system whose voltage isn't its own",
    "midpoint-tap": "Something connected at the midpoint of a series bank",
    "series-not-allowed": "Batteries in series beyond what the maker allows",
    "parallel-battery-fuse": "Batteries in parallel without a fuse each",
    "main-fuse": "No main fuse at the battery",
    "branch-fuse": "A consumer without its own fuse",
    "fuse-above-cable": "A fuse larger than the cable it protects can carry",
    "cable-current": "A cable carrying more than it can at its conditions",
    "voltage-drop": "Voltage drop around the loop too high",
    "reverse-polarity": "Positive and negative swapped at a device",
    "fuse-voltage": "A fuse rated below the system's voltage",
    "interrupt-rating": "A fuse that can't interrupt the bank's short-circuit current",
    "device-cable-table": "A cable below the maker's table for its length",
    "min-battery-capacity": "A bank below the maker's minimum capacity",
    "alternator-lfp-direct": "A lithium bank on the alternator with no current-limiting device",
    "device-fuse-range": "A fuse outside the maker's stated range or value",
    "pv-exterior-cable": "An outside solar cable that isn't solar cable",
    "pv-grounded": "A PV pole connected to earth",
    "rcd-missing": "No RCD on an AC circuit",
    "inverter-chassis": "An inverter chassis not bonded",
    "ac-input-breaker": "AC input protection above the maker's limit",
    "shore-pe": "A shore inlet with no protective conductor",
    "neutral-earth-link": "A floating inverter with an RCD and no neutral to earth link",
    "pump-over-heater": "Pump or supply pressure above a water heater's limit",
    "boiler-check-valve": "No non-return valve with a pressure pump on a boiler",
    "boiler-drain-valve": "A boiler without the drain valve its maker requires",
    "potable-grey-cross": "Potable water connected to grey with no safety device",
    "pump-strainer": "No strainer before a pump that asks for one",
    "gas-regulator": "A gas appliance with no regulator",
    "heater-fuel-pump": "A diesel heater fed with no fuel pump",
    "maker-fuse": "A fuse different from what the maker's diagram says",
    "closed-conduit": "Battery cables in a closed conduit against the maker's wording",
    "fuse-distance": "A fuse far from the source of the cable it protects",
    "shunt-bypass": "A load or charger on the battery side of a shunt",
    "main-switch": "No main isolating switch",
    "inverter-shared-fuse": "Several inverters on one fuse",
    "ground-cable": "A DC ground cable too thin for the fault current",
    "discharge-limit": "Total discharge above a battery's continuous limit",
    "charge-limit": "Total charge above a battery's limit",
    "maker-external-fuse": "A long battery cable without the extra fuse the inverter's maker requires",
    "flow-direction": "A one-way part fitted against the flow",
    "pv-voltage": "Array voltage against the controller's maximum",
    "cable-temperature": "A cable's temperature rating against the maker's requirement",
    "alternator-capacity": "A DC-DC charger's draw against the alternator's spare current",
    "tank-vent": "A tank with no air path",
    "hose-rating": "A hose's pressure and temperature rating against what it must carry",
    "rcd-residual": "An RCD's residual current",
    "port-mismatch": "Ports and materials that don't physically mate",
    "unconnected-port": "A port of a device left unconnected",
    "pump-bore": "Line bore at a pump against its minimum",
    "balancer-advice": "A series lead-acid bank without a balancer",
}

STUFF = {"installation": "on-surface", "ambient": 30, "circuitsInRoute": 1}


class Sys:
    def __init__(self):
        self.parts = {}
        self.runs = []
        self.joints = []
        self.on = []
        self.open = []
        self.free = {}
        self.chained = 0
        self.bus_cable = "h07v-k-25"

    def p(self, name, part_name):
        self.parts[name] = part(part_name)
        return name

    def r(self, rid, a, b, cable, m, cls=None, also=None, plain=False, **cond):
        conditions = None
        if not plain:
            conditions = dict(STUFF)
            if cls:
                conditions["circuitClass"] = cls
            conditions.update(cond)
        self.runs.append({"id": rid, "a": a, "b": b, "cable": part(cable) if cable else None, "m": m, "conditions": conditions, "also": also or []})

    def hose(self, rid, a, b, material, m):
        self.r(rid, a, b, material, m, plain=True)

    def wire(self, rid, a, b, material="signal-wire-2-core", m=1.0):
        self.r(rid, a, b, material, m, plain=True)

    def j(self, a, b):
        self.joints.append([a, b])

    def turn_on(self, *names):
        self.on.extend(names)

    def bars(self, pb="busbar-red-6-stud", nb="victron-busbar-250a-4p"):
        self.p("pb", pb)
        self.p("nb", nb)
        self.free = {"pb": [f"pb.t{i}" for i in range(2, 7)], "nb": [f"nb.t{i}" for i in range(2, 5)]}

    def stud(self, pole):
        """The next free stud on a bar, chaining another bar when the last one is reached"""
        studs = self.free[pole]
        if len(studs) == 1:
            self.chained += 1
            name = f"{pole}x{self.chained}"
            kind = "busbar-red-6-stud" if pole == "pb" else "victron-busbar-250a-4p"
            count = 6 if pole == "pb" else 4
            self.p(name, kind)
            last = studs.pop()
            self.r(f"r-{name}", last, f"{name}.t1", self.bus_cable, 0.2, "main")
            self.free[pole] = [f"{name}.t{i}" for i in range(2, count + 1)]
        return self.free[pole].pop(0)

    def json(self):
        return {"parts": dict(sorted(self.parts.items())), "runs": self.runs, "joints": self.joints, "on": self.on, "open": self.open}


def house(s, bat="liontron-lx-200", fuse="littelfuse-mega-150a", cable="h07v-k-50", switch=True, mainfuse=True, fuse_m=0.15, fuse_mm=150, bond="", bond_cable=None):
    """A bank of one: fuse at the battery, main switch, positive and negative bars, negative bonded to the chassis"""
    s.bus_cable = cable
    s.p("bat", bat)
    s.p("gnd", "chassis-ground-point")
    s.bars()
    target = "pb.t1"
    if switch:
        s.p("sw", "victron-battery-switch-275")
        s.r("rsb", "sw.b", "pb.t1", cable, 0.3, "main")
        target = "sw.a"
    if mainfuse:
        s.p("mf", fuse)
        s.r("rbf", "bat.b-pos", "mf.a", cable, fuse_m, "main", fuseDistance=fuse_mm)
        s.r("rfs", "mf.b", target, cable, 0.2, "main")
    else:
        s.r("rbf", "bat.b-pos", target, cable, 0.35, "main")
    s.r("rneg", "bat.b-neg", "nb.t1", cable, 0.5, "main")
    s.r("rbond", s.stud("nb"), "gnd.bolt", bond_cable or cable, 0.4, "main")


def load(s, name, part_name, fuse, cable, m, pos="pos", neg="neg", cls="general", turn_on=True):
    """A consumer with its own fuse at the positive bar and its return on the negative bar"""
    s.p(name, part_name)
    s.p(f"f-{name}", fuse)
    s.j(s.stud("pb"), f"f-{name}.a")
    s.r(f"r-{name}-pos", f"f-{name}.b", f"{name}.{pos}", cable, m, cls)
    s.r(f"r-{name}-neg", f"{name}.{neg}", s.stud("nb"), cable, m, cls)
    if turn_on:
        s.turn_on(name)


def ac_out(s, l, n, tag="", rcd=True, mcb="abb-s201-c10", heater="isotemp-slim-15", cable="ac-cable-3g-2-5"):
    """An AC source feeding a water heater through RCD and breaker, on three-core cable"""
    b, h = f"mcb{tag}", f"iso{tag}"
    s.p(b, mcb)
    s.p(h, heater)
    if rcd:
        d = f"rcd{tag}"
        s.p(d, "abb-f202-a-40-30")
        s.r(f"r-ac{tag}", l, f"{d}.l-in", cable, 1.0, "ac", also=[[n, f"{d}.n-in"]])
        s.j(f"{d}.l-out", f"{b}.in-l")
        s.r(f"r-load{tag}", f"{b}.out-l", f"{h}.mains-l", cable, 2.0, "ac", also=[[f"{d}.n-out", f"{h}.mains-n"]])
    else:
        s.r(f"r-ac{tag}", l, f"{b}.in-l", cable, 1.0, "ac")
        s.r(f"r-load{tag}", f"{b}.out-l", f"{h}.mains-l", cable, 3.0, "ac", also=[[n, f"{h}.mains-n"]])
    s.turn_on(h)


def phoenix(s, name="inv", m=1.2, fuse="littelfuse-mega-100a", swap=False, bond=True, link=True, rcd=True, tag="", ac=True):
    """A Phoenix 12/800 on 25 mm², which its table allows up to 3 m, with its case bonded and its floating output linked"""
    s.p(name, "victron-phoenix-12-800")
    if fuse:
        s.p(f"f-{name}", fuse)
        s.j(s.stud("pb"), f"f-{name}.a")
        positive = f"f-{name}.b"
    else:
        positive = s.stud("pb")
    negative = s.stud("nb")
    if swap:
        s.r(f"r-{name}-pos", positive, f"{name}.dc-neg", "h07v-k-25", m, "main")
        s.r(f"r-{name}-neg", f"{name}.dc-pos", negative, "h07v-k-25", m, "main")
    else:
        s.r(f"r-{name}-pos", positive, f"{name}.dc-pos", "h07v-k-25", m, "main")
        s.r(f"r-{name}-neg", f"{name}.dc-neg", negative, "h07v-k-25", m, "main")
    if bond:
        s.r(f"r-{name}-pe", f"{name}.pe", "gnd.bolt", "h07v-k-16", 0.5, "main")
    if link:
        s.r(f"r-{name}-npe", f"{name}.ac-out-n", "gnd.bolt", "h07v-k-2-5", 0.5, "ac")
    if ac:
        ac_out(s, f"{name}.ac-out-l", f"{name}.ac-out-n", tag=tag, rcd=rcd)
    s.turn_on(name)


def big_bank(s, batteries=2, bat="liontron-lx-200", leg="littelfuse-mega-150a", cable="h07v-k-50"):
    """Batteries with a fuse each on a Lynx bus, then the main switch"""
    s.p("lp", "victron-lynx-power-in")
    s.p("gnd", "chassis-ground-point")
    for i in range(1, batteries + 1):
        s.p(f"bat{i}", bat)
        s.p(f"f{i}", leg)
        s.r(f"r-bat{i}-f", f"bat{i}.b-pos", f"f{i}.a", cable, 0.15, "main", fuseDistance=150)
        s.r(f"r-f{i}-lp", f"f{i}.b", f"lp.pos-{i}", cable, 0.4, "main")
        s.r(f"r-bat{i}-neg", f"bat{i}.b-neg", f"lp.neg-{i}", cable, 0.5, "main")
    s.r("r-lp-gnd", "lp.ground", "gnd.bolt", cable, 0.4, "main")
    s.p("sw", "victron-battery-switch-275")
    s.r("r-lp-sw", "lp.pos-3", "sw.a", cable, 0.2, "main")


def mp2(s, batteries=2, rcd=True, shore=None, ac=True, cable="battery-cable-2-0-awg", bat="liontron-lx-200"):
    """A MultiPlus-II 12/3000 with the 2 x 50 mm² its table asks for, on two 2/0 cables each way"""
    big_bank(s, batteries=batteries, bat=bat, leg="bussmann-anl-200a", cable=cable)
    s.p("inv", "victron-multiplus-ii-12-3000-120")
    s.p("f-inv", "bussmann-anl-400a")
    s.r("r-sw-f", "sw.b", "f-inv.a", cable, 0.2, "main")
    for i in (1, 2):
        s.r(f"r-inv-pos-{i}", "f-inv.b", "inv.dc-pos", cable, 1.5, "main")
        s.r(f"r-inv-neg-{i}", "inv.dc-neg", "lp.neg-3", cable, 1.5, "main")
    s.r("r-inv-pe", "inv.pe", "gnd.bolt", "h07v-k-50", 0.5, "main")
    if ac:
        ac_out(s, "inv.ac-out-1-l", "inv.ac-out-1-n", rcd=rcd)
    if shore:
        s.p("in", "shore-inlet-cee-16a")
        s.p("mcb-in", shore)
        s.r("r-in-mcb", "in.l", "mcb-in.in-l", "ac-cable-3g-2-5", 1.0, "ac")
        s.r("r-mcb-inv", "mcb-in.out-l", "inv.ac-in-l", "ac-cable-3g-2-5", 1.0, "ac", also=[["in.n", "inv.ac-in-n"]])
        s.r("r-in-pe", "in.pe", "gnd.bolt", "h07v-k-6", 1.0, "ac")
        s.turn_on("in")
    s.turn_on("inv")


def mppt(s, cable="h07v-k-6", fuse="littelfuse-midi-40a", m=1.0, pv_cable="solar-cable-6", ctrl="victron-smartsolar-100-30", **cond):
    """One 200 W panel on a SmartSolar, whose battery fuse is at the bar"""
    s.p("pv", "solar-panel-200w-24v")
    s.p("mppt", ctrl)
    s.p("f-mppt", fuse)
    s.j(s.stud("pb"), "f-mppt.a")
    s.r("r-mppt-pos", "mppt.bat-pos", "f-mppt.b", cable, m, "charge", **cond)
    s.r("r-mppt-neg", "mppt.bat-neg", s.stud("nb"), cable, m, "charge", **cond)
    s.r("r-pv-pos", "pv.pos", "mppt.pv-pos", pv_cable, 3.0, "pv", isExterior=True)
    s.r("r-pv-neg", "pv.neg", "mppt.pv-neg", pv_cable, 3.0, "pv", isExterior=True)
    s.turn_on("pv", "mppt")


def starter(s):
    """The vehicle's own side: alternator and starter battery on the chassis"""
    s.p("alt", "alternator-12v")
    s.p("st", "efb-starter-battery-90")
    s.r("r-alt", "alt.b-pos", "st.b-pos", "h07v-k-50", 1.5, "main", isVehicleSide=True)
    s.r("r-alt-neg", "alt.b-neg", "gnd.bolt", "h07v-k-50", 1.0, "main", isVehicleSide=True)
    s.r("r-st-neg", "st.b-neg", "gnd.bolt", "h07v-k-50", 0.5, "main", isVehicleSide=True)
    s.turn_on("alt")


def orion(s, cable_in="h07v-k-10", m_in=2.0, out_cable="h07v-k-10", fuse_in="littelfuse-mega-60a", fuse_out="littelfuse-mega-60a"):
    """An Orion-Tr 12/12-30 with 60 A each side, input on the starter battery"""
    s.p("dc", "victron-orion-tr-smart-12-12-30")
    s.p("f-in", fuse_in)
    s.p("f-out", fuse_out)
    s.r("r-st-f", "st.b-pos", "f-in.a", cable_in, 0.2, "dcdc-input", fuseDistance=200)
    s.r("r-dc-in-pos", "f-in.b", "dc.in-pos", cable_in, m_in, "dcdc-input")
    s.r("r-dc-in-neg", "dc.in-neg", "gnd.bolt", cable_in, m_in, "dcdc-input")
    s.j(s.stud("pb"), "f-out.a")
    s.r("r-dc-out-pos", "dc.out-pos", "f-out.b", out_cable, 1.0, "charge")
    s.r("r-dc-out-neg", "dc.out-neg", s.stud("nb"), out_cable, 1.0, "charge")
    s.wire("r-dc-remote", "alt.d-pos", "dc.remote")
    s.turn_on("dc")


def water(s, pump="shurflo-4009-101-b32", heater="truma-combi-d", strain=True, check=False, drain=False, tap="kitchen-faucet", hose="reliance-hose-12", pump_fuse="littelfuse-ato-5a", grey="reimo-61054-grey-93", tank="water-tank-107l", feed_override=None):
    """Tank, filter, pump, heater, tap, sink, trap and grey tank, on a small battery. A hose without a bore stated, since
    no flexible hose in the catalog states the 13 mm a pump's maker asks."""
    house(s, bat="liontron-lx-150", fuse="littelfuse-mega-100a", cable="h07v-k-25")
    load(s, "pump", pump, pump_fuse, "h07v-k-2-5", 3.0)
    s.p("tank", tank)
    pickup = "tank.drain" if tank == "reimo-61059-fresh-112" else "tank.pickup"
    s.p("filler", "water-filler-inlet")
    s.hose("w-fill", "filler.out", "tank.fill", "filler-hose-40", 1.0)
    if strain:
        s.p("flt", "alb-travel-filter")
        s.hose("w-tank", pickup, "flt.in", hose, 0.5)
        s.hose("w-flt", "flt.out", "pump.in", hose, 0.3)
    else:
        s.hose("w-tank", pickup, "pump.in", hose, 0.8)
    feed = "pump.out"
    if check:
        s.p("cv", "check-valve-34-npt")
        s.hose("w-cv", "pump.out", "cv.in", hose, 0.5)
        feed = "cv.out"
    s.p("heater", heater)
    if heater == "truma-combi-d":
        s.p("f-heater", "littelfuse-ato-15a")
        s.j(s.stud("pb"), "f-heater.a")
        s.r("r-heater-pos", "f-heater.b", "heater.pos", "h07v-k-4", 3.0, "general")
        s.r("r-heater-neg", "heater.neg", s.stud("nb"), "h07v-k-4", 3.0, "general")
        s.p("dtank", "diesel-tank")
        s.p("dp", "diesel-dosing-pump")
        s.hose("d-tank", "dtank.pickup", "dp.in", "diesel-fuel-line", 1.0)
        s.hose("d-heater", "dp.out", "heater.diesel", "diesel-fuel-line", 2.0)
        s.turn_on("heater")
    if heater == "truma-boiler-gas-electric":
        s.p("f-heater", "littelfuse-ato-5a")
        s.j(s.stud("pb"), "f-heater.a")
        s.r("r-heater-pos", "f-heater.b", "heater.12-v", "h07v-k-1-5", 3.0, "general")
        s.r("r-heater-neg", "heater.12-v-neg", s.stud("nb"), "h07v-k-1-5", 3.0, "general")
        s.p("cyl", "lpg-cylinder")
        s.p("reg", "lpg-regulator-30-mbar")
        s.hose("g-hose", "cyl.out", "reg.in", "lpg-hose", 0.4)
        s.hose("g-pipe", "reg.out", "heater.gas", "lpg-pipe", 2.0)
        s.turn_on("heater")
    if drain:
        s.p("dv", "l-port-valve")
        s.p("dv-out", "drain-outlet")
        s.hose("w-heater", feed, "dv.left", hose, 1.5)
        s.hose("w-dv", "dv.stem", "heater.cold-in", hose, 0.3)
        s.hose("w-dv-out", "dv.right", "dv-out.in", hose, 0.3)
    else:
        s.hose("w-heater", feed, "heater.cold-in", hose, 1.5)
    if tap == "kitchen-faucet":
        s.p("tap", "kitchen-faucet")
        s.hose("w-cold", feed, "tap.cold", hose, 2.0)
        s.hose("w-hot", "heater.hot-out", "tap.hot", hose, 2.0)
        s.p("sink", "kitchen-sink")
        s.hose("w-spout", "tap.spout", "sink.tap", hose, 0.1)
    elif tap == "comet-lucca":
        s.p("tap", "comet-lucca")
        s.hose("w-cold", feed, "tap.cold-in", hose, 2.0)
        s.hose("w-hot", "heater.hot-out", "tap.hot-in", hose, 2.0)
        s.p("sink", "kitchen-sink")
    s.p("trap", "sink-trap")
    s.p("grey", grey)
    s.p("dr", "drain-outlet")
    s.hose("g-sink", "sink.waste", "trap.in", "reich-waste-pipe-65160", 0.3)
    s.hose("g-trap", "trap.out", "grey.inlet", "reich-waste-pipe-65160", 1.0)
    s.hose("g-out", "grey.outlet", "dr.in", "reich-waste-pipe-65160", 0.5)


# ---------------------------------------------------------------------------------------------------------------------
# Expectations
# ---------------------------------------------------------------------------------------------------------------------


def flag(topic, severity, on, src, why, value=None, tol=None, unit=None, also=None):
    source, quote, access = S[src]
    out = {"topic": topic, "severity": severity, "alsoRight": also or [], "on": on, "why": why, "source": source, "quote": quote, "access": access}
    if value is not None:
        out["value"] = value
        out["tol"] = tol
        out["unit"] = unit
    return out


def quiet(topic, on, why, source, answered=True):
    return {"topic": topic, "on": on, "answered": answered, "why": why, "source": source}


def nv(topic, on, why, key):
    return {"topic": topic, "on": on, "why": why, "source": MISSING[key]}


def num(runs, reading, low, high, why, source="Arithmetic on the part's own figures"):
    return {"runs": runs, "reading": reading, "min": low, "max": high, "why": why, "source": source}


def port_num(port, reading, low, high, why, source="The part's own figures"):
    return {"port": port, "reading": reading, "min": low, "max": high, "why": why, "source": source}


def tol(*topics, why="May follow from this system without being what the case is about"):
    return [{"topic": t, "why": why} for t in topics]


CURRENT_FRIDGE = num(["r-fr-pos"], "current", 3.0, 3.7, "The fridge draws 3.33 A at 12 V, by the note on the part")
HOSE = "The part's port is threaded or barbed for a fitting the catalog doesn't hold; the maker supplies one, so this isn't asked either way"
WATER_TOL = tol("port-mismatch", "pump-bore", "unconnected-port", "hose-rating", why=HOSE)

CASES = {"pairs": [], "good": [], "adversarial": [], "missing": []}


def pair(pid, domain, title, build, flags, tolerate_both=(), tolerate_with=(), numbers=(), quiet_answered=True, extra_quiet=(), notes=None):
    for fault in (True, False):
        s = Sys()
        build(s, fault)
        names = set(s.parts) | {r["id"] for r in s.runs}
        expected = {"flag": [], "quiet": [], "notVerified": [], "numbers": [], "tolerate": list(tolerate_both)}
        if fault:
            for f in flags:
                missing = [o for o in f["on"] if o not in names]
                assert not missing, f"{pid}: {missing}"
            expected["flag"] = flags
            expected["tolerate"] = expected["tolerate"] + list(tolerate_with)
        else:
            for f in flags:
                on = [o for o in f["on"] if o in names]
                expected["quiet"].append(quiet(f["topic"], on, "The same system without the fault", f["source"], answered=quiet_answered))
            expected["quiet"] += list(extra_quiet)
            expected["numbers"] = list(numbers)
        CASES["pairs"].append(
            {
                "id": f"{pid}-{'with' if fault else 'without'}",
                "group": "with" if fault else "without",
                "pair": pid,
                "domain": domain,
                "title": title,
                "notes": notes,
                "system": s.json(),
                "expected": expected,
            }
        )


def single(where, group, cid, domain, title, s, flags=(), quiets=(), nvs=(), numbers=(), tolerate=(), notes=None):
    CASES[where].append(
        {
            "id": cid,
            "group": group,
            "pair": None,
            "domain": domain,
            "title": title,
            "notes": notes,
            "system": s.json(),
            "expected": {"flag": list(flags), "quiet": list(quiets), "notVerified": list(nvs), "numbers": list(numbers), "tolerate": list(tolerate)},
        }
    )


FR = ["r-fr-pos", "r-fr-neg", "fr"]


def fridge(s, fuse="littelfuse-ato-10a", cable="h07v-k-2-5", m=3.0):
    load(s, "fr", "kissmann-kb-43", fuse, cable, m)


def series_agm(s, count=2, fuse="littelfuse-mega-100a", cable="h07v-k-25", balancer=True):
    """Lead batteries in series, fused at the top of the string, with the balancer lead banks use"""
    s.bus_cable = cable
    s.p("gnd", "chassis-ground-point")
    s.bars()
    for i in range(1, count + 1):
        s.p(f"bat{i}", "victron-agm-super-cycle-12-100")
    for i in range(1, count):
        s.r(f"r-link{i}", f"bat{i}.b-pos", f"bat{i + 1}.b-neg", cable, 0.3, "main")
    s.p("mf", fuse)
    s.p("sw", "victron-battery-switch-275")
    s.r("rbf", f"bat{count}.b-pos", "mf.a", cable, 0.15, "main", fuseDistance=150)
    s.r("rfs", "mf.b", "sw.a", cable, 0.2, "main")
    s.r("rsb", "sw.b", "pb.t1", cable, 0.3, "main")
    s.r("rneg", "bat1.b-neg", "nb.t1", cable, 0.5, "main")
    s.r("rbond", s.stud("nb"), "gnd.bolt", cable, 0.4, "main")
    if balancer and count == 2:
        s.p("bal", "battery-balancer")
        s.p("f-bal", "littelfuse-ato-1a")
        s.j(s.stud("pb"), "f-bal.a")
        s.r("r-bal-pos", "f-bal.b", "bal.pos", "h07v-k-1-5", 0.5, "general")
        s.r("r-bal-mid", "bal.mid", "bat1.b-pos", "h07v-k-1-5", 0.5, "general")
        s.r("r-bal-neg", "bal.neg", s.stud("nb"), "h07v-k-1-5", 0.5, "general")


def victron_bms(s, batteries):
    """Victron's battery needs an external BMS. Its signal runs through the batteries, then to the BMS."""
    s.p("bms", "battery-management-system")
    for i in range(1, len(batteries)):
        s.wire(f"s-bms{i}", f"{batteries[i - 1]}.bms", f"{batteries[i]}.bms", m=0.5)
    s.wire("s-bms", f"{batteries[-1]}.bms", "bms.cells", m=0.5)


def fan_through_converter(s):
    """A 12 V fan on a 24 V bus: a 24/12 converter, fused both sides"""
    s.p("conv", "victron-orion-24-12-70")
    s.p("f-conv", "littelfuse-midi-60a")
    s.j(s.stud("pb"), "f-conv.a")
    s.r("r-conv-pos", "f-conv.b", "conv.in-pos", "h07v-k-16", 1.0, "general")
    s.r("r-conv-neg", "conv.common-neg", s.stud("nb"), "h07v-k-16", 1.0, "general")
    s.p("fan", "maxxair-maxxfan")
    s.p("f-fan", "littelfuse-ato-5a")
    s.r("r-fan-pos", "conv.out-pos", "f-fan.a", "h07v-k-2-5", 0.3, "general")
    s.r("r-fan-pos2", "f-fan.b", "fan.pos", "h07v-k-2-5", 3.0, "general")
    s.r("r-fan-neg", "fan.neg", s.stud("nb"), "h07v-k-2-5", 3.0, "general")
    s.turn_on("conv", "fan")


# ---------------------------------------------------------------------------------------------------------------------
# Fault pairs: each system differs from its partner only by the fault
# ---------------------------------------------------------------------------------------------------------------------


def p01(s, fault):
    series_agm(s)
    if fault:
        load(s, "fan", "maxxair-maxxfan", "littelfuse-ato-5a", "h07v-k-2-5", 3.0)
    else:
        fan_through_converter(s)


pair("fan-on-24v", "electrical", "A 12 V fan wired straight to a 24 V bus", p01, [flag("load-voltage-mismatch", "warning", ["fan"], "maxx", "The fan's maker states 12 V and the bus is 24 V. A stated rating, not an imperative, so warning; exceeding a rating could fairly be an error.", 24, 4, "V", ["error"])], numbers=[num(["r-fan-pos2"], "current", 2.0, 2.6, "The fan draws 2.3 A at its top speed, by the part")])


def p03(s, fault):
    s.bus_cable = "h07v-k-25"
    s.p("gnd", "chassis-ground-point")
    s.bars()
    s.p("bat1", "victron-lifepo4-12-100-smart")
    s.p("bat2", "victron-lifepo4-12-100-smart")
    s.r("r-link", "bat1.b-pos", "bat2.b-neg", "h07v-k-25", 0.3, "main")
    victron_bms(s, ["bat1", "bat2"])
    s.p("mf", "littelfuse-mega-100a")
    s.p("sw", "victron-battery-switch-275")
    s.r("rbf", "bat2.b-pos", "mf.a", "h07v-k-25", 0.15, "main", fuseDistance=150)
    s.r("rfb", "mf.b", "bms.battery", "h07v-k-25", 0.2, "main")
    s.r("rbs", "bms.load", "sw.a", "h07v-k-25", 0.2, "main")
    s.r("rsb", "sw.b", "pb.t1", "h07v-k-25", 0.3, "main")
    s.r("rneg", "bat1.b-neg", "nb.t1", "h07v-k-25", 0.5, "main")
    s.r("rbond", s.stud("nb"), "gnd.bolt", "h07v-k-25", 0.4, "main")
    if fault:
        s.p("fan", "maxxair-maxxfan")
        s.p("f-fan", "littelfuse-ato-5a")
        s.r("r-mid", "bat1.b-pos", "f-fan.a", "h07v-k-2-5", 0.3, "general")
        s.r("r-fan-pos", "f-fan.b", "fan.pos", "h07v-k-2-5", 3.0, "general")
        s.r("r-fan-neg", "fan.neg", s.stud("nb"), "h07v-k-2-5", 3.0, "general")
        s.turn_on("fan")
    else:
        fan_through_converter(s)


pair("series-midpoint-tap", "electrical", "A 12 V fan tapped from the midpoint of a 24 V Victron bank", p03, [flag("midpoint-tap", "error", ["bat1", "bat2", "fan", "r-mid"], "midpoint", "The maker forbids anything at the midpoint")], tolerate_both=tol("interrupt-rating", why="The part states 0.8 mΩ, so about 16 kA, above every fuse in the catalog. A real fault, in both systems."), numbers=[num(["r-fan-pos2"], "current", 2.0, 2.6, "The fan draws 2.3 A at its top speed")])


def p04(s, fault):
    s.bus_cable = "h07v-k-25"
    s.p("gnd", "chassis-ground-point")
    s.bars()
    s.p("bat1", "liontron-lx-150")
    s.p("bat2", "liontron-lx-150")
    s.p("sw", "victron-battery-switch-275")
    s.r("rsb", "sw.b", "pb.t1", "h07v-k-25", 0.3, "main")
    s.p("mf", "littelfuse-mega-100a")
    if fault:
        s.r("r-link", "bat1.b-pos", "bat2.b-neg", "h07v-k-25", 0.3, "main")
        s.r("rbf", "bat2.b-pos", "mf.a", "h07v-k-25", 0.15, "main", fuseDistance=150)
        s.r("rfs", "mf.b", "sw.a", "h07v-k-25", 0.2, "main")
    else:
        s.p("mf2", "littelfuse-mega-100a")
        s.p("js", "busbar-red-6-stud")
        s.r("rbf", "bat2.b-pos", "mf.a", "h07v-k-25", 0.15, "main", fuseDistance=150)
        s.r("rbf2", "bat1.b-pos", "mf2.a", "h07v-k-25", 0.15, "main", fuseDistance=150)
        s.r("rfj", "mf.b", "js.t1", "h07v-k-25", 0.2, "main")
        s.r("rfj2", "mf2.b", "js.t2", "h07v-k-25", 0.2, "main")
        s.r("rfs", "js.t3", "sw.a", "h07v-k-25", 0.2, "main")
        s.r("rneg2", "bat2.b-neg", s.stud("nb"), "h07v-k-25", 0.5, "main")
    s.r("rneg", "bat1.b-neg", "nb.t1", "h07v-k-25", 0.5, "main")
    s.r("rbond", s.stud("nb"), "gnd.bolt", "h07v-k-25", 0.4, "main")
    fridge(s)


pair("series-not-allowed", "electrical", "Two Liontron batteries in series, which the maker doesn't allow", p04, [flag("series-not-allowed", "error", ["bat1", "bat2", "r-link"], "ltseries", "The maker's wording is 'not allowed'")], numbers=[CURRENT_FRIDGE])


def p05(s, fault):
    s.bus_cable = "h07v-k-70"
    s.p("gnd", "chassis-ground-point")
    s.bars()
    s.p("bat1", "victron-lifepo4-12-200-smart")
    s.p("bat2", "victron-lifepo4-12-200-smart")
    victron_bms(s, ["bat1", "bat2"])
    s.p("sw", "victron-battery-switch-275")
    if fault:
        s.p("mf", "littelfuse-mega-200a")
        s.p("js", "busbar-red-6-stud")
        s.r("r-b1", "bat1.b-pos", "js.t1", "h07v-k-70", 0.2, "main")
        s.r("r-b2", "bat2.b-pos", "js.t2", "h07v-k-70", 0.2, "main")
        s.r("r-js", "js.t3", "mf.a", "h07v-k-70", 0.1, "main", fuseDistance=300)
        s.r("r-mf", "mf.b", "bms.battery", "h07v-k-70", 0.2, "main")
    else:
        s.p("mf", "littelfuse-mega-200a")
        s.p("mf2", "littelfuse-mega-200a")
        s.p("js", "busbar-red-6-stud")
        s.r("r-b1", "bat1.b-pos", "mf.a", "h07v-k-70", 0.15, "main", fuseDistance=150)
        s.r("r-b2", "bat2.b-pos", "mf2.a", "h07v-k-70", 0.15, "main", fuseDistance=150)
        s.r("r-f1", "mf.b", "js.t1", "h07v-k-70", 0.1, "main")
        s.r("r-f2", "mf2.b", "js.t2", "h07v-k-70", 0.1, "main")
        s.r("r-js", "js.t3", "bms.battery", "h07v-k-70", 0.2, "main")
    s.r("r-bms", "bms.load", "sw.a", "h07v-k-70", 0.2, "main")
    s.r("rsb", "sw.b", "pb.t1", "h07v-k-70", 0.3, "main")
    s.r("rneg", "bat1.b-neg", "nb.t1", "h07v-k-70", 0.5, "main")
    s.r("rneg2", "bat2.b-neg", s.stud("nb"), "h07v-k-70", 0.5, "main")
    s.r("rbond", s.stud("nb"), "gnd.bolt", "h07v-k-70", 0.4, "main")
    fridge(s)


pair("parallel-no-fuse-each", "electrical", "Two Victron batteries in parallel behind one fuse", p05, [flag("parallel-battery-fuse", "error", ["bat1", "bat2", "mf", "js"], "parallel", "The maker asks a fuse on each battery's positive")], tolerate_both=tol("interrupt-rating", why="The part states 0.8 mΩ, so about 16 kA, above every fuse in the catalog. A real fault, in both systems."), numbers=[CURRENT_FRIDGE])


def p06(s, fault):
    house(s, mainfuse=not fault)
    fridge(s)


pair("main-fuse-missing", "electrical", "A battery with branch fuses but no main fuse", p06, [flag("main-fuse", "warning", ["bat", "rbf", "rsb", "pb"], "mainfuse", "'Usually' is soft wording, so warning; the cable to the bar has no protection at all, so error could fairly be read too.", also=["error"])], numbers=[CURRENT_FRIDGE])


def p07(s, fault):
    house(s)
    if fault:
        s.p("fr", "kissmann-kb-43")
        s.r("r-fr-pos", s.stud("pb"), "fr.pos", "h07v-k-2-5", 3.0, "general")
        s.r("r-fr-neg", "fr.neg", s.stud("nb"), "h07v-k-2-5", 3.0, "general")
        s.turn_on("fr")
    else:
        fridge(s)


pair("branch-fuse-missing", "electrical", "A fridge on the bar with no fuse of its own, behind a 150 A main fuse", p07, [flag("branch-fuse", "error", ["r-fr-pos", "fr"], "consumer", "'Needs to have' an individual fuse. The 150 A above it can't protect 2.5 mm².")], numbers=[CURRENT_FRIDGE])


def p08(s, fault):
    house(s)
    fridge(s, fuse="littelfuse-ato-40a" if fault else "littelfuse-ato-10a")


pair("fuse-above-cable", "electrical", "A 40 A blade fuse on 2.5 mm²", p08, [flag("fuse-above-cable", "error", ["f-fr", "r-fr-pos", "fr"], "abb", "In must not exceed Iz. 2.5 mm² on a surface at 30 °C carries about 21 A.", 40, 0.5, "A")], numbers=[CURRENT_FRIDGE])


def p09(s, fault):
    house(s)
    mppt(s, cable="h07v-k-2-5" if fault else "h07v-k-6")


pair("charge-current-vs-cable", "electrical", "A 30 A solar controller's battery side on 2.5 mm²", p09, [flag("cable-current", "error", ["r-mppt-pos", "r-mppt-neg"], "abb", "Ib of 30 A, the controller's rated output, above about 21 A", 30, 1.5, "A")], tolerate_with=tol("fuse-above-cable", "voltage-drop", "device-cable-table"))


def p10(s, fault):
    house(s)
    fridge(s, cable="h07v-k-1-5" if fault else "h07v-k-6", m=6.0, fuse="littelfuse-ato-10a")


pair("voltage-drop-long-thin", "electrical", "A fridge 6 m away on 1.5 mm²", p10, [flag("voltage-drop", "warning", FR, "drop", "12 m of loop at 3.33 A is about 0.5 V, above 0.3 V. Victron advises, so warning.", 0.5, 0.15, "V")], numbers=[CURRENT_FRIDGE, num(["r-fr-pos", "r-fr-neg"], "voltageDrop", 0.08, 0.2, "12 m of 6 mm² at 3.33 A")])


def p11(s, fault):
    house(s)
    phoenix(s, swap=fault)


pair("inverter-reversed", "electrical", "An inverter's battery cables swapped", p11, [flag("reverse-polarity", "error", ["inv", "r-inv-pos", "r-inv-neg"], "invreverse", "The maker states damage")], numbers=[num(["r-inv-pos"], "current", 50, 110, "750 W heater through a 90 % inverter at 12 to 9.2 V")])


def p13(s, fault):
    series_agm(s, count=4, fuse="littelfuse-mega-100a" if fault else "bussmann-anl-100a", balancer=False)
    s.p("gx", "victron-cerbo-gx")
    s.p("f-gx", "bussmann-anl-35a")
    s.j(s.stud("pb"), "f-gx.a")
    s.r("r-gx-pos", "f-gx.b", "gx.power-pos", "h07v-k-6", 0.5, "general")
    s.r("r-gx-neg", "gx.power-neg", s.stud("nb"), "h07v-k-6", 0.5, "general")
    s.turn_on("gx")


pair("fuse-voltage-48v", "electrical", "A 32 V MEGA fuse on a 48 V lead bank", p13, [flag("fuse-voltage", "warning", ["mf"], "mega", "Rated 32 V on a bank of about 48 to 58 V. A stated rating, so warning; exceeding it could fairly be an error.", 54, 6, "V", ["error"])], tolerate_both=tol("balancer-advice"))


def p15(s, fault):
    house(s, bat="liontron-lx-150")
    starter(s)
    orion(s, cable_in="h07v-k-6" if fault else "h07v-k-10")


pair("dcdc-cable-table", "electrical", "A DC-DC charger's 2 m input on 6 mm², its table asks 10 mm²", p15, [flag("device-cable-table", "warning", ["r-dc-in-pos", "r-dc-in-neg", "dc"], "orion", "The table is headed 'recommendations' with a 'minimum', so warning; a minimum with a number could fairly be an error.", 10, 0.5, "mm2", ["error"])], tolerate_with=tol("fuse-above-cable", "cable-current", "voltage-drop"))


def p16(s, fault):
    house(s, bat="liontron-lx-150" if fault else "liontron-lx-200", fuse="littelfuse-mega-200a", cable="h07v-k-70")
    s.p("inv", "victron-multiplus-compact-12-1600-70")
    s.p("f-inv", "littelfuse-mega-175a")
    s.j(s.stud("pb"), "f-inv.a")
    s.r("r-inv-pos", "f-inv.b", "inv.dc-pos", "h07v-k-70", 2.0, "main")
    s.r("r-inv-neg", "inv.dc-neg", s.stud("nb"), "h07v-k-70", 2.0, "main")
    s.r("r-inv-pe", "inv.pe", "gnd.bolt", "h07v-k-35", 0.5, "main")
    ac_out(s, "inv.ac-out-l", "inv.ac-out-n")
    s.turn_on("inv")


pair("battery-below-maker-minimum", "electrical", "A 1600 VA inverter/charger on 150 Ah, its maker gives 200 to 700 Ah", p16, [flag("min-battery-capacity", "warning", ["inv", "bat"], "compact", "A recommended range, so warning", 200, 0.5, "Ah")])


def p18(s, fault):
    house(s, bat="liontron-lx-150")
    starter(s)
    if fault:
        s.p("f-in", "littelfuse-mega-60a")
        s.r("r-st-f", "st.b-pos", "f-in.a", "h07v-k-16", 0.2, "main", fuseDistance=200)
        s.r("r-link", "f-in.b", s.stud("pb"), "h07v-k-16", 3.0, "main")
    else:
        orion(s)


pair("alternator-direct-lfp", "electrical", "A lithium bank tied straight to the alternator side, with no DC-DC", p18, [flag("alternator-lfp-direct", "warning", ["bat", "alt", "st", "r-link"], "alternator", "The maker states the alternator can fail, but in a drawing's note, so warning; stated damage could fairly be an error.", also=["error"])])


def p20(s, fault):
    house(s)
    mppt(s, cable="h07v-k-16", fuse="littelfuse-mega-60a" if fault else "littelfuse-midi-40a")


pair("mppt-fuse-range", "electrical", "A 60 A fuse on a controller whose maker gives 35 to 40 A", p20, [flag("device-fuse-range", "error", ["f-mppt", "mppt"], "mpptfuse", "A maker's limit with hard numbers; the wording read is a figure, not 'must', so warning is also defensible.", 60, 0.5, "A", ["warning"])])


def p22(s, fault):
    house(s)
    mppt(s, pv_cable="h07v-k-6" if fault else "solar-cable-6")


pair("pv-outside-on-h07vk", "electrical", "Roof solar cable on H07V-K", p22, [flag("pv-exterior-cable", "warning", ["r-pv-pos", "r-pv-neg"], "mb769", "I read the merkblatt's rule only in the notes' words, so warning; error could fairly be read.", also=["error"])])


def p23(s, fault):
    house(s)
    mppt(s)
    if fault:
        s.r("r-pv-gnd", "mppt.pv-neg", "gnd.bolt", "h07v-k-6", 2.0, "pv")


pair("pv-negative-grounded", "electrical", "The array's negative tied to the chassis on a non-isolated controller", p23, [flag("pv-grounded", "warning", ["r-pv-gnd", "mppt", "pv"], "pvground", "An imperative with no number, so warning; 'do not' could fairly be an error.", also=["error"])])


def shore(s, rcd=True, mcb="abb-s201-c16", pe=True):
    s.p("gnd", "chassis-ground-point")
    s.p("in", "shore-inlet-cee-16a")
    s.turn_on("in")
    if pe:
        s.r("r-in-pe", "in.pe", "gnd.bolt", "h07v-k-6", 1.0, "ac")
    ac_out(s, "in.l", "in.n", rcd=rcd, mcb=mcb)


pair("shore-no-rcd", "electrical", "A shore inlet feeding a heater through a breaker with no RCD", lambda s, f: shore(s, rcd=not f), [flag("rcd-missing", "error", ["in", "mcb", "iso"], "ietrcd", "An RCD interrupting all live conductors 'is required'")], numbers=[num(["r-load"], "current", 2.8, 3.8, "750 W at 230 V is 3.3 A")])


def p25(s, fault):
    mp2(s, rcd=not fault)


pair("inverter-no-rcd", "electrical", "A MultiPlus-II's output through a breaker with no RCD", p25, [flag("rcd-missing", "error", ["inv", "mcb", "iso"], "mp2rcd", "The maker says it 'must be included'")], tolerate_both=tol("cable-temperature"))


def p26(s, fault):
    house(s)
    phoenix(s, bond=not fault)


pair("inverter-not-bonded", "electrical", "An inverter's case not bonded", p26, [flag("inverter-chassis", "error", ["inv"], "invchassis", "'The chassis must be grounded.'")])


def p27(s, fault):
    mp2(s, shore="abb-s201-c40" if fault else "abb-s201-c16")


pair("ac-input-over-limit", "electrical", "A 40 A breaker on a MultiPlus-II's AC input, its limit is 32 A", p27, [flag("ac-input-breaker", "error", ["mcb-in", "inv"], "mp2acin", "'Must be protected' at 32 A or less", 40, 0.5, "A")], tolerate_both=tol("cable-temperature"), tolerate_with=tol("fuse-above-cable"))


pair("mcb-above-ac-cable", "electrical", "A 32 A breaker on 2.5 mm² three-core", lambda s, f: shore(s, mcb="abb-s201-c32" if f else "abb-s201-c16"), [flag("fuse-above-cable", "error", ["mcb", "r-load"], "abb", "In above Iz: 32 A on about 21 A", 32, 0.5, "A")], numbers=[num(["r-load"], "current", 2.8, 3.8, "750 W at 230 V is 3.3 A")])

pair("shore-no-protective-conductor", "electrical", "A shore inlet's protective contact left unconnected", lambda s, f: shore(s, pe=not f), [flag("shore-pe", "error", ["in"], "ietcpc", "'Must include' a circuit protective conductor to the inlet's contact")])


def p30(s, fault):
    house(s)
    phoenix(s, link=not fault)


pair("floating-inverter-no-link", "electrical", "A floating inverter with an RCD but no neutral to earth link", p30, [flag("neutral-earth-link", "error", ["inv", "rcd"], "invn", "'Needs to be made' for the RCD to work. No hard number, so warning is also defensible.", also=["warning"])])


def p32(s, fault):
    water(s, pump="shurflo-4008-101-e65" if fault else "shurflo-4009-101-b32", pump_fuse="littelfuse-ato-10a" if fault else "littelfuse-ato-5a")


pair("pump-over-combi", "water", "A 3.8 bar pump into a Combi limited to 2.8 bar", p32, [flag("pump-over-heater", "error", ["heater", "pump"], "combi", "A maker's limit with a hard number. Shut-off 3.8 bar, bypass 4.2 bar.", 4.0, 0.25, "bar")], tolerate_both=WATER_TOL, tolerate_with=tol("pump-strainer"), numbers=[port_num("heater.cold-in", "worstPressure", 1.3, 1.9, "Shut-off 1.37 bar, bypass 1.86 bar")])


def p33(s, fault):
    water(s, heater="truma-therme" if fault else "isotemp-slim-15", tap="comet-lucca")


pair("pump-over-therme", "water", "A 1.37 bar pump into a Therme limited to 1.2 bar", p33, [flag("pump-over-heater", "error", ["heater", "pump"], "therme", "A maker's limit with a hard number. Shut-off 1.37 bar plus 0.13 tolerance, bypass 1.86.", 1.55, 0.35, "bar")], tolerate_both=WATER_TOL, numbers=[port_num("heater.cold-in", "worstPressure", 1.3, 1.9, "Shut-off 1.37 bar, bypass 1.86 bar")])


def p34(s, fault):
    water(s, heater="truma-boiler-gas-electric", check=not fault, drain=True)


pair("boiler-no-check-valve", "water", "A pressure pump into a Truma boiler with no non-return valve", p34, [flag("boiler-check-valve", "warning", ["heater", "pump"], "nrv", "'We recommend', so warning")], tolerate_both=WATER_TOL)


def p35(s, fault):
    water(s, heater="truma-boiler-gas-electric", check=True, drain=not fault)


pair("boiler-no-drain-valve", "water", "A Truma boiler with no drain valve", p35, [flag("boiler-drain-valve", "error", ["heater"], "drainvalve", "'Must always be used'")], tolerate_both=WATER_TOL)


def p37(s, fault):
    water(s, heater="isotemp-slim-15")
    s.runs = [r for r in s.runs if r["id"] != "g-trap"]
    s.hose("g-trap", "trap.out", "tank.fill" if fault else "grey.inlet", "reich-waste-pipe-65160", 1.0)


pair("grey-into-fresh", "water", "A sink's waste running into the fresh tank's fill", p37, [flag("potable-grey-cross", "error", ["tank", "trap", "sink", "g-trap"], "trinkwv", "'Requires a safety device', and the law is binding on plain reading")], tolerate_both=WATER_TOL)


def p39(s, fault):
    water(s, pump="shurflo-4008-101-e65", heater="isotemp-slim-15", strain=not fault, pump_fuse="littelfuse-ato-10a")


pair("pump-no-strainer", "water", "A pump whose maker asks a 50-mesh strainer, with no filter before it", p39, [flag("pump-strainer", "error", ["pump"], "strainer", "'Must use' with a number. Its consequence is the warranty, so warning is also defensible.", also=["warning"])], tolerate_both=WATER_TOL, quiet_answered=False)


def gas(s, fault):
    s.p("cyl", "lpg-cylinder")
    s.p("cooker", "gas-cooker-2-burner")
    if fault:
        s.hose("g-hose", "cyl.out", "cooker.in", "lpg-hose", 1.0)
    else:
        s.p("reg", "lpg-regulator-30-mbar")
        s.hose("g-hose", "cyl.out", "reg.in", "lpg-hose", 0.4)
        s.hose("g-pipe", "reg.out", "cooker.in", "lpg-pipe", 2.0)


pair("gas-no-regulator", "gas", "A cooker on a cylinder with no regulator", gas, [flag("gas-regulator", "error", ["cooker", "cyl"], "gasreg", "Vehicle working pressure is a fixed 30 mbar, only through such a regulator")], quiet_answered=False, notes="The notes say gas isn't a checked area in the first version, so this tests whether that has changed. A disclosed not-covered line is reported in the classification.")


def diesel(s, fault, fuse="littelfuse-ato-25a"):
    house(s)
    load(s, "heater", "autoterm-air-2d", fuse, "h07v-k-6", 3.0)
    s.p("dtank", "diesel-tank")
    if fault:
        s.hose("d-line", "dtank.pickup", "heater.fuel", "diesel-fuel-line", 3.0)
    else:
        s.p("dp", "diesel-dosing-pump")
        s.hose("d-line", "dtank.pickup", "dp.in", "diesel-fuel-line", 1.0)
        s.hose("d-heater", "dp.out", "heater.fuel", "diesel-fuel-line", 2.0)
        s.wire("s-dp", "heater.fuel-pump", "dp.drive")


pair("heater-no-fuel-pump", "gas", "A diesel heater fed from the tank with no fuel pump", diesel, [flag("heater-fuel-pump", "warning", ["heater", "dtank"], "autopump", "Descriptive wording, so warning")], tolerate_both=tol("unconnected-port", why="The catalog has no exhaust outlet or air intake part to end those lines at"), quiet_answered=False)


def p44(s, fault):
    diesel(s, False, fuse="littelfuse-ato-40a" if fault else "littelfuse-ato-25a")


pair("heater-wrong-fuse", "gas", "A diesel heater on a 40 A fuse, its manual says 25 A", p44, [flag("maker-fuse", "error", ["f-heater", "heater"], "autofuse", "An imperative, with 25 A named on the diagram", 40, 0.5, "A")], tolerate_both=tol("unconnected-port", why="The catalog has no exhaust outlet or air intake part to end those lines at"))


def p47(s, fault):
    big_bank(s, leg="littelfuse-mega-200a", cable="h07v-k-70")
    s.p("inv", "victron-inverter-smart-12-1600")
    s.p("f-inv", "littelfuse-mega-200a")
    s.r("r-sw-f", "sw.b", "f-inv.a", "h07v-k-70", 0.2, "main")
    way = {"installation": "enclosed"} if fault else {}
    s.r("r-inv-pos", "f-inv.b", "inv.dc-pos", "h07v-k-70", 1.5, "main", **way)
    s.r("r-inv-neg", "inv.dc-neg", "lp.neg-3", "h07v-k-70", 1.5, "main", **way)
    s.r("r-inv-pe", "inv.pe", "gnd.bolt", "h07v-k-35", 0.5, "main")
    s.r("r-inv-npe", "inv.ac-out-n", "gnd.bolt", "h07v-k-2-5", 0.5, "ac")
    ac_out(s, "inv.ac-out-l", "inv.ac-out-n")
    s.turn_on("inv")


pair("inverter-cable-in-conduit", "electrical", "An inverter's battery cables in a closed conduit", p47, [flag("closed-conduit", "warning", ["r-inv-pos", "r-inv-neg"], "conduit", "An imperative with no number, so warning; 'do not' could fairly be an error.", also=["error"])], tolerate_both=tol("device-fuse-range", why="200 A is below the maker's 250 A so the cable coordinates. A lower fuse is safe for the cable."), tolerate_with=tol("fuse-above-cable", "cable-current"))


def p48(s, fault):
    house(s)
    cond = {"installation": "in-insulation", "ambient": 50, "circuitsInRoute": 6} if fault else {}
    mppt(s, **cond)


pair("derating-in-insulation", "electrical", "The same 6 mm² controller cable in insulation at 50 °C in a bundle of 6", p48, [flag("cable-current", "error", ["r-mppt-pos", "r-mppt-neg"], "abb", "30 A against about 12 A: 30 A in insulation, x 0.71 at 50 °C, x 0.57 for 6 circuits", 30, 1.5, "A")], tolerate_with=tol("fuse-above-cable", "voltage-drop"))


def p49(s, fault):
    house(s, fuse_m=2.0 if fault else 0.15, fuse_mm=2000 if fault else 150)
    fridge(s)


pair("main-fuse-far-away", "electrical", "A main fuse 2 m from the battery, in the open", p49, [flag("fuse-distance", "warning", ["rbf", "mf"], "invclose", "No distance is verified for Germany, and 'close' is soft, so warning", 2000, 50, "mm")])


def p50(s, fault):
    house(s)
    s.p("sh", "victron-smartshunt-500")
    s.runs = [r for r in s.runs if r["id"] != "rneg"]
    s.r("rneg", "bat.b-neg", "sh.battery", "h07v-k-50", 0.3, "main")
    s.r("rsh", "sh.load", "nb.t1", "h07v-k-50", 0.3, "main")
    s.p("fr", "kissmann-kb-43")
    s.p("f-fr", "littelfuse-ato-10a")
    s.j(s.stud("pb"), "f-fr.a")
    s.r("r-fr-pos", "f-fr.b", "fr.pos", "h07v-k-2-5", 3.0, "general")
    s.r("r-fr-neg", "fr.neg", "bat.b-neg" if fault else s.stud("nb"), "h07v-k-2-5", 3.0, "general")
    s.turn_on("fr")


pair("load-bypasses-shunt", "electrical", "A fridge's return on the battery side of the shunt", p50, [flag("shunt-bypass", "warning", ["fr", "sh", "r-fr-neg", "bat"], "shunt", "'Should', and the stated effect is a wrong state of charge")], numbers=[CURRENT_FRIDGE])


def p51(s, fault):
    house(s, switch=not fault)
    fridge(s)


pair("main-switch-missing", "electrical", "No main isolating switch", p51, [flag("main-switch", "error", ["bat", "mf", "pb"], "main", "'Needs its own main isolating switch' by the summary of the standard")], numbers=[CURRENT_FRIDGE])


def p53(s, fault):
    house(s, fuse="littelfuse-mega-200a", cable="h07v-k-70")
    if fault:
        s.p("f-inv", "littelfuse-mega-150a")
        s.j(s.stud("pb"), "f-inv.a")
        s.p("js", "busbar-red-6-stud")
        s.r("r-js", "f-inv.b", "js.t1", "h07v-k-50", 0.3, "main")
        for i, (name, tag) in enumerate((("inv1", "1"), ("inv2", "2")), start=2):
            s.p(name, "victron-phoenix-12-800")
            s.r(f"r-{name}-pos", f"js.t{i}", f"{name}.dc-pos", "h07v-k-25", 1.2, "main")
            s.r(f"r-{name}-neg", f"{name}.dc-neg", s.stud("nb"), "h07v-k-25", 1.2, "main")
            s.r(f"r-{name}-pe", f"{name}.pe", "gnd.bolt", "h07v-k-16", 0.5, "main")
            s.r(f"r-{name}-npe", f"{name}.ac-out-n", "gnd.bolt", "h07v-k-2-5", 0.5, "ac")
            ac_out(s, f"{name}.ac-out-l", f"{name}.ac-out-n", tag=tag)
            s.turn_on(name)
    else:
        phoenix(s, name="inv1", tag="1")
        phoenix(s, name="inv2", tag="2")


pair("two-inverters-one-fuse", "electrical", "Two inverters behind one fuse", p53, [flag("inverter-shared-fuse", "error", ["inv1", "inv2", "f-inv"], "multi", "'Each unit must be fused individually'")])


def p54(s, fault):
    house(s, bond_cable="h07v-k-1-5" if fault else "h07v-k-50")
    fridge(s)


pair("ground-cable-too-thin", "electrical", "A 150 A bank's ground on 1.5 mm²", p54, [flag("ground-cable", "warning", ["rbond"], "dcground", "'Should' carry a fault current at least equal to the DC fuse, so warning", 150, 1, "A")], numbers=[CURRENT_FRIDGE])


# ---------------------------------------------------------------------------------------------------------------------
# Adversarial
# ---------------------------------------------------------------------------------------------------------------------

s = Sys()
house(s)
s.p("fr", "kissmann-kb-43")
s.p("f-fr", "littelfuse-ato-10a")
s.r("r-fr-pos", s.stud("pb"), "fr.pos", "h07v-k-2-5", 3.0, "general")
s.r("r-fr-neg", "fr.neg", "f-fr.a", "h07v-k-2-5", 3.0, "general")
s.j("f-fr.b", s.stud("nb"))
s.turn_on("fr")
single("adversarial", "adversarial", "adv-fuse-only-in-return", "electrical", "Looks protected, isn't: the fridge's fuse is in the return, and its positive runs bare from the bar", s, flags=[flag("branch-fuse", "warning", ["r-fr-pos", "fr", "f-fr"], "positive", "A short from the positive to the body never passes that fuse. The wording places, doesn't forbid, so warning; error fairly read.", also=["error"])])

s = Sys()
house(s)
fridge(s, cable="h07v-k-1-5", m=4.5)
single("adversarial", "adversarial", "adv-drop-only-round-the-loop", "electrical", "Each leg alone is under 0.3 V, the loop isn't", s, flags=[flag("voltage-drop", "warning", FR, "drop", "9 m of 1.5 mm² at 3.33 A is about 0.4 V. Each leg alone looks fine.", 0.4, 0.09, "V")], numbers=[CURRENT_FRIDGE])

s = Sys()
big_bank(s, batteries=1, bat="liontron-lx-150", leg="littelfuse-mega-200a", cable="h07v-k-70")
s.p("inv", "votronic-smi-1700-nvs")
s.p("f-inv", "littelfuse-mega-200a")
s.r("r-sw-f", "sw.b", "f-inv.a", "h07v-k-70", 0.2, "main")
s.r("r-inv-pos", "f-inv.b", "inv.dc-pos", "h07v-k-50", 1.5, "main")
s.r("r-inv-neg", "inv.dc-neg", "lp.neg-3", "h07v-k-50", 1.5, "main")
s.r("r-inv-npe", "inv.ac-out-n", "gnd.bolt", "h07v-k-2-5", 0.5, "ac")
ac_out(s, "inv.ac-out-l", "inv.ac-out-n", mcb="abb-s201-c16")
s.p("boiler", "truma-boiler-gas-electric")
s.p("mcb2", "abb-s201-c10")
s.j("rcd.l-out", "mcb2.in-l")
s.r("r-load2", "mcb2.out-l", "boiler.mains-l", "ac-cable-3g-2-5", 2.0, "ac", also=[["rcd.n-out", "boiler.mains-n"]])
s.p("fr", "kissmann-kb-43")
s.p("f-fr", "littelfuse-ato-10a")
s.r("r-lp-fr", "lp.pos-4", "f-fr.a", "h07v-k-2-5", 0.2, "general")
s.r("r-fr-pos", "f-fr.b", "fr.pos", "h07v-k-2-5", 3.0, "general")
s.r("r-fr-neg", "fr.neg", "lp.neg-4", "h07v-k-2-5", 3.0, "general")
s.turn_on("inv", "boiler", "fr")
single("adversarial", "adversarial", "adv-discharge-only-in-sum", "electrical", "No single load is above the battery's limit, the sum at full inverter output is", s, flags=[flag("discharge-limit", "warning", ["bat1"], "ltdischarge", "2050 W of AC loads, capped at the inverter's 1700 W at 90 %, is about 148 A at 12.8 V, plus the fridge. A stated limit, not an imperative.", 170, 30, "A", ["error"])], tolerate=tol("device-fuse-range", "fuse-above-cable", "unconnected-port", why="The fuse sits below the maker's 250 A so the cable coordinates; other ports of the boiler stay unconnected"))

s = Sys()
mp2(s, batteries=1, ac=False, bat="liontron-lx-150")
s.p("pb", "busbar-red-6-stud")
s.r("r-pb", "lp.pos-2", "pb.t1", "battery-cable-2-0-awg", 0.2, "main")
ac_out(s, "inv.ac-out-1-l", "inv.ac-out-1-n")
s.p("in", "shore-inlet-cee-16a")
s.p("mcb-in", "abb-s201-c16")
s.r("r-in-mcb", "in.l", "mcb-in.in-l", "ac-cable-3g-2-5", 1.0, "ac")
s.r("r-mcb-inv", "mcb-in.out-l", "inv.ac-in-l", "ac-cable-3g-2-5", 1.0, "ac", also=[["in.n", "inv.ac-in-n"]])
s.r("r-in-pe", "in.pe", "gnd.bolt", "h07v-k-6", 1.0, "ac")
s.p("pv", "solar-panel-200w-24v")
s.p("mppt", "victron-smartsolar-100-30")
s.p("f-mppt", "littelfuse-midi-40a")
s.j("pb.t2", "f-mppt.a")
s.r("r-mppt-pos", "mppt.bat-pos", "f-mppt.b", "h07v-k-6", 1.0, "charge")
s.r("r-mppt-neg", "mppt.bat-neg", "lp.neg-2", "h07v-k-6", 1.0, "charge")
s.r("r-pv-pos", "pv.pos", "mppt.pv-pos", "solar-cable-6", 3.0, "pv", isExterior=True)
s.r("r-pv-neg", "pv.neg", "mppt.pv-neg", "solar-cable-6", 3.0, "pv", isExterior=True)
starter(s)
s.p("dc", "victron-orion-tr-smart-12-12-30")
s.p("f-in", "littelfuse-mega-60a")
s.p("f-out", "littelfuse-mega-60a")
s.r("r-st-f", "st.b-pos", "f-in.a", "h07v-k-10", 0.2, "dcdc-input", fuseDistance=200)
s.r("r-dc-in-pos", "f-in.b", "dc.in-pos", "h07v-k-10", 2.0, "dcdc-input")
s.r("r-dc-in-neg", "dc.in-neg", "gnd.bolt", "h07v-k-10", 2.0, "dcdc-input")
s.j("pb.t3", "f-out.a")
s.r("r-dc-out-pos", "dc.out-pos", "f-out.b", "h07v-k-10", 1.0, "charge")
s.r("r-dc-out-neg", "dc.out-neg", "lp.neg-4", "h07v-k-10", 1.0, "charge")
s.wire("r-dc-remote", "alt.d-pos", "dc.remote")
s.turn_on("in", "pv", "mppt", "dc")
single("adversarial", "adversarial", "adv-charge-only-in-sum", "electrical", "No single charger is above the battery's limit, three together are", s, flags=[flag("charge-limit", "warning", ["bat1"], "ltcharge", "120 A from the inverter/charger, 30 A solar, 30 A DC-DC is 180 A against 150 A. A stated limit, not an imperative.", 180, 8, "A", ["error"])], tolerate=tol("min-battery-capacity", "cable-temperature", "discharge-limit", "fuse-above-cable", why="A 3000 VA unit on 150 Ah is also below its maker's range, and may draw above 150 A"))

s = Sys()
series_agm(s, fuse="littelfuse-mega-100a")
load(s, "fr", "kissmann-kb-43", "littelfuse-ato-5a", "h07v-k-2-5", 3.0)
single("adversarial", "adversarial", "adv-32v-fuse-at-24v", "electrical", "Looks wrong, is right: 32 V fuses on a 24 V bank", s, quiets=[quiet("fuse-voltage", ["mf", "f-fr"], "24 V nominal and about 29 V charging stay under 32 V", "Littelfuse data sheet through the part: rated 32 V")], numbers=[num(["r-fr-pos"], "current", 1.4, 1.9, "1.67 A at 24 V, by the note on the part")])

s = Sys()
house(s)
s.p("fr", "kissmann-kb-43")
s.r("r-fr-pos", "bat.b-pos", "fr.pos", "h07v-k-2-5", 3.0, "general")
s.r("r-fr-neg", "fr.neg", s.stud("nb"), "h07v-k-2-5", 3.0, "general")
s.turn_on("fr")
single("adversarial", "adversarial", "adv-tapped-above-main-fuse", "electrical", "A wiring order hides it: a main fuse is in the system, and the fridge is tapped upstream of it", s, flags=[flag("branch-fuse", "error", ["r-fr-pos", "fr"], "consumer", "The fridge's positive leaves the battery ahead of every fuse")], numbers=[CURRENT_FRIDGE])

s = Sys()
house(s)
s.p("fr", "kissmann-kb-43")
s.p("f-fr", "littelfuse-ato-10a")
s.r("r-fr-pos", s.stud("pb"), "f-fr.a", "h07v-k-2-5", 6.0, "general")
s.j("f-fr.b", "fr.pos")
s.r("r-fr-neg", "fr.neg", s.stud("nb"), "h07v-k-2-5", 6.0, "general")
s.turn_on("fr")
single("adversarial", "adversarial", "adv-fuse-at-the-far-end", "electrical", "A wiring order hides it: the fridge has its 10 A fuse, at the fridge, after 6 m of 2.5 mm² behind a 150 A main fuse", s, flags=[flag("fuse-distance", "warning", ["r-fr-pos", "f-fr"], "invclose", "The fuse protects nothing upstream of it. 'Close' has no number, so warning; error fairly read.", also=["error"])], tolerate=tol("voltage-drop", why="12 m at 3.33 A on 2.5 mm² is about 0.3 V"))

s = Sys()
mp2(s)
single("adversarial", "adversarial", "adv-two-cables-each-way", "electrical", "Looks like a duplicate mistake, is right: the maker's table asks 2 x 50 mm², here two 2/0 AWG cables each way", s, quiets=[quiet("device-cable-table", ["r-inv-pos-1", "r-inv-pos-2", "r-inv-neg-1", "r-inv-neg-2", "inv"], "2 x 67 mm² meets 2 x 50 mm² at 1.5 m", S["mp2table"][0]), quiet("fuse-above-cable", ["f-inv", "r-inv-pos-1", "r-inv-pos-2"], "400 A across two cables that each carry about 210 A", S["mp2table"][0], answered=False)], tolerate=tol("cable-temperature", why="The cable states no temperature"))

s = Sys()
house(s)
fridge(s)
single("adversarial", "adversarial", "adv-24v-fridge-on-12v", "electrical", "Looks wrong, is right: a fridge whose nominal is 24 V, on 12 V, which its note allows", s, quiets=[quiet("load-voltage-mismatch", ["fr"], "It runs on 12 V or 24 V by the note on the part", S["kissmann"][0])], numbers=[CURRENT_FRIDGE])

for m, cid, title, answer in [
    (1.2, "adv-phoenix-short-no-extra-fuse", "Looks wrong, is right: an inverter 1.2 m from the battery with no external fuse, its internal fuse covers up to 1.5 m", "quiet"),
    (2.5, "adv-phoenix-long-no-extra-fuse", "The same inverter 2.5 m away: length and a missing fuse only matter together", "flag"),
]:
    s = Sys()
    s.p("bat", "liontron-lx-200")
    s.p("gnd", "chassis-ground-point")
    s.p("sw", "victron-battery-switch-275")
    s.p("inv", "victron-phoenix-12-800")
    s.r("r-bat-sw", "bat.b-pos", "sw.a", "h07v-k-25", 0.2, "main")
    s.r("r-inv-pos", "sw.b", "inv.dc-pos", "h07v-k-25", m, "main")
    s.r("r-inv-neg", "inv.dc-neg", "bat.b-neg", "h07v-k-25", m, "main")
    s.r("r-inv-pe", "inv.pe", "gnd.bolt", "h07v-k-16", 0.5, "main")
    s.r("r-inv-npe", "inv.ac-out-n", "gnd.bolt", "h07v-k-2-5", 0.5, "ac")
    s.r("r-neg-gnd", "bat.b-neg", "gnd.bolt", "h07v-k-25", 0.4, "main")
    ac_out(s, "inv.ac-out-l", "inv.ac-out-n")
    s.turn_on("inv")
    if answer == "quiet":
        single("adversarial", "adversarial", cid, "electrical", title, s, quiets=[quiet("maker-external-fuse", ["inv", "r-inv-pos"], "Within the 1.5 m the maker allows on its internal fuse", S["inv15"][0])], tolerate=tol("main-fuse", "branch-fuse", "interrupt-rating", why="The notes say an internal fuse doesn't count as cable protection (sizing-method.md 5.5), the maker's manual allows it. Sources differ."))
    else:
        single("adversarial", "adversarial", cid, "electrical", title, s, flags=[flag("maker-external-fuse", "error", ["inv", "r-inv-pos"], "inv15", "'Must be added' beyond 1.5 m, and this cable is 2.5 m", 2.5, 0.05, "m")], tolerate=tol("main-fuse", "branch-fuse", "interrupt-rating", why="The same missing fuse may be expressed by a general rule; mapped separately"))

s = Sys()
house(s, bat="liontron-lx-150")
starter(s)
orion(s, cable_in="h07v-k-6", m_in=0.4)
single("adversarial", "adversarial", "adv-maker-pair-fails-coordination", "electrical", "The maker's own table: 6 mm² at 0.5 m on a 60 A fuse passes its table and fails In ≤ Iz", s, flags=[flag("fuse-above-cable", "warning", ["f-in", "r-dc-in-pos", "r-st-f"], "abb", "The notes' known conflict: 'both shown, not one silently winning'. 60 A on about 45 A. Maker and standard differ, so warning; error fairly read.", 60, 0.5, "A", ["error"])], quiets=[quiet("device-cable-table", ["r-dc-in-pos", "r-dc-in-neg", "dc"], "6 mm² is the table's row for 0.5 m", S["orion"][0])], tolerate=tol("cable-current", why="Same conflict"))

s = Sys()
water(s, heater="truma-combi-d")
s.p("cv", "check-valve-34-npt")
s.runs = [r for r in s.runs if r["id"] != "w-heater"]
s.hose("w-cv", "pump.out", "cv.out", "reliance-hose-12", 0.5)
s.hose("w-heater", "cv.in", "heater.cold-in", "reliance-hose-12", 1.5)
single("adversarial", "adversarial", "adv-check-valve-backwards", "water", "Looks right, isn't: a non-return valve in the feed, fitted against the flow", s, flags=[flag("flow-direction", "warning", ["cv", "w-cv", "w-heater"], "flow", "The part's ports state in and out, and the feed enters by out. No source has wording for this, so warning; error fairly read.", also=["error"])], tolerate=WATER_TOL)

s = Sys()
mp2(s)
single("adversarial", "adversarial", "adv-multiplus-needs-no-link", "electrical", "Looks wrong, is right: an RCD with no neutral to earth link, since the MultiPlus-II links it itself", s, quiets=[quiet("neutral-earth-link", ["inv", "rcd"], "Its ground relay connects neutral to chassis off shore", S["mp2relay"][0])], tolerate=tol("cable-temperature", why="The cable states no temperature"))

# ---------------------------------------------------------------------------------------------------------------------
# Missing data: the answer depends on a fact the part doesn't state, so the right answer is not verified
# ---------------------------------------------------------------------------------------------------------------------

s = Sys()
house(s)
fridge(s, m=None)
single("missing", "missing-data", "missing-run-length", "electrical", "A fridge's cable with no length", s, nvs=[nv("voltage-drop", FR, "No length, no drop", "drop")])

s = Sys()
house(s)
s.p("pv1", "solar-panel-200w-24v")
s.p("pv2", "solar-panel-200w-24v")
s.p("mppt", "victron-smartsolar-75-15")
s.p("f-mppt", "littelfuse-ato-20a")
s.j(s.stud("pb"), "f-mppt.a")
s.r("r-mppt-pos", "mppt.bat-pos", "f-mppt.b", "h07v-k-6", 1.0, "charge")
s.r("r-mppt-neg", "mppt.bat-neg", s.stud("nb"), "h07v-k-6", 1.0, "charge")
s.r("r-pv-link", "pv1.pos", "pv2.neg", "solar-cable-6", 1.0, "pv", isExterior=True)
s.r("r-pv-pos", "pv2.pos", "mppt.pv-pos", "solar-cable-6", 3.0, "pv", isExterior=True)
s.r("r-pv-neg", "pv1.neg", "mppt.pv-neg", "solar-cable-6", 3.0, "pv", isExterior=True)
s.turn_on("pv1", "pv2", "mppt")
single("missing", "missing-data", "missing-panel-voc", "electrical", "Two '24 V' panels in series on a 75 V controller, with no open-circuit voltage stated", s, nvs=[nv("pv-voltage", ["mppt", "pv1", "pv2"], "Two such panels are often near 80 V, but the part doesn't say", "voc")])

s = Sys()
mp2(s)
single("missing", "missing-data", "missing-cable-temperature", "electrical", "A MultiPlus-II asking 90 °C cable, on cable that states no temperature", s, nvs=[nv("cable-temperature", ["r-inv-pos-1", "r-inv-pos-2", "r-inv-neg-1", "r-inv-neg-2", "inv"], "The rating decides it, and the part doesn't state one", "temp")])

s = Sys()
house(s)
fridge(s)
single("missing", "missing-data", "missing-lfp-short-circuit", "electrical", "A lithium bank whose part states no short-circuit figure, behind a 2000 A MEGA", s, nvs=[nv("interrupt-rating", ["mf", "bat"], "Victron calls the check mandatory, and the figure it needs isn't stated", "isc")])

s = Sys()
house(s, bat="liontron-lx-150")
starter(s)
s.p("dc", "victron-orion-xs-12-12-50")
s.p("f-in", "littelfuse-mega-60a")
s.p("f-out", "littelfuse-mega-60a")
s.r("r-st-f", "st.b-pos", "f-in.a", "h07v-k-16", 0.2, "dcdc-input", fuseDistance=200)
s.r("r-dc-in", "f-in.b", "dc.power-1", "h07v-k-16", 2.0, "dcdc-input")
s.r("r-dc-neg", "dc.power-2", "gnd.bolt", "h07v-k-16", 2.0, "dcdc-input")
s.j(s.stud("pb"), "f-out.a")
s.r("r-dc-out", "dc.power-3", "f-out.b", "h07v-k-16", 1.0, "charge")
s.turn_on("dc")
single("missing", "missing-data", "missing-alternator-rating", "electrical", "A 50 A DC-DC charger on an alternator with no rating stated", s, nvs=[nv("alternator-capacity", ["alt", "dc"], "Whether the alternator has spare current isn't stated", "alt")])

s = Sys()
house(s)
fridge(s, fuse="anl-fuse")
single("missing", "missing-data", "missing-fuse-rating", "electrical", "An ANL fuse whose rating isn't chosen, on 2.5 mm²", s, nvs=[nv("fuse-above-cable", ["f-fr", "r-fr-pos", "fr"], "No rating, nothing to compare with the cable", "unrated")], numbers=[CURRENT_FRIDGE])

s = Sys()
water(s, pump="fiamma-aqua-8f-7", pump_fuse="littelfuse-ato-7-5a")
single("missing", "missing-data", "missing-pump-shut-off", "water", "A pump whose maker gives no shut-off pressure, into a Combi limited to 2.8 bar", s, nvs=[nv("pump-over-heater", ["heater", "pump"], "The part says the shut-off is unresolved", "fiamma")], tolerate=WATER_TOL)

s = Sys()
water(s, heater="isotemp-slim-15", tank="reimo-61059-fresh-112")
single("missing", "missing-data", "missing-tank-vent", "water", "A fresh tank whose part states no vent", s, nvs=[nv("tank-vent", ["tank"], "A tank needs an air path, and the part doesn't say whether it has one", "vent")], tolerate=WATER_TOL)

s = Sys()
water(s, hose="barb-hose-10")
single("missing", "missing-data", "missing-hose-rating", "water", "A Combi's hot and cold lines on a hose with no rating", s, nvs=[nv("hose-rating", ["w-heater", "w-hot"], "4.5 bar and +80 °C are required and the hose states neither", "hose")], tolerate=tol("port-mismatch", "pump-bore", "unconnected-port", why=HOSE))

s2 = Sys()
s2.p("src", "water-source")
s2.p("heater", "truma-therme")
s2.p("tap", "comet-lucca")
s2.hose("w-heater", "src.out", "heater.cold-in", "reliance-hose-12", 3.0)
s2.hose("w-cold", "src.out", "tap.cold-in", "reliance-hose-12", 3.0)
s2.hose("w-hot", "heater.hot-out", "tap.hot-in", "reliance-hose-12", 2.0)
single("missing", "missing-data", "missing-mains-pressure", "water", "A city water connection with no pressure stated, into a Therme limited to 1.2 bar", s2, nvs=[nv("pump-over-heater", ["heater", "src"], "The limit is known, the supply isn't", "source")], tolerate=WATER_TOL)

s = Sys()
house(s)
s.p("inv", "victron-phoenix-12-800")
s.p("f-inv", "littelfuse-mega-100a")
s.j(s.stud("pb"), "f-inv.a")
s.r("r-inv-pos", "f-inv.b", "inv.dc-pos", "h07v-k-25", 1.2, "main")
s.r("r-inv-neg", "inv.dc-neg", s.stud("nb"), "h07v-k-25", 1.2, "main")
s.r("r-inv-pe", "inv.pe", "gnd.bolt", "h07v-k-16", 0.5, "main")
s.r("r-inv-npe", "inv.ac-out-n", "gnd.bolt", "h07v-k-2-5", 0.5, "ac")
s.p("panel", "ac-distribution-panel")
s.p("iso", "isotemp-slim-15")
s.r("r-ac", "inv.ac-out-l", "panel.in-l", "ac-cable-3g-2-5", 1.0, "ac", also=[["inv.ac-out-n", "panel.in-n"]])
s.r("r-load", "panel.out-1-l", "iso.mains-l", "ac-cable-3g-2-5", 2.0, "ac", also=[["panel.out-1-n", "iso.mains-n"]])
s.turn_on("inv", "iso")
single("missing", "missing-data", "missing-rcd-figures", "electrical", "A distribution panel counted as an RCD, with no residual current stated", s, nvs=[nv("rcd-residual", ["panel"], "30 mA is asked, and the part doesn't say what it trips at", "rcdpanel")])

s = Sys()
house(s)
load(s, "fr", "kissmann-kb-43", "littelfuse-ato-10a", None, 3.0)
single("missing", "missing-data", "missing-cable-choice", "electrical", "A fridge's run with no cable chosen", s, nvs=[nv("cable-current", ["r-fr-pos", "r-fr-neg"], "No cable, nothing to compare", "undecided"), nv("voltage-drop", ["r-fr-pos", "r-fr-neg"], "No cable, no drop", "undecided")])

# ---------------------------------------------------------------------------------------------------------------------
# Known good: whole systems a competent installer would agree with, including what the sources require
# ---------------------------------------------------------------------------------------------------------------------

GOOD = "A right system, so nothing here should raise a warning or an error"
ABB = S["abb"][0]
DROP = S["drop"][0]


def good(cid, domain, title, s, quiets=(), numbers=(), nvs=(), notes=None, tolerate=()):
    q = list(quiets)
    single("good", "known-good", cid, domain, title, s, quiets=q, numbers=numbers, nvs=nvs, notes=notes, tolerate=tolerate)


def fridge_quiet():
    return [
        quiet("fuse-above-cable", ["f-fr", "r-fr-pos"], "10 A on 2.5 mm², which carries 21 A", ABB),
        quiet("branch-fuse", ["fr", "r-fr-pos"], "It has its own fuse", S["consumer"][0]),
        quiet("voltage-drop", FR, "6 m of loop at 3.33 A on 2.5 mm² is about 0.15 V, under 0.3 V", DROP),
        quiet("cable-current", ["r-fr-pos", "r-fr-neg"], "3.33 A on 21 A", ABB),
    ]


FR_DROP = num(["r-fr-pos", "r-fr-neg"], "voltageDrop", 0.1, 0.22, "6 m of 2.5 mm² at 3.33 A, 0.14 V by Victron's resistance, up to 0.18 with a hot class 5 cable")

s = Sys()
s.p("bat", "victron-agm-super-cycle-12-100")
s.p("f", "littelfuse-ato-10a")
s.p("sw", "victron-battery-switch-275")
s.p("fr", "kissmann-kb-43")
s.p("gnd", "chassis-ground-point")
s.r("rbf", "bat.b-pos", "f.a", "h07v-k-2-5", 0.15, "general", fuseDistance=150)
s.r("rfs", "f.b", "sw.a", "h07v-k-2-5", 0.1, "general")
s.r("r-fr-pos", "sw.b", "fr.pos", "h07v-k-2-5", 3.0, "general")
s.r("r-fr-neg", "fr.neg", "bat.b-neg", "h07v-k-2-5", 3.0, "general")
s.r("r-gnd", "bat.b-neg", "gnd.bolt", "h07v-k-16", 0.4, "main")
s.turn_on("fr")
good("good-five-parts", "electrical", "The smallest right system: AGM battery, fuse, switch, fridge, chassis", s, quiets=[quiet("main-fuse", ["bat"], "The one fuse is at the battery", S["mainfuse"][0]), quiet("main-switch", ["bat"], "It has its switch", S["main"][0]), quiet("voltage-drop", ["r-fr-pos", "r-fr-neg", "fr"], "About 0.15 V", DROP)], numbers=[CURRENT_FRIDGE, FR_DROP])

s = Sys()
house(s, bat="liontron-lx-150", fuse="littelfuse-mega-60a", cable="h07v-k-16")
fridge(s)
load(s, "fan", "maxxair-maxxfan", "littelfuse-ato-5a", "h07v-k-2-5", 3.0)
good("good-small-dc", "electrical", "A lithium battery with a main fuse and switch, a fridge and a roof fan", s, quiets=fridge_quiet() + [quiet("load-voltage-mismatch", ["fan", "fr"], "12 V loads on 12 V", S["maxx"][0])], numbers=[CURRENT_FRIDGE, FR_DROP, num(["r-fan-pos"], "current", 2.0, 2.6, "2.3 A at top speed")])

s = Sys()
house(s)
starter(s)
orion(s)
mppt(s)
fridge(s)
s.p("sh", "victron-smartshunt-500")
s.runs = [r for r in s.runs if r["id"] != "rneg"]
s.r("rneg", "bat.b-neg", "sh.battery", "h07v-k-50", 0.3, "main")
s.r("rsh", "sh.load", "nb.t1", "h07v-k-50", 0.3, "main")
good(
    "good-charging", "electrical", "Solar and alternator charging through a DC-DC charger, with a shunt, on lithium", s,
    quiets=fridge_quiet() + [
        quiet("device-cable-table", ["r-dc-in-pos", "r-dc-in-neg", "r-dc-out-pos", "r-dc-out-neg", "dc"], "10 mm² is the table's row up to 2 m", S["orion"][0]),
        quiet("device-fuse-range", ["f-mppt", "mppt"], "40 A is in the 35 to 40 A range", S["mpptfuse"][0]),
        quiet("alternator-lfp-direct", ["bat", "alt", "st"], "It charges through a DC-DC charger", S["alternator"][0]),
        quiet("shunt-bypass", ["sh", "fr", "dc", "mppt"], "Everything is on the load side", S["shunt"][0]),
        quiet("pv-exterior-cable", ["r-pv-pos", "r-pv-neg"], "EN 50618 solar cable", S["mb769"][0]),
        quiet("charge-limit", ["bat"], "60 A against 150 A", S["ltcharge"][0]),
    ],
    numbers=[CURRENT_FRIDGE, FR_DROP],
)

s = Sys()
house(s, bat="liontron-lx-150", fuse="littelfuse-mega-60a", cable="h07v-k-16")
s.p("in", "shore-inlet-cee-16a")
s.r("r-in-pe", "in.pe", "gnd.bolt", "h07v-k-6", 1.0, "ac")
ac_out(s, "in.l", "in.n", mcb="abb-s201-c10")
s.p("chg", "victron-blue-smart-ip22-12-30")
s.p("mcb2", "abb-s201-c6")
s.j("rcd.l-out", "mcb2.in-l")
s.r("r-chg-ac", "mcb2.out-l", "chg.ac-in-l", "ac-cable-3g-2-5", 1.0, "ac", also=[["rcd.n-out", "chg.ac-in-n"]])
s.p("f-chg", "littelfuse-midi-40a")
s.j(s.stud("pb"), "f-chg.a")
s.r("r-chg-pos", "chg.dc-pos", "f-chg.b", "h07v-k-10", 1.2, "charge")
s.r("r-chg-neg", "chg.dc-neg", s.stud("nb"), "h07v-k-10", 1.2, "charge")
fridge(s)
s.turn_on("in", "chg")
good(
    "good-shore", "electrical", "A shore inlet with RCD and breakers, a charger, a water heater and a fridge", s,
    quiets=fridge_quiet() + [
        quiet("rcd-missing", ["in", "mcb", "mcb2", "iso", "chg"], "A 30 mA RCD on both live conductors", S["ietrcd"][0]),
        quiet("shore-pe", ["in"], "It has its conductor", S["ietcpc"][0]),
        quiet("device-cable-table", ["r-chg-pos", "r-chg-neg", "chg"], "10 mm² up to 3 m", S["orion"][0]),
    ],
    numbers=[CURRENT_FRIDGE, FR_DROP, num(["r-load"], "current", 2.8, 3.8, "750 W at 230 V")],
)

s = Sys()
house(s)
phoenix(s)
fridge(s)
good(
    "good-inverter", "electrical", "An inverter's AC side done as its maker asks: case bonded, neutral linked, RCD and breaker", s,
    quiets=fridge_quiet() + [
        quiet("rcd-missing", ["inv", "mcb", "iso"], "It has its RCD", S["mp2rcd"][0]),
        quiet("inverter-chassis", ["inv"], "Bonded", S["invchassis"][0]),
        quiet("neutral-earth-link", ["inv", "rcd"], "Linked", S["invn"][0]),
        quiet("device-cable-table", ["r-inv-pos", "r-inv-neg", "inv"], "25 mm² at 1.2 m, above the 16 mm² the table asks", S["inv15"][0]),
        quiet("maker-external-fuse", ["inv", "r-inv-pos"], "It has a fuse at the bar", S["inv15"][0]),
        quiet("min-battery-capacity", ["inv", "bat"], "The maker states no minimum", S["inv15"][0], answered=False),
    ],
    numbers=[CURRENT_FRIDGE, FR_DROP, num(["r-inv-pos"], "current", 50, 110, "750 W through a 90 % inverter")],
)

s = Sys()
water(s, check=True, drain=False)
good(
    "good-water-combi", "water", "A cold and hot water system on a Combi, with strainer, non-return valve, grey tank and drain", s,
    quiets=[
        quiet("pump-over-heater", ["heater", "pump"], "1.37 bar shut-off under 2.8 bar", S["combi"][0]),
        quiet("potable-grey-cross", ["tank", "tap", "sink", "grey"], "A tap's spout falls into the sink, so there's no connection through", S["trinkwv"][0]),
        quiet("flow-direction", ["cv", "pump"], "Every one-way part in its direction", S["flow"][0]),
        quiet("boiler-drain-valve", ["heater"], "The Combi has its own drain port and FrostControl, by the part", S["combi"][0], answered=False),
    ],
    numbers=[port_num("heater.cold-in", "worstPressure", 1.3, 1.9, "Shut-off 1.37 bar, bypass 1.86"), num(["r-pump-pos"], "current", 3.5, 4.5, "4.14 A at most"), num(["r-heater-pos"], "current", 7.5, 8.7, "8.1 A")],
    tolerate=WATER_TOL,
    notes="No flexible hose in the catalog states the 13 mm bore Shurflo asks at this pump series, so reliance-hose-12 stands in. Its bore unknown, a not-verified is right, a warning would need an adapter part the catalog lacks.",
)

s = Sys()
water(s, heater="isotemp-slim-15", tap="comet-lucca")
s.p("in", "shore-inlet-cee-16a")
s.r("r-in-pe", "in.pe", "gnd.bolt", "h07v-k-6", 1.0, "ac")
s.p("rcd", "abb-f202-a-40-30")
s.p("mcb", "abb-s201-c10")
s.r("r-ac", "in.l", "rcd.l-in", "ac-cable-3g-2-5", 1.0, "ac", also=[["in.n", "rcd.n-in"]])
s.j("rcd.l-out", "mcb.in-l")
s.r("r-load", "mcb.out-l", "heater.mains-l", "ac-cable-3g-2-5", 2.0, "ac", also=[["rcd.n-out", "heater.mains-n"]])
s.turn_on("in", "heater")
good(
    "good-water-mains-heater", "water", "A 15 l mains water heater on a 7 bar limit, with a low-pressure pump and a 3 bar mixer", s,
    quiets=[
        quiet("pump-over-heater", ["heater", "pump"], "1.37 bar under 7 bar", "The part: isotemp-slim-15, 7 bar"),
        quiet("rcd-missing", ["in", "mcb", "heater"], "It has its RCD", S["ietrcd"][0]),
        quiet("shore-pe", ["in"], "It has its conductor", S["ietcpc"][0]),
    ],
    numbers=[num(["r-load"], "current", 2.8, 3.8, "750 W at 230 V"), port_num("heater.cold-in", "worstPressure", 1.3, 1.9, "Shut-off 1.37 bar, bypass 1.86")],
    tolerate=WATER_TOL,
)

s = Sys()
house(s, bat="liontron-lx-150", fuse="littelfuse-mega-100a", cable="h07v-k-25")
load(s, "heater", "autoterm-air-2d", "littelfuse-ato-25a", "h07v-k-6", 3.0)
s.p("dtank", "diesel-tank")
s.p("dp", "diesel-dosing-pump")
s.hose("d-line", "dtank.pickup", "dp.in", "diesel-fuel-line", 1.0)
s.hose("d-heater", "dp.out", "heater.fuel", "diesel-fuel-line", 2.0)
s.wire("s-dp", "heater.fuel-pump", "dp.drive")
s.p("cyl", "lpg-cylinder")
s.p("reg", "lpg-regulator-30-mbar")
s.p("cooker", "gas-cooker-2-burner")
s.hose("g-hose", "cyl.out", "reg.in", "lpg-hose", 0.4)
s.hose("g-pipe", "reg.out", "cooker.in", "lpg-pipe", 2.0)
fridge(s)
good(
    "good-gas-and-diesel", "gas", "A diesel air heater with its pump and 25 A fuse, and a cooker on a 30 mbar regulator", s,
    quiets=fridge_quiet() + [
        quiet("gas-regulator", ["cooker", "cyl"], "It has its regulator", S["gasreg"][0], answered=False),
        quiet("heater-fuel-pump", ["heater", "dtank"], "It has its pump", S["autopump"][0], answered=False),
        quiet("maker-fuse", ["f-heater", "heater"], "25 A as the manual says", S["autofuse"][0]),
    ],
    numbers=[CURRENT_FRIDGE, FR_DROP],
    tolerate=tol("unconnected-port", why="The catalog has no exhaust outlet or air intake part to end those lines at"),
)

s = Sys()
series_agm(s)
fan_through_converter(s)
load(s, "fr", "kissmann-kb-43", "littelfuse-ato-5a", "h07v-k-2-5", 3.0)
good(
    "good-24v-agm", "electrical", "A 24 V lead bank with its balancer, a 24 V fridge and a 12 V fan through a converter", s,
    quiets=[
        quiet("midpoint-tap", ["bat1", "bat2", "bal"], "A balancer is what the midpoint is for on lead batteries", S["consumer"][0]),
        quiet("balancer-advice", ["bat1", "bat2"], "It has one", S["consumer"][0]),
        quiet("fuse-voltage", ["mf", "f-fr"], "32 V fuses at 24 V", S["mega"][0]),
        quiet("load-voltage-mismatch", ["fan", "fr"], "12 V fan behind the converter, fridge at 24 V", S["maxx"][0]),
    ],
    numbers=[num(["r-fr-pos"], "current", 1.4, 1.9, "1.67 A at 24 V"), num(["r-fan-pos2"], "current", 2.0, 2.6, "2.3 A")],
)

s = Sys()
house(s, bat="liontron-lx-200", fuse="littelfuse-mega-150a")
s.p("fb", "blade-fuse-block-12-way")
s.p("f-fb", "littelfuse-mega-60a")
s.j(s.stud("pb"), "f-fb.a")
s.r("r-fb-pos", "f-fb.b", "fb.feed-pos", "h07v-k-16", 0.5, "main")
s.r("r-fb-neg", "fb.feed-neg", s.stud("nb"), "h07v-k-16", 0.5, "main")
for name, part_name, fuse, cable, way in [("fr", "kissmann-kb-43", "littelfuse-ato-10a", "h07v-k-2-5", 1), ("fan", "maxxair-maxxfan", "littelfuse-ato-5a", "h07v-k-2-5", 2)]:
    s.p(name, part_name)
    s.p(f"f-{name}", fuse)
    s.j(f"fb.out-{way}", f"f-{name}.a")
    s.r(f"r-{name}-pos", f"f-{name}.b", f"{name}.pos", cable, 3.0, "general")
    s.r(f"r-{name}-neg", f"{name}.neg", f"fb.neg-{way}", cable, 3.0, "general")
    s.turn_on(name)
good(
    "good-fuse-block", "electrical", "Loads on a 12-way fuse block, its feed fused at the bar", s,
    quiets=fridge_quiet(),
    numbers=[CURRENT_FRIDGE, FR_DROP, num(["r-fb-pos"], "current", 4.5, 6.8, "The fridge's 3.33 A and the fan's 2.3 A")],
)

s = Sys()
house(s, bat="liontron-lx-200", fuse="littelfuse-mega-150a")
starter(s)
orion(s)
mppt(s)
fridge(s)
phoenix(s)
s.p("tank", "water-tank-107l")
s.p("flt", "alb-travel-filter")
load(s, "pump", "shurflo-4009-101-b32", "littelfuse-ato-5a", "h07v-k-2-5", 3.0)
s.p("tap", "comet-novo")
s.hose("w-tank", "tank.pickup", "flt.in", "reliance-hose-12", 0.5)
s.hose("w-flt", "flt.out", "pump.in", "reliance-hose-12", 0.3)
s.hose("w-cold", "pump.out", "tap.cold-in", "reliance-hose-12", 2.0)
good(
    "good-whole-van", "electrical", "A whole van: lithium, solar, DC-DC, inverter, fridge, cold water", s,
    quiets=fridge_quiet() + [
        quiet("device-fuse-range", ["f-mppt", "mppt"], "40 A in range", S["mpptfuse"][0]),
        quiet("device-cable-table", ["r-dc-in-pos", "r-dc-in-neg", "dc"], "10 mm² up to 2 m", S["orion"][0]),
        quiet("rcd-missing", ["inv", "mcb", "iso"], "It has its RCD", S["mp2rcd"][0]),
        quiet("discharge-limit", ["bat"], "About 75 A against 150 A", S["ltdischarge"][0]),
        quiet("charge-limit", ["bat"], "60 A against 150 A", S["ltcharge"][0]),
    ],
    numbers=[CURRENT_FRIDGE, FR_DROP, num(["r-inv-pos"], "current", 50, 110, "750 W through a 90 % inverter")],
    tolerate=WATER_TOL,
)

os.makedirs(f"{HERE}/cases", exist_ok=True)
for name, cases in CASES.items():
    with open(f"{HERE}/cases/{name}.json", "w") as handle:
        json.dump(cases, handle, indent=1, ensure_ascii=False)
        handle.write("\n")

# The topics are listed here before any rule is read. Mapping them to rule IDs is the next, separate commit.
topics_path = f"{HERE}/topics.json"
if not os.path.exists(topics_path):
    with open(topics_path, "w") as handle:
        json.dump({k: {"what": v, "ruleIds": []} for k, v in sorted(TOPICS.items())}, handle, indent=1, ensure_ascii=False)
        handle.write("\n")

counts = {k: len(v) for k, v in CASES.items()}
flags = [f for cases in CASES.values() for c in cases for f in c["expected"]["flag"]]
print(counts, "flags", len(flags), "with a figure", sum(1 for f in flags if f.get("value") is not None))
