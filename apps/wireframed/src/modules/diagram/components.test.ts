import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { countActiveFilters, NO_PALETTE_FILTERS, passesPaletteFilters, type ComponentMeta, type PaletteEntry, type PaletteFilters } from '@/modules/catalog';
import filterFixture from '@/modules/catalog/palette-filter-fixture.json';
import { boardArtwork, boardDevicesOf, boardLayout, canAddDevice, legacyBoardDevices, newBoardDevice, railOrder, setBoardDevices, wayNumbers, type BoardDevice } from './board';
import { putCoverOn, removeCover } from './boardCover';
import { addPortOnSide, applyOwnSpecs, movePortInList, polarityOptions, removePort, replaceComponent, setNeutralEarthBond, setNodeData, setNodePorts, setNodeSize, setPolarity, swapCandidates, updateProperty, withPortType } from './components';
import { attachNodes, detachNode, findJointCandidate, jointRole, movesTogether } from './joints';
import { annotationStyle, layoutText, lineArrows, moveLineEnd, nodeLabelLines, wrapTextLines, zoneChip } from './nodeText';
import textReference from './text-layout-cases.json';
import { createNode, connectPorts, EMPTY_DOC, moveNodes, type DiagramDoc, type DiagramNode } from '.';
import { plainText, richTextLines, sanitizeRichText } from './richText';
import { checkOwnSpecs, specDraft, specFields } from './specs';
import { withZoneContents, zoneContents } from './zones';
import { buildDiagramScene } from '@/modules/exports/drawing';
import { LAYERS } from '@/modules/exports/scene';
import { autoLayout, connectedComponents, describeNode, suggestedSlots } from '@/modules/engine';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const palette = JSON.parse(fs.readFileSync(path.join(publicDir, 'data/palette.json'), 'utf8')) as PaletteEntry[];
const meta = JSON.parse(fs.readFileSync(path.join(publicDir, 'data/component-meta.json'), 'utf8')) as Record<string, ComponentMeta>;
const part = (id: string, x = 0, y = 0): DiagramNode => {
	const entry = palette.find((candidate) => candidate.id === id);
	if (!entry) throw new Error(`No ${id}`);
	return { ...createNode(entry, { x, y }), id: `${id}-${x}-${y}`, x, y };
};
const docOf = (...nodes: DiagramNode[]): DiagramDoc => ({ ...EMPTY_DOC, nodes, wires: [] });

describe('palette filters', () => {
	it.each(filterFixture.map((item, index) => [index, item.filter, item.ids] as const))('case %i lists the expected parts', (_index, filter, ids) => {
		const filters: PaletteFilters = { ...NO_PALETTE_FILTERS, ...(filter as Partial<PaletteFilters>) };
		const ours = Object.keys(meta).filter((id) => passesPaletteFilters(meta[id], filters)).sort();
		expect(ours).toEqual(ids);
	});

	it('counts the filters that are on', () => {
		expect(countActiveFilters(NO_PALETTE_FILTERS)).toBe(0);
		expect(countActiveFilters({ ...NO_PALETTE_FILTERS, voltage: 12, ports: ['L'] })).toBe(2);
	});
});

describe('replacing a component', () => {
	it('keeps wires on matching terminals and reports the rest', () => {
		const battery = part('custom-dc', 0, 0);
		const load = part('custom-dc', 400, 0);
		const connected = connectPorts(docOf(battery, load), { nodeId: load.id, portId: load.ports[0]?.id as string }, { nodeId: battery.id, portId: battery.ports[0]?.id as string });
		if (!connected.ok) throw new Error(connected.reason);
		const swap = palette.find((entry) => entry.id === 'victron-smartsolar-mppt-100-30') ?? palette.find((entry) => entry.type === 'battery' && entry.ports.some((port) => port.type === 'DC+'));
		if (!swap) throw new Error('No part to swap to');
		const result = replaceComponent(connected.doc, battery.id, swap);
		expect(result?.doc.nodes.find((node) => node.id === battery.id)?.componentId).toBe(swap.id);
		const wire = result?.doc.wires[0];
		if (result?.orphanedWireIds.length === 0) {
			const port = result.doc.nodes.find((node) => node.id === battery.id)?.ports.find((candidate) => candidate.id === wire?.targetPortId);
			expect(port?.type).toBe('DC+');
		}
	});

	it('drops the wire when nothing on the new part can take it', () => {
		const dc = part('custom-dc', 0, 0);
		const load = part('custom-dc', 400, 0);
		const connected = connectPorts(docOf(dc, load), { nodeId: load.id, portId: load.ports[0]?.id as string }, { nodeId: dc.id, portId: dc.ports[0]?.id as string });
		if (!connected.ok) throw new Error(connected.reason);
		const ac = palette.find((entry) => entry.ports.length > 0 && entry.ports.every((port) => ['L', 'N', 'PE'].includes(port.type)));
		if (!ac) throw new Error('No AC part');
		const result = replaceComponent(connected.doc, dc.id, ac);
		expect(result?.orphanedWireIds).toHaveLength(1);
		expect(result?.doc.wires).toHaveLength(0);
	});

	it('offers others of the same kind, with its own archetype first', () => {
		const node = part('monocrystalline-panel');
		const options = swapCandidates(node, palette, (id) => meta[id]?.archetype);
		expect(options.length).toBeGreaterThan(1);
		expect(options[0]?.archetype).toBe(meta[node.componentId]?.archetype);
		expect(options.some((option) => option.entry.id === node.componentId)).toBe(false);
	});
});

describe('ports', () => {
	it('adds, moves and removes ports and spaces each side', () => {
		const node = part('custom-component');
		const added = addPortOnSide(node, 'top');
		const top = added.filter((port) => port.side === 'top');
		expect(top.map((port) => port.offset)).toEqual(top.map((_port, index) => (index + 1) / (top.length + 1)));
		const moved = movePortInList({ ...node, ports: added }, top[0]?.id as string, 'bottom', 0);
		expect(moved.find((port) => port.id === top[0]?.id)?.side).toBe('bottom');
		expect(removePort({ ...node, ports: moved }, top[0]?.id as string).length).toBe(added.length - 1);
	});

	it('reorders evenly spaced ports, and leaves ports on artwork where they are', () => {
		const ports = (offsets: number[]) => offsets.map((offset, index) => ({ id: `p${index}`, type: 'DC+', side: 'top' as const, offset }));
		const node = part('custom-component');
		const even = { ...node, ports: ports([0.25, 0.5, 0.75]) };
		const reordered = movePortInList(even, 'p0', 'top', 2);
		expect(reordered.map((port) => [port.id, port.offset])).toEqual([['p1', 0.25], ['p2', 0.5], ['p0', 0.75]]);
		const onArtwork = { ...node, ports: ports([0.1, 0.9]) };
		expect(movePortInList(onArtwork, 'p0', 'top', 0)).toBe(onArtwork.ports);
		expect(movePortInList(onArtwork, 'p0', 'top', 1).map((port) => [port.id, port.offset])).toEqual([['p1', 0.9], ['p0', 0.1]]);
		const toSide = movePortInList(onArtwork, 'p0', 'left', 0);
		expect(toSide.find((port) => port.id === 'p0')).toMatchObject({ side: 'left', offset: 0.5 });
		expect(toSide.find((port) => port.id === 'p1')).toMatchObject({ side: 'top', offset: 0.9 });
	});

	it('removes a wire with its port', () => {
		const a = part('custom-dc', 0, 0);
		const b = part('custom-dc', 400, 0);
		const connected = connectPorts(docOf(a, b), { nodeId: a.id, portId: a.ports[0]?.id as string }, { nodeId: b.id, portId: b.ports[0]?.id as string });
		if (!connected.ok) throw new Error(connected.reason);
		const next = setNodePorts(connected.doc, a.id, removePort(a, a.ports[0]?.id as string));
		expect(next.wires).toHaveLength(0);
	});

	it('keeps a role only if the new type takes it', () => {
		const port = { id: 'p', type: 'DC+', side: 'left' as const, offset: 0.5, role: 'bat' };
		expect(withPortType(port, 'DC-').role).toBe('bat');
		expect(withPortType(port, 'SIG').role).toBeUndefined();
	});
});

describe('properties', () => {
	const props = [
		{ id: 'rated-power', name: 'Rated Power', value: '100 W', visible: true },
		{ id: 'ac-input-voltage', name: 'AC Input Voltage', value: '230 V', visible: true },
		{ id: 'rated-current', name: 'Rated Current', value: '0.4 A', visible: true }
	];
	it('derives current from power, unless someone set the current', () => {
		const node = { ...part('custom-ac'), modelProperties: props };
		const patch = updateProperty(node, 'rated-power', { value: '2300 W' });
		expect(patch.modelProperties?.find((property) => property.id === 'rated-current')?.value).toBe('10 A');
		const edited = { ...node, modelProperties: props.map((property) => (property.id === 'rated-current' ? { ...property, userEdited: true } : property)) };
		expect(updateProperty(edited, 'rated-power', { value: '2300 W' }).modelProperties?.find((property) => property.id === 'rated-current')?.value).toBe('0.4 A');
	});

	it('unlinks the model when a default figure changes', () => {
		const node = { ...part('custom-ac'), modelProperties: props, modelId: 'x', subtitle: 'X' };
		expect(updateProperty(node, 'rated-power', { value: '200 W' }).modelId).toBeUndefined();
	});

	it('applies own specs with what follows from power, unlinked from the model', () => {
		const node = { ...part('victron-multiplus'), modelProperties: [{ id: 'continuous-power', name: 'Continuous Power', value: '1000 W', visible: true }, { id: 'apparent-power', name: 'Apparent Power', value: '1250 VA', visible: true }], modelId: 'm', subtitle: 'M' };
		const patch = applyOwnSpecs(node, { 'continuous-power': '2000 W', 'apparent-power': '1250 VA' });
		expect(patch.modelId).toBeUndefined();
		expect(patch.subtitle).toBe('Custom specs');
		expect(patch.modelProperties?.find((property) => property.id === 'apparent-power')?.value).toBe('2500 VA');
	});

	it('records a bond that differs from the maker, and clears one that agrees', () => {
		const node = part('custom-ac');
		expect(setNeutralEarthBond(node, true, false).some((property) => property.value === 'Yes')).toBe(true);
		expect(setNeutralEarthBond(node, true, true).some((property) => property.name === 'Neutral-Earth Bond')).toBe(false);
	});
});

describe('polarity', () => {
	it('retypes every port and offers only what the part takes', () => {
		const bar = part('blue-sea-powerbar');
		expect(polarityOptions(bar)?.map((option) => option.value)).toContain('ac-n');
		const next = setPolarity(docOf(bar), bar.id, 'dc-').nodes[0] as DiagramNode;
		expect(next.ports.every((port) => port.type === 'DC-')).toBe(true);
		expect(next.data['polarity']).toBe('dc-');
	});
});

describe('consumer unit', () => {
	const board = part('consumer-unit');
	const devices: BoardDevice[] = [newBoardDevice('mcb', 'a'), newBoardDevice('rcd', 'b'), newBoardDevice('isolator', 'c'), newBoardDevice('mcb', 'd')];

	it('sits devices on the rail in order and numbers the ways', () => {
		expect(railOrder(devices).map((device) => device.id)).toEqual(['c', 'b', 'a', 'd']);
		expect(wayNumbers(devices)).toEqual([1, null, null, 2]);
	});

	it('takes one main switch', () => {
		expect(canAddDevice(devices, 'isolator')).toBe(false);
		expect(canAddDevice(devices, 'mcb')).toBe(true);
	});

	it('adds and removes ways with the devices, and takes wires off a lost way', () => {
		const load = part('custom-ac', 600, 0);
		const start = setBoardDevices(docOf(board, load), board.id, devices);
		const updated = start.nodes[0] as DiagramNode;
		const out = updated.ports.filter((port) => port.role === 'out');
		expect(new Set(out.map((port) => port.ordinal))).toEqual(new Set([1, 2]));
		const wayTwo = out.find((port) => port.ordinal === 2 && port.type === 'L') as { id: string };
		const wired = connectPorts(start, { nodeId: board.id, portId: wayTwo.id }, { nodeId: load.id, portId: load.ports[0]?.id as string });
		if (!wired.ok) throw new Error(wired.reason);
		const kept = setBoardDevices(wired.doc, board.id, devices.filter((device) => device.id !== 'a'));
		expect(kept.wires).toHaveLength(1);
		expect(kept.nodes[0]?.ports.find((port) => port.id === wayTwo.id)?.ordinal).toBe(1);
		const fewer = setBoardDevices(wired.doc, board.id, devices.filter((device) => device.id !== 'd'));
		expect(fewer.nodes[0]?.ports.some((port) => port.id === wayTwo.id)).toBe(false);
		expect(fewer.wires).toHaveLength(0);
	});

	it('draws modules from the list, wider for a double-pole part', () => {
		const node = { ...board, data: { ...board.data, consumerUnitDevices: devices, dinGeometry: 3 } };
		const layout = boardLayout(node);
		const widths = Object.fromEntries(layout.modules.map((module) => [module.device.id, module.width]));
		expect(widths['b']).toBeCloseTo(2 * (widths['a'] as number));
		expect(boardArtwork(node).length).toBeGreaterThan(40);
	});

	it('draws the same artwork in exports, in place of the static picture', async () => {
		const node = { ...board, data: { ...board.data, consumerUnitDevices: devices } };
		const scene = await buildDiagramScene(docOf(node), { loadArtwork: async () => '<svg xmlns="http://www.w3.org/2000/svg"/>' });
		expect(scene.items.some((item) => item.kind === 'image')).toBe(false);
		expect(scene.items.filter((item) => item.layer === LAYERS.componentArt).length).toBeGreaterThanOrEqual(boardArtwork(node).length);
	});

	it('fills in a legacy board from its wiring', () => {
		const made = legacyBoardDevices({ ...board, data: { 'main-switch': 80, rcd: 30 } }, [], [board]);
		expect(made.slice(0, 2).map((device) => device.type)).toEqual(['isolator', 'rcd']);
		expect(made[0]?.ratedCurrent).toBe('80 A');
	});
});

describe('board cover', () => {
	const board = part('consumer-unit');
	const devices: BoardDevice[] = [newBoardDevice('isolator', 'main'), newBoardDevice('rcd', 'r'), newBoardDevice('mcb', 'a'), newBoardDevice('mcb', 'b')];
	const load = part('custom-ac', 900, 0);
	const setup = (): DiagramDoc => {
		const start = setBoardDevices(docOf(board, load), board.id, devices);
		const wayOne = (start.nodes[0] as DiagramNode).ports.find((port) => port.role === 'out' && port.ordinal === 1 && port.type === 'L') as { id: string };
		const wired = connectPorts(start, { nodeId: board.id, portId: wayOne.id }, { nodeId: load.id, portId: load.ports.find((port) => port.type === 'L')?.id as string });
		if (!wired.ok) throw new Error(wired.reason);
		return wired.doc;
	};

	it('becomes real modules riding on an enclosure, keeping outside wires on their devices', () => {
		const open = removeCover(setup(), board.id, palette) as DiagramDoc;
		const enclosure = open.nodes.find((node) => node.id === board.id) as DiagramNode;
		expect(enclosure.componentId).toBe('distribution-panel');
		const riding = open.nodes.filter((node) => node.data['attachedToId'] === board.id).map((node) => node.componentId);
		expect(riding).toEqual(expect.arrayContaining(['ac-din-main-switch', 'rcd', 'ac-mcb', 'ac-mcb']));
		expect(riding.some((id) => id.startsWith('din-comb'))).toBe(true);
		const outside = open.wires.find((wire) => wire.targetNodeId === load.id || wire.sourceNodeId === load.id) as { sourceNodeId: string };
		expect(open.nodes.find((node) => node.id === outside.sourceNodeId)?.componentId).toBe('ac-mcb');
		expect(open.wires.filter((wire) => wire.connectionType === 'direct').length).toBeGreaterThan(0);
		expect(movesTogether(open, [board.id]).length).toBeGreaterThanOrEqual(5);
	});

	it('turns back into the same kinds of device, with new ids and the outside wire on its way', () => {
		const open = removeCover(setup(), board.id, palette) as DiagramDoc;
		const closed = putCoverOn(open, board.id, palette);
		const next = closed?.doc.nodes.find((node) => node.id === board.id) as DiagramNode;
		expect(next.componentId).toBe('consumer-unit');
		expect(boardDevicesOf(next).map((device) => device.type).sort()).toEqual(['isolator', 'mcb', 'mcb', 'rcd']);
		// The ids are new, and nothing holds on to the old ones.
		expect(boardDevicesOf(next).map((device) => device.id)).toHaveLength(4);
		expect(boardDevicesOf(next).some((device) => ['main', 'r', 'a', 'b'].includes(device.id))).toBe(false);
		expect(closed?.doc.nodes).toHaveLength(2);
		const wire = closed?.doc.wires[0];
		expect(closed?.doc.wires).toHaveLength(1);
		expect(next.ports.find((port) => port.id === wire?.sourcePortId)?.role).toBe('out');
	});

	it('refuses a second main switch', () => {
		const open = removeCover(setup(), board.id, palette) as DiagramDoc;
		const second = { ...part('ac-din-main-switch', 50, 0), data: { attachedToId: board.id } };
		expect(putCoverOn({ ...open, nodes: [...open.nodes, second] }, board.id, palette)?.refused).toContain('one main switch');
	});
});

describe('joints', () => {
	it('knows what each part can join to', () => {
		expect(jointRole(part('din-rail'))).toBe('din-rail');
		expect(jointRole(part('ac-mcb'))).toBe('din-device');
	});

	it('mounts a device on a rail, carries it, and lets it off', () => {
		const rail = part('din-rail', 100, 100);
		const breaker = { ...part('ac-mcb', 120, 90) };
		const doc = docOf(rail, breaker);
		const candidate = findJointCandidate(doc, breaker.id);
		expect(candidate?.family).toBe('din-rail');
		const mounted = attachNodes(doc, candidate as NonNullable<typeof candidate>);
		const seated = mounted?.doc.nodes.find((node) => node.id === breaker.id);
		expect(seated?.data['attachedToId']).toBe(rail.id);
		expect((seated?.y as number) + (seated?.height as number) / 2).toBeCloseTo(rail.y + rail.height / 2, -1);
		expect(mounted?.doc.wires).toHaveLength(0);
		expect(movesTogether(mounted?.doc as DiagramDoc, [rail.id])).toContain(breaker.id);
		expect(movesTogether(mounted?.doc as DiagramDoc, [breaker.id])).toEqual([breaker.id]);
		const off = detachNode(mounted?.doc as DiagramDoc, breaker.id);
		expect(off?.doc.nodes.find((node) => node.id === breaker.id)?.data['attachedToId']).toBeUndefined();
	});

	it('bolts Lynx modules together with one direct wire per pole, and they travel together', () => {
		const a = part('victron-lynx-distributor', 0, 0);
		const b = part('victron-lynx-distributor', a.width + 10, 0);
		const doc = docOf(a, b);
		const candidate = findJointCandidate(doc, b.id);
		expect(candidate?.family).toBe('bus');
		const bolted = attachNodes(doc, candidate as NonNullable<typeof candidate>);
		const direct = bolted?.doc.wires.filter((wire) => wire.connectionType === 'direct') ?? [];
		expect(direct.length).toBeGreaterThanOrEqual(2);
		expect(direct.every((wire) => !wire.cableTag)).toBe(true);
		expect(movesTogether(bolted?.doc as DiagramDoc, [a.id]).sort()).toEqual([a.id, b.id].sort());
		const moved = moveNodes(bolted?.doc as DiagramDoc, new Map([[a.id, { x: 500, y: 500 }], [b.id, { x: 500 + a.width, y: 500 }]]));
		expect(moved.wires.filter((wire) => wire.connectionType === 'direct')).toHaveLength(direct.length);
		expect(detachNode(bolted?.doc as DiagramDoc, b.id)?.doc.wires.some((wire) => wire.connectionType === 'direct')).toBe(false);
	});

	it('catches a dropped part within 60 of its face', () => {
		const male = { ...part('wago-832', 0, 0), width: 170, height: 106 };
		const female = (x: number) => ({ ...part('wago-832', x, 0), width: 170, height: 106, data: { ...male.data, plugHalf: 'female' } });
		// On the wrong side nothing, within 60 of the face a catch.
		expect(findJointCandidate(docOf(male, female(175)), female(175).id)).toBeNull();
		expect(findJointCandidate(docOf(male, female(-210)), female(-210).id)?.family).toBe('plug');
		expect(findJointCandidate(docOf(male, female(-240)), female(-240).id)).toBeNull();
	});

	it('plugs two connector halves together pole for pole', () => {
		const male = part('wago-832', 0, 0);
		const female = { ...part('wago-832', -male.width - 5, 0), data: { ...male.data, plugHalf: 'female' } };
		expect(jointRole(male)).toBe('plug-male');
		expect(jointRole(female)).toBe('plug-female');
		const candidate = findJointCandidate(docOf(male, female), female.id);
		expect(candidate?.family).toBe('plug');
		const joined = attachNodes(docOf(male, female), candidate as NonNullable<typeof candidate>);
		expect(joined?.doc.wires.length).toBeGreaterThan(0);
		expect(joined?.doc.wires.every((wire) => wire.connectionType === 'direct')).toBe(true);
		expect(joined?.message).toContain('plugged into');
	});

	it('bolts a fuse onto a terminal post, moving its cable to the fuse output', () => {
		const mount = palette.find((entry) => jointRole(part(entry.id)) === 'mount');
		const post = palette.find((entry) => jointRole(part(entry.id)) === 'post');
		if (!mount || !post) throw new Error('No terminal parts');
		const battery = part(post.id, 0, 200);
		const fuse = part(mount.id, 40, 170);
		const load = part('custom-dc', 800, 0);
		const stud = battery.ports.find((port) => port.side === 'top') ?? (battery.ports[0] as { id: string; type: string });
		const onLoad = load.ports.find((port) => port.type === stud.type) ?? (load.ports[0] as { id: string });
		const cabled = connectPorts(docOf(battery, fuse, load), { nodeId: battery.id, portId: stud.id }, { nodeId: load.id, portId: onLoad.id });
		if (!cabled.ok) throw new Error(cabled.reason);
		const candidate = findJointCandidate(cabled.doc, fuse.id);
		expect(candidate?.family).toBe('terminal-post');
		const joined = attachNodes(cabled.doc, candidate as NonNullable<typeof candidate>);
		expect(joined?.doc.wires.some((wire) => wire.connectionType === 'direct')).toBe(true);
		const cable = joined?.doc.wires.find((wire) => wire.connectionType !== 'direct');
		expect(cable?.sourceNodeId).toBe(fuse.id);
	});

	it('leaves other parts alone', () => {
		const a = part('custom-dc', 0, 0);
		const b = part('custom-dc', 10, 0);
		expect(findJointCandidate(docOf(a, b), a.id)).toBeNull();
	});
});

describe('zones', () => {
	const zone = { ...part('area', 0, 0), width: 400, height: 400 };
	it('carries what is fully inside, and not a part only half in', () => {
		const inside = part('custom-dc', 50, 50);
		const half = part('custom-dc', 350, 50);
		const outside = part('custom-dc', 900, 50);
		expect(zoneContents([zone, inside, half, outside], zone.id)).toEqual([inside.id]);
		expect(withZoneContents(docOf(zone, inside), [zone.id]).sort()).toEqual([zone.id, inside.id].sort());
	});

	it("doesn't pull half a group along", () => {
		const inside = { ...part('custom-dc', 50, 50), data: { groupId: 'g' } };
		const out = { ...part('custom-dc', 900, 50), data: { groupId: 'g' } };
		expect(zoneContents([zone, inside, out], zone.id)).toEqual([]);
	});

	it('makes zones when the engine lays out a system, and replaces its old ones', () => {
		const parts = ['victron-multiplus', 'monocrystalline-panel', 'custom-ac', 'consumer-unit'].map((id, index) => part(id, index * 40, 0));
		const [inverter, , load, board] = parts as [DiagramNode, DiagramNode, DiagramNode, DiagramNode];
		const wired = connectPorts(docOf(...parts), { nodeId: inverter.id, portId: inverter.ports.find((port) => port.type === 'L')?.id as string }, { nodeId: board.id, portId: board.ports.find((port) => port.type === 'L')?.id as string });
		if (!wired.ok) throw new Error(wired.reason);
		const looped = connectPorts(wired.doc, { nodeId: board.id, portId: board.ports.find((port) => port.type === 'L' && port.role === 'out')?.id as string }, { nodeId: load.id, portId: load.ports.find((port) => port.type === 'L')?.id as string });
		if (!looped.ok) throw new Error(looped.reason);
		const done = autoLayout(looped.doc, { template: true });
		const zones = done.nodes.filter((node) => node.type === 'area');
		expect(zones.length).toBeGreaterThan(0);
		expect(zones.every((node) => node.data.zIndex === -1 && typeof node.data['autoZone'] === 'string' && node.data.locked === true)).toBe(true);
		const again = autoLayout(done, { template: true });
		expect(again.nodes.filter((node) => node.type === 'area').length).toBe(zones.length);
	});
});

describe('fuse slots', () => {
	it('offers what is wired to a fuse box, and rates a slot from it', () => {
		const box = part('egis-13-circuit-fuse-block', 0, 0);
		const load = { ...part('custom-dc', 500, 0), modelProperties: [{ id: 'rated-current', name: 'Rated Current', value: '8 A', visible: true }] };
		const out = box.ports.find((port) => port.type === 'DC+' && port.role === 'out') ?? box.ports.find((port) => port.type === 'DC+');
		const wired = connectPorts(docOf(box, load), { nodeId: box.id, portId: out?.id as string }, { nodeId: load.id, portId: load.ports.find((port) => port.type === 'DC+')?.id as string });
		if (!wired.ok) throw new Error(wired.reason);
		const found = connectedComponents(wired.doc, box.id, 'appliances');
		expect(found.map((item) => item.nodeId)).toContain(load.id);
		const slotted = setNodeData(wired.doc, box.id, { fuses: [{ label: load.label, amp: '', connectedNodeId: load.id }] });
		expect(suggestedSlots(slotted, box.id)[0]?.amp).toMatch(/\d+/);
		expect(describeNode(box).distributorKind).toBe('fuse-box');
	});
});

describe('annotation drawing', () => {
	it('reads style fields, with their defaults', () => {
		const rect = { ...part('rect'), data: { fillColor: '#ff0000', opacity: 50, strokeColor: '#000000', strokeWidth: 3, strokeStyle: 'dashed' } };
		expect(annotationStyle(rect)).toMatchObject({ fill: '#ff0000', opacity: 0.5, stroke: '#000000', strokeWidth: 3, dash: [8, 4] });
		expect(annotationStyle({ ...rect, data: { strokeWidth: 0 } }).stroke).toBeNull();
		expect(annotationStyle(part('area'))).toMatchObject({ fillOpacity: 0.25, strokeWidth: 2 });
	});

	it('draws arrows pointing outwards, and moves line ends freely', () => {
		const line = { ...part('line', 0, 0), data: { arrowStart: true, arrowEnd: true, lineEndX: 100, lineEndY: 0 } };
		const [start, end] = lineArrows(line);
		expect(start?.[0]).toEqual({ x: 0, y: 0 });
		expect((start?.[1] as { x: number }).x).toBeGreaterThan(0);
		expect(end?.[0]).toEqual({ x: 100, y: 0 });
		expect((end?.[1] as { x: number }).x).toBeLessThan(100);
		const moved = moveLineEnd(line, 'start', { x: 50, y: 50 });
		expect(moved).toMatchObject({ x: 50, y: 50, data: { lineEndX: 50, lineEndY: -50 } });
	});

	it('has a chip for a named zone, unless its name is hidden', () => {
		const zone = { ...part('area', 10, 10), label: 'DC side' };
		expect(zoneChip(zone)?.text).toBe('DC side');
		expect(zoneChip({ ...zone, data: { ...zone.data, showLabel: false } })).toBeNull();
	});

	it('prints label, subtitle, brand and ticked properties as asked', () => {
		const node: DiagramNode = { ...part('custom-dc'), label: 'Heater', subtitle: 'H1', brand: 'webasto', modelProperties: [{ id: 'a', name: 'Power', value: '2 kW', visible: true }, { id: 'b', name: 'Hidden', value: 'x', visible: false }] };
		expect(nodeLabelLines(node, { names: true, specs: false }).map((line) => line.text)).toEqual(['Heater']);
		expect(nodeLabelLines(node, { names: true, specs: true }).map((line) => line.text)).toEqual(['Heater', 'H1', 'webasto', 'Power: 2 kW']);
		expect(nodeLabelLines({ ...node, data: { showLabel: false, showSubtitle: true, showBrand: false } }, { names: true, specs: false }).map((line) => line.text)).toEqual(['H1']);
	});
});

describe('rich text', () => {
	it('strips anything but simple styling', () => {
		expect(sanitizeRichText('<b onclick="x">a</b><script>y</script><img src=x>')).toBe('<b>a</b>y');
	});

	it('turns markup into styled runs, and plain text passes through', () => {
		const lines = richTextLines('one <b>two</b><br><i>three</i>');
		expect(lines).toHaveLength(2);
		expect(lines[0]?.find((run) => run.text === 'two')?.bold).toBe(true);
		expect(lines[1]?.[0]?.italic).toBe(true);
		expect(plainText('a &amp; b')).toBe('a &amp; b');
		expect(plainText('<b>a &amp; b</b>')).toBe('a & b');
	});

	it('breaks lines where they were broken, and honours alignment', () => {
		const node = { ...part('text', 0, 0), width: 200, label: 'hello<br>there', data: { fontSize: 14, textAlign: 'right' } };
		const { runs } = layoutText(node);
		expect(new Set(runs.map((run) => run.y)).size).toBe(2);
		expect(runs[0]?.x).toBeGreaterThan(100);
	});
});

describe('text wrapping', () => {
	it.each(textReference.cases.map((item, index) => [index, item] as const))('lays out case %i', (_index, item) => {
		const { label, width, height, runs, ...data } = item;
		const node = { ...part('text', 0, 0), label, width, height, data };
		const laid = layoutText(node);
		expect(laid.runs.map((run) => ({ text: run.text, size: laid.size }))).toEqual(runs.map(({ text, size }) => ({ text, size })));
		laid.runs.forEach((run, index) => {
			expect(run.x).toBeCloseTo(runs[index]?.x as number, 6);
			expect(run.y).toBeCloseTo(runs[index]?.y as number, 6);
		});
	});

	it.each(textReference.rich.map((item, index) => [index, item] as const))('wraps styled case %i', (_index, item) => {
		const style = (run: { text: string; bold?: boolean; italic?: boolean; underline?: boolean }) => ({ text: run.text, bold: !!run.bold, italic: !!run.italic, underline: !!run.underline });
		expect(wrapTextLines(item.lines.map((line) => line.map(style)), item.width, item.size)).toEqual(item.wrapped.map((line) => line.map(style)));
	});
});

describe('own specs checks', () => {
	const library = {
		componentId: 'x',
		brand: 'b',
		title: 't',
		description: '',
		models: [
			{ id: 'a', name: 'A', properties: [{ id: 'voc', name: 'Voc', value: '40 V', visible: true }, { id: 'vmp', name: 'Vmp', value: '32 V', visible: true }, { id: 'imp', name: 'Imp', value: '9 A', visible: true }, { id: 'isc', name: 'Isc', value: '10 A', visible: true }, { id: 'rated-power', name: 'Rated Power', value: '288 W', visible: true }, { id: 'system-voltage', name: 'System Voltage', value: '12 V', visible: true }] },
			{ id: 'b', name: 'B', properties: [{ id: 'system-voltage', name: 'System Voltage', value: '24 V', visible: true }, { id: 'voc', name: 'Voc', value: '50 V', visible: true }] }
		]
	};
	const fields = specFields(library, library.models[0] as (typeof library.models)[number]);
	const draft = specDraft(fields, library.models[0] as (typeof library.models)[number]);

	it('makes voltages a choice from the range, and other figures numbers', () => {
		expect(fields.find((field) => field.id === 'system-voltage')).toMatchObject({ kind: 'choice', options: ['12 V', '24 V'] });
		expect(fields.find((field) => field.id === 'voc')).toMatchObject({ kind: 'number', unit: 'V', libraryMax: 50 });
		expect(checkOwnSpecs(fields, draft)).toEqual([]);
	});

	it.each([
		[{ voc: 'abc' }, 'Voc needs a number.', 'danger'],
		[{ imp: '0' }, 'Imp must be more than 0.', 'danger'],
		[{ vmp: '45' }, 'Vmp must be lower than Voc. Voc is the open-circuit figure on the datasheet.', 'danger'],
		[{ imp: '11' }, 'Imp must be lower than Isc.', 'danger'],
		[{ voc: '500' }, "Voc is over three times the largest in this range (50 V). Check it isn't a typo.", 'warn'],
		[{ 'rated-power': '400' }, 'Vmp × Imp is 288 W, more than 5% off the 400 W rating. One of them may be mistyped.', 'warn']
	])('%j gives "%s"', (change, message, tone) => {
		expect(checkOwnSpecs(fields, { ...draft, ...change })).toContainEqual(expect.objectContaining({ message, tone }));
	});
});

describe('sizing', () => {
	it('resizes and keeps the wires on', () => {
		const a = part('custom-dc', 0, 0);
		const next = setNodeSize(docOf(a), a.id, 300, 150);
		expect(next.nodes[0]).toMatchObject({ width: 300, height: 150 });
	});
});
