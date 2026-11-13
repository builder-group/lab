import { loadComponentLibrary, loadPalette, type ComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import { assignCableTags, createNode, removeItems, withModel } from '@/modules/diagram/operations';
import type { DiagramDoc, DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { sizeBank } from '@/modules/calculators/logic/battery-bank';
import { pickFuse } from '@/modules/calculators/logic/fuseSize';
import { resolveWireConditions, sizeWire as sizeCable } from '@/modules/calculators/logic/wireSize';
import type { StandardId } from '@/modules/electrical';
import { autoLayout, autoSizeWires, MANUAL_FUSE_RATING, recalculateWires, rerouteAll, sizeSystem, sizingSettings } from '@/modules/engine';
import { busbarRatingFor, generateSystem, type GeneratedSystem, type GeneratorSource } from '@/modules/generator/generate';
import type { DesignData, DesignPlan, PlanEdge, PlanInstance, PlanLoad, SystemSpec } from '@/modules/generator/plan';

// Each calculator hands a spec to a diagram view. The specs are the calculators' call sites
// (`diagram: {...}`), so these types follow what those pass.

export interface DrawnLoad {
	label: string;
	watts: number;
	ac?: boolean;
}

export type DrawSpec =
	| {
			kind: 'circuit';
			voltage: number;
			amps: number;
			lengthM: number;
			continuous?: boolean;
			fuse?: { family: string; ratingA: number } | undefined;
			cableMm2?: number | undefined;
			cableUnit?: string | undefined;
			cable?: Partial<DiagramWire> & Record<string, unknown>;
	  }
	| {
			kind: 'bank';
			count: number;
			series: number;
			batteryVoltage: number;
			batteryAh: number;
			chemistry: string;
			parallelMode: string;
			battery?: { componentId: string; label: string } | undefined;
	  }
	| {
			kind: 'solar';
			batteryVoltage: number;
			panelW: number;
			vmp: number;
			imp: number;
			voc: number;
			isc: number;
			count: number;
			series: number;
			mppt?: { label: string; chargeA: number; maxPvV: number; componentId: string } | null | undefined;
			pvLengthM: number;
			pvCableMm2?: number | null | undefined;
			pvCableUnit?: string | undefined;
			pvBreakerA?: number | null | undefined;
			combineMode: string;
			fuseStrings: boolean;
			stringFuseA?: number | null | undefined;
	  }
	| {
			kind: 'inverter';
			voltage: number;
			batteryAh: number;
			inverterW: number;
			fuse?: { family: string; ratingA: number } | undefined;
			appliances: { label: string; watts: number }[];
			lengthM: number;
			cableMm2?: number | null | undefined;
			cableUnit?: string | undefined;
			part?: { componentId: string; label: string } | undefined;
	  }
	| {
			kind: 'dcdc';
			chargerAmps: number;
			alternatorAmps: number;
			batteryAh: number;
			chemistry: string;
			bankVoltage: number;
			vehicleLengthM: number;
			bankLengthM: number;
			vehicleSide: { mm2?: number | null; unit?: string; fuseA?: number | null };
			bankSide: { mm2?: number | null; unit?: string; fuseA?: number | null };
			charger?: { componentId: string; label: string } | undefined;
	  }
	| {
			kind: 'shore';
			chargerAmps: number;
			batteryAh: number;
			chemistry: string;
			voltage: number;
			mainsVoltage: number;
			charger?: { componentId: string; label: string } | undefined;
	  }
	| {
			kind: 'energy';
			voltage: number;
			chemistry: string;
			ah: number;
			loads: DrawnLoad[];
			solarW?: number | undefined;
			dcdcA?: number | undefined;
			shoreA?: number | undefined;
	  };

export interface DrawnCircuit {
	doc: DiagramDoc;
	name: string;
}

const browserSource: GeneratorSource = {
	loadPalette,
	loadLibrary: loadComponentLibrary,
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => {
		const response = await fetch(`/data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`);
		if (!response.ok) throw new Error(`There's no parts list for a ${systemVoltage} V ${chemistry} system.`);
		return (await response.json()) as DesignData;
	}
};

const FUSE_PARTS: Record<string, string> = {
	blade: 'inline-blade-fuse',
	midi: 'midi-fuse',
	anl: 'anl-fuse',
	mega: 'mega-fuse',
	'class-t': 'class-t-fuse'
};

const DESIGN_VOLTAGES = new Set([12, 24, 48]);
const chemistryOf = (id: string): SystemSpec['chemistry'] => (/lith|lifepo|lfp/i.test(id) ? 'lithium' : 'agm');
const batteryPart = (chemistry: string): string => (chemistryOf(chemistry) === 'lithium' ? 'lithium-battery' : 'agm-battery');

const numberOf = (property: { value?: unknown } | undefined): number => Number.parseFloat(String(property?.value ?? ''));

/** Fuse boards have ten ways, so a longer list shares its last way. */
const MAX_LOAD_WAYS = 10;

function ratingProperty(node: DiagramNode, amps: number): DiagramNode {
	const others = (node.modelProperties ?? []).filter((property) => property.id !== 'rated-current');
	// The calculator picked this rating, so sizing treats it as chosen and sizes the cables to suit.
	return { ...node, modelProperties: [...others, { id: 'rated-current', name: 'Rated Current', value: `${amps} A`, visible: true, calculationInfo: MANUAL_FUSE_RATING }] };
}

function withLoad(node: DiagramNode, label: string, watts: number, amps: number): DiagramNode {
	const others = (node.modelProperties ?? []).filter((property) => !['rated-power', 'rated-current'].includes(property.id));
	return {
		...node,
		label,
		modelProperties: [...others, { id: 'rated-power', name: 'Rated Power', value: `${watts} W`, visible: true }, { id: 'rated-current', name: 'Rated Current', value: `${amps} A`, visible: true }]
	};
}

/** Places parts and joins their ports, for the small circuits the generator has no shape for. */
class Sketch {
	nodes: DiagramNode[] = [];
	doc: DiagramDoc = { version: 1, nodes: [], wires: [], settings: {} };
	private count = 0;

	constructor(
		private readonly palette: Map<string, PaletteEntry>,
		private readonly source: GeneratorSource
	) {}

	async place(componentId: string, pick?: (library: ComponentLibrary) => string | undefined): Promise<DiagramNode> {
		const entry = this.palette.get(componentId);
		if (!entry) throw new Error(`The catalogue has no "${componentId}".`);
		this.count += 1;
		let node: DiagramNode = { ...createNode(entry, { x: this.count * 260, y: 0 }), id: `drawn-${this.count}` };
		if (entry.hasModels && pick) {
			const library = await this.source.loadLibrary(componentId);
			const modelId = pick(library);
			const model = library.models.find((candidate) => candidate.id === modelId);
			if (model) node = { ...withModel(node, model), id: node.id, x: node.x, y: node.y };
		}
		this.doc = { ...this.doc, nodes: [...this.doc.nodes, node] };
		return node;
	}

	update(node: DiagramNode, change: (current: DiagramNode) => DiagramNode): void {
		this.doc = { ...this.doc, nodes: this.doc.nodes.map((candidate) => (candidate.id === node.id ? change(candidate) : candidate)) };
	}

	join(a: DiagramNode, aType: string, b: DiagramNode, bType: string, aRole?: string, bRole?: string): string {
		const free = (node: DiagramNode, type: string, role?: string) => {
			const current = this.doc.nodes.find((candidate) => candidate.id === node.id) as DiagramNode;
			const ports = current.ports.filter((port) => port.type === type && (!role || port.role === role));
			const used = (portId: string) => this.doc.wires.some((wire) => (wire.sourceNodeId === node.id && wire.sourcePortId === portId) || (wire.targetNodeId === node.id && wire.targetPortId === portId));
			return ports.find((port) => !used(port.id)) ?? ports[0];
		};
		const from = free(a, aType, aRole);
		const to = free(b, bType, bRole);
		if (!from || !to) throw new Error(`Couldn't join ${a.label} ${aType} to ${b.label} ${bType}.`);
		// Direct, as the generator does: a series link joins opposite polarities on purpose.
		const id = `drawn-wire-${this.doc.wires.length + 1}`;
		const wire: DiagramWire = { id, sourceNodeId: a.id, sourcePortId: from.id, targetNodeId: b.id, targetPortId: to.id, midpoints: [], routingMode: 'auto' };
		this.doc = { ...this.doc, wires: [...this.doc.wires, wire] };
		return id;
	}

	finish(standard: StandardId = 'iec'): DiagramDoc {
		return finishDoc({ ...this.doc, settings: { ...this.doc.settings, installationStandard: standard } });
	}
}

function finishDoc(doc: DiagramDoc): DiagramDoc {
	const sized = sizeSystem(doc).doc;
	const laidOut = autoLayout(rerouteAll(sized));
	return { ...laidOut, wires: assignCableTags(laidOut.wires) };
}

/** Every system needs a chassis or earth point, so a sketch of part of one gets it too. */
async function groundFrom(sketch: Sketch, node: DiagramNode): Promise<string> {
	const ground = await sketch.place('chassis-ground-point');
	return sketch.join(node, 'DC-', ground, 'GND');
}

/** The smallest model rated for this current, or the largest there is. */
function pickRatedModel(library: ComponentLibrary, amps: number): string | undefined {
	const rated = library.models.flatMap((model) => {
		const rating = numberOf(model.properties.find((property) => property.id === 'max-rating'));
		return Number.isFinite(rating) ? [{ id: model.id, rating }] : [];
	});
	rated.sort((a, b) => a.rating - b.rating);
	return (rated.find((model) => model.rating >= amps) ?? rated[rated.length - 1])?.id;
}

const withBusbarRating = (node: DiagramNode, fuseAmps: number): DiagramNode => ({
	...node,
	modelProperties: node.modelProperties?.map((property) => (property.id === 'max-rating' ? { ...property, value: `${busbarRatingFor(fuseAmps)} A` } : property))
});

function nearestBatteryModel(voltage: number, ah: number): (library: ComponentLibrary) => string | undefined {
	return (library) => {
		const scored = library.models.flatMap((model) => {
			const volts = numberOf(model.properties.find((property) => property.id === 'system-voltage'));
			const capacity = numberOf(model.properties.find((property) => property.id === 'capacity'));
			if (!Number.isFinite(capacity)) return [];
			return [{ id: model.id, volts, capacity, off: Math.abs(capacity - ah) + (volts === voltage ? 0 : 100000) }];
		});
		scored.sort((a, b) => a.off - b.off);
		return scored[0]?.id;
	};
}

/** Puts the calculator's own figure on a part even when no catalogue model has quite that value. */
function setCapacity(sketch: Sketch, node: DiagramNode, ah: number): void {
	sketch.update(node, (current) => ({
		...current,
		modelProperties: current.modelProperties?.map((property) => (property.id === 'capacity' ? { ...property, value: `${ah} Ah` } : property))
	}));
}

function setWire(doc: DiagramDoc, wireId: string, patch: Partial<DiagramWire> & Record<string, unknown>): DiagramDoc {
	return { ...doc, wires: doc.wires.map((wire) => (wire.id === wireId ? { ...wire, ...patch } : wire)) };
}

function sizedAs(mm2: number | null | undefined, unit: string | undefined): Partial<DiagramWire> {
	return mm2 ? { wireSize: mm2, wireSizeUnit: unit === 'AWG' ? 'AWG' : 'mm2' } : {};
}

async function drawCircuit(spec: Extract<DrawSpec, { kind: 'circuit' }>, palette: Map<string, PaletteEntry>, source: GeneratorSource, standard: StandardId): Promise<DrawnCircuit> {
	const sketch = new Sketch(palette, source);
	const battery = await sketch.place('lithium-battery', nearestBatteryModel(spec.voltage, 100));
	const family = spec.fuse?.family ?? 'midi';
	const fuse = await sketch.place(FUSE_PARTS[family] ?? 'midi-fuse');
	const load = await sketch.place('custom-dc');
	sketch.update(load, (node) => withLoad(node, 'Your load', Math.round(spec.amps * spec.voltage), spec.amps));
	if (spec.fuse) sketch.update(fuse, (node) => ratingProperty(node, spec.fuse?.ratingA as number));
	const feed = sketch.join(battery, 'DC+', fuse, 'DC+');
	const toLoad = sketch.join(fuse, 'DC+', load, 'DC+');
	const back = sketch.join(load, 'DC-', battery, 'DC-');
	await groundFrom(sketch, battery);
	const extras = { wireLength: spec.lengthM, ...(spec.cable ?? {}) };
	sketch.doc = setWire(setWire(setWire(sketch.doc, feed, { wireLength: 0.3 }), toLoad, extras), back, extras);
	let doc = sketch.finish(standard);
	if (spec.cableMm2) {
		for (const id of [toLoad, back]) doc = setWire(doc, id, sizedAs(spec.cableMm2, spec.cableUnit));
	}
	return { doc, name: `${spec.amps} A circuit at ${spec.voltage} V` };
}

const BANK_LINK_M = 0.3;

/** With no load to go on the engine leaves a bank's links unsized, so they take what the calculator says they carry. */
function sizeBankLinks(doc: DiagramDoc, ampsOf: Map<string, number>, voltage: number, standard: StandardId, wireUnit: 'mm2' | 'AWG'): DiagramDoc {
	const conditions = resolveWireConditions(standard, { temperatureRating: null, ambientC: null, installationMethod: null, bundled: 1, allowedVoltageDrop: 3 });
	return {
		...doc,
		wires: doc.wires.map((wire) => {
			const amps = ampsOf.get(wire.id);
			if (wire.wireSize || amps === undefined) return wire;
			const { suggestedSize, suggestedUnit } = sizeCable({ standard, wireUnit, amps, voltage, lengthM: BANK_LINK_M, ...conditions, continuous: true }).guide.sizing;
			return suggestedSize === null ? wire : { ...wire, wireSize: suggestedSize, wireSizeUnit: suggestedUnit, isAutoSized: false };
		})
	};
}

/** A wire the engine couldn't size takes the size of the sized wire beside it, as the same current flows through both. */
function matchSize(doc: DiagramDoc, wireId: string, likeWireId: string): DiagramDoc {
	const like = doc.wires.find((wire) => wire.id === likeWireId);
	if (!like?.wireSize) return doc;
	return { ...doc, wires: doc.wires.map((wire) => (wire.id === wireId && !wire.wireSize ? { ...wire, wireSize: like.wireSize, wireSizeUnit: like.wireSizeUnit, isAutoSized: false } : wire)) };
}

async function drawBank(spec: Extract<DrawSpec, { kind: 'bank' }>, palette: Map<string, PaletteEntry>, source: GeneratorSource, standard: StandardId, wireUnit: 'mm2' | 'AWG' | undefined): Promise<DrawnCircuit> {
	const sketch = new Sketch(palette, source);
	const componentId = spec.battery?.componentId && palette.has(spec.battery.componentId) ? spec.battery.componentId : batteryPart(spec.chemistry);
	const units: DiagramNode[] = [];
	for (let index = 0; index < spec.count; index += 1) {
		const node = await sketch.place(componentId, nearestBatteryModel(spec.batteryVoltage, spec.batteryAh));
		setCapacity(sketch, node, spec.batteryAh);
		units.push(node);
	}
	const strings = Math.max(1, Math.round(spec.count / spec.series));
	const unitOf = (string: number, position: number) => units[string * spec.series + position] as DiagramNode;
	// A bank has no loads yet, so what it can deliver is all there is to size its cables from.
	const bank = sizeBank({ numBatteries: spec.count, batteriesInSeries: spec.series, batteryVoltage: spec.batteryVoltage, batteryAh: spec.batteryAh, chemistry: spec.chemistry });
	const stringAmps = bank.maxContinuousCurrent / strings;
	const ampsOf = new Map<string, number>();
	const seriesLinks: string[][] = [];
	for (let string = 0; string < strings; string += 1) {
		seriesLinks[string] = [];
		for (let position = 0; position < spec.series - 1; position += 1) {
			const link = sketch.join(unitOf(string, position), 'DC+', unitOf(string, position + 1), 'DC-');
			seriesLinks[string]?.push(link);
			ampsOf.set(link, stringAmps);
		}
	}
	const top = (string: number) => unitOf(string, spec.series - 1);
	const bottom = (string: number) => unitOf(string, 0);
	const mainFuse = await sketch.place(chemistryOf(spec.chemistry) === 'lithium' ? 'class-t-fuse' : 'mega-fuse');
	const rate = (node: DiagramNode, amps: number): number | null => {
		const pick = pickFuse(amps, true, standard);
		if (pick) sketch.update(node, (current) => ratingProperty(current, pick.ratingA));
		return pick?.ratingA ?? null;
	};
	const mainRating = rate(mainFuse, bank.maxContinuousCurrent) ?? bank.maxContinuousCurrent;
	const isolator = await sketch.place('dc-isolator', (library) => pickRatedModel(library, mainRating));
	sketch.join(mainFuse, 'DC+', isolator, 'DC+');
	const useBars = spec.parallelMode === 'busbar' && strings > 1;
	const matches: [string, string][] = [];
	if (useBars) {
		const positive = await sketch.place('busbar', (library) => library.models.find((model) => model.id === 'busbar-dc-pos')?.id);
		const negative = await sketch.place('busbar', (library) => library.models.find((model) => model.id === 'busbar-dc-neg')?.id);
		for (const bar of [positive, negative]) sketch.update(bar, (current) => withBusbarRating(current, mainRating));
		for (let string = 0; string < strings; string += 1) {
			const stringFuse = await sketch.place('midi-fuse');
			rate(stringFuse, stringAmps);
			const positiveLeg = sketch.join(top(string), 'DC+', stringFuse, 'DC+');
			sketch.join(stringFuse, 'DC+', positive, 'DC+');
			// The way back carries what the way out does, so it's cut from the same cable.
			matches.push([sketch.join(bottom(string), 'DC-', negative, 'DC-'), positiveLeg]);
			for (const link of seriesLinks[string] ?? []) matches.push([link, positiveLeg]);
		}
		sketch.join(positive, 'DC+', mainFuse, 'DC+');
	} else {
		// Taken from opposite ends of the chain, so every battery carries the same share. The link
		// nearest each end carries all the strings behind it.
		const linkAmps = spec.series === 1 ? bank.interBatteryCurrentAmps : stringAmps * Math.max(1, strings - 1);
		for (let string = 0; string < strings - 1; string += 1) {
			ampsOf.set(sketch.join(top(string), 'DC+', top(string + 1), 'DC+'), linkAmps);
			ampsOf.set(sketch.join(bottom(string), 'DC-', bottom(string + 1), 'DC-'), linkAmps);
		}
		// With no busbar to take the engine's earth size from, the bond follows the main feed.
		matches.push([await groundFrom(sketch, bottom(0)), sketch.join(top(strings - 1), 'DC+', mainFuse, 'DC+')]);
	}
	if (useBars) await groundFrom(sketch, bottom(0));
	sketch.doc = { ...sketch.doc, wires: sketch.doc.wires.map((wire) => ({ ...wire, wireLength: BANK_LINK_M })) };
	const totalV = spec.series * spec.batteryVoltage;
	const totalAh = strings * spec.batteryAh;
	const finished = sketch.finish(standard);
	const matched = matches.reduce((doc, [wireId, likeWireId]) => matchSize(doc, wireId, likeWireId), finished);
	return { doc: sizeBankLinks(matched, ampsOf, totalV, standard, wireUnit ?? sizingSettings(finished).preferredUnit), name: `${totalV} V ${totalAh} Ah battery bank` };
}

interface PlanExtras {
	instances: PlanInstance[];
	edges: PlanEdge[];
	loads: PlanLoad[];
}

function addToPlan(plan: DesignPlan, extras: PlanExtras): DesignPlan {
	return {
		...plan,
		loads: [...plan.loads, ...extras.loads],
		netlist: { instances: [...plan.netlist.instances, ...extras.instances], edges: [...plan.netlist.edges, ...extras.edges] }
	};
}

const removeRoles = (generated: GeneratedSystem, instanceIds: string[]): DiagramDoc => {
	const nodeIds = instanceIds.flatMap((id) => generated.ids[id] ?? []);
	return finishDoc(removeItems(generated.doc, nodeIds, []));
};

/** Narrows the parts the engine may choose from, so it lands on what the calculator recommended. */
function withCandidates(source: GeneratorSource, change: (candidates: Record<string, unknown[]>, system: { voltage: number; ac: number }) => Record<string, unknown[]>): GeneratorSource {
	return {
		...source,
		loadDesignData: async (brand, chemistry, ac, voltage) => {
			const data = await source.loadDesignData(brand, chemistry, ac, voltage);
			return { ...data, candidates: change(data.candidates as Record<string, unknown[]>, { voltage, ac }) };
		}
	};
}

/** The closest to what the calculator asked for among those that suit this system. */
function nearestBy<Candidate>(list: Candidate[], value: (candidate: Candidate) => number, target: number, suits: (candidate: Candidate) => boolean = () => true): Candidate[] {
	const usable = list.filter(suits);
	if (usable.length === 0) return list;
	const best = [...usable].sort((a, b) => Math.abs(value(a) - target) - Math.abs(value(b) - target))[0] as Candidate;
	return [best];
}

interface InverterCandidate {
	continuousW: number;
	dcVoltage: number;
	acVoltage: number;
}

interface ChargerCandidate {
	amps: number;
	outV?: number;
	acVoltage?: number;
	outMinV?: number;
	outMaxV?: number;
}

const mainsChargerFor = (voltage: number, ac: number) => (charger: ChargerCandidate): boolean => charger.outV === voltage && charger.acVoltage === ac;
const dcdcFor = (voltage: number) => (charger: ChargerCandidate): boolean => (charger.outMinV ?? 0) <= voltage && voltage <= (charger.outMaxV ?? Number.POSITIVE_INFINITY);

const baseSpec = (systemVoltage: number, chemistry: string, capacityAh: number, standard: StandardId = 'iec'): SystemSpec => ({
	systemVoltage: (DESIGN_VOLTAGES.has(systemVoltage) ? systemVoltage : 12) as SystemSpec['systemVoltage'],
	chemistry: chemistryOf(chemistry),
	capacityAh,
	alternator: false,
	shore: false,
	loads: 'none',
	brand: 'generic',
	standard
});

/** Nothing hangs off these when a calculator draws just its own part of a system. */
const UNUSED_LOAD_SIDE = ['fuseBox', 'loadsBreaker'];

function setFuseRating(doc: DiagramDoc, nodeId: string | undefined, amps: number | null | undefined): DiagramDoc {
	if (!nodeId || !amps) return doc;
	return { ...doc, nodes: doc.nodes.map((node) => (node.id === nodeId ? ratingProperty(node, amps) : node)) };
}

function touching(doc: DiagramDoc, nodeId: string | undefined): DiagramWire[] {
	return doc.wires.filter((wire) => wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId);
}

function patchWiresAt(doc: DiagramDoc, nodeId: string | undefined, patch: Partial<DiagramWire>): DiagramDoc {
	const ids = new Set(touching(doc, nodeId).map((wire) => wire.id));
	return { ...doc, wires: doc.wires.map((wire) => (ids.has(wire.id) ? { ...wire, ...patch } : wire)) };
}

function patchWiresBetween(doc: DiagramDoc, a: string | undefined, b: string | undefined, patch: Partial<DiagramWire>): DiagramDoc {
	return {
		...doc,
		wires: doc.wires.map((wire) => ((wire.sourceNodeId === a && wire.targetNodeId === b) || (wire.sourceNodeId === b && wire.targetNodeId === a) ? { ...wire, ...patch } : wire))
	};
}

async function drawSolar(spec: Extract<DrawSpec, { kind: 'solar' }>, source: GeneratorSource, standard: StandardId): Promise<DrawnCircuit> {
	const strings = Math.max(1, Math.round(spec.count / spec.series));
	const narrowed = withCandidates(source, (candidates) => ({
		...candidates,
		panels: nearestBy(candidates['panels'] as { w: number }[], (panel) => panel.w, spec.panelW),
		mppts: spec.mppt ? (candidates['mppts'] as { amps: number; maxVoc: number }[]).filter((mppt) => mppt.amps >= (spec.mppt?.chargeA ?? 0) || mppt.amps === Math.max(...(candidates['mppts'] as { amps: number }[]).map((candidate) => candidate.amps))) : candidates['mppts'] as unknown[]
	}));
	const combine = strings > 1 ? (spec.combineMode === 'mc4' ? 'mc4' : spec.combineMode === 'busbar' ? 'busbar' : spec.combineMode === 'combiner' || spec.combineMode === 'combiner-box' ? 'combiner-box' : 'none') : 'none';
	const generated = await generateSystem(
		{ ...baseSpec(spec.batteryVoltage, 'lithium', 100, standard), solarW: spec.panelW * spec.count },
		narrowed,
		(plan) =>
			plan.solar
				? {
						...plan,
						solar: {
							...plan.solar,
							array: { ...plan.solar.array, count: spec.count, series: spec.series, combine, stringFuses: spec.fuseStrings && strings > 1, totalW: spec.panelW * spec.count }
						}
					}
				: plan
	);
	let doc = removeRoles(generated, [...UNUSED_LOAD_SIDE, 'shunt', 'monitor']);
	doc = recalculateWires(setFuseRating(patchWiresAt(doc, generated.ids['pvBreaker'], { wireLength: spec.pvLengthM }), generated.ids['pvBreaker'], spec.pvBreakerA));
	doc = patchWiresAt(doc, generated.ids['pvBreaker'], sizedAs(spec.pvCableMm2, spec.pvCableUnit));
	return { doc, name: `${spec.panelW * spec.count} W solar at ${spec.batteryVoltage} V` };
}

function applianceExtras(appliances: { label: string; watts: number }[], acVoltage: number, startSlot: number, first: number): PlanExtras {
	const extras: PlanExtras = { instances: [], edges: [], loads: [] };
	appliances.forEach((appliance, index) => {
		const id = `appliance-${first + index}`;
		extras.instances.push({ id, role: 'load', componentId: 'custom-ac' });
		extras.loads.push({ instanceId: id, componentId: 'custom-ac', circuit: 'ac', currentA: Math.round((appliance.watts / acVoltage) * 100) / 100, watts: appliance.watts, label: appliance.label });
		for (const type of ['L', 'N', 'PE']) {
			extras.edges.push({
				from: { node: 'acConsumerUnit', port: { type, hint: 'out', slot: startSlot + index } },
				to: { node: id, port: { type } },
				net: 'appliance-circuit'
			});
		}
	});
	return extras;
}

async function drawInverter(spec: Extract<DrawSpec, { kind: 'inverter' }>, source: GeneratorSource, standard: StandardId): Promise<DrawnCircuit> {
	const narrowed = withCandidates(source, (candidates, system) => ({
		...candidates,
		inverters: nearestBy(candidates['inverters'] as InverterCandidate[], (inverter) => inverter.continuousW, spec.inverterW, (inverter) => inverter.dcVoltage === system.voltage && inverter.acVoltage === system.ac)
	}));
	const shown = spec.appliances.slice(0, MAX_LOAD_WAYS);
	const generated = await generateSystem(
		{ ...baseSpec(spec.voltage, 'lithium', spec.batteryAh, standard), inverterW: spec.inverterW },
		narrowed,
		(plan) => addToPlan(plan, applianceExtras(shown, plan.spec.acVoltage, 2, 1))
	);
	let doc = removeRoles(generated, [...UNUSED_LOAD_SIDE, 'shunt', 'monitor']);
	doc = recalculateWires(setFuseRating(patchWiresAt(doc, generated.ids['inverter'], { wireLength: spec.lengthM }), generated.ids['invFuse'], spec.fuse?.ratingA));
	return { doc, name: `${spec.inverterW} W inverter at ${spec.voltage} V` };
}

async function drawDcdc(spec: Extract<DrawSpec, { kind: 'dcdc' }>, source: GeneratorSource, standard: StandardId): Promise<DrawnCircuit> {
	const narrowed = withCandidates(source, (candidates, system) => ({
		...candidates,
		dcdcs: nearestBy(candidates['dcdcs'] as ChargerCandidate[], (charger) => charger.amps, spec.chargerAmps, dcdcFor(system.voltage))
	}));
	const generated = await generateSystem({ ...baseSpec(spec.bankVoltage, spec.chemistry, spec.batteryAh, standard), alternator: true }, narrowed);
	let doc = removeRoles(generated, [...UNUSED_LOAD_SIDE, 'shunt', 'monitor']);
	doc = setFuseRating(doc, generated.ids['dcdcInFuse'], spec.vehicleSide.fuseA);
	doc = setFuseRating(doc, generated.ids['dcdcOutFuse'], spec.bankSide.fuseA);
	doc = patchWiresAt(doc, generated.ids['dcdcInFuse'], { wireLength: spec.vehicleLengthM });
	doc = patchWiresAt(doc, generated.ids['dcdcOutFuse'], { wireLength: spec.bankLengthM });
	doc = recalculateWires(doc);
	doc = patchWiresAt(doc, generated.ids['dcdcInFuse'], sizedAs(spec.vehicleSide.mm2, spec.vehicleSide.unit));
	doc = patchWiresAt(doc, generated.ids['dcdcOutFuse'], sizedAs(spec.bankSide.mm2, spec.bankSide.unit));
	// Each side's return carries what its feed does.
	doc = patchWiresBetween(doc, generated.ids['dcdc'], generated.ids['busNeg'], { wireLength: spec.bankLengthM, ...sizedAs(spec.bankSide.mm2, spec.bankSide.unit) });
	doc = patchWiresBetween(doc, generated.ids['dcdc'], generated.ids['starterBattery'], { wireLength: spec.vehicleLengthM, ...sizedAs(spec.vehicleSide.mm2, spec.vehicleSide.unit) });
	return { doc, name: `${spec.chargerAmps} A DC-DC charging` };
}

async function drawShore(spec: Extract<DrawSpec, { kind: 'shore' }>, source: GeneratorSource): Promise<DrawnCircuit> {
	const standard: StandardId = spec.mainsVoltage < 200 ? 'nec' : 'iec';
	const narrowed = withCandidates(source, (candidates, system) => ({
		...candidates,
		acdcs: nearestBy(candidates['acdcs'] as ChargerCandidate[], (charger) => charger.amps, spec.chargerAmps, mainsChargerFor(system.voltage, system.ac))
	}));
	const generated = await generateSystem({ ...baseSpec(spec.voltage, spec.chemistry, spec.batteryAh, standard), shore: true }, narrowed);
	return { doc: removeRoles(generated, [...UNUSED_LOAD_SIDE, 'shunt', 'monitor']), name: `${spec.chargerAmps} A hook-up` };
}

async function drawEnergy(spec: Extract<DrawSpec, { kind: 'energy' }>, source: GeneratorSource, standard: StandardId): Promise<DrawnCircuit> {
	const dc = spec.loads.filter((load) => !load.ac);
	const ac = spec.loads.filter((load) => load.ac);
	const acWatts = ac.reduce((sum, load) => sum + load.watts, 0);
	const ways = dc.length > MAX_LOAD_WAYS ? [...dc.slice(0, MAX_LOAD_WAYS - 1), { label: 'Other loads', watts: dc.slice(MAX_LOAD_WAYS - 1).reduce((sum, load) => sum + load.watts, 0) }] : dc;
	const narrowed = withCandidates(source, (candidates, system) => ({
		...candidates,
		...(spec.dcdcA ? { dcdcs: nearestBy(candidates['dcdcs'] as ChargerCandidate[], (charger) => charger.amps, spec.dcdcA, dcdcFor(system.voltage)) } : {}),
		...(spec.shoreA ? { acdcs: nearestBy(candidates['acdcs'] as ChargerCandidate[], (charger) => charger.amps, spec.shoreA, mainsChargerFor(system.voltage, system.ac)) } : {})
	}));
	const generated = await generateSystem(
		{
			...baseSpec(spec.voltage, spec.chemistry, spec.ah, standard),
			...(acWatts > 0 ? { inverterW: Math.ceil(acWatts * 1.25) } : {}),
			...(spec.solarW ? { solarW: spec.solarW } : {}),
			alternator: !!spec.dcdcA,
			shore: !!spec.shoreA
		},
		narrowed,
		(plan) => {
			const extras: PlanExtras = { instances: [], edges: [], loads: [] };
			ways.forEach((load, index) => {
				const id = `load-${index + 1}`;
				extras.instances.push({ id, role: 'load', componentId: 'custom-dc' });
				extras.loads.push({ instanceId: id, componentId: 'custom-dc', circuit: 'dc', currentA: Math.round((load.watts / spec.voltage) * 100) / 100, watts: load.watts, label: load.label });
				extras.edges.push({ from: { node: id, port: { type: 'DC+' } }, to: { node: 'fuseBox', port: { type: 'DC+', hint: 'way', slot: index + 1 } }, net: 'load-positive' });
				extras.edges.push({ from: { node: id, port: { type: 'DC-' } }, to: { node: 'fuseBox', port: { type: 'DC-', hint: 'way', slot: index + 1 } }, net: 'load-negative' });
			});
			const appliances = acWatts > 0 ? applianceExtras(ac.slice(0, MAX_LOAD_WAYS), plan.spec.acVoltage, 2, 1) : { instances: [], edges: [], loads: [] };
			return addToPlan(addToPlan(plan, extras), appliances);
		}
	);
	const notes = [
		...(generated.advisories ?? []),
		...(dc.length > MAX_LOAD_WAYS ? ['A fuse box has ten ways, so the last of your DC loads share one way as "Other loads". Split them onto a second box.'] : []),
		...(acWatts > 0 ? [`Your budget has mains loads, so this adds an inverter sized for them at ${Math.ceil(acWatts * 1.25)} W. The calculator doesn't size one, so check it with the inverter calculator.`] : [])
	];
	return { doc: { ...generated.doc, ...(notes.length ? { notes } : {}) }, name: `${spec.voltage} V ${spec.ah} Ah system` };
}

/** Keeps the cable unit the calculator was showing, which needn't be the standard's usual one. */
function inCableUnit(drawn: DrawnCircuit, wireUnit: 'mm2' | 'AWG' | undefined): DrawnCircuit {
	if (!wireUnit || sizingSettings(drawn.doc).preferredUnit === wireUnit) return drawn;
	return { ...drawn, doc: autoSizeWires({ ...drawn.doc, settings: { ...drawn.doc.settings, preferredUnit: wireUnit } }) };
}

/** Turns a calculator's answer into a diagram of its own. */
export async function drawCalculatorSpec(spec: DrawSpec, source: GeneratorSource = browserSource, standard: StandardId = 'iec', wireUnit?: 'mm2' | 'AWG'): Promise<DrawnCircuit> {
	return inCableUnit(await drawSpec(spec, source, standard, wireUnit), wireUnit);
}

async function drawSpec(spec: DrawSpec, source: GeneratorSource, standard: StandardId, wireUnit: 'mm2' | 'AWG' | undefined): Promise<DrawnCircuit> {
	const palette = new Map((await source.loadPalette()).map((entry) => [entry.id, entry]));
	switch (spec.kind) {
		case 'circuit':
			return drawCircuit(spec, palette, source, standard);
		case 'bank':
			return drawBank(spec, palette, source, standard, wireUnit);
		case 'solar':
			return drawSolar(spec, source, standard);
		case 'inverter':
			return drawInverter(spec, source, standard);
		case 'dcdc':
			return drawDcdc(spec, source, standard);
		case 'shore':
			return drawShore(spec, source);
		case 'energy':
			return drawEnergy(spec, source, standard);
	}
}
