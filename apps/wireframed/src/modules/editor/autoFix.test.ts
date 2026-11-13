import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram';
import { validateDiagram, type AutoFix, type DiagramIssue } from '@/modules/engine';
import { generateSystem, type DesignData, type GeneratorSource } from '@/modules/generator';
import { applyAutoFix } from './autoFix';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const manual = (rating: number) => ({ ratedCurrent: rating, calculatedMin: 0, source: 'Manual entry', wasAutoSized: false, userOverride: true });

function libraryFor(doc: DiagramDoc, fix: AutoFix): ComponentLibrary | null {
	if (fix.type !== 'set-fuse-rating') return null;
	const node = doc.nodes.find((candidate) => candidate.id === fix.nodeId);
	return node?.hasModels ? readJson<ComponentLibrary>(`data/models/${node.componentId}.json`) : null;
}

function stillThere(doc: DiagramDoc, issue: DiagramIssue): DiagramIssue | undefined {
	return validateDiagram(doc).find((candidate) => candidate.instanceKey === issue.instanceKey);
}

// A running system with one thing at a time set wrong, each of which the engine knows how to fix.
const VARIANTS: Record<string, (doc: DiagramDoc) => DiagramDoc> = {
	'wires set too thin': (doc) => ({ ...doc, wires: doc.wires.map((wire) => ({ ...wire, wireSize: 0.5, isAutoSized: false })) }),
	'wires with no size': (doc) => ({ ...doc, wires: doc.wires.map(({ wireSize: _size, isAutoSized: _auto, ...wire }) => wire) }),
	'fuses a size too big': (doc) => ({
		...doc,
		nodes: doc.nodes.map((node) => ({
			...node,
			modelProperties: node.modelProperties?.map((property) => {
				if (property.id !== 'rated-current') return property;
				const doubled = Number.parseFloat(property.value) * 2;
				return { ...property, value: `${doubled} A`, calculationInfo: manual(doubled) };
			})
		}))
	}),
	'board fuses far too big': (doc) => ({
		...doc,
		nodes: doc.nodes.map((node) =>
			Array.isArray(node.data['fuses'])
				? { ...node, data: { ...node.data, fuses: (node.data['fuses'] as object[]).map((fuse) => ({ ...fuse, amp: '500', calculationInfo: manual(500) })) } }
				: node
		)
	}),
	'main fuse too small': (doc) => {
		const mainFuse = doc.nodes.find((node) => node.type === 'fuse' && doc.wires.some((wire) => [wire.sourceNodeId, wire.targetNodeId].includes(node.id) && doc.nodes.find((other) => other.type === 'battery' && [wire.sourceNodeId, wire.targetNodeId].includes(other.id))));
		return {
			...doc,
			nodes: doc.nodes.map((node) =>
				node.id === mainFuse?.id
					? { ...node, modelProperties: node.modelProperties?.map((property) => (property.id === 'rated-current' ? { ...property, value: '10 A', calculationInfo: manual(10) } : property)) }
					: node
			)
		};
	},
	'as generated': (doc) => doc
};

describe('fix it for me', () => {
	it('clears every issue the engine offers to fix, and covers every kind of fix', async () => {
		const kinds = new Set<string>();
		const unfixed: string[] = [];
		for (const standard of ['iec', 'nec'] as const) {
			const { doc: base } = await generateSystem(
				{ systemVoltage: 12, chemistry: 'lithium', capacityAh: 400, inverterW: 3000, solarW: 800, alternator: true, shore: true, loads: 'heavy', brand: 'generic', standard },
				source
			);
			for (const [name, make] of Object.entries(VARIANTS)) {
				const doc = make(base);
				for (const issue of validateDiagram(doc)) {
					const fix: AutoFix | undefined = issue.autoFix ?? (issue.strandStepper ? { type: 'set-parallel-strand-count', wireId: issue.strandStepper.wireId, count: issue.strandStepper.suggestedCount } : undefined);
					if (!fix) continue;
					kinds.add(fix.type);
					const fixed = applyAutoFix(doc, fix, libraryFor(doc, fix));
					const left = stillThere(fixed, issue);
					if (left) unfixed.push(`${standard} ${name}: ${issue.ruleId} ${fix.type} -> ${left.message}`);
				}
			}
		}
		expect(unfixed).toEqual([]);
		expect([...kinds].sort()).toEqual(['set-distributor-fuse', 'set-fuse-rating', 'set-node-property', 'set-parallel-strand-count', 'set-wire-size', 'set-wire-sizes']);
	}, 180_000);

	it('fits the smallest fuse model that reaches the rating', () => {
		const doc: DiagramDoc = {
			version: 1,
			wires: [],
			nodes: [
				{
					id: 'fuse',
					componentId: 'x',
					type: 'fuse',
					label: 'Fuse',
					brand: 'generic',
					hasModels: true,
					shape: null,
					x: 10,
					y: 20,
					width: 40,
					height: 40,
					ports: [],
					data: {},
					modelId: 'a50',
					modelProperties: [{ id: 'rated-current', name: 'Rated Current', value: '50 A', visible: true }]
				}
			]
		};
		const model = (id: string, amps: number, series: string) => ({ id, name: id, series, properties: [{ id: 'rated-current', name: 'Rated Current', value: `${amps} A`, visible: true }] });
		const library: ComponentLibrary = { componentId: 'x', brand: 'generic', title: 'Fuse', description: '', models: [model('a50', 50, 'a'), model('b100', 100, 'b'), model('a100', 100, 'a'), model('a200', 200, 'a')] };
		const fixed = applyAutoFix(doc, { type: 'set-fuse-rating', nodeId: 'fuse', rating: 80 }, library).nodes[0];
		expect(fixed?.modelId).toBe('a100');
		expect(fixed?.modelProperties?.find((property) => property.id === 'rated-current')?.value).toBe('100A');
		expect(fixed?.x).toBe(10);

		const over = applyAutoFix(doc, { type: 'set-fuse-rating', nodeId: 'fuse', rating: 500 }, library).nodes[0];
		expect(over?.modelId).toBeUndefined();
		expect(over?.modelProperties?.find((property) => property.id === 'rated-current')?.value).toBe('500A');
		expect(over?.data['modelWarning']).toContain('largest catalogued is 200 A');
	});

	it('marks a wire it sized by hand only when told the size is owned', () => {
		const wire = { id: 'w', sourceNodeId: 'a', sourcePortId: 'p', targetNodeId: 'b', targetPortId: 'q', midpoints: [], routingMode: 'auto' as const };
		const doc: DiagramDoc = { version: 1, nodes: [], wires: [wire] };
		expect(applyAutoFix(doc, { type: 'set-wire-size', wireIds: ['w'], mm2: 16, owned: true }).wires[0]).toMatchObject({ wireSize: 16, isAutoSized: false });
		expect(applyAutoFix(doc, { type: 'set-wire-size', wireIds: ['w'], mm2: 16 }).wires[0]).toMatchObject({ wireSize: 16, isAutoSized: true });
		expect(applyAutoFix(doc, { type: 'set-wire-sizes', fixes: [{ wireId: 'w', mm2: 4 }] }).wires[0]).toMatchObject({ wireSize: 4, isAutoSized: true });
	});

	it('writes a size in the unit the diagram works in', () => {
		const wire = { id: 'w', sourceNodeId: 'a', sourcePortId: 'p', targetNodeId: 'b', targetPortId: 'q', midpoints: [], routingMode: 'auto' as const };
		const onNec: DiagramDoc = { version: 1, nodes: [], wires: [wire], settings: { installationStandard: 'nec' } };
		const fixed = applyAutoFix(onNec, { type: 'set-wire-size', wireIds: ['w'], mm2: 1, owned: true }).wires[0];
		expect(fixed?.wireSizeUnit).toBe('AWG');
		expect(fixed?.wireSize).toBeGreaterThanOrEqual(1);
		expect(applyAutoFix({ ...onNec, settings: { installationStandard: 'iec' } }, { type: 'set-wire-size', wireIds: ['w'], mm2: 1 }).wires[0]).toMatchObject({ wireSize: 1, wireSizeUnit: 'mm2' });
	});
});
