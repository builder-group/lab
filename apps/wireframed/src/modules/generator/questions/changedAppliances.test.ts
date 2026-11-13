import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DesignData, GeneratorSource, SystemSpec } from '../index';
import { generateSystem } from '../index';
import reference from '@/modules/editor/panel-view-cases.json';
import { changedAppliances } from './changedAppliances';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const zoned = (spec: unknown) => generateSystem({ ...(spec as SystemSpec), standard: 'iec' }, source, undefined, { zones: true });

describe('which appliances ring after one is added', { timeout: 60000 }, () => {
	it.each(reference.rings.map((ring) => [ring.name, ring] as const))('%s', async (_, ring) => {
		const before = await zoned(reference.base);
		const after = await zoned(ring.spec);
		const changed = changedAppliances(before.doc.nodes, after.doc.nodes);
		expect(changed.map((id) => after.doc.nodes.find((node) => node.id === id)?.componentId).sort()).toEqual(ring.changed);
	});
});

describe('the drawing the questions place', { timeout: 60000 }, () => {
	const byPlace = <T extends { componentId: string; x: number; y: number }>(a: T, b: T) => a.componentId.localeCompare(b.componentId) || a.x - b.x || a.y - b.y;

	it.each(reference.layouts.map((layout) => [layout.name, layout] as const))('%s', async (_, layout) => {
		const { doc } = await zoned(layout.spec);
		// The recorded run starts from where its view is, so only the drawing's shape can match.
		const zones = doc.nodes.filter((node) => node.data['autoZone']);
		const wantZones = layout.nodes.filter((node) => node.autoZone);
		const left = (list: { x: number }[]) => Math.min(...list.map((item) => item.x));
		const top = (list: { y: number }[]) => Math.min(...list.map((item) => item.y));
		const place = <T extends { x: number; y: number }>(item: T, from: { x: number }[]) => ({ ...item, x: item.x - left(from), y: item.y - top(from as { x: number; y: number }[]) });
		const zoneBoxes = (list: { x: number; y: number; width: number; height: number; zone: unknown }[]) => list.map(({ zone, x, y, width, height }) => ({ zone, x, y, width, height })).sort((a, b) => String(a.zone).localeCompare(String(b.zone)));
		const gotBoxes = zoneBoxes(zones.map((node) => ({ ...place(node, zones), zone: node.data['autoZone'] })));
		const wantBoxes = zoneBoxes(wantZones.map((node) => ({ ...place(node, wantZones), zone: node.autoZone }) as { x: number; y: number; width: number; height: number; zone: unknown }));
		expect(gotBoxes.map((box) => box.zone)).toEqual(wantBoxes.map((box) => box.zone));
		gotBoxes.forEach((box, index) => {
			const other = wantBoxes[index];
			for (const side of ['x', 'y', 'width', 'height'] as const) expect(box[side], `${String(box.zone)} ${side}`).toBe(other?.[side]);
		});
		const parts = doc.nodes.filter((node) => !node.data['autoZone']).map((node) => place({ componentId: node.componentId || node.type, x: node.x, y: node.y, width: node.width, height: node.height }, zones)).sort(byPlace);
		const want = layout.nodes.filter((node) => !node.autoZone).map(({ componentId, x, y, width, height }) => place({ componentId, x, y, width, height }, wantZones)).sort(byPlace);
		// Exact: a size a fraction off lands parts up to 60 away, as the catalogue's rounded sizes once did.
		expect(parts).toEqual(want);
		expect(doc.wires.length).toBe(layout.wires);
		// Routes too, to rounding, as the drawing's origin differs.
		const near = (value: number) => Math.round(value * 1e6) / 1e6;
		const leftOf = (list: { x: number }[]) => Math.min(...list.map((item) => item.x));
		const topOf = (list: { y: number }[]) => Math.min(...list.map((item) => item.y));
		const route = (start: string, sourcePort: number, end: string, targetPort: number, midpoints: { x: number; y: number }[], origin: { x: number; y: number }) => `${start}#${sourcePort} ${end}#${targetPort} ${midpoints.map((point) => `${near(point.x - origin.x)},${near(point.y - origin.y)}`).join(' ')}`;
		const endName = (end: { componentId: string; x: number; y: number }, origin: { x: number; y: number }) => `${end.componentId}@${end.x - origin.x},${end.y - origin.y}`;
		const gotOrigin = { x: leftOf(zones), y: topOf(zones) };
		const wantOrigin = { x: leftOf(wantZones), y: topOf(wantZones) };
		const nodeById = new Map(doc.nodes.map((node) => [node.id, node]));
		const gotRoutes = doc.wires.map((wire) => {
			const source = nodeById.get(wire.sourceNodeId);
			const target = nodeById.get(wire.targetNodeId);
			if (!source || !target) throw new Error('A wire lost a part');
			return route(endName({ componentId: source.componentId || source.type, x: source.x, y: source.y }, gotOrigin), source.ports.findIndex((port) => port.id === wire.sourcePortId), endName({ componentId: target.componentId || target.type, x: target.x, y: target.y }, gotOrigin), target.ports.findIndex((port) => port.id === wire.targetPortId), wire.midpoints, gotOrigin);
		});
		const wantRoutes = layout.routes.map((wire) => route(endName(wire.source, wantOrigin), wire.sourcePort, endName(wire.target, wantOrigin), wire.targetPort, wire.midpoints, wantOrigin));
		expect(gotRoutes.sort()).toEqual(wantRoutes.sort());
		expect(doc.wires.filter((wire) => wire.bundleId).length).toBe(layout.bundled);
		expect(new Set(doc.wires.flatMap((wire) => (wire.bundleId ? [wire.bundleId] : []))).size).toBe(layout.bundles);
	});
});
