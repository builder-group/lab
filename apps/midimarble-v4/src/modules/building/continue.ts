import { createId, type TPiece, type THit, type TProject, type TProjectCommand, type TVec2 } from '@/modules/project';
import { descentPace, paceAt, createLinkedPiece, type THitStatus, type TResolvedPiece, type TSimulationResult } from '@/modules/simulation';
import { stageAlongGuide } from '@/modules/scene';
import { PACE_SLACK, RHYTHM_TOLERANCE } from './auto-place';
import { copyLinkedPiece } from './copy-piece';
import { longGapThreshold } from './long-gap';
import { extraStrikes, rollingHits, touchingPairs } from './track-problems';
import { findHitResult, hitOwners, isInBand, isOnTime, nextOpenHit, simulateTrial, withPieces, type TSimulateFn } from './trials';

// Continue: Build Entire Track carries a repeated or mirrored run of platforms on by itself. No person or agent calls it.

export interface TContinueSuggestion {
	hitId: string;
	piece: TPiece;
	/** Resolved piece from the verification run */
	resolved: TResolvedPiece | null;
	dot: TVec2 | null;
	status: THitStatus;
	error: number | null;
	isInFrame: boolean;
	/** Height of the dot above the shared pace y*, null without a dot or pace */
	paceError?: number | null;
	/** On time, in the marble's frame band and within the pace limit; suggestions stop after the first that is not */
	isOk: boolean;
}

export interface TContinueResult {
	pattern: 'repeat' | 'mirror';
	/** Ghosts in hit order. All but possibly the last are ok. */
	suggestions: TContinueSuggestion[];
	/** Commands that add the ok suggestions, for Tab */
	commands: TProjectCommand[];
}

const ANGLE_TOLERANCE = (0.5 * Math.PI) / 180;

// Most ghost pieces offered at once
const CONTINUE_MAX = 16;

/**
 * Ghost pieces that continue the marble's recent pattern. The last two to four placed pieces must repeat
 * one angle or alternate it mirrored, and each following open hit must keep the rhythm: its
 * inter-onset interval matches the interval one pattern period earlier. A ghost's dot may leave the marble's center but
 * not the frame. Ghosts stop before a hit that
 * starts a long gap, which needs a launch from Auto place, before the hit ahead of it, which must strike the
 * launch firmly, and after one, and with several marbles before a
 * marble's last hit, whose fall past the other marbles Auto place checks. The ghosts are verified in one
 * simulation and cut after the first that misses, leaves the frame or, when several marbles
 * share the frame, ends further from the pace y* than the limit (or than the open dot already is, plus a
 * little); the last one is also cut when
 * a flat probe at the hit after it would be blocked. Returns null when there is no pattern to continue.
 */
export function continueSuggestions(
	project: TProject,
	result: TSimulationResult,
	marbleId: string,
	simulate: TSimulateFn
): TContinueResult | null {
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null) return null;
	const owners = hitOwners(project, marbleId);
	const open = nextOpenHit(project, result, marbleId);
	if (open == null) return null;

	// The placed run before the open hit: consecutive hits with pieces of one type that land on time
	const run: { hit: THit; piece: TPiece; angle: number }[] = [];
	for (let i = open.index - 1; i >= 0 && run.length < 4; i--) {
		const hit = marble.hits[i];
		const piece = hit != null ? owners.get(hit.id) : undefined;
		const angle = piece?.angle;
		if (hit == null || piece == null || angle == null) break;
		if (!isOnTime(findHitResult(result, marbleId, hit.id)?.status)) break;
		if (run[0] != null && run[0].piece.type !== piece.type)
			break;
		run.unshift({ hit, piece, angle });
	}
	const pattern = detectPattern(run.map((item) => item.angle));
	if (pattern == null) return null;
	const period = pattern === 'repeat' ? 1 : 2;
	const longGap = longGapThreshold(project);
	const isSharedFrame = project.marbles.length > 1;

	// Source of each ghost: the piece one period earlier, placed or ghost
	const sources = new Map<number, TPiece>();
	run.forEach((item, i) => sources.set(open.index - run.length + i, item.piece));
	const ghosts: { hit: THit; piece: TPiece }[] = [];
	const pieces = [...project.track.pieces];
	for (let k = open.index; k < marble.hits.length && ghosts.length < CONTINUE_MAX; k++) {
		const hit = marble.hits[k];
		const previous = marble.hits[k - 1];
		const earlier = marble.hits[k - period];
		// Near the marble start the period's earlier interval may not exist; the latest one stands in
		const beforeEarlier = marble.hits[k - period - 1] ?? marble.hits[k - 2];
		const referenceEnd = marble.hits[k - period - 1] != null ? earlier : previous;
		if (
			hit == null ||
			previous == null ||
			earlier == null ||
			beforeEarlier == null ||
			referenceEnd == null
		)
			break;
		if (owners.has(hit.id)) break;
		const following = marble.hits[k + 1];
		if (following != null && following.time - hit.time > longGap) break;
		// The piece before a launch sets how firmly the launch hit is struck, which Auto place checks
		const afterFollowing = marble.hits[k + 2];
		if (following != null && afterFollowing != null && afterFollowing.time - following.time > longGap)
			break;
		// With several marbles a marble's last hit needs Auto place's check of the fall after it
		if (following == null && isSharedFrame) break;
		const interval = hit.time - previous.time;
		if (interval > longGap) break;
		const reference = referenceEnd.time - beforeEarlier.time;
		if (Math.abs(interval - reference) > RHYTHM_TOLERANCE) break;
		const source = sources.get(k - period);
		if (source == null) break;
		// A mirror pattern copies the piece two hits back, which equals mirroring the previous one
		const piece = copyLinkedPiece(source, hit.id, false, { pieces });
		pieces.push(piece);
		sources.set(k, piece);
		ghosts.push({ hit, piece });
	}
	if (!ghosts.length) return null;

	const last = ghosts[ghosts.length - 1] as { hit: THit };
	// A flat probe on the hit after the last ghost checks that the run can go on from there
	const lastIndex = marble.hits.indexOf(last.hit);
	const after = marble.hits[lastIndex + 1];
	const probe =
		after != null && !owners.has(after.id) && after.time - last.hit.time <= longGap
			? createLinkedPiece('platform', marbleId, after.id, 0, { id: `${createId('piece')}-probe` })
			: null;
	const bandAt = stageAlongGuide(project);
	const pace = result.pace ?? descentPace(project, result.hits);
	const openDot = open.result?.dot ?? null;
	const allowed =
		pace != null && openDot != null && isSharedFrame
			? Math.max(pace.limit, Math.abs(openDot.y - paceAt(pace, open.hit.time)) + PACE_SLACK)
			: Infinity;

	// Plays the ghosts and stops at the first one that is not ok; a ghost is to blame for what its own bounce or spot causes
	const trial = simulateTrial(
		simulate,
		withPieces(project, [...ghosts.map((ghost) => ghost.piece), ...(probe != null ? [probe] : [])]),
		(probe != null && after != null ? after.time : last.hit.time) + 0.05
	);
	const isProbeBlocked = probe != null && trial.pieces.find((piece) => piece.pieceId === probe.id)?.status === 'blocked';
	const flawed = flawedGhosts(withPieces(project, ghosts.map((ghost) => ghost.piece)), trial, ghosts);
	const suggestions: TContinueSuggestion[] = [];
	for (const [index, ghost] of ghosts.entries()) {
		const hitResult = findHitResult(trial, marbleId, ghost.hit.id);
		const dot = hitResult?.dot ?? null;
		const isInFrame = dot != null && isInBand(dot, bandAt(dot.y), 1);
		const status = hitResult?.status ?? 'missed';
		const paceError = dot != null && pace != null ? dot.y - paceAt(pace, ghost.hit.time) : null;
		const isOk = isOnTime(status) && isInFrame && Math.abs(paceError ?? 0) <= allowed && !(index === ghosts.length - 1 && isProbeBlocked) && !flawed.has(index);
		suggestions.push({
			hitId: ghost.hit.id,
			piece: ghost.piece,
			resolved: trial.pieces.find((piece) => piece.pieceId === ghost.piece.id) ?? null,
			dot,
			status,
			error: hitResult?.error ?? null,
			isInFrame,
			paceError,
			isOk
		});
		if (!isOk) break;
	}
	return {
		pattern,
		suggestions,
		commands: suggestions
			.filter((suggestion) => suggestion.isOk)
			.map((suggestion) => ({ type: 'addPiece', piece: suggestion.piece }))
	};
}

interface TGhost {
	hit: THit;
	piece: TPiece;
}

/**
 * Which ghosts cause a flaw of how the track looks, by index: the one before a stray strike, since its bounce sends the
 * marble there whichever piece gets hit, the later piece of two that touch, and one the marble rolls on. Flaws from before the first ghost are
 * not theirs.
 */
function flawedGhosts(project: TProject, trial: TSimulationResult, ghosts: TGhost[]): Set<number> {
	const flawed = new Set<number>();
	const indexOf = new Map(ghosts.map((ghost, index) => [ghost.piece.id, index]));
	for (const strike of extraStrikes(project, trial)) {
		let index = -1;
		for (const [at, ghost] of ghosts.entries()) if (ghost.hit.time <= strike.time) index = at;
		if (index >= 0) flawed.add(index);
	}
	for (const pair of touchingPairs(project, trial)) {
		const index = indexOf.get(pair.b) ?? indexOf.get(pair.a);
		if (index != null) flawed.add(index);
	}
	for (const roll of rollingHits(project, trial)) {
		const index = indexOf.get(roll.pieceId);
		if (index != null) flawed.add(index);
	}
	return flawed;
}

/** Repeat when the recent angles are equal, mirror when they alternate in sign */
function detectPattern(angles: number[]): 'repeat' | 'mirror' | null {
	if (angles.length < 2) return null;
	const pairs = angles.slice(1).map((angle, i) => [angles[i] ?? 0, angle] as const);
	const isMirror = pairs.every(
		([a, b]) => Math.abs(a + b) <= ANGLE_TOLERANCE && Math.abs(b) > ANGLE_TOLERANCE
	);
	if (isMirror) return 'mirror';
	const isRepeat = pairs.every(([a, b]) => Math.abs(a - b) <= ANGLE_TOLERANCE);
	if (isRepeat) return 'repeat';
	// Fall back to the most recent pair alone
	const [a, b] = pairs[pairs.length - 1] ?? [0, 0];
	if (Math.abs(a + b) <= ANGLE_TOLERANCE && Math.abs(b) > ANGLE_TOLERANCE) return 'mirror';
	if (Math.abs(a - b) <= ANGLE_TOLERANCE) return 'repeat';
	return null;
}
