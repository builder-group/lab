import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import { connectedComponents, slotRatingFor } from '@/modules/engine';
import { createNode, EMPTY_DOC, type DiagramDoc, type DiagramNode } from '.';
import { fuseStyleOptions, fuseStylePatch, slotRows, slotWays, type FuseSlot } from './fuse-styles';
import reference from './fuse-style-cases.json';

const palette = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8')) as PaletteEntry[];

const part = (id: string, nodeId: string): DiagramNode => {
	const entry = palette.find((candidate) => candidate.id === id);
	if (!entry) throw new Error(`No ${id}`);
	return { ...createNode(entry, { x: 0, y: 0 }), id: nodeId };
};

function docFor(spec: (typeof reference)[number]): DiagramDoc {
	const base = part(spec.board, 'board');
	const board = { ...base, data: { ...base.data, fuses: spec.fuses as FuseSlot[] } };
	const loads = spec.wired.map((item) => {
		const load = part('custom-dc', item.load);
		return { ...load, label: item.load, modelProperties: [{ id: 'rated-current', name: 'Rated Current', value: `${item.amps} A`, visible: true }] };
	});
	const wires = spec.wired.map((item, index) => ({
		id: `w${index}`,
		sourceNodeId: 'board',
		sourcePortId: board.ports.find((port) => port.type === 'DC+' && port.role === 'out' && port.ordinal === item.way)?.id as string,
		targetNodeId: item.load,
		targetPortId: loads[index]?.ports.find((port) => port.type === 'DC+')?.id as string,
		midpoints: [],
		routingMode: 'auto' as const,
		wireSize: 2.5,
		wireSizeUnit: 'mm2' as const
	}));
	return { ...EMPTY_DOC, nodes: [board, ...loads], wires };
}

const label = (spec: (typeof reference)[number], index: number) => `${index}: ${spec.board}, ${spec.fuses.length} slots, ${spec.wired.length} wired`;

type Expected = { id: string; moveTo?: number; unavailable?: string; patch?: object };

describe('fuse slots', () => {
	it.each(reference.map((spec, index) => [label(spec, index), spec] as const))('%s', (_name, spec) => {
		const doc = docFor(spec);
		const board = doc.nodes[0] as DiagramNode;
		expect(slotWays(board, doc.wires)).toEqual(spec.ways);
		expect(slotRows(board, doc.wires)).toEqual(spec.rows);
		spec.fuses.forEach((_slot, slot) => {
			const options = fuseStyleOptions(doc, board, slot);
			expect(options.map(({ style, moveTo, unavailable }) => ({ id: style.id, ...(moveTo === undefined ? {} : { moveTo }), ...(unavailable ? { unavailable } : {}) }))).toEqual(
				(spec.options[slot] as Expected[]).map(({ id, moveTo, unavailable }) => ({ id, ...(moveTo === undefined ? {} : { moveTo }), ...(unavailable ? { unavailable } : {}) }))
			);
			options.forEach((option, index) => {
				const expected = (spec.options[slot] as Expected[])[index];
				if (expected?.patch) expect(fuseStylePatch(doc, board, slot, option)).toEqual(expected.patch);
			});
		});
		const found = doc.wires.length > 0 ? connectedComponents(doc, 'board', 'all') : [];
		expect(found.map(({ nodeId, label: name }) => ({ nodeId, label: name }))).toEqual(spec.connected);
		expect(found.map((candidate) => slotRatingFor(doc, 'board', candidate))).toEqual(spec.rating);
	});
});
