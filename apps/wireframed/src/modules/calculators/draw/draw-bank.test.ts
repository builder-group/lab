import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc, DiagramNode, DiagramWire } from '@/modules/diagram/types';
import { validateDiagram } from '@/modules/engine';
import type { DesignData, GeneratorSource } from '@/modules/generator/index';
import { drawCalculatorSpec, type DrawSpec } from './draw';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

type BankSpec = Extract<DrawSpec, { kind: 'bank' }>;
const BUSBAR: BankSpec = { kind: 'bank', count: 3, series: 1, batteryVoltage: 12, batteryAh: 100, chemistry: 'lifepo4', parallelMode: 'busbar' };

const isBattery = (node: DiagramNode | undefined) => /battery/.test(node?.componentId ?? '');
const partsOf = (doc: DiagramDoc, wire: DiagramWire) => [doc.nodes.find((node) => node.id === wire.sourceNodeId), doc.nodes.find((node) => node.id === wire.targetNodeId)];
const portOf = (doc: DiagramDoc, wire: DiagramWire, end: 0 | 1) => {
	const nodeId = end === 0 ? wire.sourceNodeId : wire.targetNodeId;
	const portId = end === 0 ? wire.sourcePortId : wire.targetPortId;
	return doc.nodes.find((node) => node.id === nodeId)?.ports.find((port) => port.id === portId);
};
const rating = (node: DiagramNode | undefined, id: string) => Number.parseFloat(String(node?.modelProperties?.find((property) => property.id === id)?.value ?? ''));
const issues = (doc: DiagramDoc, severity: string) => validateDiagram(doc).filter((issue) => issue.severity === severity);
const fuseOf = (doc: DiagramDoc) => doc.nodes.find((node) => /class-t-fuse|mega-fuse/.test(node.componentId));

describe('a bank on busbars', () => {
	it('gives each negative leg the same size as its positive leg', async () => {
		const { doc } = await drawCalculatorSpec(BUSBAR, source);
		const legs = doc.wires.filter((wire) => {
			const [a, b] = partsOf(doc, wire);
			return (isBattery(a) && (b?.componentId === 'midi-fuse' || b?.componentId === 'busbar')) || (isBattery(b) && (a?.componentId === 'midi-fuse' || a?.componentId === 'busbar'));
		});
		expect(legs).toHaveLength(6);
		expect(new Set(legs.map((wire) => wire.wireSize)).size).toBe(1);
		expect(legs.every((wire) => wire.wireSize)).toBe(true);
		const negative = legs.filter((wire) => portOf(doc, wire, 0)?.type === 'DC-');
		expect(negative).toHaveLength(3);
	});

	it('rates the bars for at least the main fuse, and the isolator too', async () => {
		const { doc } = await drawCalculatorSpec(BUSBAR, source);
		const fuse = rating(fuseOf(doc), 'rated-current');
		expect(fuse).toBeGreaterThanOrEqual(375);
		const bars = doc.nodes.filter((node) => node.componentId === 'busbar');
		expect(bars).toHaveLength(2);
		for (const bar of bars) expect(rating(bar, 'max-rating')).toBeGreaterThanOrEqual(fuse);
		const isolator = doc.nodes.find((node) => node.componentId === 'dc-isolator');
		expect(rating(isolator, 'max-rating')).toBeGreaterThanOrEqual(fuse);
	});

	it('leaves nothing unsized and raises no safety issue', async () => {
		const { doc } = await drawCalculatorSpec(BUSBAR, source);
		expect(doc.wires.filter((wire) => !wire.wireSize)).toEqual([]);
		expect(issues(doc, 'safety')).toEqual([]);
	});
});

describe('a chained bank', () => {
	it('sizes a link between strings for the most it carries', async () => {
		const { doc } = await drawCalculatorSpec({ ...BUSBAR, count: 6, series: 2, parallelMode: 'daisy-chain' }, source);
		const between = doc.wires.filter((wire) => portOf(doc, wire, 0)?.type === portOf(doc, wire, 1)?.type && partsOf(doc, wire).every(isBattery));
		const seriesLinks = doc.wires.filter((wire) => portOf(doc, wire, 0)?.type !== portOf(doc, wire, 1)?.type && partsOf(doc, wire).every(isBattery));
		expect(between).toHaveLength(4);
		expect(seriesLinks).toHaveLength(3);
		const smallestLink = Math.min(...between.map((wire) => wire.wireSize ?? 0));
		const smallestSeries = Math.min(...seriesLinks.map((wire) => wire.wireSize ?? 0));
		expect(smallestLink).toBeGreaterThan(smallestSeries);
	});

	it('earths it with the same size as the main feed', async () => {
		const { doc } = await drawCalculatorSpec({ ...BUSBAR, count: 4, series: 2, parallelMode: 'daisy-chain' }, source);
		const earth = doc.wires.find((wire) => partsOf(doc, wire).some((node) => node?.componentId === 'chassis-ground-point'));
		const feed = doc.wires.find((wire) => partsOf(doc, wire).some((node) => /class-t-fuse/.test(node?.componentId ?? '')) && partsOf(doc, wire).some(isBattery));
		expect(earth?.wireSize).toBe(feed?.wireSize);
	});

	it('still raises no safety issue, in any standard', async () => {
		for (const standard of ['iec', 'nec', 'abyc'] as const) {
			const { doc } = await drawCalculatorSpec({ ...BUSBAR, parallelMode: 'daisy-chain' }, source, standard);
			expect(issues(doc, 'safety')).toEqual([]);
			expect(doc.wires.filter((wire) => !wire.wireSize)).toEqual([]);
		}
	});
});
