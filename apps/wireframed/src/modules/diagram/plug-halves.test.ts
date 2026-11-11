import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { addPlacedPart, applyModel, attachNodes, createNode, defaultPlugModelId, detachNode, EMPTY_DOC, findJointCandidate, jointRole, moveNodes, type DiagramDoc, type DiagramNode } from '.';
import table from './plug-halves.json';
import turned from './plug-turn-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const libraryOf = (id: string) => readJson<ComponentLibrary>(`data/models/${id}.json`);
const entry = (id: string) => palette.find((candidate) => candidate.id === id) as PaletteEntry;

const place = (id: string): { doc: DiagramDoc; node: DiagramNode } => {
	const node = createNode(entry(id), { x: 400, y: 300 });
	return { doc: addPlacedPart(EMPTY_DOC, node), node };
};
const halves = (doc: DiagramDoc, id: string) => ({ male: doc.nodes.find((node) => node.id === id) as DiagramNode, female: doc.nodes.find((node) => node.id !== id) as DiagramNode });
const directs = (doc: DiagramDoc) => doc.wires.filter((wire) => wire.connectionType === 'direct');

describe('placing a connector', () => {
	it.each(Object.keys(table))('%s lands as both halves, plugged together', (id) => {
		const { doc, node } = place(id);
		expect(doc.nodes).toHaveLength(2);
		const { male, female } = halves(doc, node.id);
		expect(jointRole(male)).toBe('plug-male');
		expect(jointRole(female)).toBe('plug-female');
		expect(female.data['showLabel']).toBe(false);
		expect(directs(doc).length).toBeGreaterThan(0);
		for (const wire of directs(doc)) {
			expect(male.ports.some((port) => port.id === wire.sourcePortId)).toBe(true);
			expect(female.ports.some((port) => port.id === wire.targetPortId)).toBe(true);
		}
		const artwork = (shape: string | null | undefined) => fs.existsSync(path.join(publicDir, `shapes/${shape}.svg`));
		expect(artwork(male.shape)).toBe(true);
		expect(artwork(female.shape)).toBe(true);
		expect(female.shape).not.toBe(male.shape);
		expect(new Set(doc.nodes.map((part) => part.id)).size).toBe(2);
	});

	it('leaves any other part as it was placed', () => {
		const node = createNode(entry('lithium-battery'), { x: 0, y: 0 });
		expect(addPlacedPart(EMPTY_DOC, node).nodes).toEqual([node]);
	});
});

describe('a turned pair changes model and seats again', () => {
	it.each(turned.map((item) => [`${item.componentId} ${item.modelId} ${JSON.stringify(item.turn)}`, item] as const))('%s', (_name, item) => {
		const { doc, node } = place(item.componentId);
		const facing: DiagramDoc = { ...doc, nodes: doc.nodes.map((part) => ({ ...part, data: { ...part.data, ...item.turn } })) };
		const model = libraryOf(item.componentId).models.find((candidate) => candidate.id === item.modelId);
		const after = applyModel(facing, node.id, model as NonNullable<typeof model>);
		const { male, female } = halves(after, node.id);
		expect({ dx: male.x - female.x, dy: male.y - female.y }).toEqual({ dx: item.dx, dy: item.dy });
	});
});

describe('the plug joint', () => {
	it('unplugs, and plugs back in when dragged home', () => {
		const { doc, node } = place('anderson-sb-connector');
		const { male, female } = halves(doc, node.id);
		const apart = detachNode(doc, male.id)?.doc as DiagramDoc;
		expect(directs(apart)).toEqual([]);
		const moved = moveNodes(apart, new Map([[male.id, { x: male.x + 300, y: male.y }]]));
		expect(findJointCandidate(moved, male.id)).toBeNull();
		const near = moveNodes(moved, new Map([[male.id, { x: female.x + female.width + 10, y: female.y }]]));
		const candidate = findJointCandidate(near, male.id);
		expect(candidate?.family).toBe('plug');
		const joined = attachNodes(near, candidate as NonNullable<typeof candidate>);
		expect(joined?.message).toContain('plugged into');
		expect(directs(joined?.doc as DiagramDoc)).toHaveLength(2);
	});

	it('changes model on both halves, each with its own drawing, and stays plugged in', () => {
		const { doc, node } = place('anderson-sb-connector');
		const library = libraryOf('anderson-sb-connector');
		const big = library.models.find((model) => model.id === 'anderson-sb350');
		const after = applyModel(doc, node.id, big as NonNullable<typeof big>);
		const { male, female } = halves(after, node.id);
		const expected = table['anderson-sb-connector'].models['anderson-sb350'];
		expect(male.modelId).toBe('anderson-sb350');
		expect(female.modelId).toBe('anderson-sb350');
		expect(male.shape).toBe(expected.male.shape);
		expect(female.shape).toBe(expected.female.shape);
		expect(male.x - female.x).toBeCloseTo(expected.male.dx - expected.female.dx);
		expect(directs(after)).toHaveLength(expected.joins.length);
	});

	it('names the default model a connector lands on', () => {
		expect(defaultPlugModelId('anderson-sb-connector')).toBe('anderson-sb50');
		expect(defaultPlugModelId('lithium-battery')).toBeUndefined();
	});
});
