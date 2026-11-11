import { describe, expect, it } from 'vitest';
import { canConnectPorts, canOfferSeries, connectionRefusal } from './ports';
import { conductorChoices } from './wire-labels';
import reference from './wire-rules-reference.json';

type Case = [string, string, boolean, boolean, boolean, boolean, string | null];

const node = (id: string, label: string, seriesAllowed: boolean) => ({ id, label, data: seriesAllowed ? { seriesAllowed: true } : {} });

describe('connection rules', () => {
	it('gives the recorded verdict and wording on every pair of port types', () => {
		const wrong: unknown[] = [];
		for (const [a, b, same, leftSeries, rightSeries, valid, message] of reference.cases as Case[]) {
			const left = node('a', 'Left part', leftSeries);
			const right = same ? left : node('b', 'Right part', rightSeries);
			if (canConnectPorts({ type: a }, { type: b }, left, right) !== valid) wrong.push([a, b, same, leftSeries, rightSeries, valid]);
			if (connectionRefusal({ type: a }, { type: b }, left, right) !== message) wrong.push([a, b, same, leftSeries, rightSeries, message]);
		}
		expect(wrong).toEqual([]);
	});

	it('offers the recorded conductor choices on every pair of port types', () => {
		const wrong = (reference.conductorChoices as [string, string, string[]][]).filter(([a, b, choices]) => JSON.stringify(conductorChoices({ type: a }, { type: b })) !== JSON.stringify(choices));
		expect(wrong).toEqual([]);
	});

	it('lets a custom port land anywhere', () => {
		const custom = { type: 'OPEN', custom: { name: 'X' } };
		expect(canConnectPorts({ type: 'DC+' }, custom, node('a', 'A', false), node('b', 'B', false))).toBe(reference.custom[0]);
		expect(canConnectPorts(custom, { type: 'PV-' }, node('a', 'A', false), node('b', 'B', false))).toBe(reference.custom[1]);
	});

	it('keeps the safety rules', () => {
		const a = node('a', 'A', false);
		const b = node('b', 'B', false);
		expect(canConnectPorts({ type: 'PV+' }, { type: 'DC+' }, a, b)).toBe(false);
		expect(canConnectPorts({ type: 'DC-' }, { type: 'PE' }, a, b)).toBe(false);
		expect(canConnectPorts({ type: 'DC+' }, { type: 'DC-' }, a, b)).toBe(false);
		expect(canConnectPorts({ type: 'DC+' }, { type: 'DC-' }, node('a', 'A', true), node('b', 'B', true))).toBe(true);
		expect(canConnectPorts({ type: 'DC+' }, { type: 'DC-' }, a, a)).toBe(false);
		expect(canConnectPorts({ type: 'DC+' }, { type: 'DC+' }, a, a)).toBe(true);
	});

	it('offers series wiring only between parts that can carry it', () => {
		const battery = (id: string) => ({ ...node(id, id, false), type: 'battery' });
		const fuse = { ...node('f', 'f', false), type: 'fuse' };
		expect(canOfferSeries({ type: 'DC+' }, { type: 'DC-' }, battery('a'), battery('b'))).toBe(true);
		expect(canOfferSeries({ type: 'DC+' }, { type: 'DC-' }, battery('a'), battery('a'))).toBe(false);
		expect(canOfferSeries({ type: 'DC+' }, { type: 'DC-' }, battery('a'), fuse)).toBe(false);
		expect(canOfferSeries({ type: 'DC+' }, { type: 'DC+' }, battery('a'), battery('b'))).toBe(false);
	});
});
