import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc, MaterialPriceLock } from '@/modules/diagram/types';
import { migrateDoc } from '@/modules/diagram/storage';
import { buildMaterials, type Line, type MaterialRow } from '@/modules/exports/materials';
import { buildSchedules, scheduleUnits, terminationOf, wireDirection } from '@/modules/exports/schedules';
import { generateSystem, type DesignData, type GeneratorSource } from '@/modules/generator/index';
import { renameParts, setPartsBrand, setPortTermination } from './edits';
import { priceLine, renamesOnDrawing, setMaterialOverride } from './pricing';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const palette = readJson<PaletteEntry[]>('data/palette.json');
const source: GeneratorSource = {
	loadPalette: async () => palette,
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const metres = scheduleUnits('metric', undefined, 'm');
const rowsOf = (doc: DiagramDoc, imperial = false): MaterialRow[] => buildMaterials(doc, { palette, currency: 'gbp', imperial }).rows;
let system: DiagramDoc;
beforeAll(async () => {
	const generated = await generateSystem({ systemVoltage: 12, chemistry: 'lithium', capacityAh: 200, inverterW: 1200, solarW: 400, alternator: true, shore: true, loads: 'typical', brand: 'generic', standard: 'iec' }, source);
	system = generated.doc;
});

describe('terminations cell', () => {
	it('changes the port, so the cable schedule and the drawing agree', () => {
		const wire = system.wires.find((candidate) => buildSchedules(system, { units: metres }).cables.some((row) => row.key === candidate.id && row.terminations)) as DiagramDoc['wires'][number];
		const { from } = wireDirection(system, wire);
		const node = from.node as DiagramDoc['nodes'][number];
		const port = from.port as NonNullable<typeof from.port>;
		const next = setPortTermination(system, node.id, port.id, { connectorType: 'fork', studSize: 'M10', heatshrink: 'yes' });
		const row = buildSchedules(next, { units: metres }).cables.find((candidate) => candidate.key === wire.id);
		expect(row?.terminations).toMatch(/^Fork M10 HS/);
		expect(next.nodes.find((candidate) => candidate.id === node.id)?.ports.find((candidate) => candidate.id === port.id)?.termination).toEqual({ connectorType: 'fork', studSize: 'M10', heatshrink: 'yes' });
	});

	it('keeps heat shrink changed on a connector matching the default', () => {
		const wire = system.wires[0] as DiagramDoc['wires'][number];
		const { from } = wireDirection(system, wire);
		const node = from.node as DiagramDoc['nodes'][number];
		const port = from.port as NonNullable<typeof from.port>;
		const base = terminationOf(node, port);
		const flipped = base.heatshrink === 'yes' ? 'no' : 'yes';
		const next = setPortTermination(system, node.id, port.id, { connectorType: base.connectorType, heatshrink: flipped });
		const after = next.nodes.find((candidate) => candidate.id === node.id) as DiagramDoc['nodes'][number];
		expect(terminationOf(after, after.ports.find((candidate) => candidate.id === port.id) as NonNullable<typeof from.port>).heatshrink).toBe(flipped);
	});
});

describe('renaming a line', () => {
	const custom = (id: string, label: string): DiagramDoc['nodes'][number] => ({ ...system.nodes[0], id, componentId: 'custom-component', type: 'custom', label, modelId: undefined, category: 'custom', data: {}, ports: [] }) as unknown as DiagramDoc['nodes'][number];

	it('renames the parts a line reads its name from', () => {
		const doc: DiagramDoc = { version: 1, nodes: [custom('a', 'Bilge pump')], wires: [] };
		const row = rowsOf(doc)[0] as MaterialRow;
		expect(renamesOnDrawing(row)).toBe(true);
		const next = renameParts(doc, row.meta.drawingNodeIds, 'Deck pump');
		expect(next.nodes[0]?.label).toBe('Deck pump');
		expect(rowsOf(next)[0]?.description).toBe('Deck pump');
	});

	it('only overrides the words on lines that do not come from the part\'s name', () => {
		const cable = rowsOf(system).find((row) => row.category === 'cable') as MaterialRow;
		expect(renamesOnDrawing(cable)).toBe(false);
		const modelled = rowsOf(system).find((row) => row.meta.kind === 'component' && !row.meta.instanceLabels.includes(row.meta.derived.description));
		if (modelled) expect(renamesOnDrawing(modelled)).toBe(false);
	});

	it('leaves a board alone when a device fitted in it is renamed', () => {
		const board = system.nodes.find((node) => Array.isArray(node.data['consumerUnitDevices']) && (node.data['consumerUnitDevices'] as unknown[]).length > 0);
		if (!board) return;
		for (const row of rowsOf(system)) {
			if (row.meta.sourceNodeIds.includes(board.id) && row.key !== rowsOf(system).find((candidate) => candidate.meta.drawingNodeIds.includes(board.id))?.key) expect(row.meta.drawingNodeIds).not.toContain(board.id);
		}
	});

	it('sets a known brand, a person\'s own, or none', () => {
		const doc: DiagramDoc = { version: 1, nodes: [custom('a', 'Bilge pump')], wires: [] };
		expect(setPartsBrand(doc, ['a'], 'Victron').nodes[0]?.brand).toBe('victron');
		const own = setPartsBrand(doc, ['a'], 'Acme').nodes[0];
		expect(own?.data['customBrand']).toBe('Acme');
		const cleared = setPartsBrand(setPartsBrand(doc, ['a'], 'Acme'), ['a'], '').nodes[0];
		expect(cleared?.brand).toBe('generic');
		expect(cleared?.data['customBrand']).toBeUndefined();
	});
});

describe('overrides saved in an older file', () => {
	it('reads them from the parts and wires, parts first', () => {
		const line = rowsOf(system).find((row) => row.meta.sourceNodeIds.length > 0) as MaterialRow;
		const cable = rowsOf(system).find((row) => row.category === 'cable') as MaterialRow;
		const sourceId = line.meta.sourceNodeIds[0] as string;
		const wireId = cable.meta.sourceWireIds[0] as string;
		const saved: DiagramDoc = {
			...system,
			nodes: system.nodes.map((node) => (node.id === sourceId ? { ...node, data: { ...node.data, materialsOverrides: { [line.key]: { sellMinor: 5000, currency: 'gbp', supplier: 'From the part' } } } } : node)),
			wires: system.wires.map((wire) => (wire.id === wireId ? ({ ...wire, materialsOverrides: { [cable.key]: { quantity: 50 }, [line.key]: { supplier: 'From the wire' } } } as typeof wire) : wire))
		};
		const opened = migrateDoc(saved);
		expect(opened.nodes.find((node) => node.id === sourceId)?.data['materialsOverrides']).toBeUndefined();
		expect(opened.wires.find((wire) => wire.id === wireId)).not.toHaveProperty('materialsOverrides');
		const rows = rowsOf(opened);
		const after = rows.find((row) => row.key === line.key);
		expect(after?.supplier).toBe('From the part');
		expect(after?.unitSellMinor).toBe(5000);
		expect(rows.find((row) => row.key === cable.key)?.quantity).toBe(50);
		// Once lifted, clearing an override stays cleared.
		const cleared = setMaterialOverride(opened, line.key, { sellMinor: null, currency: null, supplier: null });
		expect(rowsOf(migrateDoc(cleared)).find((row) => row.key === line.key)?.supplier).not.toBe('From the part');
	});

	it('names a custom part\'s line, and renames ones saved under the old name', () => {
		const custom = { ...system.nodes[0], id: 'c', componentId: 'custom-component', type: 'custom', label: 'Pump', modelId: undefined, category: 'custom', data: {}, ports: [] } as unknown as DiagramDoc['nodes'][number];
		const doc = migrateDoc({ version: 1, nodes: [custom], wires: [], materialsOverrides: { 'custom:Pump': { supplier: 'Acme' } } });
		const row = rowsOf(doc)[0] as MaterialRow;
		expect(row.key).toBe('component:custom|Pump');
		expect(row.supplier).toBe('Acme');
	});

	it('honours a markup frozen in a lock', () => {
		const line: Line = { key: 'k', kind: 'component', category: 'x', description: 'd', brand: '', spec: '', quantity: 2, unit: 'each', priceKeys: ['k'], estimate: 900, sku: '', sourceNodeIds: [], sourceWireIds: [] };
		const locked: MaterialPriceLock = { at: '2026-01-01', currency: 'gbp', unit: 'each', bookCostMinor: 1000, markupPct: 25, markupFrom: 'default' };
		const priced = priceLine(line, null, { locked }, 'gbp');
		expect(priced.unitSellMinor).toBe(1250);
		expect(priced.meta.sellSource).toBe('markup');
		expect(priced.source).toBe('Price book cost + markup');
	});
});

describe('imperial bills', () => {
	it('buys cable by the foot, under its key', () => {
		const lengthened: DiagramDoc = { ...system, wires: system.wires.map((wire) => ({ ...wire, wireLength: 3.048, wireLengthUnit: 'm' as const })) };
		const metric = rowsOf(lengthened).find((row) => row.category === 'cable' && row.unit === 'm') as MaterialRow;
		const imperial = rowsOf(lengthened, true).find((row) => row.key === metric.key.replace('|m|', '|ft|')) as MaterialRow;
		expect(imperial.unit).toBe('ft');
		expect(imperial.quantity).toBeCloseTo(metric.quantity / 0.3048, 1);
		if (metric.unitSellMinor) expect(imperial.unitSellMinor).toBe(Math.round(metric.unitSellMinor * 0.3048));
	});

	it('warns when a cable line is guessed from no length at all', () => {
		const unknown: DiagramDoc = { ...system, wires: system.wires.map((wire) => { const { wireLength: _length, wireLengthUnit: _unit, circuitRunLength: _run, circuitRunLengthUnit: _runUnit, ...rest } = wire; return rest; }) };
		expect(rowsOf(unknown).filter((row) => row.category === 'cable' && row.unit !== 'each').every((row) => row.meta.lengthUnknown)).toBe(true);
	});
});
