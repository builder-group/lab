import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CatalogPort, PaletteEntry } from '@/modules/catalog';
import type { CommandContext } from '@/modules/editor/commands';
import { COMMANDS_BY_ID } from '@/modules/editor/commandList';
import {
	addNode,
	assignCableTags,
	bundleParallelWires,
	connectPorts,
	createNode,
	EMPTY_DOC,
	flipNodes,
	moveNodes,
	moveWireSegment,
	nodeBounds,
	nodeTransform,
	resetWireRoute,
	rotateNodes,
	separateOverlaps,
	snapToGrid,
	unbundle,
	wireHandles,
	wirePath,
	wirePaths,
	type DiagramDoc,
	type DiagramNode,
	type DiagramWire,
	type Point,
	type WireHandle
} from '@/modules/diagram';
import { migrateDoc } from '@/modules/diagram/storage';
import {
	autoLayout,
	countCustomFuses,
	countCustomWires,
	formatWireSize,
	getBatteryBankAh,
	getSystemVoltage,
	guideDcDc,
	guideFuseSize,
	guideInverter,
	guideSolarArray,
	guideWireSize,
	MANUAL_FUSE_RATING,
	portAnchor,
	recalculateFuses,
	recalculateWires,
	rerouteAll,
	simulateEnergyFlow,
	sizeSystem,
	sizeWire,
	tidyLayout,
	traceCircuits,
	validateDiagram
} from './index';

const palette = JSON.parse(
	fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8')
) as PaletteEntry[];

function component(id: string): PaletteEntry {
	const entry = palette.find((candidate) => candidate.id === id);
	if (!entry) throw new Error(`No component ${id}`);
	return entry;
}

function connect(doc: DiagramDoc, a: string, aPort: string, b: string, bPort: string): DiagramDoc {
	const result = connectPorts(doc, { nodeId: a, portId: aPort }, { nodeId: b, portId: bPort });
	if (!result.ok) throw new Error(result.reason);
	return result.doc;
}

/** A battery feeding a fridge, optionally through a fuse. */
function fridgeCircuit(withFuse: boolean) {
	const battery = createNode(component('lithium-battery'), { x: 100, y: 500 });
	const fridge = createNode(component('dc-fridge'), { x: 900, y: 100 });
	let doc = addNode(addNode(EMPTY_DOC, battery), fridge);
	if (withFuse) {
		const fuse = createNode(component('anl-fuse'), { x: 500, y: 100 });
		doc = addNode(doc, fuse);
		doc = connect(doc, battery.id, 'p0', fuse.id, 'p0');
		doc = connect(doc, fuse.id, 'p1', fridge.id, 'p0');
		doc = connect(doc, battery.id, 'p1', fridge.id, 'p1');
		return { doc, battery, fridge, fuse };
	}
	doc = connect(doc, battery.id, 'p0', fridge.id, 'p0');
	doc = connect(doc, battery.id, 'p1', fridge.id, 'p1');
	return { doc, battery, fridge, fuse: null };
}

const CONDITIONS = {
	installationStandard: 'iec',
	allowedVoltageDrop: 3,
	temperatureRating: 90,
	ambientC: 30
} as const;

describe('guideWireSize', () => {
	const run = { voltage: 12, groupedCircuits: 1, continuous: true };

	it('allows for hot conductors when working out voltage drop', () => {
		// At 20 °C resistance 10 mm² looks fine. Copper at 90 °C needs 16 mm².
		const guide = guideWireSize({ ...CONDITIONS, ...run, amps: 20, lengthM: 5 });
		expect(guide.designCurrent).toBe(25);
		expect(guide.sizing.suggestedSize).toBe(16);
		expect(guide.sizing.voltageDropPercent).toBeLessThanOrEqual(3);
	});

	it('needs more copper for a longer run', () => {
		const short = guideWireSize({ ...CONDITIONS, ...run, amps: 20, lengthM: 1 });
		const long = guideWireSize({ ...CONDITIONS, ...run, amps: 20, lengthM: 8 });
		expect(long.sizing.suggestedSize ?? 0).toBeGreaterThan(short.sizing.suggestedSize ?? 0);
	});

	it('derates in a hot location', () => {
		const cool = guideWireSize({ ...CONDITIONS, ...run, amps: 100, lengthM: 0.5, ambientC: 30 });
		const hot = guideWireSize({ ...CONDITIONS, ...run, amps: 100, lengthM: 0.5, ambientC: 60 });
		expect(hot.combinedDerating).toBeLessThan(cool.combinedDerating);
	});

	it('answers in AWG under US standards', () => {
		const guide = guideWireSize({ ...CONDITIONS, ...run, installationStandard: 'abyc', amps: 20, lengthM: 5 });
		expect(guide.sizing.suggestedUnit).toBe('AWG');
		expect(guide.sizing.suggestedSizeDisplay).toMatch(/^\d.* AWG$/);
	});
});

describe('other guides', () => {
	it('rates fuses per family and flags the ones out of range', () => {
		const guide = guideFuseSize({ amps: 40, continuous: true, installationStandard: 'iec' });
		expect(guide.designCurrent).toBe(50);
		expect(guide.families.find((family) => family.family === 'midi')?.rating).toBe(50);
		expect(guide.families.find((family) => family.family === 'blade')?.atMax).toBe(true);
	});

	it('sizes a solar array, allowing for cold open-circuit voltage', () => {
		const guide = guideSolarArray({
			...CONDITIONS,
			panelWatts: 200,
			vmp: 18,
			imp: 11,
			voc: 22,
			isc: 11.5,
			count: 4,
			series: 2,
			systemVoltage: 12,
			siteMinTempC: -10,
			lengthM: 5
		});
		expect(guide.parallelStrings).toBe(2);
		expect(guide.totalWattage).toBe(800);
		expect(guide.coldVoc).toBeGreaterThan(guide.stringVoc);
	});

	it('sizes the DC feed of an inverter', () => {
		const guide = guideInverter({
			...CONDITIONS,
			continuousWatts: 1000,
			bankVoltage: 12,
			lengthM: 2,
			fuseFamily: 'anl'
		});
		expect(guide.designCurrent).toBeGreaterThan(guide.current);
		expect(guide.cable.suggestedSize).toBeGreaterThan(0);
	});

	it('sizes both sides of a DC-DC charger', () => {
		const guide = guideDcDc({
			...CONDITIONS,
			chargerAmps: 30,
			inputVoltage: 12,
			outputVoltage: 12,
			inputLengthM: 3,
			outputLengthM: 1,
			inputFamily: 'midi',
			outputFamily: 'midi'
		});
		expect(guide.input.current).toBeGreaterThan(30);
		expect(guide.output.cable.suggestedSize).toBeGreaterThan(0);
	});
});

describe('diagram sessions', () => {
	it('reads system voltage and bank capacity from the diagram', () => {
		const { doc } = fridgeCircuit(false);
		expect(getSystemVoltage(doc)).toBe(12);
		// A battery starts as its default model, which is 200 Ah.
		expect(getBatteryBankAh(doc)).toBe(200);
	});

	it('traces circuits through a fuse', () => {
		const { doc, battery, fridge } = fridgeCircuit(true);
		const positive = traceCircuits(doc).find((run) => run.circuitKind === 'DC+');
		expect(positive?.wireIds).toHaveLength(2);
		expect(positive?.sourceNodeId).toBe(battery.id);
		expect(positive?.loadNodeId).toBe(fridge.id);
	});

	it('simulates a load drawing from the battery', () => {
		const { doc, battery, fridge } = fridgeCircuit(true);
		const flow = simulateEnergyFlow(doc);
		expect(flow.nodes.find((node) => node.id === fridge.id)?.amps).toBe(3.75);
		expect(flow.nodes.find((node) => node.id === battery.id)?.batteryMode).toBe('discharging');
	});
});

describe('validateDiagram', () => {
	it('flags a battery with no primary fuse', () => {
		const issues = validateDiagram(fridgeCircuit(false).doc);
		const issue = issues.find((candidate) => candidate.ruleId === 'R-01');
		expect(issue?.severity).toBe('safety');
	});

	it('clears that safety issue once a fuse is added', () => {
		const issues = validateDiagram(fridgeCircuit(true).doc);
		expect(issues.some((candidate) => candidate.ruleId === 'R-01')).toBe(false);
	});

	it('marks dismissed issues rather than dropping them', () => {
		const { doc } = fridgeCircuit(false);
		const issue = validateDiagram(doc).find((candidate) => candidate.ruleId === 'R-01');
		if (!issue) throw new Error('Expected an issue');
		const dismissed = validateDiagram({ ...doc, dismissedIssueKeys: [issue.instanceKey] });
		expect(dismissed.find((candidate) => candidate.ruleId === 'R-01')?.dismissed).toBe(true);
	});

	it('still honours a dismissal saved with the old rule id prefix', () => {
		const { doc } = fridgeCircuit(false);
		const issue = validateDiagram(doc).find((candidate) => candidate.ruleId === 'R-01');
		if (!issue) throw new Error('Expected an issue');
		const saved = migrateDoc({ ...doc, dismissedIssueKeys: [issue.instanceKey.replace(/^R-/, 'V1-')] });
		expect(validateDiagram(saved).find((candidate) => candidate.ruleId === 'R-01')?.dismissed).toBe(true);
	});
});

describe('sizeSystem', () => {
	it('sizes the fuse and every cable', () => {
		const { doc, fuse } = fridgeCircuit(true);
		const result = sizeSystem(doc);
		expect(result.fusesSized).toBe(1);
		expect(result.wiresSized).toBe(3);
		expect(result.doc.wires.every((wire) => (wire.wireSize ?? 0) > 0)).toBe(true);
		const sized = result.doc.nodes.find((node) => node.id === fuse?.id);
		expect(sized?.modelProperties?.find((property) => property.id === 'rated-current')?.value).toMatch(/A$/);
	});

	it('leaves a size picked by hand alone', () => {
		const { doc } = fridgeCircuit(true);
		const [first, ...rest] = doc.wires;
		if (!first) throw new Error('Expected a wire');
		const manual = { ...first, wireSize: 50, wireSizeUnit: 'mm2', isAutoSized: false };
		const result = sizeSystem({ ...doc, wires: [manual, ...rest] });
		expect(result.doc.wires[0]?.wireSize).toBe(50);
	});

	it('does nothing without wires', () => {
		expect(sizeSystem(EMPTY_DOC).wiresSized).toBe(0);
	});
});

describe('sizeWire', () => {
	it('needs more copper as the run gets longer', () => {
		const { doc } = fridgeCircuit(false);
		const wireId = doc.wires[0]?.id ?? '';
		const withLength = (metres: number): DiagramDoc => ({
			...doc,
			wires: doc.wires.map((wire) => (wire.id === wireId ? { ...wire, wireLength: metres } : wire))
		});
		const short = sizeWire(withLength(1), wireId);
		const long = sizeWire(withLength(20), wireId);
		expect(long.suggestedSize ?? 0).toBeGreaterThan(short.suggestedSize ?? 0);
		expect(long.voltageDropPercent).toBeLessThanOrEqual(3);
	});

	it('names sizes the way the standard does', () => {
		expect(formatWireSize(16, 'mm2')).toBe('16mm²');
		expect(formatWireSize(13.3, 'AWG')).toBe('6 AWG');
	});
});

describe('routing', () => {
	const isOrthogonal = (doc: DiagramDoc): boolean =>
		doc.wires.every((wire) => {
			const path = wirePath(doc, wire) ?? [];
			return path.slice(1).every((point, index) => point.x === path[index]?.x || point.y === path[index]?.y);
		});

	it('routes new wires orthogonally between their ports', () => {
		const { doc, battery } = fridgeCircuit(true);
		expect(isOrthogonal(doc)).toBe(true);
		const wire = doc.wires[0];
		if (!wire) throw new Error('Expected a wire');
		const port = battery.ports.find((candidate) => candidate.id === wire.sourcePortId);
		if (!port) throw new Error('Expected a port');
		expect(wirePath(doc, wire)?.[0]).toEqual(portAnchor(battery, port).point);
	});

	it('keeps wires attached when a node moves', () => {
		const { doc, fuse } = fridgeCircuit(true);
		if (!fuse) throw new Error('Expected a fuse');
		const moved = moveNodes(doc, new Map([[fuse.id, { x: fuse.x + 200, y: fuse.y + 300 }]]));
		const node = moved.nodes.find((candidate) => candidate.id === fuse.id);
		const wire = moved.wires.find((candidate) => candidate.targetNodeId === fuse.id);
		const port = node?.ports.find((candidate) => candidate.id === wire?.targetPortId);
		if (!node || !wire || !port) throw new Error('Expected the moved wire');
		expect((wirePath(moved, wire) ?? []).at(-1)).toEqual(portAnchor(node, port).point);
		expect(isOrthogonal(moved)).toBe(true);
	});

	it('carries a wire along when both of its ends move together', () => {
		const { doc } = fridgeCircuit(true);
		const positions = new Map(doc.nodes.map((node) => [node.id, { x: node.x + 100, y: node.y + 50 }]));
		const moved = moveNodes(doc, positions);
		const before = doc.wires[0]?.midpoints[0];
		const after = moved.wires[0]?.midpoints[0];
		if (!before || !after) throw new Error('Expected a routed wire');
		expect(after).toEqual({ x: before.x + 100, y: before.y + 50 });
	});
});

describe('turning parts', () => {
	it('moves ports with the part, keeping wires attached and square', () => {
		const { doc, fuse } = fridgeCircuit(true);
		if (!fuse) throw new Error('Expected a fuse');
		const port = fuse.ports[0] as CatalogPort;
		const before = portAnchor(fuse, port);
		const turned = rotateNodes(doc, [fuse.id]);
		const node = turned.nodes.find((candidate) => candidate.id === fuse.id) as DiagramNode;
		expect(portAnchor(node, port).point).not.toEqual(before.point);
		expect(portAnchor(node, port).normal.y).not.toBe(before.normal.y);
		const wire = turned.wires.find((candidate) => candidate.targetNodeId === fuse.id) as DiagramWire;
		expect((wirePath(turned, wire) ?? []).at(-1)).toEqual(portAnchor(node, port).point);
	});

	it('comes back after four quarter turns', () => {
		const { doc, fuse } = fridgeCircuit(true);
		if (!fuse) throw new Error('Expected a fuse');
		const turned = [1, 2, 3, 4].reduce((current) => rotateNodes(current, [fuse.id]), doc);
		const node = turned.nodes.find((candidate) => candidate.id === fuse.id) as DiagramNode;
		expect(nodeTransform(node).rotation).toBe(0);
		expect(portAnchor(node, fuse.ports[0] as CatalogPort).point).toEqual(portAnchor(fuse, fuse.ports[0] as CatalogPort).point);
	});

	it('swaps a part\'s width and height in its bounds at a quarter turn', () => {
		const { battery } = fridgeCircuit(false);
		const turned = { ...battery, data: { ...battery.data, rotation: 90 } };
		const bounds = nodeBounds(turned);
		expect(bounds.width).toBeCloseTo(battery.height);
		expect(bounds.height).toBeCloseTo(battery.width);
		expect(bounds.x + bounds.width / 2).toBeCloseTo(battery.x + battery.width / 2);
	});

	it('mirrors ports when flipped', () => {
		const { doc, fuse } = fridgeCircuit(true);
		if (!fuse) throw new Error('Expected a fuse');
		const flipped = flipNodes(doc, [fuse.id], 'horizontal').nodes.find((node) => node.id === fuse.id) as DiagramNode;
		const [a, b] = [fuse.ports[0] as CatalogPort, fuse.ports[1] as CatalogPort];
		expect(portAnchor(flipped, a).point.x).toBeCloseTo(portAnchor(fuse, b).point.x, -1);
	});
});

describe('routing a wire by hand', () => {
	const longWire = () => {
		// Forced into a long way round, so it has stretches to drag.
		const { doc: circuit } = fridgeCircuit(false);
		const [first] = circuit.wires as [DiagramWire];
		const ends = wirePath(circuit, first) as Point[];
		const start = ends[0] as Point;
		const end = ends[ends.length - 1] as Point;
		const midpoints = [
			{ x: start.x, y: start.y - 150 },
			{ x: end.x - 150, y: start.y - 150 },
			{ x: end.x - 150, y: end.y }
		];
		const wire = { ...first, midpoints };
		const doc = { ...circuit, wires: circuit.wires.map((candidate) => (candidate.id === first.id ? wire : candidate)) };
		const handle = wireHandles(wirePath(doc, wire) ?? [])[0] as WireHandle;
		return { doc, wire, handle };
	};

	it('offers handles only on stretches away from the ports', () => {
		const { doc, wire } = longWire();
		const path = wirePath(doc, wire) ?? [];
		for (const handle of wireHandles(path)) {
			expect(handle.index).toBeGreaterThan(0);
			expect(handle.index).toBeLessThan(path.length - 2);
		}
	});

	it('moves a stretch sideways, pins the route and stays square', () => {
		const { doc, wire, handle } = longWire();
		const target = (handle.orientation === 'horizontal' ? handle.y : handle.x) + 100;
		const moved = moveWireSegment(doc, wire.id, handle, target);
		const edited = moved.wires.find((candidate) => candidate.id === wire.id) as DiagramWire;
		expect(edited.routingMode).toBe('manual');
		const path = wirePath(moved, edited) ?? [];
		const coordinates = path.map((point) => (handle.orientation === 'horizontal' ? point.y : point.x));
		expect(coordinates).toContain(snapToGrid(target));
		expect(path.slice(1).every((point, index) => point.x === path[index]?.x || point.y === path[index]?.y)).toBe(true);
	});

	it('leaves a pinned route alone when another part moves', () => {
		const { doc, wire, handle } = longWire();
		const moved = moveWireSegment(doc, wire.id, handle, (handle.orientation === 'horizontal' ? handle.y : handle.x) + 100);
		const pinned = moved.wires.find((candidate) => candidate.id === wire.id) as DiagramWire;
		const extra = createNode(component('anl-fuse'), { x: 2000, y: 2000 });
		const again = moveNodes(addNode(moved, extra), new Map([[extra.id, { x: 2100, y: 2100 }]]));
		expect(again.wires.find((candidate) => candidate.id === wire.id)?.midpoints).toEqual(pinned.midpoints);
	});

	it('hands the route back to the engine on reset', () => {
		const { doc, wire, handle } = longWire();
		const moved = moveWireSegment(doc, wire.id, handle, (handle.orientation === 'horizontal' ? handle.y : handle.x) + 100);
		const reset = resetWireRoute(moved, wire.id).wires.find((candidate) => candidate.id === wire.id);
		expect(reset?.routingMode).toBe('auto');
	});
});

describe('bundles', () => {
	it('runs parallel wires together, and keeps them together when a part moves', () => {
		const { doc, battery, fridge } = fridgeCircuit(false);
		const bundled = bundleParallelWires(doc, doc.wires[0] as DiagramWire);
		if (!bundled) throw new Error('Expected a bundle');
		const ids = new Set(bundled.wires.map((wire) => wire.bundleId));
		expect(ids.size).toBe(1);
		expect([...ids][0]).toBeTruthy();
		const moved = moveNodes(bundled, new Map([[battery.id, { x: battery.x - 200, y: battery.y + 200 }]]));
		expect(new Set(moved.wires.map((wire) => wire.bundleId)).size).toBe(1);
		const node = moved.nodes.find((candidate) => candidate.id === battery.id) as DiagramNode;
		const wire = moved.wires.find((candidate) => candidate.sourceNodeId === battery.id) as DiagramWire;
		const port = node.ports.find((candidate) => candidate.id === wire.sourcePortId) as CatalogPort;
		expect((wirePath(moved, wire) ?? [])[0]).toEqual(portAnchor(node, port).point);
		expect(fridge).toBeTruthy();
	});

	it('comes apart again', () => {
		const { doc } = fridgeCircuit(false);
		const bundled = bundleParallelWires(doc, doc.wires[0] as DiagramWire);
		const bundleId = bundled?.wires[0]?.bundleId;
		if (!bundled || !bundleId) throw new Error('Expected a bundle');
		expect(unbundle(bundled, bundleId).wires.every((wire) => !wire.bundleId)).toBe(true);
	});

	it('leaves bundled wires where the engine put them when drawing lanes', () => {
		const { doc } = fridgeCircuit(false);
		const bundled = bundleParallelWires(doc, doc.wires[0] as DiagramWire);
		if (!bundled) throw new Error('Expected a bundle');
		const paths = wirePaths(bundled);
		for (const wire of bundled.wires) expect(paths.get(wire.id)).toEqual(wirePath(bundled, wire));
	});
});

describe('cable tags', () => {
	it('tags each new wire uniquely', () => {
		const { doc } = fridgeCircuit(true);
		const tags = doc.wires.map((wire) => wire.cableTag);
		expect(tags).toEqual(['C1', 'C2', 'C3']);
	});

	it('keeps tags someone set, and skips bolted links', () => {
		const { doc } = fridgeCircuit(false);
		const [first, second] = doc.wires as [DiagramWire, DiagramWire];
		const tagged = assignCableTags([
			{ ...first, cableTag: 'MAIN' },
			{ ...second, cableTag: undefined, connectionType: 'direct' }
		]);
		expect(tagged[0]?.cableTag).toBe('MAIN');
		expect(tagged[1]?.cableTag).toBeUndefined();
	});
});

describe('energy flow switching', () => {
	it('kills what\'s downstream of a part switched off', () => {
		const { doc, fridge } = fridgeCircuit(false);
		const isolator = createNode(component('dc-isolator'), { x: 500, y: 300 });
		let circuit = addNode(addNode(EMPTY_DOC, doc.nodes[0] as DiagramNode), fridge);
		circuit = addNode(circuit, isolator);
		circuit = connect(circuit, doc.nodes[0]?.id as string, 'p0', isolator.id, isolator.ports[0]?.id as string);
		circuit = connect(circuit, isolator.id, isolator.ports[1]?.id as string, fridge.id, 'p0');
		circuit = connect(circuit, doc.nodes[0]?.id as string, 'p1', fridge.id, 'p1');
		const on = simulateEnergyFlow(circuit);
		expect(on.nodes.find((node) => node.id === fridge.id)?.power).toBe('live');
		expect(on.edges.some((edge) => edge.live && (edge.amps ?? 0) > 0)).toBe(true);
		const off = simulateEnergyFlow(circuit, [{ nodeId: isolator.id, state: 'off' }]);
		expect(off.nodes.find((node) => node.id === fridge.id)?.power).toBe('dead');
	});
});

describe('separateOverlaps', () => {
	const overlap = (a: Point[], b: Point[]): boolean =>
		a.slice(1).some((point, index) => {
			const start = a[index] as Point;
			return b.slice(1).some((other, otherIndex) => {
				const otherStart = b[otherIndex] as Point;
				const sameLine =
					(start.y === point.y && otherStart.y === other.y && start.y === otherStart.y) ||
					(start.x === point.x && otherStart.x === other.x && start.x === otherStart.x);
				if (!sameLine) return false;
				const horizontal = start.y === point.y;
				const [from, to] = horizontal ? [start.x, point.x] : [start.y, point.y];
				const [otherFrom, otherTo] = horizontal ? [otherStart.x, other.x] : [otherStart.y, other.y];
				return (
					Math.min(from, to) < Math.max(otherFrom, otherTo) && Math.min(otherFrom, otherTo) < Math.max(from, to)
				);
			});
		});

	it('pulls apart two wires sharing a channel, keeping both orthogonal and on their ports', () => {
		const shared = [
			{ x: 0, y: 0 },
			{ x: 0, y: 100 },
			{ x: 200, y: 100 },
			{ x: 200, y: 0 }
		];
		const other = [
			{ x: 50, y: 0 },
			{ x: 50, y: 100 },
			{ x: 300, y: 100 },
			{ x: 300, y: 0 }
		];
		const result = separateOverlaps(
			new Map([
				['a', shared],
				['b', other]
			])
		);
		const a = result.get('a') as Point[];
		const b = result.get('b') as Point[];
		expect(overlap(a, b)).toBe(false);
		for (const [path, original] of [
			[a, shared],
			[b, other]
		] as const) {
			expect(path[0]).toEqual(original[0]);
			expect(path.at(-1)).toEqual(original.at(-1));
			expect(path.slice(1).every((point, index) => point.x === path[index]?.x || point.y === path[index]?.y)).toBe(
				true
			);
		}
	});

	it('leaves wires alone when they do not overlap', () => {
		const paths = new Map([
			[
				'a',
				[
					{ x: 0, y: 0 },
					{ x: 0, y: 100 },
					{ x: 100, y: 100 },
					{ x: 100, y: 0 }
				]
			],
			[
				'b',
				[
					{ x: 200, y: 0 },
					{ x: 200, y: 100 },
					{ x: 300, y: 100 },
					{ x: 300, y: 0 }
				]
			]
		]);
		expect(separateOverlaps(paths)).toEqual(paths);
	});

	it('separates the wires of a real circuit', () => {
		const { doc } = fridgeCircuit(false);
		const paths = wirePaths(doc);
		const [first, second] = doc.wires;
		if (!first || !second) throw new Error('Expected two wires');
		expect(overlap(paths.get(first.id) as Point[], paths.get(second.id) as Point[])).toBe(false);
	});
});

describe('layout', () => {
	it('moves components into a tidy arrangement, with wires still orthogonal', () => {
		const { doc } = fridgeCircuit(true);
		const laidOut = autoLayout(doc);
		expect(laidOut.nodes.map((node) => [node.x, node.y])).not.toEqual(doc.nodes.map((node) => [node.x, node.y]));
		for (const wire of laidOut.wires) {
			const path = wirePath(laidOut, wire) ?? [];
			expect(path.slice(1).every((point, index) => point.x === path[index]?.x || point.y === path[index]?.y)).toBe(
				true
			);
		}
	});

	it('tidies only the chosen components when given some', () => {
		const { doc } = fridgeCircuit(true);
		const [first, second] = doc.nodes;
		if (!first || !second) throw new Error('Expected components');
		const shifted = {
			...doc,
			nodes: doc.nodes.map((node) => (node.id === first.id ? { ...node, y: node.y + 13 } : node))
		};
		const tidied = tidyLayout(shifted, [first.id, second.id]);
		const others = (target: DiagramDoc) =>
			target.nodes.filter((node) => node.id !== first.id && node.id !== second.id).map((node) => [node.id, node.x, node.y]);
		expect(others(tidied)).toEqual(others(shifted));
	});

	it('says how to undo a tidy once', () => {
		const { doc } = fridgeCircuit(true);
		const notices: string[] = [];
		const context = {
			nodeIds: [],
			editor: { doc, getDoc: () => doc, apply: () => undefined },
			ui: { notify: (message: string) => notices.push(message) }
		};
		COMMANDS_BY_ID.get('layout.tidy')?.run(context as unknown as CommandContext);
		expect(notices).toHaveLength(1);
		expect(notices[0]?.match(/Undo with Cmd\+Z/g)).toHaveLength(1);
	});

	it('keeps locked components where they are', () => {
		const { doc } = fridgeCircuit(true);
		const [first] = doc.nodes;
		if (!first) throw new Error('Expected a component');
		const locked = { ...doc, nodes: doc.nodes.map((node) => (node.id === first.id ? { ...node, data: { ...node.data, locked: true } } : node)) };
		const laidOut = autoLayout(locked);
		const after = laidOut.nodes.find((node) => node.id === first.id);
		expect([after?.x, after?.y]).toEqual([first.x, first.y]);
		const zoned = autoLayout(doc, { template: true }).nodes;
		expect(zoned.filter((node) => node.type !== 'area')).toHaveLength(doc.nodes.length);
		expect(zoned.some((node) => node.type === 'area')).toBe(true);
	});

	it('tidying keeps every component and wire', () => {
		const { doc } = fridgeCircuit(true);
		const tidied = tidyLayout(doc);
		expect(tidied.nodes).toHaveLength(doc.nodes.length);
		expect(tidied.wires).toHaveLength(doc.wires.length);
	});
});

describe('rerouting and recalculating', () => {
	it('leaves hand routes alone unless asked to redo them', () => {
		const { doc } = fridgeCircuit(true);
		const [wire] = doc.wires;
		if (!wire) throw new Error('Expected a wire');
		const manual = {
			...doc,
			wires: doc.wires.map((candidate) =>
				candidate.id === wire.id ? { ...candidate, routingMode: 'manual' as const, midpoints: [{ x: 7777, y: 7777 }] } : candidate
			)
		};
		expect(rerouteAll(manual).wires.find((candidate) => candidate.id === wire.id)?.midpoints).toEqual([{ x: 7777, y: 7777 }]);
		const redone = rerouteAll(manual, { rerouteManual: true }).wires.find((candidate) => candidate.id === wire.id);
		expect(redone?.midpoints).not.toEqual([{ x: 7777, y: 7777 }]);
	});

	it('recalculates wires without touching fuses, keeping or replacing custom sizes', () => {
		const { doc } = fridgeCircuit(true);
		const sized = sizeSystem(doc).doc;
		const [wire] = sized.wires;
		if (!wire) throw new Error('Expected a wire');
		const custom = {
			...sized,
			wires: sized.wires.map((candidate) => (candidate.id === wire.id ? { ...candidate, wireSize: 95, isAutoSized: false } : candidate))
		};
		expect(countCustomWires(custom)).toBe(1);
		expect(recalculateWires(custom).wires.find((candidate) => candidate.id === wire.id)?.wireSize).toBe(95);
		const replaced = recalculateWires(custom, true).wires.find((candidate) => candidate.id === wire.id);
		expect(replaced?.wireSize).not.toBe(95);
		expect(replaced?.isAutoSized).toBe(true);
		expect(recalculateWires(custom).nodes).toBe(custom.nodes);
	});

	it('recalculates fuses without touching wires, and reports no change when already sized', () => {
		const { doc } = fridgeCircuit(true);
		const unsizedWires = doc.wires;
		const result = recalculateFuses(doc);
		expect(result.doc.wires).toBe(unsizedWires);
		const again = recalculateFuses(result.doc);
		expect(again.changed).toBe(0);
		expect(again.doc).toBe(result.doc);
		expect(countCustomFuses(result.doc)).toBe(0);
	});

	it('keeps a fuse rating typed by hand unless told to overwrite it', () => {
		const battery = createNode(component('lithium-battery'), { x: 0, y: 0 });
		const inline = createNode(component('mega-fuse'), { x: 400, y: 0 });
		const inverter = createNode(component('hybrid-inverter'), { x: 800, y: 0 });
		const positive = inverter.ports.find((port) => port.type === 'DC+')?.id ?? '';
		const negative = inverter.ports.find((port) => port.type === 'DC-')?.id ?? '';
		let wired: DiagramDoc = { ...EMPTY_DOC, nodes: [battery, inline, inverter] };
		wired = connect(wired, battery.id, battery.ports[0]?.id ?? '', inline.id, inline.ports[0]?.id ?? '');
		wired = connect(wired, inline.id, inline.ports[1]?.id ?? '', inverter.id, positive);
		wired = connect(wired, battery.id, battery.ports[1]?.id ?? '', inverter.id, negative);
		const sized = recalculateFuses(wired).doc;
		const fuse = sized.nodes.find((node) => node.id === inline.id);
		if (!fuse) throw new Error('Expected a sized fuse');
		const rated = (target: DiagramDoc) =>
			target.nodes.find((node) => node.id === fuse.id)?.modelProperties?.find((property) => property.id === 'rated-current')?.value;
		const custom = {
			...sized,
			nodes: sized.nodes.map((node) =>
				node.id === fuse.id
					? {
							...node,
							data: { ...node.data, rating: '999A' },
							modelProperties: node.modelProperties?.map((property) =>
								property.id === 'rated-current' ? { ...property, value: '999A', calculationInfo: MANUAL_FUSE_RATING } : property
							)
						}
					: node
			)
		};
		expect(countCustomFuses(custom)).toBe(1);
		expect(rated(recalculateFuses(custom).doc)).toBe('999A');
		expect(rated(recalculateFuses(custom, true).doc)).toBe(rated(sized));
	});
});
