import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import { applyCombOffer, attachNodes, combOfferFor, combOfferWords, createNode, EMPTY_DOC, moveNodes, type DiagramDoc, type DiagramNode } from '.';
import { faceOf, mateFaces, oppositeSide, planWireJoint, seatPosition, turnedToPartner, type Side } from './joint-faces';
import { jointRole } from './joints';
import reference from './joint-seat-cases.json';

const palette = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8')) as PaletteEntry[];

const part = (id: string, nodeId: string, x: number, y: number, data: object): DiagramNode => {
	const entry = palette.find((candidate) => candidate.id === id);
	if (!entry) throw new Error(`No ${id}`);
	const node = createNode(entry, { x: 0, y: 0 });
	return { ...node, id: nodeId, x, y, ports: node.ports.map((port, index) => ({ ...port, id: `${nodeId}-p${index}` })), data: { ...node.data, ...data } };
};

type Case = (typeof reference)[number];

const nodesOf = (item: Case): [DiagramNode, DiagramNode] => {
	const isPlug = !!jointRole(part(item.mover, 'x', 0, 0, {}))?.startsWith('plug');
	return [part(item.mover, 'a', 40, 80, { ...item.data, ...(isPlug ? { plugHalf: 'male' } : {}) }), part(item.target, 'b', 400, 300, { ...item.data, ...(isPlug ? { plugHalf: 'female' } : {}) })];
};

// Only faces that look at each other are ever seated, so those are the ones to match.
const opposed = reference.filter((item) => item.targetSide === oppositeSide(item.moverSide as Side));

describe('joint seating', () => {
	it('has a good sample', () => {
		expect(opposed.filter((item) => item.canMate).length).toBeGreaterThan(100);
	});

	it.each(opposed.map((item, index) => [`${index}: ${item.mover} ${item.moverSide} to ${item.target} ${item.targetSide} ${JSON.stringify(item.data)}`, item] as const))('%s', (_name, item) => {
		const [mover, target] = nodesOf(item);
		const moverSide = item.moverSide as Side;
		const targetSide = item.targetSide as Side;
		expect(faceOf(mover, moverSide)?.ports.map((port) => port.id)).toEqual(item.moverPorts);
		expect(faceOf(target, targetSide)?.ports.map((port) => port.id)).toEqual(item.targetPorts);
		expect(mateFaces(mover, moverSide, target, targetSide, []) !== null).toBe(item.canMate);
		expect(seatPosition(turnedToPartner(mover, target), moverSide, target, targetSide)).toEqual(item.seat);
	});
});

const docOf = (...nodes: DiagramNode[]): DiagramDoc => ({ ...EMPTY_DOC, nodes, wires: [] });
const busPort = (node: DiagramNode, side: string, type = 'DC+') => ({ nodeId: node.id, portId: node.ports.find((port) => port.side === side && port.type === type && port.role === 'bus')?.id as string });

describe('asking about a joint before a wire is drawn', () => {
	const pair = () => [part('victron-lynx-distributor', 'a', 40, 80, {}), part('victron-lynx-shunt', 'b', 700, 300, {})] as const;

	it('offers to bolt two bus faces, and seats the source against the target', () => {
		const [lynx, shunt] = pair();
		const doc = docOf(lynx, shunt);
		const plan = planWireJoint(doc, busPort(shunt, 'left'), busPort(lynx, 'right'));
		if (plan.kind !== 'prompt') throw new Error(plan.kind);
		expect(plan).toMatchObject({ family: 'bus', title: 'Bolt these modules together?', moverId: 'b', targetId: 'a', moverSide: 'left', targetSide: 'right' });
		const mate = mateFaces(shunt, plan.moverSide, lynx, plan.targetSide, doc.wires, { mover: plan.moverPortId, target: plan.targetPortId });
		const joined = attachNodes(doc, { moved: shunt, target: lynx, family: 'bus', mate: mate as NonNullable<typeof mate> });
		const seated = joined?.doc.nodes.find((node) => node.id === 'b');
		expect({ x: seated?.x, y: seated?.y }).toEqual(seatPosition(shunt, 'left', lynx, 'right'));
		// Their housings overlap by the tabs, rather than butting edge to edge.
		expect((seated?.x as number) < lynx.x + lynx.width).toBe(true);
		expect(joined?.doc.wires.filter((wire) => wire.connectionType === 'direct')).toHaveLength(2);
	});

	it('says so when they are joined already, or the face is taken', () => {
		const [lynx, shunt] = pair();
		const doc = docOf(lynx, shunt);
		const joined = attachNodes(doc, { moved: shunt, target: lynx, family: 'bus' })?.doc as DiagramDoc;
		const [nowLynx, nowShunt] = joined.nodes as [DiagramNode, DiagramNode];
		expect(planWireJoint(joined, busPort(nowLynx, 'left'), busPort(nowShunt, 'right'))).toMatchObject({ kind: 'refused', title: 'Already on the same rail' });
		const third = part('victron-lynx-shunt', 'c', 900, 700, {});
		expect(planWireJoint({ ...joined, nodes: [...joined.nodes, third] }, busPort(third, 'left'), busPort(nowShunt, 'left'))).toMatchObject({ kind: 'refused', title: 'That face is already bolted' });
	});

	it('leaves ordinary terminals alone', () => {
		const [lynx] = pair();
		const load = part('custom-dc', 'l', 800, 80, {});
		const out = lynx.ports.find((port) => port.role === 'out' && port.type === 'DC+');
		expect(planWireJoint(docOf(lynx, load), { nodeId: 'a', portId: out?.id as string }, { nodeId: 'l', portId: load.ports[0]?.id as string })).toEqual({ kind: 'none' });
	});

	it('moves the fuse, whichever end the wire started from', () => {
		const fuse = part('mrbf-terminal-fuse', 'f', 40, 80, {});
		const battery = part('start-battery', 'p', 400, 400, {});
		const stud = { nodeId: 'p', portId: battery.ports.find((port) => port.type === 'DC+')?.id as string };
		const foot = { nodeId: 'f', portId: fuse.ports.find((port) => port.role === 'in')?.id as string };
		expect(planWireJoint(docOf(fuse, battery), stud, foot)).toMatchObject({ kind: 'prompt', moverId: 'f', targetId: 'p', moverSide: 'bottom', targetSide: 'top', title: 'Bolt this onto the terminal post?' });
	});

	it('offers a comb across neighbours on a rail, then to extend it', () => {
		const rail = part('din-rail', 'rail', 40, 330, {});
		const module = (id: string, x: number) => {
			const node = part('ac-mcb', id, x, 0, { attachedToId: 'rail' });
			return { ...node, y: rail.y + rail.height / 2 - node.height / 2 };
		};
		const [one, two, three] = [module('m1', 40), module('m2', 80), module('m3', 120)];
		const doc = docOf(rail, one, two, three);
		const supply = (node: DiagramNode) => ({ nodeId: node.id, portId: node.ports.find((port) => port.role === 'in')?.id as string });
		const offer = combOfferFor(doc, supply(one), supply(two));
		expect(offer).toMatchObject({ kind: 'new', componentId: 'din-comb-1p', ways: 2, moduleIds: ['m1', 'm2'] });
		expect(combOfferWords(offer as NonNullable<typeof offer>)).toMatchObject({ title: 'Fit a comb busbar?', action: 'Add comb' });
		const entries = palette.filter((entry) => entry.id.startsWith('din-comb'));
		const fitted = applyCombOffer(doc, offer as NonNullable<typeof offer>, entries) as DiagramDoc;
		const comb = fitted.nodes.find((node) => node.componentId === 'din-comb-1p') as DiagramNode;
		expect(comb.ports).toHaveLength(2);
		expect(combOfferFor(fitted, supply(three), { nodeId: comb.id, portId: comb.ports[1]?.id as string })).toMatchObject({ kind: 'extend', ways: 3 });
	});

	it('takes bolted parts along', () => {
		const [lynx, shunt] = pair();
		const joined = attachNodes(docOf(lynx, shunt), { moved: shunt, target: lynx, family: 'bus' })?.doc as DiagramDoc;
		const moved = moveNodes(joined, new Map([['a', { x: 1000, y: 1000 }]]));
		expect(moved.wires.filter((wire) => wire.connectionType === 'direct')).toHaveLength(2);
	});
});
