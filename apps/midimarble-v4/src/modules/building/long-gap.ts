import { type THit, type TProject, tieOf } from '@/modules/project';
import { GRAVITY_Y, gravityOf, layoutOf, paceRate } from '@/modules/simulation';
import { hitOwners } from './trials';

const EARTH = -GRAVITY_Y;

/**
 * Highest a bounce may rise above its takeoff at Earth's gravity before the gap counts as long and needs a
 * holder. It scales with the project's gravity, like every height at a given rhythm: the pace drop per hit
 * and so the spacing of a marble's earlier pieces above the marble shrink with gravity, and a fixed 0.4 m
 * bounce at half gravity rose through the two pieces above it.
 */
export const MAX_BOUNCE_RISE = 0.4;
/**
 * Upward takeoff speed after a hit that brings the marble to height `targetY` after `interval` seconds of
 * free flight from `fromY`, under a downward acceleration `g` (Earth's by default)
 */
export function takeoffSpeed(fromY: number, targetY: number, interval: number, g = EARTH): number {
	return (targetY - fromY + (g * interval * interval) / 2) / interval;
}

/**
 * Interval above which one bounce at the project's pace rises higher than `MAX_BOUNCE_RISE`, scaled with
 * gravity, above its takeoff, so the gap needs a holder or rail. Between 0.6 and 2 seconds. Since the rise,
 * the pace and the column spacing all scale with gravity, the threshold depends on the rhythm alone.
 */
export function longGapThreshold(project: TProject): number {
	const rate = paceRate(project);
	const g = -gravityOf(project);
	const rise = (MAX_BOUNCE_RISE * g) / EARTH;
	const interval = (2 * (Math.sqrt(2 * g * rise) + rate)) / g;
	return Math.min(2, Math.max(0.6, Math.round(interval * 1000) / 1000));
}



export interface TLongGap {
	marbleId: string;
	fromHitId: string;
	toHitId: string;
	from: number;
	to: number;
	duration: number;
	/** Rail or tunnel linked to the gap's first hit, if one bridges it */
	bridgedBy: string | null;
}

/**
 * Gaps between consecutive hits that are too long for a bounce and need a rail or tunnel. The
 * threshold defaults to `longGapThreshold`: the interval whose bounce at the project's pace would rise
 * more than `MAX_BOUNCE_RISE`.
 */
export function findLongGaps(project: TProject, marbleId: string): TLongGap[] {
	const threshold = longGapThreshold(project);
	const marble = project.marbles.find((item) => item.id === marbleId);
	if (marble == null) return [];
	const gaps: TLongGap[] = [];
	for (let i = 1; i < marble.hits.length; i++) {
		const from = marble.hits[i - 1] as THit;
		const to = marble.hits[i] as THit;
		const duration = to.time - from.time;
		if (duration <= threshold) continue;
		const bridge = project.track.pieces.find((piece) => {
			const tie = tieOf(piece);
			if (piece == null || tie == null) return false;
			const kind = layoutOf(piece.type);
			return (
				(kind === 'path' || kind === 'tube' || kind === 'generated') &&
				tie.marbleId === marbleId &&
				tie.hitId === from.id
			);
		});
		gaps.push({
			marbleId,
			fromHitId: from.id,
			toHitId: to.id,
			from: from.time,
			to: to.time,
			duration,
			bridgedBy: bridge?.id ?? null
		});
	}
	return gaps;
}

/**
 * Unbridged long gaps of the marble whose first hit has a piece and whose last hit has none, in time order.
 * Next serves these before any later hit: the marble may fall so far across such a gap that the hit after
 * it has no dot until a rail or tunnel catches it.
 */
export function openLongGaps(project: TProject, marbleId: string): TLongGap[] {
	const owners = hitOwners(project, marbleId);
	return findLongGaps(project, marbleId).filter(
		(gap) => gap.bridgedBy == null && owners.has(gap.fromHitId) && !owners.has(gap.toHitId)
	);
}
