import { beforeAll, describe, expect, it } from 'vitest';
import { MARBLE_SPACING, type TProject, tieOf } from '@/modules/project';
import { paceAt, createLinkedPiece, createSimulator } from '@/modules/simulation';
import { createBareRunProject } from '@/modules/simulation/fixture-projects';
import { autoPlace } from './auto-place';
import { copyLinkedPiece } from './copy-piece';
import { createSwitchbackForGap } from './gap-pieces';
import { findLongGaps, openLongGaps } from './long-gap';
import { type TSimulateFn } from './trials';

// Switchback searches across a rest: each runs a few hundred simulations, which is why they are e2e

let simulate: TSimulateFn;

beforeAll(async () => {
	const simulator = await createSimulator();
	simulate = (project) => simulator.simulate(project);
});

// Tilt of the hand placed zigzag start for the default kit. Steeper starts crowd its 9 cm bars at 0.3 s.
const TILT = 0.25;

function zigzagStart(hitTimes: number[], tilt = TILT, gravity = 1): TProject {
	const project = createBareRunProject({
		gravity,
		id: 'assists',
		title: 'Assists',
		end: 4,
		marbles: [{ x: 0, y: 0.6, releaseTime: 0, hitTimes }]
	});
	project.track.pieces.push(
		createLinkedPiece('platform', 'marble-1', 'hit-1-1', -tilt, { id: 'piece-1-1' }),
		createLinkedPiece('platform', 'marble-1', 'hit-1-2', tilt, { id: 'piece-1-2' })
	);
	return project;
}

function evenTimes(count: number, gap = 0.3, start = 0.15): number[] {
	return Array.from({ length: count }, (_, i) => Math.round((start + gap * i) * 1000) / 1000);
}

/**
 * Two marbles at half gravity, released 0.5 s before their first hits, with the first
 * `placed` hits of marble 1 auto placed. Marble 2 plays quarter notes and has no pieces yet.
 */
function halfGravityRun(hitTimes: number[], placed: number): TProject {
	const end = (hitTimes.at(-1) ?? 0) + 1;
	let project = createBareRunProject({
		gravity: 0.5,
		id: 'half',
		title: 'Half gravity',
		end,
		marbles: [
			{ x: -MARBLE_SPACING / 2, y: 0.6, releaseTime: (hitTimes[0] ?? 0.5) - 0.5, hitTimes },
			{ x: MARBLE_SPACING / 2, y: 0.6, releaseTime: 0.5, hitTimes: evenTimes(Math.floor(end / 0.5) - 1, 0.5, 1) }
		]
	});
	for (const hit of project.marbles[0]?.hits.slice(0, placed) ?? []) {
		const [isPlacedOk, placedErr, piece] = autoPlace(project, simulate(project), 'marble-1', hit.id, {
			simulate,
			id: hit.id.replace('hit', 'piece')
		});
		if (!isPlacedOk) throw new Error(`${hit.id}: ${placedErr.message}`);
		project = { ...project, track: { ...project.track, pieces: [...project.track.pieces, piece.piece] } };
	}
	return project;
}

describe('createSwitchbackForGap function', () => {
	it('holds the marble across a long gap in a switchback near the pace', () => {
		let project = zigzagStart([0.15, 0.45, 0.75, 2.25, 2.55]);
		const [isLaunchOk, launchErr, launch] = autoPlace(project, simulate(project), 'marble-1', 'hit-1-3', {
			simulate,
			id: 'piece-1-3'
		});
		if (!isLaunchOk) throw launchErr;
		project = { ...project, track: { ...project.track, pieces: [...project.track.pieces, launch.piece] } };
		expect(openLongGaps(project, 'marble-1').map((gap) => gap.toHitId)).toEqual(['hit-1-4']);
		const result = simulate(project);
		const [isHeldOk, heldErr, held] = createSwitchbackForGap(project, result, 'marble-1', 'hit-1-3', 'hit-1-4', {
			simulate,
			id: 'switchback'
		});
		if (!isHeldOk) throw heldErr;
		expect(held.piece.type).toBe('rail');
		expect(held.piece.layout).toBe('switchback');
		expect(held.piece.params['entryDelay']).toBeGreaterThan(0);
		expect(held.check).toMatchObject({ pieceStatus: 'placed', isDotInFrame: true, isRunInFrame: true });
		// The marble drops out below the switchback before the next hit, close to the pace
		expect(held.check?.leaveTime).toBeLessThan(2.25);
		expect(Math.abs(held.check?.paceError ?? Infinity)).toBeLessThan(0.25);
		const bridged = { ...project, track: { ...project.track, pieces: [...project.track.pieces, held.piece] } };
		expect(findLongGaps(bridged, 'marble-1')[0]?.bridgedBy).toBe('switchback');
		expect(openLongGaps(bridged, 'marble-1')).toEqual([]);
		const after = simulate(bridged);
		expect(after.hits[2]?.status).toBe('onTime');
		const dot = after.hits[3]?.dot;
		const pace = after.pace;
		if (dot == null || pace == null) throw new Error('No dot after the gap');
		expect(Math.abs(dot.y - paceAt(pace, 2.25))).toBeLessThan(0.25);
		// Same result each time, and mirroring flips the first leg's direction
		const [, , again] = createSwitchbackForGap(project, result, 'marble-1', 'hit-1-3', 'hit-1-4', { simulate, id: 'switchback' });
		expect(again?.piece).toEqual(held.piece);
		const mirrored = copyLinkedPiece(held.piece, 'hit-1-3', true);
		expect(mirrored.angle).toBe(-(held.piece.angle ?? 0));
		expect(tieOf(mirrored)?.contactAt ?? 0.5).toBe(tieOf(held.piece)?.contactAt ?? 0.5);
	}, 20000);

	it('holds the marble across a 2 s gap at half gravity in a switchback near the pace', () => {
		let project = halfGravityRun([1, 1.5, 2, 4, 4.5], 2);
		const [isLaunchOk, launchErr, launch] = autoPlace(project, simulate(project), 'marble-1', 'hit-1-3', {
			simulate,
			id: 'piece-1-3'
		});
		if (!isLaunchOk) throw launchErr;
		project = { ...project, track: { ...project.track, pieces: [...project.track.pieces, launch.piece] } };
		const [isHeldOk, heldErr, held] = createSwitchbackForGap(project, simulate(project), 'marble-1', 'hit-1-3', 'hit-1-4', {
			simulate,
			id: 'switchback'
		});
		if (!isHeldOk) throw heldErr;
		expect(held.check).toMatchObject({ pieceStatus: 'placed', isDotInFrame: true });
		expect(held.check?.leaveTime).toBeLessThan(4);
		expect(Math.abs(held.check?.paceError ?? Infinity)).toBeLessThan(0.25);
	}, 20000);
});
