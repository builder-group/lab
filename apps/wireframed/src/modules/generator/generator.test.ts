import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { wirePath, type DiagramDoc } from '@/modules/diagram';
import { validateDiagram } from '@/modules/engine';
import { generateSystem, listPartAlternatives, type DesignData, type GeneratorSource, type SystemSpec } from './index';
import reference from './reference-systems.json';
import alternativesReference from './alternative-cases.json';
import systemReference from './system-spec-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;

const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) =>
		readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

function connectionsOf(doc: DiagramDoc): string[] {
	const byId = new Map(doc.nodes.map((node) => [node.id, node]));
	const endpoint = (nodeId: string, portId: string): string => {
		const node = byId.get(nodeId);
		return `${node?.componentId}:${node?.ports.find((port) => port.id === portId)?.type}`;
	};
	return doc.wires
		.map((wire) => [endpoint(wire.sourceNodeId, wire.sourcePortId), endpoint(wire.targetNodeId, wire.targetPortId)].sort().join(' — '))
		.sort();
}

function toSpec(entry: (typeof reference)[number]['spec']): SystemSpec {
	return {
		...entry,
		standard: 'iec'
	} as SystemSpec;
}

describe.each(reference.map((entry) => [entry.headline, entry] as const))('builds the expected system: %s', (_, expected) => {
	const generate = () => generateSystem(toSpec(expected.spec), source);

	it('describes the same system', async () => {
		expect((await generate()).headline).toBe(expected.headline);
	});

	it('uses the same parts', async () => {
		const { doc } = await generate();
		expect(doc.nodes.map((node) => node.componentId).sort()).toEqual(expected.parts);
	});

	it('makes the same connections', async () => {
		const { doc } = await generate();
		expect(connectionsOf(doc)).toEqual(expected.connections);
	});

	it('has no safety issues', async () => {
		const { doc } = await generate();
		const safety = validateDiagram(doc).filter((issue) => issue.severity === 'safety');
		expect(safety.map((issue) => `${issue.ruleId}: ${issue.message}`)).toEqual([]);
	});

	it('draws every wire orthogonally, with ports on grid', async () => {
		const { doc } = await generate();
		for (const wire of doc.wires) {
			const points = wirePath(doc, wire) ?? [];
			expect(points.length).toBeGreaterThanOrEqual(2);
			expect(points.slice(1).every((point, index) => point.x === points[index]?.x || point.y === points[index]?.y)).toBe(true);
		}
	});

	it('sizes every cable the same', async () => {
		const { doc } = await generate();
		const sizes = doc.wires.flatMap((wire) => (wire.wireSize ? [wire.wireSize] : [])).sort((a, b) => a - b);
		expect(sizes).toEqual(expected.wireSizes);
	});

	it('fits consumer units with the same devices and ratings', async () => {
		const { doc } = await generate();
		const boards = doc.nodes
			.flatMap((node) => {
				const devices = node.data['consumerUnitDevices'] as { label?: string; type?: string; ratedCurrent?: string; poles?: string }[] | undefined;
				return devices?.length
					? [devices.map((device) => `${device.label ?? device.type ?? 'device'}:${device.ratedCurrent ?? ''}:${device.poles ?? ''}`).sort()]
					: [];
			})
			.sort();
		expect(boards).toEqual(expected.boards);
	});

	it('tags every cable', async () => {
		const { doc } = await generate();
		expect(doc.wires.filter((wire) => wire.cableTag)).toHaveLength(expected.tags);
	});

	it('chooses the same models', async () => {
		const { doc } = await generate();
		const models = doc.nodes.flatMap((node) => (node.modelId ? [`${node.componentId}/${node.modelId}`] : [])).sort();
		expect(models).toEqual(expected.models);
	});
});

describe('every brand, voltage and chemistry', () => {
	const { brands } = readJson<{ brands: string[] }>('data/design/index.json');
	const systems = [
		{ alternator: true, shore: true, inverterW: 2000, solarW: 600, capacityAh: 200, loads: 'typical' },
		{ alternator: false, shore: false, capacityAh: 100, loads: 'light' },
		{ alternator: true, shore: false, solarW: 300, capacityAh: 400, loads: 'heavy' },
		{ alternator: false, shore: true, inverterW: 3000, solarW: 2000, capacityAh: 600, loads: 'typical' }
	] as const;

	// The full cross-product takes minutes. Set FULL_SWEEP=1 to run it, as after changing the generator.
	const chemistries = process.env['FULL_SWEEP'] ? (['lithium', 'agm'] as const) : (['lithium'] as const);
	const standards = process.env['FULL_SWEEP'] ? (['iec', 'nec'] as const) : (['iec'] as const);
	const sweptSystems = process.env['FULL_SWEEP'] ? systems : systems.slice(0, 1);

	it.each(brands)('%s builds without safety issues', async (brand) => {
		for (const systemVoltage of [12, 24, 48] as const) {
			for (const chemistry of chemistries) {
				for (const standard of standards) {
					for (const system of sweptSystems) {
						const label = `${systemVoltage} V ${chemistry} ${standard} ${system.capacityAh} Ah`;
						const { doc } = await generateSystem({ ...system, systemVoltage, chemistry, standard, brand }, source);
						const safety = validateDiagram(doc).filter((issue) => issue.severity === 'safety');
						expect(safety.map((issue) => `${label}: ${issue.ruleId} ${issue.message}`)).toEqual([]);
					}
				}
			}
		}
	}, 300_000);
});

describe.each(systemReference.map((entry) => [JSON.stringify(entry.spec), entry] as const))('the extra fields of the build dialog: %s', (_, expected) => {
	const spec = { ...expected.spec, standard: 'iec' } as SystemSpec;

	it('builds the same system', async () => {
		const { doc, headline } = await generateSystem(spec, source);
		expect(headline).toBe(expected.headline);
		expect(doc.nodes.map((node) => node.componentId).sort()).toEqual(expected.parts);
		expect(doc.wires).toHaveLength(expected.wires);
	});
});

describe('choosing parts', () => {
	const spec: SystemSpec = { systemVoltage: 12, chemistry: 'lithium', capacityAh: 200, inverterW: 2000, solarW: 400, alternator: true, shore: true, loads: 'typical', brand: 'generic', standard: 'iec' };

	it('lists what suits a system, and fits one when chosen', async () => {
		const alternatives = await listPartAlternatives(spec, source);
		const inverter = alternatives.inverter.find((part) => part.meets && !part.chosen);
		expect(inverter).toBeDefined();
		const { doc } = await generateSystem({ ...spec, pins: { inverter: { componentId: inverter?.componentId as string, modelId: inverter?.modelId as string } } }, source);
		expect(doc.nodes.some((node) => node.modelId === inverter?.modelId)).toBe(true);
		expect(validateDiagram(doc).filter((issue) => issue.severity === 'safety')).toEqual([]);
	});

	it('explains a chosen part that does not fit', async () => {
		const alternatives = await listPartAlternatives({ ...spec, acVoltage: 120 }, source);
		const small = alternatives.mppt[0];
		const result = await generateSystem({ ...spec, solarW: 3000, pins: { mppt: { componentId: small?.componentId as string, modelId: small?.modelId as string } } }, source);
		expect(result.advisories.join(' ')).toMatch(/you chose/);
	});
});

describe('generateSystem', () => {
	it('bundles runs of wires on a larger system', async () => {
		const { doc } = await generateSystem(
			{ systemVoltage: 12, chemistry: 'lithium', capacityAh: 200, inverterW: 2000, solarW: 400, alternator: true, shore: true, loads: 'typical', brand: 'generic', standard: 'iec' },
			source
		);
		const bundles = new Set(doc.wires.flatMap((wire) => (wire.bundleId ? [wire.bundleId] : [])));
		expect(bundles.size).toBeGreaterThan(0);
	});

	const spec: SystemSpec = {
		systemVoltage: 12,
		chemistry: 'lithium',
		capacityAh: 100,
		alternator: false,
		shore: false,
		loads: 'light',
		brand: 'generic',
		standard: 'iec'
	};

	it('reports a spec the engine refuses', async () => {
		await expect(generateSystem({ ...spec, capacityAh: 0 }, source)).rejects.toThrow();
	});

	it('explains compromises in plain words', async () => {
		const result = await generateSystem(
			{ ...spec, capacityAh: 600, inverterW: 3000, solarW: 1200, alternator: true, shore: true, loads: 'heavy' },
			source
		);
		expect(result.advisories.join(' ')).toContain('largest one');
	});

	it('uses the mains voltage of the chosen standard', async () => {
		const result = await generateSystem({ ...spec, inverterW: 1000, shore: true, standard: 'nec' }, source);
		expect(result.doc.settings?.installationStandard).toBe('nec');
		expect(validateDiagram(result.doc).filter((issue) => issue.severity === 'safety')).toEqual([]);
	});
});

describe('choosing parts', () => {
	const wideIndex = readJson<Record<string, string>>('data/design-wide/index.json');
	const wideSource: GeneratorSource = {
		...source,
		loadWideDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design-wide/${wideIndex[`${brand}-${chemistry}-${acVoltage}-${systemVoltage}`]}.json`)
	};

	it.each(alternativesReference.map((entry) => [entry.headline, entry] as const))('%s offers the same cross-brand parts', async (_, expected) => {
		const lists = await listPartAlternatives({ ...expected.spec, standard: 'iec', acVoltage: 230 } as SystemSpec, wideSource);
		for (const [role, parts] of Object.entries(expected.lists)) {
			const ids = (list: { componentId: string; modelId: string }[]) => list.map((part) => `${part.componentId}/${part.modelId}`);
			expect(ids(lists[role as keyof typeof lists])).toEqual(ids(parts));
		}
	});

	it('fits a part chosen from another brand', async () => {
		const [spec] = alternativesReference.filter((entry) => entry.spec.brand === 'generic' && entry.spec.solarW);
		const other = spec?.lists.mppt.find((part) => part.brand === 'victron' && !part.inBasePool && part.meets);
		expect(other).toBeTruthy();
		const pin = { componentId: (other as { componentId: string }).componentId, modelId: (other as { modelId: string }).modelId };
		const { plan } = await generateSystem({ ...spec?.spec, standard: 'iec', acVoltage: 230, pins: { mppt: pin } } as SystemSpec, wideSource);
		const fitted = plan.netlist.instances.find((instance) => instance.role === 'mppt');
		expect([fitted?.componentId, fitted?.modelId]).toEqual([pin.componentId, pin.modelId]);
	});
});
