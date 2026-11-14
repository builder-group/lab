import { describe, expect, it } from 'vitest';
import { createProject, type TMarker, type TProject } from '@/modules/project';
import type { THitResult, TSimulationResult } from '@/modules/simulation';
import { HIT_TAU, markerNames, NEVER, sceneTriggers, type TSceneTriggers, type TTriggerChannel } from './triggers';

const FPS = 30;

// Melody strikes a platform at 1 s and 2 s (the first a few ms late, which lands on the contact frame) with C4 and E4
function fixture(markers: TMarker[] = [], tempo?: { bpm: number; beatsPerBar: number }): { project: TProject; result: TSimulationResult } {
	const base = createProject({ id: 'p', title: 'Triggers' });
	const marble = base.marbles[0];
	if (marble == null) throw new Error('No marble');
	const project: TProject = {
		...base,
		length: 4,
		markers,
		songs: [{ id: 'song', name: 'Song.mid', kind: 'midi', path: 'song.mid', start: 0, backing: [{ id: 'b', time: 5.9 }], ...(tempo != null ? { tempo } : {}) }],
		marbles: [{ ...marble, id: 'marble-1', hits: [{ id: 'h1', time: 1, pitch: 60, velocity: 0.5, songId: 'song' }, { id: 'h2', time: 2, pitch: 64, songId: 'song' }] }]
	};
	const hit = (hitId: string, actualTime: number): THitResult => ({ marbleId: 'marble-1', hitId, targetTime: actualTime, pieceId: 'piece-1', dot: { x: 0.1, y: 0.2 }, velocity: null, actualTime, error: 0, status: 'onTime' });
	const result = {
		revision: 0,
		duration: 4,
		marbles: [{ marbleId: 'marble-1', radius: 0.012, samples: [] }],
		pieces: [
			{ pieceId: 'piece-1', type: 'platform', position: { x: 0, y: 0 }, angle: 0, params: {}, contactPoint: null, contactNormal: null, hitTime: 1, status: 'placed' },
			{ pieceId: 'rail-1', type: 'rail', position: { x: 0, y: 0 }, angle: 0, params: {}, contactPoint: null, contactNormal: null, hitTime: null, status: 'placed' }
		],
		contacts: [1.5, 1.55, 3].map((time) => ({ time, marbleId: 'marble-1', otherId: 'rail-1', kind: 'piece', position: { x: 0, y: 0 } })),
		hits: [hit('h1', 1.004), hit('h2', 2)],
		stats: { computeMs: 0, reusedUntil: 0, steps: 0 }
	} as unknown as TSimulationResult;
	return { project, result };
}

function channel(triggers: TSceneTriggers, owner: string, name: string): TTriggerChannel {
	const channels = owner === 'scene' ? triggers.scene : triggers.holders.find((holder) => holder.id === owner)?.channels;
	const found = channels?.find((item) => item.name === name);
	if (found == null) throw new Error(`No ${name} on ${owner}`);
	return found;
}

function triggersOf(markers: TMarker[] = [], tempo?: { bpm: number; beatsPerBar: number }): TSceneTriggers {
	const { project, result } = fixture(markers, tempo);
	return sceneTriggers(project, result, { fps: FPS, duration: 4 });
}

describe('sceneTriggers function', () => {
	it("should key a piece's hits on its contact frames: pulse, since, until and count around each hit", () => {
		const triggers = triggersOf();
		const at = (name: string, frame: number): number => channelAt(channel(triggers, 'piece-1', `Hit · ${name}`), frame);

		// Pulse: 0 the frame before, 1 on the hit's frame, then exp(-t/τ), 0 after a quarter second
		expect([at('pulse', 29), at('pulse', 30), at('pulse', 38)]).toEqual([0, 1, 0]);
		expect(at('pulse', 31)).toBeCloseTo(Math.exp(-1 / FPS / HIT_TAU), 4);
		// Since: NEVER before the first hit, 0 on each hit's frame, then seconds
		expect([at('since', 0), at('since', 29), at('since', 30), at('since', 60)]).toEqual([NEVER, NEVER, 0, 0]);
		expect(at('since', 45)).toBeCloseTo(0.5, 4);
		expect(at('since', 59)).toBeCloseTo(29 / FPS, 3);
		expect(at('since', 120)).toBeCloseTo(2, 4);
		// Until: seconds to the next hit, NEVER after the last
		expect(at('until', 0)).toBeCloseTo(1, 4);
		expect(at('until', 30)).toBe(0);
		expect(at('until', 45)).toBeCloseTo(0.5, 3);
		expect(at('until', 61)).toBe(NEVER);
		// Count: hits so far, stepping on the hit's frame
		expect([at('count', 29), at('count', 30), at('count', 59), at('count', 60), at('count', 119)]).toEqual([0, 1, 1, 2, 2]);
		// The last hit's pitch and velocity, the first's before it; a note without a velocity is the default strike
		expect([at('pitch', 0), at('pitch', 45), at('pitch', 60)]).toEqual([60, 60, 64]);
		expect([at('velocity', 0), at('velocity', 60)]).toEqual([0.5, 0.8]);
	});

	it("should key a marble's channels from the notes it strikes, and scenery's from its contacts, merged", () => {
		const triggers = triggersOf();
		const marbleCount = channel(triggers, 'marble-1', 'Hit · count');
		expect([channelAt(marbleCount, 29), channelAt(marbleCount, 30), channelAt(marbleCount, 60)]).toEqual([0, 1, 2]);
		const rail = channel(triggers, 'rail-1', 'Hit · count');
		// Contacts at 1.5 and 1.55 s are one contact
		expect([channelAt(rail, 44), channelAt(rail, 45), channelAt(rail, 89), channelAt(rail, 90)]).toEqual([0, 1, 1, 2]);
		expect(triggers.holders.find((holder) => holder.id === 'rail-1')?.channels.map((item) => item.name)).toEqual(['Hit · pulse', 'Hit · since', 'Hit · until', 'Hit · count']);
	});

	it("should light each Marker from its frame to the next Marker's, with its progress, and mirror it as a timeline marker", () => {
		const triggers = triggersOf([
			{ id: 'intro', name: 'Intro', time: 0 },
			{ id: 'drop', name: 'Drop', time: 2.001 }
		]);
		const at = (name: string, frame: number): number => channelAt(channel(triggers, 'scene', name), frame);
		expect([at('Marker · Intro · on', 0), at('Marker · Intro · on', 59), at('Marker · Intro · on', 60)]).toEqual([1, 1, 0]);
		expect([at('Marker · Drop · on', 59), at('Marker · Drop · on', 60), at('Marker · Drop · on', 120)]).toEqual([0, 1, 1]);
		expect(at('Marker · Intro · progress', 30)).toBeCloseTo(0.5, 5);
		// The last Marker's span runs to the film's end
		expect(at('Marker · Drop · progress', 90)).toBeCloseTo(0.5, 5);
		expect([at('Marker · Drop · progress', 0), at('Marker · Drop · progress', 120)]).toEqual([0, 1]);
		expect(at('Marker · Drop · since', 90)).toBeCloseTo(1, 4);
		expect(at('Marker · Drop · until', 30)).toBeCloseTo(1, 4);
		expect(at('Marker · Drop · pulse', 60)).toBe(1);
		expect(triggers.markers).toEqual([
			{ name: 'Intro', frame: 0 },
			{ name: 'Drop', frame: 60 }
		]);
	});

	it('should count Every Bar only while a song has a tempo', () => {
		expect(triggersOf().scene.some((item) => item.name.startsWith('Bar'))).toBe(false);
		// 120 bpm in 4/4: a bar every 2 s
		const triggers = triggersOf([], { bpm: 120, beatsPerBar: 4 });
		const at = (name: string, frame: number): number => channelAt(channel(triggers, 'scene', `Bar · ${name}`), frame);
		expect([at('count', 0), at('count', 59), at('count', 60)]).toEqual([1, 1, 2]);
		expect(at('progress', 30)).toBeCloseTo(0.5, 3);
		expect(at('progress', 60)).toBe(0);
		expect(at('since', 90)).toBeCloseTo(1, 4);
	});

	it('should give one Events point per struck note, with its marble and piece', () => {
		expect(triggersOf().events).toEqual([
			{ time: 1, pitch: 60, velocity: 0.5, marble: 0, piece: 0, x: 0.1, y: 0.2 },
			{ time: 2, pitch: 64, velocity: 0.8, marble: 0, piece: 0, x: 0.1, y: 0.2 }
		]);
	});
});

describe('markerNames function', () => {
	it('should name a second Drop "Drop 2" and leave out what a Blender path quotes', () => {
		const names = markerNames([
			{ id: 'a', name: 'Drop', time: 1 },
			{ id: 'b', name: 'Drop', time: 2 },
			{ id: 'c', name: 'The "Big" [Drop]', time: 3 }
		]).map((item) => item.name);
		expect(names).toEqual(['Drop', 'Drop 2', 'The Big Drop']);
	});
});

/** A channel's value at a frame, as Blender evaluates its F-curve: linear or held between keys, held outside them */
function channelAt(channel: TTriggerChannel, frame: number): number {
	const { keys } = channel;
	if (keys.length < 2) return 0;
	if (frame <= (keys[0] ?? 0)) return keys[1] ?? 0;
	for (let index = 2; index < keys.length; index += 2) {
		const at = keys[index] ?? 0;
		if (frame < at) {
			const before = keys[index - 2] ?? 0;
			const value = keys[index - 1] ?? 0;
			if (channel.interpolation === 'constant') return value;
			return value + ((keys[index + 1] ?? 0) - value) * ((frame - before) / (at - before));
		}
	}
	return keys[keys.length - 1] ?? 0;
}
