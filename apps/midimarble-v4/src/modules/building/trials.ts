import { type TPiece, type THit, type TProject, type TProjectCommand, type TVec2, tieOf } from '@/modules/project';
import { getPieceDefinition, soundsHit, type THitResult, type THitStatus, type TMarbleSample, type TSimulationResult } from '@/modules/simulation';
import { type TFrameBand } from '@/modules/scene';

// What every placing search shares: the run it asks about, the pieces a marble has, and trial runs on copies of the project. A
// search is a pure function over the project and its latest result that returns pieces and the commands that add them;
// it simulates trial copies that end shortly after the hits it checks, so trials resume from the simulator's kept hops.

export type TSimulateFn = (project: TProject) => TSimulationResult;

export interface TAssistPlacement {
	hitId: string;
	piece: TPiece;
	commands: TProjectCommand[];
}

export interface TAssistIdOptions {
	/** Piece ID for the new piece, generated when omitted */
	id?: string;
}

export interface TOpenHit {
	hit: THit;
	/** Index in the marble's hits, which are sorted by time */
	index: number;
	/** The hit result for the open hit, if the result has it */
	result: THitResult | null;
	/** The last hit before it that has a piece, with that piece */
	previous: { hit: THit; piece: TPiece } | null;
}

/** The first hit after the marble's last hit with a piece that has no piece itself */
export function nextOpenHit(
	project: TProject,
	result: TSimulationResult | null,
	marbleId: string
): TOpenHit | null {
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null) return null;
	const owners = hitOwners(project, marbleId);
	let lastOwned = -1;
	marble.hits.forEach((hit, index) => {
		if (owners.has(hit.id)) lastOwned = index;
	});
	const hit = marble.hits[lastOwned + 1];
	if (hit == null) return null;
	const previousHit = marble.hits[lastOwned];
	const previousPiece = previousHit != null ? owners.get(previousHit.id) : undefined;
	return {
		hit,
		index: lastOwned + 1,
		result: findHitResult(result, marbleId, hit.id),
		previous:
			previousHit != null && previousPiece != null
				? { hit: previousHit, piece: previousPiece }
				: null
	};
}

/** Pieces that sound each hit of the marble: linked musical pieces (platforms), never scenery */
export function hitOwners(project: TProject, marbleId: string): Map<string, TPiece> {
	const owners = new Map<string, TPiece>();
	for (const piece of project.track.pieces) {
		const tie = tieOf(piece);
		if (tie == null || tie.marbleId !== marbleId) continue;
		if (getPieceDefinition(piece.type) == null) continue;
		if (!soundsHit(piece.type, tie)) continue;
		if (!owners.has(tie.hitId)) owners.set(tie.hitId, piece);
	}
	return owners;
}

export function findHitResult(
	result: TSimulationResult | null,
	marbleId: string,
	hitId: string
): THitResult | null {
	return result?.hits.find((hit) => hit.marbleId === marbleId && hit.hitId === hitId) ?? null;
}

/** Project copy with the pieces added or replaced and the run ending at `until` */
export function simulateTrial(
	simulate: TSimulateFn,
	project: TProject,
	until: number
): TSimulationResult {
	return simulate({ ...project, length: Math.max(1 / 240, Math.min(project.length, until)) });
}

export function withPieces(project: TProject, pieces: TPiece[]): TProject {
	const replaced = new Map(pieces.map((piece) => [piece.id, piece]));
	const kept = project.track.pieces.map((piece) => replaced.get(piece.id) ?? piece);
	const added = pieces.filter((piece) => !project.track.pieces.some((e) => e.id === piece.id));
	return { ...project, track: { ...project.track, pieces: [...kept, ...added] } };
}

export function isInBand(point: TVec2, band: TFrameBand, share: number): boolean {
	return Math.abs(point.x - band.centerX) <= band.halfWidth * share;
}

export function isOnTime(status: THitStatus | undefined): boolean {
	return status === 'onTime' || status === 'drifting';
}

/**
 * Index of a marble's first sample later than `time`, or at it with `isAtIncluded`. Samples are in time order, so a check
 * of a stretch late in a long song looks at that stretch and not at every sample before it.
 */
export function sampleIndexFrom(samples: readonly TMarbleSample[], time: number, isAtIncluded = true): number {
	let low = 0;
	let high = samples.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		const at = (samples[middle] as TMarbleSample).time;
		if (at < time || (!isAtIncluded && at === time)) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** A marble's samples from `from` to `until`, both included */
export function samplesBetween(samples: readonly TMarbleSample[], from: number, until: number): TMarbleSample[] {
	return samples.slice(sampleIndexFrom(samples, from), sampleIndexFrom(samples, until, false));
}
