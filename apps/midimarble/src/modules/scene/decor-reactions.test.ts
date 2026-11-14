import { describe, expect, it } from 'vitest';
import type { TDecor, TProject } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import { accentEvents, burstEvents, BURST_DEFAULTS, decorReaction, pulseSource, reactsToOf, reactsToOptions, reactsToValue, sceneReaction } from './decor-reactions';
import type { TSceneEvent } from './triggers';

const project = {
	marbles: [
		{ id: 'm1', name: 'Melody', labelColor: '#2f62c4' },
		{ id: 'm2', name: 'Bass', labelColor: '#8a3f9e' }
	],
	markers: [
		{ id: 'k1', name: 'Drop', time: 2 },
		{ id: 'k2', name: 'Drop', time: 6 }
	],
	track: { pieces: [{ id: 'p1' }] }
} as unknown as TProject;

const result = { marbles: [{ marbleId: 'm1', radius: 0.008, samples: [] }, { marbleId: 'm2', radius: 0.008, samples: [] }] } as unknown as TSimulationResult;

const event = (time: number, marble: number): TSceneEvent => ({ time, pitch: 60, velocity: 0.8, marble, piece: 0, x: time, y: -time });
const events = [event(1, 0), event(1.25, 1), event(1.5, 0), event(2, 0), event(2.5, 0), event(3, 0), event(3.5, 1)];

const decor = (patch: Partial<TDecor>): TDecor => ({ id: 'd1', name: 'Item', source: 'decor:ring', position: { x: 0, y: 0 }, scale: 1, rotation: 0, ...patch });

describe('Decor reactions', () => {
	it('should let ordinary items pulse, a Burst and a Color Wash be their own, and Text and Particles not react', () => {
		expect(decorReaction(decor({}))).toBe('pulse');
		expect(decorReaction(decor({ source: 'assets/vine/asset.blend' }))).toBe('pulse');
		expect(decorReaction(decor({ source: 'decor:burst' }))).toBe('burst');
		expect(decorReaction(decor({ source: 'decor:color-wash' }))).toBe('wash');
		expect(decorReaction(decor({ source: 'decor:snowfall' }))).toBeNull();
		expect(decorReaction(decor({ source: 'text', text: { body: 'Hi', font: 'default', size: 0.02 } }))).toBeNull();
	});

	it('should offer the body only to Decor that moves with one, by its name, and every marble and Marker', () => {
		expect(reactsToOptions(project, decor({}), 'Platform 1').map((option) => option.label)).toEqual(['None', 'Melody', 'Bass', 'Drop', 'Drop']);
		expect(reactsToOptions(project, decor({ follows: { kind: 'piece', id: 'p1' } }), 'Platform 1').map((option) => option.value)).toEqual(['none', 'body', 'marble:m1', 'marble:m2', 'marker:k1', 'marker:k2']);
		expect(reactsToOptions(project, decor({ follows: { kind: 'piece', id: 'p1' } }), 'Platform 1')[1]).toEqual({ value: 'body', label: 'Platform 1' });
		expect(reactsToOptions(project, decor({ follows: { kind: 'camera' } }), 'the Camera').map((option) => option.value)).not.toContain('body');
		// A Burst without a source follows every marble, and a Color Wash is timed by its In and Out
		expect(reactsToOptions(project, decor({ source: 'decor:burst' }), 'Platform 1')[0]).toEqual({ value: 'none', label: 'All Marbles' });
		expect(reactsToOptions(project, decor({ source: 'decor:color-wash' }), 'Platform 1')).toEqual([]);
		for (const reactsTo of [{ kind: 'body' }, { kind: 'marble', id: 'm1' }, { kind: 'marker', id: 'k:2' }] as const) expect(reactsToOf(reactsToValue(reactsTo))).toEqual(reactsTo);
		expect(reactsToOf('none')).toBeUndefined();
	});

	it("should read a Pulse from its body's holder, a marble's or a Marker's Trigger, and from nothing once the source is gone", () => {
		expect(pulseSource(project, decor({ reactsTo: { kind: 'marble', id: 'm2' } }))).toEqual({ holder: 'm2', trigger: 'Hit · since' });
		expect(pulseSource(project, decor({ reactsTo: { kind: 'body' }, follows: { kind: 'piece', id: 'p1' } }))).toEqual({ holder: 'p1', trigger: 'Hit · since' });
		// The second Marker called Drop is "Drop 2" in Blender, as the Triggers name it
		expect(pulseSource(project, decor({ reactsTo: { kind: 'marker', id: 'k2' } }))).toEqual({ trigger: 'Marker · Drop 2 · since' });
		expect(pulseSource(project, decor({ reactsTo: { kind: 'body' } }))).toBeNull();
		expect(pulseSource(project, decor({ reactsTo: { kind: 'body' }, follows: { kind: 'camera' } }))).toBeNull();
		expect(pulseSource(project, decor({ reactsTo: { kind: 'marble', id: 'gone' } }))).toBeNull();
		expect(sceneReaction(project, result, { events }, decor({}))).toEqual({});
		expect(sceneReaction(project, result, { events }, decor({ reactsTo: { kind: 'marble', id: 'm1' } })).pulse).toEqual({ amount: 0.3, decay: 0.25, holder: 'm1', trigger: 'Hit · since' });
	});

	it('should fire a Burst only on accents: every fourth hit of each marble, from its first', () => {
		expect(accentEvents([1, 2, 3, 4, 5, 6, 7, 8, 9], 4)).toEqual([1, 5, 9]);
		const burst = decor({ source: 'decor:burst', burst: BURST_DEFAULTS });
		const all = burstEvents(project, result, events, burst);
		expect(all.map((item) => [item.time, item.marble, item.color])).toEqual([
			[1, 0, '#2f62c4'],
			[1.25, 1, '#8a3f9e'],
			[3, 0, '#2f62c4']
		]);
		expect(all[0]).toMatchObject({ x: 1, y: -1 });
		const one = burstEvents(project, result, events, { ...burst, reactsTo: { kind: 'marble', id: 'm2' }, burst: { ...BURST_DEFAULTS, every: 1, color: '#ffffff' } });
		expect(one.map((item) => [item.time, item.color])).toEqual([
			[1.25, '#ffffff'],
			[3.5, '#ffffff']
		]);
		expect(sceneReaction(project, result, { events }, burst).burst).toMatchObject({ count: 12, size: 1, decay: 0.4 });
	});
});
