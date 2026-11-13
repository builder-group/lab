import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import reference from '@/modules/editor/panel-view-cases.json';
import { viewportFlight } from '@/modules/editor/viewportFlight';
import type { DesignData, GeneratorSource, SystemSpec } from '../index';
import { generateSystem } from '../index';
import { dimmedOutside, framingHold, framingQueue, questionScope, revealFade, revealSchedule, scopeBounds, scopeNodeIds } from './framing';
import type { Question } from './session';

const publicDir = path.resolve(import.meta.dirname, '../../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};
const zoned = (spec: unknown) => generateSystem({ ...(spec as SystemSpec), standard: 'iec' }, source, undefined, { zones: true });
const nameOf = (item: { componentId: string; autoZone: unknown }) => `${item.componentId}|${String(item.autoZone)}`;
const placeOf = (node: { componentId: string; type: string; data: Record<string, unknown> }) => ({ componentId: node.componentId || node.type, autoZone: node.data['autoZone'] ?? null });

describe('each question frames its part of the drawing', { timeout: 60000 }, () => {
	it.each(reference.framing.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
		const { doc } = await zoned(item.spec);
		for (const want of item.scopes) {
			const scope = questionScope(want.question as Question, want.list, want.focused);
			expect(scope).toEqual(want.scope);
			const covered = scopeNodeIds(doc.nodes, scope);
			expect(doc.nodes.filter((node) => covered.has(node.id)).map(placeOf).map(nameOf).sort()).toEqual(want.covered.map(nameOf).sort());
			expect(dimmedOutside(doc.nodes, covered).size).toBe(want.dimmed);
			const box = scopeBounds(doc.nodes, covered);
			const whole = scopeBounds(doc.nodes, new Set(doc.nodes.map((node) => node.id)));
			const nearly = (value: number) => Math.round(value * 1e6) / 1e6;
			const rounded = (rect: { x: number; y: number; width: number; height: number } | null) => rect && { x: nearly(rect.x), y: nearly(rect.y), width: nearly(rect.width), height: nearly(rect.height) };
			expect(rounded(box ? { ...box, x: box.x - (whole?.x ?? 0), y: box.y - (whole?.y ?? 0) } : null)).toEqual(rounded(want.box));
		}
	});
});

describe('a first build fades in on time', { timeout: 60000 }, () => {
	it.each(reference.framing.map((item) => [item.name, item] as const))('%s', async (_name, item) => {
		const { doc } = await zoned(item.spec);
		const schedule = revealSchedule(doc.nodes, doc.wires);
		expect(schedule.total).toBe(item.reveal.total);
		const counted = (list: string[]) => [...list].sort();
		expect(counted(doc.nodes.map((node) => `${nameOf(placeOf(node))} ${schedule.node.get(node.id)}`))).toEqual(counted(item.reveal.nodes.map((node) => `${nameOf(node)} ${node.delay}`)));
		const byId = new Map(doc.nodes.map((node) => [node.id, node]));
		const end = (id: string) => nameOf(placeOf(byId.get(id) as (typeof doc.nodes)[number]));
		expect(counted(doc.wires.map((wire) => `${end(wire.sourceNodeId)} ${end(wire.targetNodeId)} ${schedule.wire.get(wire.id)}`))).toEqual(counted(item.reveal.wires.map((wire) => `${nameOf(wire.from)} ${nameOf(wire.to)} ${wire.delay}`)));
	});

	it.each(reference.fades.map((item) => [`${item.delay} after ${item.elapsed}`, item] as const))('fade %s', (_name, item) => {
		expect(revealFade(item.delay, item.elapsed)).toBe(item.fade);
	});

	it('waits out the reveal and a rest before moving the view', () => {
		expect(framingHold(1000, false)).toBe(1900);
		expect(framingHold(1000, true)).toBe(900);
		expect(framingHold(-5, false)).toBe(900);
	});
});

describe('the view waits for the reveal', () => {
	const fakeTimers = () => {
		const queue = new Map<number, () => void>();
		let next = 1;
		return {
			timers: { set: (run: () => void) => (queue.set(next, run), next++), clear: (id: number) => void queue.delete(id) },
			fire: () => {
				const run = [...queue.values()][0];
				queue.clear();
				run?.();
			}
		};
	};

	it('delivers the latest scope offered while it waits', () => {
		const { timers, fire } = fakeTimers();
		const got: string[] = [];
		const queue = framingQueue<string>((value) => got.push(value), timers);
		expect(queue.offer('early')).toBe(false);
		queue.start(100, 'first');
		expect(queue.offer('second')).toBe(true);
		fire();
		expect(got).toEqual(['second']);
		expect(queue.offer('later')).toBe(false);
	});

	it('forgets what it held when told there is nothing to frame', () => {
		const { timers, fire } = fakeTimers();
		const got: string[] = [];
		const queue = framingQueue<string>((value) => got.push(value), timers);
		queue.start(100, 'first');
		expect(queue.offer(null)).toBe(false);
		fire();
		expect(got).toEqual([]);
	});
});

describe('a view flies', () => {
	it.each(reference.flights.map((item, index) => [index, item] as const))('%i', (_index, item) => {
		let time = 0;
		let queued: (() => void) | null = null;
		const views: { x: number; y: number; scale: number }[] = [];
		const flight = viewportFlight({
			apply: (view) => views.push(view),
			durationMs: 300,
			isStill: () => false,
			raf: (run) => ((queued = run), 1),
			caf: () => (queued = null),
			now: () => time
		});
		const asView = ({ x, y, zoom }: { x: number; y: number; zoom: number }) => ({ x, y, scale: zoom });
		flight.fly(asView(item.from), asView(item.to), item.pivot);
		for (const at of item.frames) {
			time = at;
			const run = queued as (() => void) | null;
			queued = null;
			run?.();
		}
		expect(views).toEqual(item.views.map(asView));
	});

	it('jumps for someone who asked for less motion', () => {
		const views: unknown[] = [];
		const flight = viewportFlight({ apply: (view) => views.push(view), isStill: () => true });
		const to = { x: 1, y: 2, scale: 3 };
		flight.fly({ x: 0, y: 0, scale: 1 }, to, { x: 0, y: 0 });
		expect(views).toEqual([to]);
	});
});
