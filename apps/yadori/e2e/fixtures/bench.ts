import type { Page } from '@playwright/test';
import type { TCore } from '../../src/environment/core';

/**
 * A made-up pack and project for driving the panels: parts with prices, drawings, sources and unknowns, on one canvas.
 * Its kinds have no analysis module, so the real analysis answers "not verified" for them. An invented domain must work.
 */

const SOURCE: TCore.Source = { title: 'Bench datasheet 2026', link: 'https://example.com/datasheet', date: '2026-01-10', access: 'public' };

type TPartOverrides = Partial<TCore.PartDefinition>;

export function benchPart(id: string, name: string, overrides: TPartOverrides = {}): TCore.PartDefinition {
	return { id, name, brand: null, model: null, category: null, links: [], unit: 'piece', body: null, art: null, image: null, referenceImage: null, ports: [], behaviours: [], material: null, price: null, priceHistory: [], sources: { sheet: SOURCE }, ...overrides };
}

function size(width: number, height: number, depth: number | null = null): TCore.Body {
	const fact = (value: number): TCore.KnownFact<number> => ({ value, unit: 'mm', source: 'sheet' });
	return { width: fact(width), height: fact(height), depth: depth != null ? fact(depth) : null };
}

function price(amount: number, currency = 'EUR'): TCore.Price {
	return { amount, currency, date: '2026-02-01', link: 'https://example.com/shop' };
}

function art(width: number, height: number, tone: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(width)} ${String(height)}"><rect id="body" width="${String(width)}" height="${String(height)}" rx="4" fill="${tone}"/><rect id="plate" x="${String(width * 0.1)}" y="${String(height * 0.15)}" width="${String(width * 0.5)}" height="${String(height * 0.3)}" fill="#f7f7f5"/><g id="terminals" fill="#d6d6d2"><circle cx="${String(width * 0.25)}" cy="${String(height * 0.8)}" r="${String(height * 0.07)}"/><circle cx="${String(width * 0.5)}" cy="${String(height * 0.8)}" r="${String(height * 0.07)}"/><circle cx="${String(width * 0.75)}" cy="${String(height * 0.8)}" r="${String(height * 0.07)}"/></g></svg>`;
}

const inOut: TCore.Port[] = [
	{ id: 'in', name: 'In', kind: 'bench-line', x: 10, y: 10 },
	{ id: 'out', name: 'Out', kind: 'bench-line', x: 30, y: 10 }
];
const hose: TCore.Port[] = [{ id: 'water', name: 'Water', kind: 'bench-hose', x: 10, y: 10 }];

const parts: TCore.PartDefinition[] = [
	benchPart('battery', 'Storage block 200', {
		category: 'power',
		brand: 'Bench',
		model: 'SB-200',
		body: size(320, 210, 220),
		art: 'art/battery.svg',
		referenceImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAMCAIAAADkharWAAAAZElEQVR4nJXLNwqFABBF0bcwa1diJwhizumbA34U12s3TOEUA6e8F8+9qeD6zyo4j0EF+9oRw7Q+8QbLVBNp4A3GviDSwBv82pRIA2/QVBGRBt6gzH0iDbxBlrgqiENHBYFnq7wGFQW4n1QSjQAAAABJRU5ErkJggg==',
		price: price(649),
		ports: inOut,
		links: [{ title: 'Datasheet', url: 'https://example.com/datasheet' }],
		behaviours: [
			{
				type: 'bench-store',
				facts: {
					capacity: { value: 200, unit: 'Ah', source: 'sheet' },
					weight: null
				}
			}
		],
		priceHistory: [
			{ amount: 699, currency: 'EUR', date: '2026-01-05', seller: 'Bench shop', link: null, recordedBy: 'agent' },
			{ amount: 672, currency: 'EUR', date: '2026-02-01', seller: 'Bench shop', link: null, recordedBy: 'agent' },
			{ amount: 681, currency: 'EUR', date: '2026-03-10', seller: 'Other shop', link: null, recordedBy: 'agent' },
			{ amount: 649, currency: 'EUR', date: '2026-04-20', seller: 'Bench shop', link: null, recordedBy: 'agent' }
		]
	}),
	benchPart('inverter', 'Inverter 3000', { category: 'power', brand: 'Bench', body: size(362, 258, 218), art: 'art/inverter.svg', price: price(1289), ports: inOut, behaviours: [{ type: 'bench-load', facts: { power: { value: 3000, unit: 'W', source: 'sheet' } } }] }),
	benchPart('converter', 'Converter 24/12', { category: 'power', body: size(130, 100, 54), art: 'art/converter.svg', price: price(214), ports: inOut, behaviours: [{ type: 'bench-load', facts: {} }] }),
	benchPart('fuse-holder', 'Fuse holder', { category: 'power', body: size(60, 30), price: price(11.5), ports: inOut, behaviours: [{ type: 'bench-load', facts: {} }] }),
	benchPart('monitor', 'Monitor unit', { category: 'power', body: size(78, 154), art: 'art/converter.svg', price: price(289), ports: inOut }),
	benchPart('panel', 'Solar panel 200', { category: 'power', ports: inOut, art: 'art/panel.svg' }),
	benchPart('pump', 'Pressure pump', { category: 'water', body: size(200, 120), art: 'art/pump.svg', price: price(118), ports: hose, behaviours: [{ type: 'bench-load', facts: { flow: { value: 11, unit: 'L/min', source: 'sheet' } } }] }),
	benchPart('tank', 'Fresh tank', { category: 'water', ports: hose }),
	benchPart('filter', 'Spin-down filter', { category: 'water', body: size(80, 180), art: 'art/valve.svg', price: price(64), ports: hose }),
	benchPart('valve', 'Three-way valve', { category: 'water', body: size(60, 60), art: 'art/valve.svg', price: price(23.9, 'USD'), ports: hose }),
	benchPart('mat', 'Insulation mat', { category: 'insulation', unit: 'm2', price: price(18) }),
	benchPart('damping', 'Sound damping', { category: 'insulation', unit: 'kg', price: price(45) }),
	benchPart('cable-70', 'Cable 70 mm², red', {
		category: 'cable',
		price: price(88),
		material: { kind: 'cable', rollLengths: [10], facts: { crossSection: { value: 70, unit: 'mm2', source: 'sheet' } } }
	}),
	benchPart('hose-13', 'Hose 13 mm', {
		category: 'hose',
		price: price(24),
		material: { kind: 'hose', rollLengths: [10], facts: { innerDiameter: { value: 13, unit: 'mm', source: 'sheet' } } }
	}),
	benchPart('gland', 'Cable gland', { category: 'power', price: price(2.4) })
];

const VOLTAGE_DROP = `---
id: voltage-drop
title: Voltage drop
summary: Every cable loses a little voltage.
group: Cables
related:
  - not-verified
placeholders:
  current:
    label: Current
    value: 3
    unit: A
    working: I, pump datasheet
  length:
    label: One-way length
    value: 2
    unit: m
    working: L, run, confirmed
sources:
  - title: A bench article on voltage drop
    publisher: Bench press
    link: https://example.com/source
    date: "2026"
    access: public
    reading: read-part
---

# Voltage drop

A circuit carries {{current}} over {{length}}.

\`\`\`formula
ΔV = I × 2 × L × r
\`\`\`

See [what not verified means](guide:not-verified).
`;

const NOT_VERIFIED = `---
id: not-verified
title: Not verified
summary: The check could not run.
group: How checks work
related: []
sources: []
---

# Not verified

A check marked not verified could not run. It is not a pass.
`;

export function benchPack(artOverride: Record<string, string> = {}): TCore.Pack {
	return {
		manifest: { format: 'yadori.pack/1', id: 'bench', version: '1.0.0', name: 'Bench pack', licence: 'CC-BY-4.0', requires: [] },
		domains: [{ id: 'bench', name: 'Bench', analysis: null, conditions: [{ id: 'ambient', name: 'Temperature', unit: 'degC', assumed: null, input: 'number', isProjectWide: false, options: [] }] }],
		portKinds: [
			{ id: 'bench-line', name: 'Bench line', domain: 'bench', connectsTo: ['bench-line'] },
			{ id: 'bench-hose', name: 'Bench hose', domain: 'bench', connectsTo: ['bench-hose'] }
		],
		parts,
		tables: [],
		rules: [],
		art: {
			'art/battery.svg': art(320, 210, '#4a4a47'),
			'art/inverter.svg': art(362, 258, '#3e5c8a'),
			'art/converter.svg': art(130, 100, '#ecece8'),
			'art/panel.svg': art(160, 100, '#2f2f2d'),
			'art/pump.svg': art(200, 120, '#4a4a47'),
			'art/valve.svg': art(60, 60, '#d9b45b'),
			...artOverride
		},
		guide: {
			'guide/voltage-drop.md': VOLTAGE_DROP,
			'guide/not-verified.md': NOT_VERIFIED
		}
	};
}

/** Puts the bench pack in the catalog and builds the project: placed parts, a list-only part, drawn and undecided runs */
export async function seedBench(page: Page, artOverride: Record<string, string> = {}): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori != null);
	// The bundled packs load once, and would replace what's set here if they finished later. An invented domain stands alone.
	await page.waitForFunction(() => window.__yadori.catalog().length > 0);
	await page.evaluate((packText) => {
		const hook = window.__yadori;
		const pack = JSON.parse(packText) as TCore.Pack;
		hook.setPacks([pack]);
		const canvasId = hook.document().canvases[0]?.id;
		if (canvasId == null) {
			throw new Error('No canvas');
		}
		const origin = { packId: pack.manifest.id, version: pack.manifest.version };
		const definition = (id: string) => {
			const part = pack.parts.find((candidate) => candidate.id === id);
			if (part == null) {
				throw new Error(`No part ${id}`);
			}
			return part;
		};
		const add = (id: string, extraQuantity = 0) => ({ name: 'part.add', input: { id, definition: definition(id), origin, extraQuantity } });
		const place = (id: string, partId: string, x: number, y: number) => ({ name: 'placement.add', input: { id, canvasId, partId, x, y } });
		const [isOk, error] = hook.runAll([
			{ name: 'frame.add', input: { id: 'wall', canvasId, name: 'Power wall', x: 0, y: 0, width: 4000, height: 3000, isRealSize: true } },
			add('battery'),
			add('inverter'),
			add('converter'),
			add('fuse-holder', 1),
			add('monitor', 1),
			add('panel', 2),
			add('pump'),
			add('tank'),
			add('filter'),
			add('valve', 2),
			add('mat', 12),
			add('damping', 4),
			add('cable-70'),
			add('hose-13'),
			add('gland', 6),
			place('b1', 'battery', 100, 100),
			place('b2', 'battery', 500, 100),
			place('i1', 'inverter', 100, 500),
			place('c1', 'converter', 600, 500),
			place('c2', 'converter', 800, 500),
			place('f1', 'fuse-holder', 1000, 100),
			place('f2', 'fuse-holder', 1100, 100),
			place('p1', 'pump', 1500, 800),
			place('t1', 'tank', 1800, 800),
			place('fl1', 'filter', 1500, 1200),
			{ name: 'part.setPurchaseStatus', input: { id: 'battery', status: 'bought' } },
			{ name: 'part.setPricePaid', input: { id: 'battery', pricePaid: { amount: 1298, currency: 'EUR' } } },
			{ name: 'part.setPurchaseStatus', input: { id: 'inverter', status: 'ordered' } },
			{ name: 'part.setPurchaseStatus', input: { id: 'pump', status: 'bought' } },
			{ name: 'part.setPricePaid', input: { id: 'pump', pricePaid: { amount: 118, currency: 'EUR' } } },
			{ name: 'part.setPurchaseStatus', input: { id: 'mat', status: 'bought' } },
			{ name: 'run.add', input: { id: 'r1', canvasId, materialId: 'cable-70', route: [{ x: 150, y: 150 }, { x: 150, y: 3000 }, { x: 3000, y: 3000 }], conductors: [{ a: { placementId: 'b1', portId: 'out' }, b: { placementId: 'i1', portId: 'in' } }] } },
			{ name: 'run.add', input: { id: 'r2', canvasId, materialId: 'cable-70', route: [{ x: 500, y: 150 }, { x: 3000, y: 150 }, { x: 3000, y: 2500 }], conductors: [{ a: { placementId: 'b2', portId: 'out' }, b: { placementId: 'c1', portId: 'in' } }] } },
			{ name: 'run.add', input: { id: 'r3', canvasId, materialId: 'cable-70', route: [{ x: 600, y: 500 }, { x: 3500, y: 500 }, { x: 3500, y: 3000 }], conductors: [{ a: { placementId: 'c1', portId: 'out' }, b: { placementId: 'c2', portId: 'in' } }] } },
			{ name: 'run.add', input: { id: 'r4', canvasId, materialId: 'hose-13', route: [{ x: 1500, y: 800 }, { x: 1800, y: 800 }], conductors: [{ a: { placementId: 'p1', portId: 'water' }, b: { placementId: 't1', portId: 'water' } }] } },
			{ name: 'run.confirmLength', input: { id: 'r4', metres: 2.5 } },
			{ name: 'run.add', input: { id: 'r5', canvasId, route: [{ x: 1000, y: 100 }, { x: 1100, y: 100 }], conductors: [{ a: { placementId: 'f1', portId: 'out' }, b: { placementId: 'f2', portId: 'in' } }] } },
			{ name: 'note.add', input: { id: 'n1', canvasId, x: 50, y: 50, text: 'Check clearance behind the wall' } }
		]);
		if (!isOk) {
			throw new Error(JSON.stringify(error));
		}
		window.__yadoriCanvas?.shell.unfoldAll();
	}, JSON.stringify(benchPack(artOverride)));
}

/** What the core sends for a check, with every layer filled in, added to the live analysis until the next edit */
export async function injectExplainedFindings(page: Page): Promise<void> {
	await page.evaluate(() => {
		const hook = window.__yadori;
		const analysis = hook.analysis();
		if (analysis == null) {
			throw new Error('No analysis');
		}
		const source = { title: 'Bench standard, section 4', link: 'https://example.com/standard', date: '2026-01-01', access: 'public', reading: 'read', kind: 'standard' };
		const working = {
			inputs: [
				{ name: 'L, run, confirmed', value: 5.4, unit: 'm' },
				{ name: 'I, pump datasheet', value: 10, unit: 'A' }
			],
			method: 'The largest size any test asks for wins.',
			formula: '2 · 5.4 · 10 · 0.0175 / 6 = 0.32 V',
			formulaId: 'voltage-drop',
			numbers: [{ name: 'Limit', value: 3, unit: '%' }],
			deciding: { name: 'Voltage drop', value: 2.6, unit: '%' },
			decidingTest: 'voltage-drop-target',
			assumptions: ['Copper at 20 °C']
		};
		const finding = (instanceKey: string, severity: string, title: string, extra: object) => ({
			ruleId: instanceKey,
			instanceKey,
			severity,
			title,
			summary: 'This 40 A fuse lets more through than the cable carries, so the cable could overheat before it blows.',
			working,
			source,
			guideId: 'voltage-drop',
			fix: null,
			placementIds: ['f1'],
			runIds: ['r5'],
			isDismissed: false,
			...extra
		});
		const next = {
			...analysis,
			flows: {
				...analysis.flows,
				devices: [
					{ placementId: 'p1', behaviourType: 'pump', state: 'off', control: 'on', hasActed: false },
					{ placementId: 'f1', behaviourType: 'breaker', state: 'tripped', control: 'open', hasActed: true },
					{ placementId: 'f2', behaviourType: 'fuse', state: 'blown', control: null, hasActed: true },
					{ placementId: 'b1', behaviourType: 'battery', state: 'connected', control: null, hasActed: false }
				],
				networks: [
					{ id: 'n1', domain: 'bench', status: 'not-converged', iterations: 200, assumptions: ['Source resistance unknown'], placementIds: ['b1', 'i1'] },
					{ id: 'n2', domain: 'bench', status: 'solved', iterations: 3, assumptions: [], placementIds: ['p1'] }
				]
			},
			notConnected: [
				{ placementId: 'p1', partName: 'Bench pump', isWholePart: false, ports: [{ portId: 'return', name: 'Return' }] },
				{ placementId: 'b2', partName: 'Storage block 200', isWholePart: true, ports: [{ portId: 'pos', name: 'Positive' }] }
			],
			notCovered: [
				{ id: 'gas', what: 'Gas installation', standard: 'DVGW G 607', domain: 'gas', guideId: null, source: null },
				{ id: 'mains', what: 'Mains wiring in the van', standard: 'DIN VDE 0100-721', domain: 'mains', guideId: null, source: null }
			],
			findings: [
				finding('bench.fuse', 'error', 'Fuse above cable rating', { fix: { label: 'Use cable 70 mm²', commands: [{ name: 'run.setMaterial', input: { id: 'r5', materialId: 'cable-70' } }] } }),
				finding('bench.drop', 'warning', 'Voltage drop near limit', { placementIds: ['p1'], runIds: ['r4'] }),
				...analysis.findings.filter((other) => !other.instanceKey.startsWith('bench.'))
			],
			suggestions: [
				{
					ruleId: 'bench.size',
					instanceKey: 'bench.size:r5',
					kind: 'cable-size',
					runId: 'r5',
					placementId: null,
					value: { value: 6, unit: 'mm2', source: null },
					summary: 'The cable is sized by the voltage drop at this length: 2.6% against a limit of 3%.',
					working,
					source,
					guideId: 'voltage-drop',
					fix: { label: 'Use cable 70 mm²', commands: [{ name: 'run.setMaterial', input: { id: 'r5', materialId: 'cable-70' } }] },
					isHandPicked: false,
					sizing: {
						status: 'suggested-with-assumptions',
						suggested: 6,
						minimumSize: 4,
						deciding: ['voltage-drop-target'],
						perTest: [
							{ test: 'current', size: 1.5, answer: 'sized' },
							{ test: 'coordination', size: 2.5, answer: 'sized' },
							{ test: 'voltage-drop-target', size: 6, answer: 'sized' },
							{ test: 'short-circuit', size: null, answer: 'not-verified' }
						],
						reason: null,
						parallel: 1,
						fuse: null,
						values: null,
						statuses: null,
						flags: [],
						assumptions: [],
						alternatives: [],
						options: [],
						guidance: [],
						notice: ''
					}
				}
			]
		};
		hook.setAnalysis(next as unknown as typeof analysis);
	});
}
