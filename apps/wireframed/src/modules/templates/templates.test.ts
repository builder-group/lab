import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { validateDiagram } from '@/modules/engine';
import type { DesignData, GeneratorSource } from '@/modules/generator/index';
import { buildTemplate, GENERATED_NOTICE, templateDifferences, type GeneratedFacts } from './build';
import { filterTemplates, NO_FILTERS, specsFor, systemSpecFor, TEMPLATES, WIZARD_COPY } from './catalog';
import { recommendTemplates, type WizardAnswers } from './wizard';
import reference from './wizard-cases.json';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};

const byId = (id: string) => {
	const template = TEMPLATES.find((candidate) => candidate.id === id);
	if (!template) throw new Error(`No template ${id}`);
	return template;
};

describe('catalogue', () => {
	it('has all 18 templates with their metadata', () => {
		expect(TEMPLATES).toHaveLength(18);
		for (const template of TEMPLATES) {
			expect(template.name).toBeTruthy();
			expect(template.description).toBeTruthy();
			expect(template.chargingSources.length).toBeGreaterThan(0);
			expect(template.variants.length).toBeGreaterThan(0);
		}
	});

	it('leaves out preview images and body keys', () => {
		const text = JSON.stringify(TEMPLATES);
		expect(text).not.toContain('previewImage');
		expect(text).not.toContain('bodyKey');
		expect(text).not.toContain('estimatedCost');
	});

	it('filters by complexity, architecture, voltage and every ticked source', () => {
		expect(filterTemplates(TEMPLATES, NO_FILTERS)).toHaveLength(18);
		expect(filterTemplates(TEMPLATES, { ...NO_FILTERS, voltage: '24V' }).map((template) => template.id)).toEqual(['the-high-voltage-control-freak-victron', 'the-one-box-wonder-victron']);
		expect(filterTemplates(TEMPLATES, { ...NO_FILTERS, complexity: 'Ultra-Basic' })).toHaveLength(3);
		expect(filterTemplates(TEMPLATES, { ...NO_FILTERS, architecture: 'DC Only', chargingSources: ['shore', 'solar'] }).map((template) => template.id)).toEqual(['the-dc-fanatic']);
	});

	it('reads a variant spec over the template spec', () => {
		const template = byId('the-sunburnt-optimist');
		expect(specsFor(template, 'generic').batteryCapacity).toBe('100Ah AGM');
		expect(specsFor(template, 'victron').batteryCapacity).toBe('100Ah Lithium');
		expect(systemSpecFor(template, 'victron')).toMatchObject({ chemistry: 'lithium', capacityAh: 100, solarW: 200, alternator: false, shore: false, brand: 'victron' });
		expect(systemSpecFor(byId('the-comfortable-nomad'), 'victron').inverterW).toBe(2400);
		expect(systemSpecFor(byId('the-one-box-wonder-victron'), 'victron')).toMatchObject({ systemVoltage: 24, capacityAh: 200, solarW: 600, inverterW: 2400, shore: true, alternator: true });
	});
});

describe('wizard scoring', () => {
	it.each(reference.map((entry, index) => [index, entry] as const))('gives the expected results for answer set %i', (_, entry) => {
		const results = recommendTemplates(entry.answers as WizardAnswers, TEMPLATES);
		expect(results.map((result) => [result.template.id, result.score, result.matchReasons])).toEqual(entry.results);
	});

	it('has words for every reason it can give', () => {
		for (const entry of reference) {
			for (const [, , reasons] of entry.results as [string, number, string[]][]) {
				for (const reason of reasons) expect(WIZARD_COPY[reason]).toBeTruthy();
			}
		}
	});
});

describe('built from the spec', () => {
	const cases = TEMPLATES.flatMap((template) => template.variants.map((variant) => [`${template.id} (${variant.brand})`, template, variant.brand] as const));

	it.each(cases)('%s has no safety issues', async (_, template, brand) => {
		const built = await buildTemplate(template, brand, source);
		const safety = validateDiagram(built.doc).filter((issue) => issue.severity === 'safety');
		expect(safety.map((issue) => `${issue.ruleId}: ${issue.message}`)).toEqual([]);
		expect(built.facts.safetyIssues).toBe(0);
		expect(built.doc.nodes.length).toBeGreaterThan(0);
	});

	it('says how the result was made, in the notes on the diagram', async () => {
		const built = await buildTemplate(byId('the-bare-minimum'), 'generic', source);
		expect(built.doc.notes?.[0]).toBe(GENERATED_NOTICE);
		expect(built.doc.notes?.some((note) => note.includes('VSR'))).toBe(true);
	});

	it('reports figures from what was generated', async () => {
		const built = await buildTemplate(byId('elvis-doesnt-compromise'), 'victron', source);
		expect(built.facts.batteryAh).toBe(800);
		expect(built.facts.partCount).toBe(built.doc.nodes.length);
		expect(built.facts.wireCount).toBe(built.doc.wires.length);
		expect(built.facts.cost.gbp).toBeGreaterThan(0);
		expect(built.differences).toContain('Battery: the spec says 660 Ah. This has 800 Ah.');
	});

	it('is honest that One-Box Wonder comes out as separate parts', async () => {
		const built = await buildTemplate(byId('the-one-box-wonder-victron'), 'victron', source);
		expect(built.differences[0]).toContain('separate parts');
		expect(built.doc.nodes.some((node) => node.componentId === 'victron-multiplus-ii')).toBe(true);
		expect(built.doc.nodes.some((node) => node.componentId.includes('easysolar'))).toBe(false);
	});
});

describe('differences', () => {
	const facts: GeneratedFacts = {
		batteryAh: 200,
		batteryCount: 1,
		solarW: 200,
		inverterW: 960,
		inverterCharger: true,
		dcdcA: 30,
		mainsChargerA: null,
		partCount: 10,
		wireCount: 10,
		safetyIssues: 0,
		cost: { gbp: 1, usd: 1, eur: 1 }
	};

	it('stays quiet when the spec was met', () => {
		const template = byId('the-caravanner');
		const specs = { ...template.specs, shoreCharger: 'Built-in', batteryCapacity: '200Ah AGM', inverterSize: '960W' };
		expect(templateDifferences(template, specs, facts)).toEqual([]);
	});

	it('notes a separate charger that became an inverter-charger', () => {
		const template = byId('the-caravanner');
		expect(templateDifferences(template, specsFor(template, 'generic'), facts)).toEqual(['Shore charging: the spec has a separate 30 A mains charger. This charges through a combined inverter-charger instead.']);
	});
});
