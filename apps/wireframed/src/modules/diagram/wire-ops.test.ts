import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { rememberComponentLibrary, type ComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import { estimateCost } from '@/modules/costs/estimate';
import { bundleWires, portAnchor, wireType } from '@/modules/engine';
import settleCases from '@/modules/engine/breaker-settle-cases.json';
import { importDiagramFile } from './legacy-import';
import { addNode, connectPorts, createNode, removeItems } from './operations';
import { offsetPolyline, parallelLanes, wirePath, wirePaths } from './routing';
import { buildDiagramSvg } from './export';
import { EMPTY_DOC, type DiagramDoc, type DiagramNode, type DiagramWire } from './types';
import { wireColour, wireLabelText, wireThickness } from './wire-labels';
import {
	acLoomLegs,
	addParallelWire,
	applyParallelHint,
	parallelHintOffer,
	bundleChipSpot,
	bundleSegmentHandle,
	bundleSpanPreview,
	bundlesOf,
	clearWireBends,
	connectAcLoom,
	createWireBend,
	MAX_PARALLEL,
	moveBundleSegment,
	moveBundleSpan,
	moveWireCorner,
	parallelCountOf,
	parallelMembers,
	removeFromBundle,
	setParallelCount,
	spliceIntoWire,
	spliceOptions,
	updateBundleSpec
} from './wire-ops';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const palette = JSON.parse(fs.readFileSync(path.join(publicDir, 'data/palette.json'), 'utf8')) as PaletteEntry[];

const part = (id: string, type: string, ports: { type: string; side: 'left' | 'right' | 'top' | 'bottom'; offset: number }[], x: number, y: number): DiagramNode => ({
	...createNode(
		{
			id,
			type,
			label: id,
			brand: 'generic',
			hasModels: false,
			categories: [],
			shape: null,
			width: 100,
			height: 100,
			ports: ports.map((port, index) => ({ id: `p${index}`, ...port })),
			data: {}
		} as PaletteEntry,
		{ x, y }
	),
	id
});

function linked(): { doc: DiagramDoc; wire: DiagramWire } {
	const doc = addNode(addNode(EMPTY_DOC, part('a', 'battery', [{ type: 'DC+', side: 'right', offset: 0.5 }], 0, 0)), part('b', 'appliance', [{ type: 'DC+', side: 'left', offset: 0.5 }], 500, 0));
	const result = connectPorts(doc, { nodeId: 'a', portId: 'p0' }, { nodeId: 'b', portId: 'p0' });
	if (!result.ok) throw new Error(result.reason);
	return { doc: result.doc, wire: result.wire };
}

describe('connection rules through connectPorts', () => {
	it('refuses PV to DC and DC- to PE, with the expected wording', () => {
		const doc = addNode(addNode(EMPTY_DOC, part('a', 'solarPanel', [{ type: 'PV+', side: 'right', offset: 0.5 }, { type: 'DC-', side: 'right', offset: 0.8 }], 0, 0)), part('b', 'busbar', [{ type: 'DC+', side: 'left', offset: 0.5 }, { type: 'PE', side: 'left', offset: 0.8 }], 500, 0));
		const pv = connectPorts(doc, { nodeId: 'a', portId: 'p0' }, { nodeId: 'b', portId: 'p0' });
		expect(pv.ok === false && pv.reason).toContain('solar array terminal');
		const earth = connectPorts(doc, { nodeId: 'a', portId: 'p1' }, { nodeId: 'b', portId: 'p1' });
		expect(earth.ok === false && earth.reason).toContain('ground stud');
	});

	it('allows two like terminals on one part, but never a short across it', () => {
		const doc = addNode(EMPTY_DOC, part('a', 'battery', [{ type: 'DC+', side: 'right', offset: 0.3 }, { type: 'DC+', side: 'right', offset: 0.6 }, { type: 'DC-', side: 'left', offset: 0.5 }], 0, 0));
		expect(connectPorts(doc, { nodeId: 'a', portId: 'p0' }, { nodeId: 'a', portId: 'p1' }).ok).toBe(true);
		const short = connectPorts(doc, { nodeId: 'a', portId: 'p0' }, { nodeId: 'a', portId: 'p2' });
		expect(short.ok === false && short.reason).toContain('short');
	});

	it('needs series wiring on both parts for a series link', () => {
		const ports = [{ type: 'DC+', side: 'right' as const, offset: 0.5 }, { type: 'DC-', side: 'left' as const, offset: 0.5 }];
		const a = part('a', 'battery', ports, 0, 0);
		const b = part('b', 'battery', ports, 500, 0);
		const off = addNode(addNode(EMPTY_DOC, a), b);
		expect(connectPorts(off, { nodeId: 'a', portId: 'p0' }, { nodeId: 'b', portId: 'p1' }).ok).toBe(false);
		const on = addNode(addNode(EMPTY_DOC, { ...a, data: { ...a.data, seriesAllowed: true } }), { ...b, data: { ...b.data, seriesAllowed: true } });
		expect(connectPorts(on, { nodeId: 'a', portId: 'p0' }, { nodeId: 'b', portId: 'p1' }).ok).toBe(true);
	});
});

describe('bends', () => {
	it('adds a two-point step 50 out and 30 wide, and pins the route', () => {
		const { doc, wire } = linked();
		const path0 = wirePath(doc, wire);
		if (!path0) throw new Error('No path');
		const start = path0[0] as { x: number; y: number };
		const end = path0[path0.length - 1] as { x: number; y: number };
		const next = createWireBend(doc, wire.id, { x: (start.x + end.x) / 2, y: start.y });
		const bent = next?.wires[0];
		expect(bent?.routingMode).toBe('manual');
		expect((bent?.midpoints.length ?? 0) - wire.midpoints.length).toBe(2);
		const added = bent?.midpoints.find((point) => point.y === start.y + 50);
		expect(added).toBeDefined();
		const after = next && wirePath(next, bent as DiagramWire);
		expect(after?.[0]).toEqual(start);
		expect(after?.[(after?.length ?? 1) - 1]).toEqual(end);
	});

	it('clears back to a straight wire, and keeps the routing mode', () => {
		const { doc, wire } = linked();
		const bent = createWireBend(doc, wire.id, { x: 250, y: 0 }) as DiagramDoc;
		const cleared = clearWireBends(bent, wire.id);
		expect(cleared.wires[0]?.midpoints).toEqual([]);
		expect(cleared.wires[0]?.routingMode).toBe('manual');
	});

	it('drags a corner with its neighbours staying straight', () => {
		const { doc, wire } = linked();
		const bent = createWireBend(doc, wire.id, { x: 250, y: 0 }) as DiagramDoc;
		const pathNow = wirePath(bent, bent.wires[0] as DiagramWire);
		if (!pathNow) throw new Error('No path');
		const moved = moveWireCorner(bent, wire.id, 2, { x: (pathNow[2]?.x ?? 0) - 40, y: (pathNow[2]?.y ?? 0) + 20 });
		const after = wirePath(moved, moved.wires[0] as DiagramWire);
		for (let index = 0; after && index + 1 < after.length; index++) {
			const a = after[index] as { x: number; y: number };
			const b = after[index + 1] as { x: number; y: number };
			expect(a.x === b.x || a.y === b.y).toBe(true);
		}
	});
});

describe('parallel conductors', () => {
	it('groups them, caps at 8, and removes the group when one is left', () => {
		const { doc, wire } = linked();
		const two = addParallelWire(doc, wire.id);
		expect(parallelMembers(two, wire.id)).toHaveLength(2);
		expect(new Set(two.wires.map((candidate) => candidate.parallelGroupId)).size).toBe(1);
		expect(two.wires[1]?.cableTag).not.toBe(two.wires[0]?.cableTag);
		const many = setParallelCount(two, wire.id, 20);
		expect(many.wires).toHaveLength(MAX_PARALLEL);
		const one = setParallelCount(many, wire.id, 1);
		expect(one.wires).toHaveLength(1);
		expect(one.wires[0]?.parallelGroupId).toBeUndefined();
		expect(parallelCountOf(one, one.wires[0] as DiagramWire)).toBe(1);
	});

	it('draws them side by side, 10 apart, with both ends at the port', () => {
		const { doc, wire } = linked();
		const two = addParallelWire(doc, wire.id);
		const lanes = parallelLanes(two.wires);
		expect([...lanes.values()].map((lane) => lane.laneIndex).sort()).toEqual([0, 1]);
		const paths = wirePaths(two);
		const [first, second] = two.wires.map((candidate) => paths.get(candidate.id));
		expect(first?.[0]).toEqual(second?.[0]);
		const middleGap = Math.abs((first?.[3]?.y ?? 0) - (second?.[3]?.y ?? 0));
		expect(middleGap).toBe(10);
	});

	it('offsets a route to the left of its direction', () => {
		const shifted = offsetPolyline([{ x: 0, y: 0 }, { x: 100, y: 0 }], 5);
		expect(shifted[0]).toEqual({ x: 0, y: 0 });
		expect(shifted.slice(1, -1).some((point) => point.y === 5)).toBe(true);
		expect(shifted[shifted.length - 1]).toEqual({ x: 100, y: 0 });
	});

	it('leaves one alone when the other is deleted', () => {
		const { doc, wire } = linked();
		const two = addParallelWire(doc, wire.id);
		const other = two.wires.find((candidate) => candidate.id !== wire.id) as DiagramWire;
		const left = removeItems(two, [], [other.id]);
		expect(left.wires).toHaveLength(1);
		expect(left.wires[0]?.parallelGroupId).toBeUndefined();
	});
});

describe('costs follow parallels and run lengths', () => {
	const sized = (doc: DiagramDoc): DiagramDoc => ({ ...doc, wires: doc.wires.map((wire) => ({ ...wire, wireSize: 10, wireSizeUnit: 'mm2' })) });

	it('counts every conductor, real or an old count', () => {
		const { doc, wire } = linked();
		const base = estimateCost(sized({ ...doc, wires: doc.wires.map((candidate) => ({ ...candidate, wireLength: 2, wireLengthUnit: 'm' as const, isSegmentLength: true })) }));
		expect(base.cables[0]?.metres).toBe(2);
		const counted = estimateCost(sized({ ...doc, wires: doc.wires.map((candidate) => ({ ...candidate, wireLength: 2, isSegmentLength: true, parallelCount: 3 })) }));
		expect(counted.cables[0]?.metres).toBe(6);
		expect(counted.cables[0]?.wireCount).toBe(3);
		const real = estimateCost(sized(addParallelWire({ ...doc, wires: doc.wires.map((candidate) => ({ ...candidate, wireLength: 2, isSegmentLength: true })) }, wire.id)));
		expect(real.cables[0]?.wireCount).toBe(2);
		expect(real.cables[0]?.metres).toBe(4);
	});

	it('reads the run length, in its own unit', () => {
		const { doc } = linked();
		const estimate = estimateCost(sized({ ...doc, wires: doc.wires.map((wire) => ({ ...wire, circuitRunLength: 500, circuitRunLengthUnit: 'cm' as const })) }));
		expect(estimate.cables[0]?.metres).toBe(5);
		expect(estimate.cables[0]?.estimatedRuns).toBe(0);
	});
});

describe('cost of cable on a mixed diagram', () => {
	it('adds own lengths, run shares and old parallel counts', () => {
		const withComponent = (node: DiagramNode, componentId: string): DiagramNode => ({ ...node, componentId, type: 'component' });
		const nodes = [
			withComponent(part('a', 'component', [{ type: 'DC+', side: 'right', offset: 0.5 }], 0, 0), 'generic-battery'),
			withComponent(part('m', 'component', [{ type: 'DC+', side: 'left', offset: 0.5 }, { type: 'DC+', side: 'right', offset: 0.5 }], 300, 0), 'fuse'),
			withComponent(part('b', 'component', [{ type: 'DC+', side: 'left', offset: 0.5 }], 600, 0), 'dc-load')
		];
		const base = { midpoints: [], routingMode: 'auto' as const, wireSize: 10, wireSizeUnit: 'mm2' };
		const wires: DiagramWire[] = [
			{ ...base, id: 'w1', sourceNodeId: 'a', sourcePortId: 'p0', targetNodeId: 'm', targetPortId: 'p0', wireLength: 2, wireLengthUnit: 'm', isSegmentLength: true, circuitRunLength: 500, circuitRunLengthUnit: 'cm' },
			{ ...base, id: 'w2', sourceNodeId: 'm', sourcePortId: 'p1', targetNodeId: 'b', targetPortId: 'p0', circuitRunLength: 500, circuitRunLengthUnit: 'cm', parallelCount: 3 },
			{ ...base, id: 'w3', sourceNodeId: 'a', sourcePortId: 'p0', targetNodeId: 'b', targetPortId: 'p0', wireLength: 150, wireLengthUnit: 'cm' }
		];
		const estimate = estimateCost({ ...EMPTY_DOC, nodes, wires });
		// Worked out by hand on the same diagram: 5 conductors, 1850 cm, 10 lugs, 10 heat shrinks.
		expect(estimate.cables).toHaveLength(1);
		expect(estimate.cables[0]?.wireCount).toBe(5);
		expect(estimate.cables[0]?.metres).toBeCloseTo(18.5);
		expect(estimate.consumables.find((line) => line.kind === 'connector')?.quantity).toBe(10);
		expect(estimate.consumables.find((line) => line.kind === 'heatshrink')?.quantity).toBe(10);
	});
});

describe('looks and labels', () => {
	it('prints the label, size and lengths', () => {
		const wire = { id: 'w', label: 'Main', wireSize: 10, wireSizeUnit: 'mm2' } as DiagramWire;
		expect(wireLabelText(wire, 'both', false)).toContain('Main');
		expect(wireLabelText({ ...wire, showLabel: false }, 'both', false)).not.toContain('Main');
		const measured = { ...wire, wireLength: 2, wireLengthUnit: 'm', isSegmentLength: true, circuitRunLength: 5, circuitRunLengthUnit: 'm' } as DiagramWire;
		expect(wireLabelText(measured, 'both', true)).toContain('2m');
		expect(wireLabelText(measured, 'both', true)).toContain('of 5m run');
		expect(wireLabelText(measured, 'segment', true)).not.toContain('run');
		expect(wireLabelText(measured, 'run', true)).toContain('5m run');
	});

	it('uses an override colour and thickness, in the canvas and the export', async () => {
		const { doc, wire } = linked();
		const styled: DiagramDoc = { ...doc, wires: [{ ...wire, colorOverride: '#123456', strokeWidth: 7, label: 'Styled', labelFontSize: 22, showLabel: true, wireSize: 10, wireSizeUnit: 'mm2' }] };
		expect(wireColour(styled, styled.wires[0] as DiagramWire)).toBe('#123456');
		expect(wireThickness(styled, styled.wires[0] as DiagramWire)).toBe(7);
		const { svg } = await buildDiagramSvg(styled);
		expect(svg).toContain('#123456');
		expect(svg).toContain('stroke-width="7"');
		expect(svg).toContain('Styled');
		expect(svg).toContain('22');
	});

	it('scales with the cable when nothing overrides it', () => {
		const { doc, wire } = linked();
		const thin = { ...wire, wireSize: 2.5 };
		const thick = { ...wire, wireSize: 95 };
		expect(wireThickness(doc, thick)).toBeGreaterThan(wireThickness(doc, thin));
	});

	it('takes a conductor type override through the engine', () => {
		const doc = addNode(addNode(EMPTY_DOC, part('a', 'custom', [{ type: 'OPEN', side: 'right', offset: 0.5 }], 0, 0)), part('b', 'custom', [{ type: 'OPEN', side: 'left', offset: 0.5 }], 500, 0));
		const result = connectPorts(doc, { nodeId: 'a', portId: 'p0' }, { nodeId: 'b', portId: 'p0' });
		if (!result.ok) throw new Error(result.reason);
		const typed = { ...result.doc, wires: result.doc.wires.map((wire) => ({ ...wire, type: 'DC+' })) };
		expect(wireType(typed, result.wire.id)).toBe('DC+');
	});
});

describe('connecting L, N and E', () => {
	const ac = [
		{ type: 'L', side: 'right' as const, offset: 0.25 },
		{ type: 'N', side: 'right' as const, offset: 0.5 },
		{ type: 'PE', side: 'right' as const, offset: 0.75 }
	];
	const acLeft = ac.map((port) => ({ ...port, side: 'left' as const }));
	const pair = (): DiagramDoc => addNode(addNode(EMPTY_DOC, part('a', 'outlet', ac, 0, 0)), part('b', 'outlet', acLeft, 500, 0));

	it('offers the other conductors when a live is drawn, and wires them as a loom', () => {
		const result = connectPorts(pair(), { nodeId: 'a', portId: 'p0' }, { nodeId: 'b', portId: 'p0' });
		if (!result.ok) throw new Error(result.reason);
		expect(acLoomLegs(result.doc, result.wire)?.map((leg) => leg.kind)).toEqual(['N', 'PE']);
		const loom = connectAcLoom(result.doc, result.wire.id);
		expect(loom?.doc.wires).toHaveLength(3);
		expect(loom?.bundled).toBe(true);
		expect(new Set(loom?.doc.wires.map((wire) => wire.bundleId)).size).toBe(1);
	});

	it('offers nothing on a DC wire', () => {
		const { doc, wire } = linked();
		expect(acLoomLegs(doc, wire)).toBeNull();
	});
});

describe('bundles', () => {
	const ports = [
		{ type: 'DC+', side: 'right' as const, offset: 0.25 },
		{ type: 'DC-', side: 'right' as const, offset: 0.75 }
	];
	function bundled(): { doc: DiagramDoc; ids: string[]; bundleId: string } {
		let doc = addNode(addNode(EMPTY_DOC, part('a', 'battery', ports, 0, 0)), part('b', 'appliance', ports.map((port) => ({ ...port, side: 'left' as const })), 800, 0));
		const ids: string[] = [];
		for (const portId of ['p0', 'p1']) {
			const result = connectPorts(doc, { nodeId: 'a', portId }, { nodeId: 'b', portId });
			if (!result.ok) throw new Error(result.reason);
			doc = result.doc;
			ids.push(result.wire.id);
		}
		const next = bundleWires(doc, ids);
		if (!next) throw new Error('Did not bundle');
		const bundleId = next.wires[0]?.bundleId as string;
		return { doc: next, ids, bundleId };
	}

	it('finds a bundle and its members', () => {
		const { doc, ids, bundleId } = bundled();
		const bundle = bundlesOf(doc).get(bundleId);
		expect(bundle?.members).toHaveLength(2);
		expect(bundle?.wireIds.sort()).toEqual([...ids].sort());
		expect(bundle?.spec.spine.length).toBeGreaterThanOrEqual(2);
	});

	it('edits the label and spacing on the bundle', () => {
		const { doc, bundleId } = bundled();
		const named = updateBundleSpec(doc, bundleId, { label: 'Engine loom', tieSpacing: 30 });
		const bundle = bundlesOf(named).get(bundleId);
		expect(bundle?.spec.label).toBe('Engine loom');
		expect(bundle?.tieSpacing).toBe(30);
		expect(bundlesOf(updateBundleSpec(named, bundleId, { label: undefined })).get(bundleId)?.spec.label).toBeUndefined();
	});

	it('moves a stretch, or leaves it where the cables can follow', () => {
		const { doc, bundleId } = bundled();
		const before = bundlesOf(doc).get(bundleId)?.spec.spine ?? [];
		const moved = moveBundleSegment(doc, bundleId, 0, (before[0]?.y ?? 0) + 40);
		const after = bundlesOf(moved).get(bundleId)?.spec.spine ?? [];
		expect(after.length).toBeGreaterThanOrEqual(2);
		expect(bundlesOf(moved).has(bundleId)).toBe(true);
	});

	it('shortens the span from one end, and keeps it a bundle', () => {
		const { doc, bundleId } = bundled();
		const spine = bundlesOf(doc).get(bundleId)?.spec.spine ?? [];
		const startPoint = spine[0] as { x: number; y: number };
		const endPoint = spine[spine.length - 1] as { x: number; y: number };
		const inward = { x: startPoint.x + (endPoint.x - startPoint.x) / 3, y: startPoint.y + (endPoint.y - startPoint.y) / 3 };
		const next = moveBundleSpan(doc, bundleId, 'start', inward);
		expect(bundlesOf(next).has(bundleId)).toBe(true);
		const after = bundlesOf(next).get(bundleId)?.spec.spine ?? [];
		expect(Math.hypot((after[0]?.x ?? 0) - endPoint.x, (after[0]?.y ?? 0) - endPoint.y)).toBeLessThanOrEqual(Math.hypot(startPoint.x - endPoint.x, startPoint.y - endPoint.y));
	});

	it('previews a dragged end along the corridor, stopping short of the other end', () => {
		const corridor = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
		const spine = [{ x: 20, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }];
		expect(bundleSpanPreview(corridor, spine, 'end', { x: 130, y: 90 })).toEqual([{ x: 20, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 90 }]);
		expect(bundleSpanPreview(corridor, spine, 'start', { x: 100, y: 60 })).toEqual([{ x: 100, y: 40 }, { x: 100, y: 60 }]);
	});

	it('puts the chip in its place', () => {
		const spine = [{ x: 0, y: 0 }, { x: 0, y: 200 }, { x: 170, y: 200 }];
		expect(bundleChipSpot(spine, undefined)).toEqual({ x: 85, y: 200, vertical: false });
		expect(bundleChipSpot([{ x: 0, y: 0 }, { x: 0, y: 200 }, { x: 100, y: 200 }], undefined)).toEqual({ x: 0, y: 100, vertical: true });
		expect(bundleChipSpot(spine, 0.25)).toEqual({ x: 0, y: 92.5, vertical: true });
	});

	it('keeps a stretch handle clear of the chip, or drops it when there is no room', () => {
		const from = { x: 0, y: 0 };
		const to = { x: 300, y: 0 };
		expect(bundleSegmentHandle(from, to, null)).toEqual({ x: 150, y: 0 });
		expect(bundleSegmentHandle(from, to, { x: 150, y: 0, length: 40 })).toEqual({ x: 58, y: 0 });
		expect(bundleSegmentHandle(from, to, { x: 150, y: 80, length: 40 })).toEqual({ x: 150, y: 0 });
		expect(bundleSegmentHandle(from, { x: 24, y: 0 }, null)).toBeNull();
		expect(bundleSegmentHandle(from, { x: 60, y: 0 }, { x: 30, y: 0, length: 40 })).toBeNull();
	});

	it('takes a member out, which dissolves a bundle of two', () => {
		const { doc, ids } = bundled();
		const next = removeFromBundle(doc, ids[0] as string);
		expect(next.wires.every((wire) => !wire.bundleId && !wire.bundleSpec)).toBe(true);
		expect(next.wires[0]?.midpoints.length).toBeGreaterThanOrEqual(0);
	});
});

describe('splicing a part into a wire', () => {
	const fuse = palette.find((entry) => entry.id === 'fuse' || entry.type === 'fuse') as PaletteEntry;

	it('offers parts that suit the wire', () => {
		const options = spliceOptions(palette, 'DC+');
		expect(options.fuse.length).toBeGreaterThan(0);
		expect(options.connector.some((option) => option.label === 'Busbar (Positive)')).toBe(true);
		expect(options.connector.some((option) => option.label === 'Busbar (Negative)')).toBe(false);
		expect(spliceOptions(palette, 'PV+').connector.some((option) => option.label === 'Busbar (Positive)')).toBe(false);
		expect(spliceOptions(palette, 'L').fuse.every((option) => palette.find((entry) => entry.id === option.paletteId)?.ports.some((port) => ['L', 'L1', 'N', 'OPEN'].includes(port.type)))).toBe(true);
	});

	it('replaces the wire with two through the part, keeping its size and the first its tag', () => {
		const { doc, wire } = linked();
		const sizedDoc = { ...doc, wires: doc.wires.map((candidate) => ({ ...candidate, wireSize: 10, wireSizeUnit: 'mm2', label: 'Feed' })) };
		const result = spliceIntoWire(sizedDoc, wire.id, fuse, { x: 300, y: 0 });
		if (!result.ok) throw new Error(result.reason);
		expect(result.doc.wires).toHaveLength(2);
		expect(result.doc.nodes).toHaveLength(3);
		const [toPart, fromPart] = result.wireIds.map((id) => result.doc.wires.find((candidate) => candidate.id === id) as DiagramWire);
		expect(toPart?.sourceNodeId).toBe('a');
		expect(toPart?.targetNodeId).toBe(result.nodeId);
		expect(fromPart?.sourceNodeId).toBe(result.nodeId);
		expect(fromPart?.targetNodeId).toBe('b');
		expect(toPart?.wireSize).toBe(10);
		expect(toPart?.cableTag).toBe(wire.cableTag);
		expect(fromPart?.cableTag).toBeTruthy();
		expect(fromPart?.cableTag).not.toBe(wire.cableTag);
	});

	it('turns and flips a part to suit its wires, so each terminal faces its own end', () => {
		const { doc, wire } = linked();
		const oneWay = { ...fuse, id: 'one-way', type: 'component', ports: [{ id: 'in', type: 'DC+', side: 'right', offset: 0.5 }, { id: 'out', type: 'DC+', side: 'left', offset: 0.5 }] } as PaletteEntry;
		const result = spliceIntoWire(doc, wire.id, oneWay, { x: 300, y: 0 });
		if (!result.ok) throw new Error(result.reason);
		const [toPart, fromPart] = result.wireIds.map((id) => result.doc.wires.find((candidate) => candidate.id === id) as DiagramWire) as [DiagramWire, DiagramWire];
		const node = result.doc.nodes.find((candidate) => candidate.id === result.nodeId) as DiagramNode;
		const at = (portId: string) => portAnchor(node, node.ports.find((port) => port.id === portId) as DiagramNode['ports'][number]).point;
		const sourceAt = portAnchor(result.doc.nodes.find((candidate) => candidate.id === 'a') as DiagramNode, (result.doc.nodes.find((candidate) => candidate.id === 'a') as DiagramNode).ports.find((port) => port.id === toPart.sourcePortId) as DiagramNode['ports'][number]).point;
		expect(Math.abs(at(toPart.targetPortId).x - sourceAt.x)).toBeLessThan(Math.abs(at(fromPart.sourcePortId).x - sourceAt.x));
	});

	it('gives terminals with no type the conductor of the wire', () => {
		const { doc, wire } = linked();
		const open = { ...fuse, id: 'open-part', type: 'component', ports: [{ id: 'in', type: 'OPEN', side: 'left', offset: 0.5 }, { id: 'out', type: 'OPEN', side: 'right', offset: 0.5 }, { id: 'spare', type: 'OPEN', side: 'top', offset: 0.5 }] } as PaletteEntry;
		const result = spliceIntoWire(doc, wire.id, open, { x: 300, y: 0 });
		if (!result.ok) throw new Error(result.reason);
		expect(result.doc.nodes.find((candidate) => candidate.id === result.nodeId)?.ports.map((port) => port.type)).toEqual(['DC+', 'DC+', 'DC+']);
	});

	it('takes a part with one type of terminal onto the conductor of the wire', () => {
		const { doc, wire } = linked();
		const acPart = { ...fuse, id: 'ac-part', type: 'component', ports: [{ id: 'in', type: 'L', side: 'left', offset: 0.5 }, { id: 'out', type: 'L', side: 'right', offset: 0.5 }] } as PaletteEntry;
		const result = spliceIntoWire(doc, wire.id, acPart, { x: 300, y: 0 });
		if (!result.ok) throw new Error(result.reason);
		expect(result.doc.nodes.find((candidate) => candidate.id === result.nodeId)?.ports.map((port) => port.type)).toEqual(['DC+', 'DC+']);
	});

	it('stands a part with all its terminals on one edge clear of the wire, the terminals on it', () => {
		const { doc, wire } = linked();
		const topped = { ...fuse, id: 'topped', type: 'component', width: 100, height: 60, ports: [{ id: 'in', type: 'DC+', side: 'top', offset: 0.3 }, { id: 'out', type: 'DC+', side: 'top', offset: 0.7 }] } as PaletteEntry;
		const result = spliceIntoWire(doc, wire.id, topped, { x: 300, y: 0 });
		if (!result.ok) throw new Error(result.reason);
		const node = result.doc.nodes.find((candidate) => candidate.id === result.nodeId) as DiagramNode;
		const points = node.ports.map((port) => portAnchor(node, port));
		const middle = (points[0]?.point.x as number) / 2 + (points[1]?.point.x as number) / 2;
		const facing = points[0]?.normal as { x: number; y: number };
		const path = wirePath(doc, wire) as { x: number; y: number }[];
		expect(Math.abs(middle + facing.x * 45 - 300)).toBeLessThanOrEqual(5);
		expect(Math.abs((points[0]?.point.y as number) + facing.y * 45 - (path[0]?.y as number))).toBeLessThanOrEqual(5);
	});

	it('sizes a fuse or breaker straight away, on the model in its range', async () => {
		const [entry] = settleCases;
		const library = JSON.parse(fs.readFileSync(path.join(publicDir, 'data/models/blue-sea-c-series-breaker.json'), 'utf8')) as ComponentLibrary;
		rememberComponentLibrary('blue-sea-c-series-breaker', library);
		const breaker = palette.find((candidate) => candidate.id === 'blue-sea-c-series-breaker') as PaletteEntry;
		const { doc } = await importDiagramFile(JSON.stringify({ ...entry?.system, version: 1 }), {
			loadPalette: async () => palette,
			loadLibrary: async (componentId) => JSON.parse(fs.readFileSync(path.join(publicDir, `data/models/${componentId}.json`), 'utf8')) as ComponentLibrary
		});
		const feed = doc.wires.find((candidate) => candidate.id === 'w2') as DiagramWire;
		const point = (wirePath(doc, feed) as { x: number; y: number }[])[1] as { x: number; y: number };
		const result = spliceIntoWire(doc, feed.id, breaker, point);
		if (!result.ok) throw new Error(result.reason);
		const node = result.doc.nodes.find((candidate) => candidate.id === result.nodeId);
		expect(node?.data['rating']).toBe(entry?.answer?.value);
		expect(node?.modelId).toBe(entry?.answer?.modelId);
	});

	it('takes a part short of terminals, dropping the wires it has no room for', () => {
		const { doc, wire } = linked();
		const noPorts = { ...fuse, ports: [] } as PaletteEntry;
		const none = spliceIntoWire(doc, wire.id, noPorts, { x: 300, y: 0 });
		if (!none.ok) throw new Error(none.reason);
		expect(none.droppedWires).toBe(2);
		expect(none.doc.wires.some((candidate) => candidate.sourceNodeId === none.nodeId || candidate.targetNodeId === none.nodeId)).toBe(false);
		const onePort = { ...fuse, ports: [{ id: 'only', type: 'DC+', side: 'left', offset: 0.5 }] } as PaletteEntry;
		const one = spliceIntoWire(doc, wire.id, onePort, { x: 300, y: 0 });
		if (!one.ok) throw new Error(one.reason);
		expect(one.droppedWires).toBe(1);
		expect(one.doc.wires.filter((candidate) => candidate.sourceNodeId === one.nodeId || candidate.targetNodeId === one.nodeId)).toHaveLength(1);
	});
});

describe("a maker's parallel-strand prompt", () => {
	const hinted = { name: 'Orion', parallelHint: { recommendedStrands: 2, quote: 'Use always two parallel cables', preferredFuseTopology: 'per-strand' } };
	const library = (nodeId: string) => (componentId: string, modelId: string | undefined) => (modelId === 'orion' && componentId === nodeId ? hinted : undefined);
	const wired = (): { doc: DiagramDoc; wire: DiagramWire; hasModel: DiagramNode } => {
		const { doc, wire } = linked();
		const hasModel = { ...(doc.nodes[0] as DiagramNode), modelId: 'orion' };
		return { doc: { ...doc, nodes: [hasModel, ...doc.nodes.slice(1)] }, wire, hasModel };
	};

	it('offers the conductors, once per part, on a DC connection', () => {
		const { doc, wire, hasModel } = wired();
		const offer = parallelHintOffer(doc, wire.id, library(hasModel.componentId), new Set());
		expect(offer).toMatchObject({ nodeId: hasModel.id, name: 'Orion', count: 2, existing: 1, topology: 'per-strand', quote: 'Use always two parallel cables' });
		expect(parallelHintOffer(doc, wire.id, library(hasModel.componentId), new Set([hasModel.id]))).toBeNull();
		expect(parallelHintOffer(addParallelWire(doc, wire.id), wire.id, library(hasModel.componentId), new Set())).toBeNull();
	});

	it('adds them as parallels, sets the fusing on the wire it was offered for, and the engine counts them', () => {
		const { doc, wire, hasModel } = wired();
		const offer = parallelHintOffer(doc, wire.id, library(hasModel.componentId), new Set());
		const next = applyParallelHint(doc, wire.id, offer as NonNullable<typeof offer>);
		const members = next.wires.filter((candidate) => candidate.sourceNodeId === wire.sourceNodeId && candidate.targetNodeId === wire.targetNodeId);
		expect(members).toHaveLength(2);
		expect(new Set(members.map((member) => member.parallelGroupId)).size).toBe(1);
		expect(next.wires.find((candidate) => candidate.id === wire.id)?.parallelFuseTopology).toBe('per-strand');
		expect(members.find((member) => member.id !== wire.id)?.parallelFuseTopology).toBeUndefined();
		expect(parallelCountOf(next, wire)).toBe(2);
	});
});
