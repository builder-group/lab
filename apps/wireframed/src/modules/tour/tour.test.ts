import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentLibrary, PaletteEntry } from '@/modules/catalog';
import { generateSystem, type DesignData, type GeneratorSource } from '@/modules/generator/index';
import type { DiagramDoc, DiagramWire } from '@/modules/diagram/types';
import { batteryFuseTarget, cableTarget, forgoTour, markDone, newTourRecord, nextTask, runMetres, clearTourOffer, isTourOffered, offerTourOn, offerTourOnFirstDiagram, readTourLevel, readTourRecord, TOUR_ORDER, writeTourLevel, writeTourRecord } from './tour';

const publicDir = path.resolve(import.meta.dirname, '../../../public');
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8')) as T;
const source: GeneratorSource = {
	loadPalette: async () => readJson<PaletteEntry[]>('data/palette.json'),
	loadLibrary: async (componentId) => readJson<ComponentLibrary>(`data/models/${componentId}.json`),
	loadDesignData: async (brand, chemistry, acVoltage, systemVoltage) => readJson<DesignData>(`data/design/${brand}-${chemistry}-${acVoltage}-${systemVoltage}.json`)
};
const base = { systemVoltage: 12, chemistry: 'lithium', capacityAh: 200, alternator: false, shore: false, loads: 'light', brand: 'generic', standard: 'iec' } as const;

function fakeStorage() {
	const items = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => items.set(key, value),
		removeItem: (key: string) => items.delete(key)
	});
}

describe('progress', () => {
	beforeEach(fakeStorage);

	it('has four tasks in order', () => {
		expect(TOUR_ORDER).toEqual(['cable', 'fuse', 'checks', 'save']);
		expect(nextTask([])).toBe('cable');
		expect(nextTask(['cable', 'checks'])).toBe('fuse');
		expect(nextTask(TOUR_ORDER)).toBeNull();
	});

	it('finishes when every task is done, in any order', () => {
		let record = newTourRecord('d1', 5);
		for (const task of ['save', 'cable', 'checks'] as const) record = markDone(record, task, 10);
		expect(record.finishedAt).toBeNull();
		record = markDone(record, 'fuse', 20);
		expect(record.done).toEqual(TOUR_ORDER);
		expect(record.finishedAt).toBe(20);
		expect(markDone(record, 'fuse', 30)).toBe(record);
	});

	it('survives a reload, and drops tasks it no longer knows', () => {
		writeTourRecord({ ...newTourRecord('d1'), done: ['cable', 'old' as never], skipped: true });
		expect(readTourRecord()).toMatchObject({ diagramId: 'd1', done: ['cable'], skipped: true, dismissed: false });
	});

	it('remembers the level', () => {
		expect(readTourLevel()).toBeNull();
		writeTourLevel('pro');
		expect(readTourLevel()).toBe('pro');
		writeTourLevel(null);
		expect(readTourLevel()).toBeNull();
	});

	it('offers itself once, on a diagram someone has just had built', () => {
		offerTourOn('d1');
		expect(isTourOffered('d2')).toBe(false);
		expect(isTourOffered('d1')).toBe(true);
		clearTourOffer();
		expect(isTourOffered('d1')).toBe(false);
	});

	it('does not offer itself again once someone has a tour on record, dismissed or not', () => {
		writeTourRecord({ ...newTourRecord('d1'), dismissed: true });
		offerTourOn('d2');
		expect(isTourOffered('d2')).toBe(false);
	});
});

describe('who gets offered it', () => {
	beforeEach(fakeStorage);
	const diagram = (id: string, parts: number) => ({ id, doc: { nodes: Array.from({ length: parts }) } });

	it('offers itself on the first diagram someone has built for them', () => {
		offerTourOnFirstDiagram('new', [diagram('new', 5), diagram('blank', 0)]);
		expect(isTourOffered('new')).toBe(true);
	});

	it('stays away from someone who has already drawn something', () => {
		offerTourOnFirstDiagram('new', [diagram('new', 5), diagram('earlier', 2)]);
		expect(isTourOffered('new')).toBe(false);
	});

	it('is given up by starting by hand, until asked for from the menu', () => {
		forgoTour();
		expect(readTourRecord()?.dismissed).toBe(true);
		offerTourOnFirstDiagram('new', [diagram('new', 5)]);
		expect(isTourOffered('new')).toBe(false);
	});

	it('leaves a running tour alone when given up later', () => {
		writeTourRecord(newTourRecord('d1'));
		forgoTour();
		expect(readTourRecord()?.dismissed).toBe(false);
	});
});

describe('how long a run is', () => {
	const wire = (id: string, extra: Partial<DiagramWire>): DiagramWire => ({ id, sourceNodeId: 'a', sourcePortId: 'p', targetNodeId: 'b', targetPortId: 'q', midpoints: [], routingMode: 'auto', ...extra });
	const doc = (...wires: DiagramWire[]): DiagramDoc => ({ version: 1, nodes: [], wires }) as DiagramDoc;

	it('reads what was typed for the run, to a tenth of a metre', () => {
		expect(runMetres(doc(wire('w', { circuitRunLength: 20, circuitRunLengthUnit: 'feet' })), 'w')).toBe(6.1);
	});

	it('adds up its cables when no run length was typed, and says nothing with neither', () => {
		expect(runMetres(doc(wire('w', { wireLength: 150, wireLengthUnit: 'cm' })), 'w')).toBe(1.5);
		expect(runMetres(doc(wire('w', {})), 'w')).toBeNull();
	});
});

describe('where it points', () => {
	it('points at the inverter feed when there is one, and the fuse by the battery', async () => {
		const { doc } = await generateSystem({ ...base, inverterW: 1200 }, source);
		const cable = cableTarget(doc);
		expect(cable?.feeds).toBe('inverter');
		const wire = doc.wires.find((candidate) => candidate.id === cable?.wireId);
		expect([wire?.sourceNodeId, wire?.targetNodeId].some((id) => doc.nodes.find((node) => node.id === id)?.componentId === 'inverter')).toBe(true);
		const fuse = batteryFuseTarget(doc);
		const node = doc.nodes.find((candidate) => candidate.id === fuse?.fuseId);
		expect(node?.componentId).toMatch(/fuse/);
		const touches = doc.wires.find((candidate) => candidate.id === fuse?.wireId);
		expect([touches?.sourceNodeId, touches?.targetNodeId].some((id) => /battery/.test(doc.nodes.find((part) => part.id === id)?.componentId ?? ''))).toBe(true);
	});

	it('falls back to the battery cable with no inverter', async () => {
		const { doc } = await generateSystem(base, source);
		expect(cableTarget(doc)?.feeds).toBe('battery');
		expect(cableTarget(doc)?.wireId).toBe(batteryFuseTarget(doc)?.wireId);
	});

	it('has nothing to show on an empty diagram', () => {
		const doc = { version: 1 as const, nodes: [], wires: [] };
		expect(cableTarget(doc)).toBeNull();
		expect(batteryFuseTarget(doc)).toBeNull();
	});
});
