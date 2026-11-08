import { describe, expect, it } from 'vitest';
import type { THitResult } from '@/modules/simulation';
import { timingState, timingStatus } from './timing-status';

function hitResult(patch: Partial<THitResult>): THitResult {
	return {
		marbleId: 'marble-1',
		hitId: 'hit-1',
		targetTime: 1,
		pieceId: 'piece-1',
		dot: null,
		velocity: null,
		actualTime: 1,
		error: 0,
		status: 'onTime',
		...patch
	};
}

describe('timingStatus function', () => {
	it('should say On Time in green, naming the marble and note, with the offset in the detail', () => {
		expect(timingStatus({ status: 'placed' }, hitResult({ error: 0.0012 }), { marble: 'Marble 1', note: 'C4' })).toEqual({
			tone: 'good',
			label: 'On Time',
			detail: 'Marble 1 hits C4 on time (+1.2 ms)'
		});
	});

	it('should name a drifting hit by how late or early it is', () => {
		const late = timingStatus({ status: 'placed' }, hitResult({ status: 'drifting', error: 0.0123 }));
		const early = timingStatus({ status: 'placed' }, hitResult({ status: 'drifting', error: -0.008 }));
		// A Problem, red, as Xcode's errors are (owner, 8 Nov): Fix mends it, and amber is only ever a tip
		expect(late.tone).toBe('bad');
		expect(late.label).toBe('12 ms Late');
		expect(late.detail).toBe('Lands 12 ms after the note');
		expect(early.label).toBe('8 ms Early');
	});

	it('should report blocked and unreached pieces in red before the hit result', () => {
		expect(timingStatus({ status: 'blocked' }, hitResult({}))).toMatchObject({ tone: 'bad', label: 'Blocked' });
		expect(timingStatus({ status: 'unreached' }, undefined)).toMatchObject({ tone: 'bad', label: 'Missed' });
	});

	it('should tell a marble that rolls to a stop from a miss', () => {
		expect(timingStatus({ status: 'placed' }, hitResult({ status: 'missed', reason: 'resting' }), { marble: 'Marble 1', piece: 'Platform 2' })).toMatchObject({
			label: 'Rolls',
			detail: 'Marble 1 rolls to a stop on Platform 2 instead of striking it'
		});
		expect(timingStatus({ status: 'placed' }, hitResult({ status: 'missed', error: 0.04 }))).toMatchObject({ label: 'Missed', detail: 'Lands 40 ms after the note' });
	});

	it('should stay neutral while the run is simulating', () => {
		expect(timingStatus(undefined, undefined)).toEqual({ tone: 'neutral', label: 'Checking…' });
	});

	it('should name Blocked the same way wherever it shows', () => {
		expect(timingStatus(undefined, hitResult({ status: 'blocked' }), { marble: 'Melody' }).detail).toBe('Melody already passes through this spot earlier in its run');
	});
});

describe('timingState function', () => {
	it('should draw Rolls and Blocked as Missed, and an unreachable open note apart', () => {
		expect(timingState(hitResult({ status: 'missed', reason: 'resting' }))).toBe('missed');
		expect(timingState(hitResult({ status: 'blocked' }))).toBe('missed');
		expect(timingState(hitResult({ status: 'open' }), { label: "Can't Reach", detail: '' })).toBe('unreachable');
		expect(timingState(hitResult({ status: 'waiting' }))).toBe('open');
	});
});
