import { type TProject, tieOf } from '@/modules/project';
import { GRAVITY_Y, gravityOf, type TSimulationResult } from '@/modules/simulation';
import { openLongGaps } from './long-gap';
import { isOnTime } from './trials';

// Marbles side by side: where another marble's built path ends, and whether a trial crosses it

// At Earth's gravity. The launch hop rises the same height at any gravity, so its flight and this horizon
// last 1 / √(gravity scale) as long; a fixed horizon at half gravity ended before the hop came back down and
// missed launches that fell back onto their own piece
const LAUNCH_HORIZON = 0.3;

/**
 * True when a trial with a new piece of `marbleId` crosses another marble between `from` and `until`: the marble's
 * marble touches another marble's piece or another marble, another marble touches the new piece, or a hit of
 * another marble that was on time in `base` no longer is. Narrow marbles put the other marble's pieces within
 * reach, and a piece another marble only passes near still enters its world. Each other marble counts up to
 * its frontier (`openFrontiers`), beyond which its path is unbuilt free fall.
 */
export function crossesOtherMarbles(
	base: TSimulationResult,
	trial: TSimulationResult,
	project: TProject,
	marbleId: string,
	pieceId: string,
	from: number,
	until: number,
	frontiers: Map<string, number>
): boolean {
	const marbleOfPiece = new Map(
		project.track.pieces.flatMap((piece) => {
			const tie = tieOf(piece);
			return tie != null ? [[piece.id, tie.marbleId] as const] : [];
		})
	);
	const isCrossing = trial.contacts.some((contact) => {
		if (contact.time <= from + 0.005 || contact.time >= until - 0.01) return false;
		if (contact.marbleId !== marbleId)
			return contact.otherId === pieceId && contact.time <= (frontiers.get(contact.marbleId) ?? Infinity);
		if (contact.kind === 'marble') return contact.time <= (frontiers.get(contact.otherId) ?? Infinity);
		const pieceMarble = marbleOfPiece.get(contact.otherId);
		return pieceMarble != null && pieceMarble !== marbleId;
	});
	if (isCrossing) return true;
	const before = new Map(base.hits.map((hit) => [`${hit.marbleId}/${hit.hitId}`, hit.status]));
	return trial.hits.some(
		(hit) =>
			hit.marbleId !== marbleId &&
			hit.targetTime < until - 0.02 &&
			hit.targetTime < (frontiers.get(hit.marbleId) ?? Infinity) &&
			isOnTime(before.get(`${hit.marbleId}/${hit.hitId}`)) &&
			!isOnTime(hit.status)
	);
}

/**
 * Time after which each marble's path is not built yet: its first open hit, or shortly after the launch
 * into a long gap that no rail or tunnel bridges yet, across which it falls freely
 */
export function openFrontiers(project: TProject, result: TSimulationResult): Map<string, number> {
	const frontiers = new Map<string, number>();
	const marbleOf = (marbleId: string): string | undefined =>
		project.marbles.find((item) => item.id === marbleId)?.id;
	const earlier = (marbleId: string | undefined, time: number): void => {
		if (marbleId != null) frontiers.set(marbleId, Math.min(frontiers.get(marbleId) ?? Infinity, time));
	};
	for (const hit of result.hits) if (hit.status === 'open') earlier(marbleOf(hit.marbleId), hit.targetTime);
	for (const marble of project.marbles) {
		for (const gap of openLongGaps(project, marble.id)) earlier(marbleOf(marble.id), gap.from + launchHorizon(project));
	}
	return frontiers;
}

/** How long after a launch hit Auto place follows the hop into the coming gap */
export function launchHorizon(project: TProject): number {
	return LAUNCH_HORIZON / Math.sqrt(gravityOf(project) / GRAVITY_Y);
}
