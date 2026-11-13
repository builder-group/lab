import type { Page } from '@playwright/test';
import type { TCore } from '../../src/environment/core';

function fact<T>(value: T, unit: string | null = null): TCore.KnownFact<T> {
	return { value, unit, source: null };
}

function port(id: string, kind: string, x: number, y: number, polarity?: string): TCore.Port {
	return { id, name: id, kind, x, y, facts: polarity != null ? { polarity: fact(polarity) } : {} };
}

function part(id: string, name: string, size: [number, number] | null, ports: TCore.Port[], extra: Partial<TCore.PartDefinition> = {}): TCore.PartDefinition {
	return {
		id,
		name,
		brand: null,
		model: null,
		category: null,
		links: [],
		unit: 'piece',
		body: size != null ? { width: fact(size[0], 'mm'), height: fact(size[1], 'mm'), depth: null } : null,
		art: null,
		image: null,
		referenceImage: null,
		ports,
		behaviours: [],
		material: null,
		price: null,
		priceHistory: [],
		sources: {},
		...extra
	};
}

/** Parts for canvas tests. The kinds are the bundled packs', plus one no pack knows, which connects only to itself. */
export const TEST_PARTS = {
	battery: part('test/battery', 'Battery', [300, 200], [port('positive', 'dc-power', 250, 0, 'positive'), port('negative', 'dc-power', 50, 0, 'negative')]),
	busbar: part('test/busbar', 'Busbar', [150, 40], [port('a', 'dc-power', 0, 20, 'positive'), port('b', 'dc-power', 150, 20, 'positive')]),
	fuse: part('test/fuse', 'Fuse', [40, 20], [port('in', 'dc-power', 0, 10, 'positive'), port('out', 'dc-power', 40, 10, 'positive')]),
	lamp: part('test/lamp', 'Lamp', [120, 60], [port('plus', 'dc-power', 0, 30, 'positive'), port('minus', 'dc-power', 120, 30, 'negative')]),
	pump: part('test/pump', 'Pump', [160, 100], [port('in', 'fresh-water', 0, 50), port('out', 'fresh-water', 160, 50), port('power', 'dc-power', 80, 0, 'positive')]),
	mystery: part('test/mystery', 'Mystery box', null, [port('one', 'dc-power', 0, 10), port('two', 'dc-power', 10, 10)]),
	cable: part('test/cable', 'Cable 6 mm², red', null, [], {
		unit: 'm',
		material: { kind: 'cable', rollLengths: [2], facts: { hue: fact(28), outerDiameter: fact(7, 'mm') } }
	}),
	hose: part('test/hose', 'Hose 12 mm', null, [], {
		unit: 'm',
		material: { kind: 'hose', rollLengths: [10], facts: { hue: fact(235), pattern: fact('hollow'), outerDiameter: fact(16, 'mm'), carries: fact(['fresh-water']) } }
	})
} as const;

export type TTestPartName = keyof typeof TEST_PARTS;

export interface TSeedPlacement {
	id: string;
	part: TTestPartName;
	x: number;
	y: number;
}

/** Opens the real app with a fresh project holding these parts, and frames the view at a known camera */
export async function openWith(page: Page, placements: TSeedPlacement[], camera = { x: 100, y: 100, zoom: 1 }): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori != null && window.__yadori.catalog().length > 0);
	await page.waitForFunction(() => (window as unknown as { __yadoriCanvas?: unknown }).__yadoriCanvas != null);
	await page.evaluate(
		({ parts, placements: seeds, camera: view }) => {
			const hook = window.__yadori;
			const canvasId = hook.document().canvases[0]?.id as string;
			const commands = Object.values(parts).map((definition) => ({ name: 'part.add', input: { id: definition.id, definition } }));
			for (const seed of seeds) {
				const definition = parts[seed.part] as { id: string };
				commands.push({ name: 'placement.add', input: { id: seed.id, canvasId, partId: definition.id, x: seed.x, y: seed.y } as never });
			}
			const [isOk, error] = hook.runAll(commands);
			if (!isOk) {
				throw new Error(JSON.stringify(error));
			}
			// These tests are about what's on the canvas, not about a project being started
			(window as unknown as { __yadoriCanvas: { shell: { unfoldAll: () => void }; setCamera: (camera: unknown) => void } }).__yadoriCanvas.shell.unfoldAll();
			(window as unknown as { __yadoriCanvas: { setCamera: (camera: unknown) => void } }).__yadoriCanvas.setCamera(view);
		},
		{ parts: JSON.parse(JSON.stringify(TEST_PARTS)) as Record<string, { id: string }>, placements, camera }
	);
	await page.waitForSelector('[data-testid=canvas]');
}

export interface TCanvasPage {
	/** A canvas point in millimetres to where it is on the page */
	screen: (x: number, y: number) => Promise<{ x: number; y: number }>;
	drag: (from: { x: number; y: number }, to: { x: number; y: number }, options?: { steps?: number; hold?: () => Promise<void> }) => Promise<void>;
}

export function canvasOn(page: Page): TCanvasPage {
	return {
		screen: async (x, y) => {
			const box = await page.getByTestId('canvas').boundingBox();
			const camera = await page.evaluate(() => (window as unknown as { __yadoriCanvas: { $camera: { value: { x: number; y: number; zoom: number } } } }).__yadoriCanvas.$camera.value);
			return { x: (box?.x ?? 0) + camera.x + x * camera.zoom, y: (box?.y ?? 0) + camera.y + y * camera.zoom };
		},
		drag: async (from, to, options = {}) => {
			await page.mouse.move(from.x, from.y);
			await page.mouse.down();
			await page.mouse.move(to.x, to.y, { steps: options.steps ?? 12 });
			await options.hold?.();
			await page.mouse.up();
		}
	};
}

/** The document as the app holds it */
export function documentOf(page: Page): Promise<TCore.Project> {
	return page.evaluate(() => window.__yadori.document());
}

export interface TCanvasState {
	selection: { kind: string; id: string }[];
	camera: { x: number; y: number; zoom: number };
	tool: string;
	gesture: string | null;
	held: string | null | undefined;
}

export function canvasState(page: Page): Promise<TCanvasState> {
	return page.evaluate(() => {
		const cx = (window as unknown as { __yadoriCanvas: { $selection: { value: unknown }; $camera: { value: unknown }; $tool: { value: unknown }; $gesture: { value: unknown }; $heldMaterial: { value: unknown } } }).__yadoriCanvas;
		return { selection: cx.$selection.value, camera: cx.$camera.value, tool: cx.$tool.value, gesture: cx.$gesture.value, held: cx.$heldMaterial.value } as TCanvasState;
	});
}
