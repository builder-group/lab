import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { validateDiagram } from '@/modules/engine';
import { addParallelWire, duplicateNodes, partsOf, pasteParts, removeSelection, setLocked, type DiagramDoc } from '@/modules/diagram';
import { generateSystem, type DesignData, type GeneratorSource, type SystemSpec } from '@/modules/generator';
import reference from '@/modules/generator/reference-systems.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const system = async (): Promise<DiagramDoc> => {
	const entry = reference[reference.length - 1];
	if (!entry) throw new Error('No reference system');
	return (await generateSystem({ ...entry.spec, standard: 'iec' } as SystemSpec, source)).doc;
};

/** Every id a copy mustn't still point at: parts, ports, wires and parallel groups of the original. */
function originalIds(doc: DiagramDoc): Set<string> {
	const ids = new Set<string>();
	for (const node of doc.nodes) {
		ids.add(node.id);
		for (const port of node.ports) ids.add(port.id);
	}
	for (const wire of doc.wires) {
		ids.add(wire.id);
		if (wire.parallelGroupId) ids.add(wire.parallelGroupId);
		if (wire.bundleId) ids.add(wire.bundleId);
	}
	return ids;
}

function stringsIn(value: unknown, found: string[] = [], where = ''): string[] {
	if (typeof value === 'string') found.push(`${where}=${value}`);
	else if (Array.isArray(value)) value.forEach((item, index) => stringsIn(item, found, `${where}[${index}]`));
	else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) stringsIn(item, found, `${where}.${key}`);
	return found;
}

/** Catalogue port ids repeat between parts, so a copy's new ids are what's checked for ports. */
const staleReferences = (doc: DiagramDoc, copies: Set<string>, ids: Set<string>): string[] =>
	[...doc.nodes.filter((node) => copies.has(node.id)), ...doc.wires.filter((wire) => copies.has(wire.sourceNodeId) && copies.has(wire.targetNodeId))].flatMap((item) =>
		stringsIn(item).filter((text) => ids.has(text.slice(text.lastIndexOf('=') + 1)) && !/\.(name|label|type|role|side|shape|componentId|modelId)$/.test(text.slice(0, text.lastIndexOf('='))))
	);

const pairWithParallel = async (): Promise<{ doc: DiagramDoc; wireId: string }> => {
	const doc = await system();
	const wire = doc.wires.find((candidate) => candidate.connectionType !== 'direct' && !candidate.parallelGroupId && (candidate.wireSize ?? 0) > 0);
	if (!wire) throw new Error('No wire to double');
	return { doc: addParallelWire(doc, wire.id), wireId: wire.id };
};

describe('deleting', () => {
	it('takes a locked part too, since Delete has no lock check', async () => {
		const doc = await system();
		const [part] = doc.nodes;
		if (!part) throw new Error('No parts');
		const locked = setLocked(doc, [part.id], true);
		expect(removeSelection(locked, [part.id], []).nodes.some((node) => node.id === part.id)).toBe(false);
	});
});

describe('copying parts', () => {
	it('copies point only at each other', async () => {
		const { doc } = await pairWithParallel();
		const ids = originalIds(doc);
		const { doc: duplicated, newNodeIds } = duplicateNodes(doc, doc.nodes.map((node) => node.id));
		expect(newNodeIds.length).toBe(doc.nodes.length);
		expect(staleReferences(duplicated, new Set(newNodeIds), ids)).toEqual([]);
		const pasted = pasteParts(doc, partsOf(doc, doc.nodes.map((node) => node.id)), { x: 5000, y: 5000 });
		expect(pasted.newNodeIds.length).toBe(doc.nodes.length);
		expect(staleReferences(pasted.doc, new Set(pasted.newNodeIds), ids)).toEqual([]);
	});

	it('keeps a copied bundle as a bundle of its own, with its line moved along', async () => {
		const doc = await system();
		const original = doc.wires.find((wire) => wire.bundleSpec);
		expect(original?.bundleId).toBeTruthy();
		const members = doc.wires.filter((wire) => wire.bundleId === original?.bundleId);
		const { doc: duplicated, newNodeIds } = duplicateNodes(doc, doc.nodes.map((node) => node.id), 40);
		const copies = new Set(newNodeIds);
		const copied = duplicated.wires.filter((wire) => copies.has(wire.sourceNodeId) && wire.bundleSpec && (wire.bundleSpec as { spine: { x: number }[] }).spine[0]?.x === ((original?.bundleSpec as { spine: { x: number }[] }).spine[0]?.x ?? 0) + 40);
		expect(copied.length).toBeGreaterThan(0);
		const copyId = copied[0]?.bundleId;
		expect(copyId).not.toBe(original?.bundleId);
		expect(duplicated.wires.filter((wire) => wire.bundleId === copyId)).toHaveLength(members.length);
		expect(JSON.stringify(copied[0]?.bundleSpec)).not.toContain('bakedKey');
		expect(duplicated.wires.filter((wire) => wire.bundleId === original?.bundleId)).toHaveLength(members.length);
	});

	it('lets a wire out of its bundle when it is the only one that came across', async () => {
		const doc = await system();
		const member = doc.wires.find((wire) => wire.bundleId);
		const solo: DiagramDoc = { ...doc, wires: doc.wires.map((wire) => (wire.id === member?.id ? wire : { ...wire, bundleId: undefined })) };
		const { doc: duplicated, newNodeIds } = duplicateNodes(solo, [member?.sourceNodeId as string, member?.targetNodeId as string]);
		const copies = new Set(newNodeIds);
		const copied = duplicated.wires.filter((wire) => copies.has(wire.sourceNodeId) && copies.has(wire.targetNodeId));
		expect(copied.length).toBeGreaterThan(0);
		for (const wire of copied) expect(wire.bundleId).toBeUndefined();
	});

	it('gives each copied parallel group its own id, so the originals keep their share', async () => {
		const { doc, wireId } = await pairWithParallel();
		const groupId = doc.wires.find((wire) => wire.id === wireId)?.parallelGroupId;
		expect(groupId).toBeTruthy();
		const original = doc.wires.filter((wire) => wire.parallelGroupId === groupId);
		expect(original.length).toBe(2);
		const { doc: duplicated } = duplicateNodes(doc, doc.nodes.map((node) => node.id));
		expect(duplicated.wires.filter((wire) => wire.parallelGroupId === groupId).length).toBe(2);
		const copies = duplicated.wires.slice(doc.wires.length).filter((wire) => wire.parallelGroupId);
		expect(copies.length).toBeGreaterThanOrEqual(2);
		const groups = new Map<string, number>();
		for (const wire of copies) groups.set(wire.parallelGroupId as string, (groups.get(wire.parallelGroupId as string) ?? 0) + 1);
		expect([...groups.values()].every((count) => count >= 2)).toBe(true);
	});

	it('points a copied fuse box at the copied loads', async () => {
		const doc = await system();
		const box = doc.nodes.find((node) => Array.isArray(node.data['fuses']) && (node.data['fuses'] as { connectedNodeId?: string }[]).some((fuse) => fuse.connectedNodeId));
		if (!box) throw new Error('No fuse box with wired loads');
		const { doc: duplicated, newNodeIds } = duplicateNodes(doc, doc.nodes.map((node) => node.id));
		const copies = new Set(newNodeIds);
		const copy = duplicated.nodes.find((node) => copies.has(node.id) && node.componentId === box.componentId && Array.isArray(node.data['fuses']));
		const slots = copy?.data['fuses'] as { connectedNodeId?: string; groupedNodeIds?: string[] }[];
		const targets = slots.flatMap((slot) => [slot.connectedNodeId, ...(slot.groupedNodeIds ?? [])]).filter(Boolean);
		expect(targets.length).toBeGreaterThan(0);
		expect(targets.every((id) => copies.has(id as string))).toBe(true);
	});

	it('drops a slot link to a load left behind', async () => {
		const doc = await system();
		const box = doc.nodes.find((node) => Array.isArray(node.data['fuses']) && (node.data['fuses'] as { connectedNodeId?: string }[]).some((fuse) => fuse.connectedNodeId));
		if (!box) throw new Error('No fuse box with wired loads');
		const { doc: duplicated, newNodeIds } = duplicateNodes(doc, [box.id]);
		const copy = duplicated.nodes.find((node) => node.id === newNodeIds[0]);
		const slots = copy?.data['fuses'] as { connectedNodeId?: string; groupedNodeIds?: string[] }[];
		expect(slots.length).toBe((box.data['fuses'] as unknown[]).length);
		expect(slots.flatMap((slot) => [slot.connectedNodeId, ...(slot.groupedNodeIds ?? [])]).filter(Boolean)).toEqual([]);
	});

	it('leaves the originals out of the same cable checks after a duplicate', async () => {
		const { doc } = await pairWithParallel();
		const { doc: duplicated } = duplicateNodes(doc, doc.nodes.map((node) => node.id));
		expect(duplicated.wires.slice(0, doc.wires.length).map((wire) => wire.wireSize)).toEqual(doc.wires.map((wire) => wire.wireSize));
		expect(() => validateDiagram(duplicated)).not.toThrow();
	});
});
