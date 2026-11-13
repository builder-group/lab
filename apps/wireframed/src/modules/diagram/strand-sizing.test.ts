import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { getEngine, sessionFor } from '@/modules/engine';
import { createNode, withModel } from './operations';
import { EMPTY_DOC, type DiagramDoc, type DiagramNode } from './types';
import reference from './strand-sizing-case.json';
import { applyParallelHint } from './wire-ops';

const dataDir = path.resolve(import.meta.dirname, '../../../public/data');
const palette = JSON.parse(fs.readFileSync(path.join(dataDir, 'palette.json'), 'utf8')) as PaletteEntry[];
const library = JSON.parse(fs.readFileSync(path.join(dataDir, 'models/victron-multiplus-ii.json'), 'utf8')) as ComponentLibrary;
const SETTINGS = JSON.stringify({ systemVoltage: 12, temperatureRating: 90, allowedVoltageDrop: 3, preferredUnit: 'mm2', installationStandard: 'iec', defaultAmbientTempC: 30 });

const part = (id: string, nodeId: string, x: number): DiagramNode => {
	const entry = palette.find((candidate) => candidate.id === id) as PaletteEntry;
	return { ...createNode(entry, { x, y: 100 }), id: nodeId };
};

function start(): DiagramDoc {
	const model = library.models.find((candidate) => candidate.id === reference.modelId);
	if (!model) throw new Error('No model');
	const device = { ...withModel(part('victron-multiplus-ii', 'device', 100), model), id: 'device' };
	const battery = part('lithium-battery', 'battery', 800);
	const from = device.ports.find((port) => port.type === 'DC+' && port.role !== 'out');
	const to = battery.ports.find((port) => port.type === 'DC+' && port.role !== 'out');
	if (!from || !to) throw new Error('No ports');
	return { ...EMPTY_DOC, nodes: [device, battery], wires: [{ id: 'w1', sourceNodeId: 'device', sourcePortId: from.id, targetNodeId: 'battery', targetPortId: to.id, midpoints: [], routingMode: 'auto', wireLength: 2, wireLengthUnit: 'm' }] };
}

function sized(doc: DiagramDoc) {
	const handle = sessionFor(doc);
	const answer = JSON.parse(getEngine().size_wire(handle, 'w1', SETTINGS)) as { currentAmps: number; suggestedSize: number; rawFuseRating?: number | null };
	return { parallel: getEngine().effective_parallel_count(handle, 'w1'), currentAmps: answer.currentAmps, suggestedSize: answer.suggestedSize, rawFuseRating: answer.rawFuseRating ?? null };
}

describe("a maker's parallel strands, sized by the engine", () => {
	it('sizes one conductor the same', () => {
		expect(sized(start())).toEqual(reference.one);
	});

	it('sizes the strands the prompt adds the same', () => {
		const doc = applyParallelHint(start(), 'w1', { count: reference.count, existing: 1, topology: reference.topology });
		expect(doc.wires.find((wire) => wire.id === 'w1')?.parallelFuseTopology).toBe('per-strand');
		expect(sized(doc)).toEqual(reference.hinted);
	});
});
