import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@/modules/catalog';
import { createNode, type DiagramDoc, type DiagramWire } from '@/modules/diagram';
import { simulateEnergyFlow } from '@/modules/engine';
import {
	acShortfall,
	arrayFraction,
	batteryReading,
	encodeChoices,
	exactReading,
	limitReading,
	nextPosition,
	overrideText,
	parseAmpsEntry,
	placeholderText,
	powerReading,
	pruneChoices,
	setAmps,
	setArrayOutput,
	setDevicePosition,
	setPosition,
	summarise,
	type SimulationChoices
} from './simulation';
import reference from './simulation-cases.json';

const palette: PaletteEntry[] = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../public/data/palette.json'), 'utf8'));
const entry = (id: string): PaletteEntry => palette.find((candidate) => candidate.id === id) as PaletteEntry;

describe('recorded simulation readings', () => {
	it.each(reference.encodings.map((item) => [JSON.stringify(item.states), item] as const))('encodes %s', (_, item) => {
		expect(encodeChoices(item.states as SimulationChoices)).toEqual(item.encoded);
	});

	it.each(reference.readings.map((item) => [`${item.amps} A at ${item.wattsPerAmp} W/A`, item] as const))('words %s', (_, item) => {
		expect(powerReading(item.amps, item.wattsPerAmp)).toBe(item.reading);
		expect(powerReading(item.amps, item.wattsPerAmp, '')).toBe(item.compact);
		expect(exactReading(item.amps, item.wattsPerAmp)).toBe(item.title);
		expect(limitReading(item.amps, item.wattsPerAmp)).toBe(item.limit);
		expect(overrideText(item.amps, item.wattsPerAmp)).toBe(item.override);
		expect(placeholderText(item.amps, item.wattsPerAmp)).toBe(item.placeholder);
		expect(batteryReading(item.amps)).toBe(item.battery);
	});

	it.each(reference.inputs.map((item) => [`"${item.text}" at ${item.wattsPerAmp} W/A`, item] as const))('reads %s', (_, item) => {
		expect(parseAmpsEntry(item.text, item.wattsPerAmp)).toEqual(item.parsed);
	});

	it.each(reference.shortfalls.map((item, index) => [index, item] as const))('works out shortfall %i', (_, item) => {
		expect(acShortfall(item.nodes.map((node) => ({ wattsPerAmp: null, ...node })))).toEqual(item.shortfall);
	});

	it('reads an array back from its first rated panel', () => {
		const panels = [
			{ id: 'p1', ratedAmps: 8 },
			{ id: 'p2', ratedAmps: 8 },
			{ id: 'p3', ratedAmps: null }
		];
		for (const item of reference.arrayFractions) expect(arrayFraction(item.states as SimulationChoices, panels)).toBe(item.fraction);
	});

	it('clears a set current and drops a part with no choices left', () => {
		for (const item of reference.settingAmps) expect(setAmps(item.before as SimulationChoices, item.nodeId, item.amps)).toEqual(item.after);
	});
});

describe('choices', () => {
	it('sets an array by share of each panel rating, and full goes back to rated', () => {
		const panels = [
			{ id: 'a', ratedAmps: 10 },
			{ id: 'b', ratedAmps: 5 },
			{ id: 'c', ratedAmps: null }
		];
		const half = setArrayOutput({}, panels, 0.5);
		expect(half).toEqual({ a: { amps: 5 }, b: { amps: 2.5 } });
		expect(setArrayOutput(half, panels, 1)).toEqual({});
	});

	it('steps toggles and selectors', () => {
		expect(nextPosition({ kind: 'toggle', positions: [] }, 'off')).toBe('on');
		expect(nextPosition({ kind: 'toggle', positions: [] }, 'on')).toBe('off');
		const selector = { kind: 'select', positions: [{ id: 'off', label: 'OFF' }, { id: '1', label: '1' }] };
		expect(nextPosition(selector, 'off')).toBe('1');
		expect(nextPosition(selector, '1')).toBe('off');
		expect(nextPosition(selector, null)).toBe('off');
	});

	it('forgets parts and devices no longer on the diagram', () => {
		const node = { ...createNode(entry('consumer-unit'), { x: 0, y: 0 }), id: 'board', data: { consumerUnitDevices: [{ id: 'keep' }] } };
		let choices = setDevicePosition({}, 'board', 'keep', 'off');
		choices = setDevicePosition(choices, 'board', 'gone', 'off');
		choices = setPosition(choices, 'missing', 'off');
		expect(pruneChoices(choices, [node])).toEqual({ board: { devices: { keep: 'off' } } });
		const clean = pruneChoices(choices, [node]);
		expect(pruneChoices(clean, [node])).toBe(clean);
	});
});

describe('through the engine', () => {
	function batteryAndLoad(): { doc: DiagramDoc; loadId: string; batteryId: string } {
		const battery = createNode(entry('lithium-battery'), { x: 0, y: 0 });
		const load = createNode(entry('led-light') ?? entry('dc-fridge'), { x: 500, y: 0 });
		const wire = (id: string, type: string): DiagramWire => ({
			id,
			sourceNodeId: battery.id,
			sourcePortId: battery.ports.find((port) => port.type === type)?.id as string,
			targetNodeId: load.id,
			targetPortId: load.ports.find((port) => port.type === type)?.id as string,
			midpoints: [],
			routingMode: 'auto'
		});
		return { doc: { version: 1, nodes: [battery, load], wires: [wire('pos', 'DC+'), wire('neg', 'DC-')] }, loadId: load.id, batteryId: battery.id };
	}

	it('runs a load at a set current, and at nothing when switched off', () => {
		const { doc, loadId, batteryId } = batteryAndLoad();
		const nodes = (choices: SimulationChoices) => simulateEnergyFlow(doc, encodeChoices(choices)).nodes;
		const load = nodes({}).find((node) => node.id === loadId);
		expect(load?.control?.settableAmps).toBe(true);
		const set = nodes(setAmps({}, loadId, 7));
		expect(set.find((node) => node.id === loadId)?.amps).toBe(7);
		expect(set.find((node) => node.id === batteryId)?.batteryMode).toBe('discharging');
		const off = nodes(setPosition(setAmps({}, loadId, 7), loadId, 'off'));
		expect(off.find((node) => node.id === batteryId)?.batteryMode).toBe('idle');
		expect(summarise({ nodes: set, edges: [] }).energised).toBeGreaterThan(0);
	});
});
