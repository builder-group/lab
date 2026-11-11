import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import { boardBlock, type BoardDevice } from './board';
import { createNode } from './operations';
import type { DiagramNode, DiagramWire } from './types';
import reference from './board-block-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const palette = JSON.parse(fs.readFileSync(path.join(publicDir, 'data/palette.json'), 'utf8')) as PaletteEntry[];
const entry = palette.find((candidate) => candidate.id === 'consumer-unit') as PaletteEntry;

describe.each(reference.map((item) => [item.name, item] as const))('board block: %s', (_, item) => {
	it('has the same size, terminals and wires at each step', () => {
		const made = createNode(entry, { x: 0, y: 0 });
		let node: DiagramNode = { ...made, id: 'board', data: { ...made.data, consumerUnitDevices: [] } };
		let wires: DiagramWire[] = [];
		let counter = 0;
		item.steps.forEach((step, index) => {
			for (const way of (step as { wire?: number[] }).wire ?? []) {
				for (const type of ['L', 'N']) {
					const port = node.ports.find((candidate) => candidate.role === 'out' && candidate.ordinal === way && candidate.type === type);
					counter += 1;
					wires.push({ id: `w${counter}`, sourceNodeId: node.id, sourcePortId: port?.id as string, targetNodeId: 'load', targetPortId: `load-${counter}`, midpoints: [], routingMode: 'auto' });
				}
			}
			const result = boardBlock(node, step.devices as unknown as BoardDevice[], wires);
			node = result.block;
			wires = result.wires;
			const expected = item.results[index] as (typeof item.results)[number];
			expect(node.width).toBeCloseTo(expected.width);
			expect(node.height).toBeCloseTo(expected.height);
			const portsOf = (ports: { type: string; role?: string | undefined; ordinal?: number | undefined; side: string; marking?: string | undefined }[]) =>
				ports.map((port) => [port.type, port.role ?? null, port.ordinal ?? null, port.side, port.marking ?? null]);
			expect(portsOf(node.ports)).toEqual(portsOf(expected.ports as Parameters<typeof portsOf>[0]));
			expect(node.data['consumerUnitDevices']).toMatchObject(expected.devices);
			const wiresOf = wires.map((wire) => {
				const port = node.ports.find((candidate) => candidate.id === wire.sourcePortId);
				return [port?.type, port?.ordinal ?? null, port?.marking ?? null];
			});
			expect(wiresOf).toEqual(expected.wires.map((wire) => [wire.type, wire.ordinal ?? null, wire.marking ?? null]));
		});
	});
});
