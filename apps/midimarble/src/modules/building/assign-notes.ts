import { BACKING_ID, createMarble, MARBLE_SPACING, type TPiece, type TProject, type TProjectCommand, type TVec2, backingOf, tieOf } from '@/modules/project';
// Deep imports keep the simulation client and its worker out of the music module
import { BOWL_TYPE, soundsHit, type TSimulationResult } from '@/modules/simulation';
import { anchorHit, freePose } from './attach';
import { IMPORT_RELEASE_LEAD } from '@/modules/music';

/**
 * Hands notes to a marble or to Backing (`BACKING_ID`) as one edit, keeping their IDs. A platform exists
 * to play its note, so it goes with the note: handed to another marble it plays the note in that marble's run,
 * handed to Backing it is removed (Backing needs no piece). Leaving a platform on the wall instead would put an
 * obstacle in every marble's path. A piece that follows the marble at a moment keeps that moment, tied to
 * another hit of the marble, and stands Free only when no hit is near enough. A Bowl catches its marble after its last
 * note, so when the marble keeps no note it goes, as a platform goes with its note.
 */
export function assignNotesCommands(
	project: TProject,
	result: TSimulationResult | null,
	hitIds: string[],
	marbleId: string
): TProjectCommand[] {
	const wanted = new Set(hitIds);
	const leaving = new Map<string, Set<string>>();
	for (const marble of project.marbles) {
		if (marble.id === marbleId) continue;
		const ids = marble.hits.filter((hit) => wanted.has(hit.id)).map((hit) => hit.id);
		if (ids.length > 0) leaving.set(marble.id, new Set(ids));
	}
	const fromBacking = marbleId !== BACKING_ID && backingOf(project).some((hit) => wanted.has(hit.id));
	if (!leaving.size && !fromBacking) return [];

	const removed: string[] = [];
	const emptied = new Set(project.marbles.filter((marble) => marble.hits.length > 0 && marble.hits.every((hit) => leaving.get(marble.id)?.has(hit.id) === true)).map((marble) => marble.id));
	const ties = project.track.pieces.flatMap((piece): TProjectCommand[] => {
		const link = tieOf(piece);
		if (link == null) return [];
		if (piece.type === BOWL_TYPE && emptied.has(link.marbleId)) {
			removed.push(piece.id);
			return [];
		}
		if (leaving.get(link.marbleId)?.has(link.hitId) !== true) return [];
		if (soundsHit(piece.type, link)) {
			if (marbleId === BACKING_ID) {
				removed.push(piece.id);
				return [];
			}
			return [{ type: 'addPiece', piece: { ...piece, place: { ...link, marbleId } } }];
		}
		const followed = refollow(project, piece, leaving.get(link.marbleId) ?? new Set());
		return [{ type: 'addPiece', piece: followed ?? asFreePiece(project, result, piece) }];
	});
	return [...ties, ...(removed.length ? [{ type: 'removePieces' as const, pieceIds: removed }] : []), { type: 'assignHits', hitIds: [...wanted], marbleId }];
}

/** A new marble, to the right of the last marble and released a short drop before `firstTime` */
export function newMarbleCommands(project: TProject, firstTime?: number): { marbleId: string; commands: TProjectCommand[] } {
	const releases = project.marbles.map((marble) => marble.start.position);
	const position = { x: releases.length ? Math.max(...releases.map((point) => point.x)) + MARBLE_SPACING : 0, y: releases[0]?.y ?? 0.6 };
	const marble = createMarble(project.marbles.length, position);
	if (firstTime != null) marble.start.time = Math.round(Math.max(0, firstTime - IMPORT_RELEASE_LEAD) * 10000) / 10000;
	return { marbleId: marble.id, commands: [{ type: 'addMarble', marble }] };
}

/** A following piece tied to the marble's nearest remaining hit with the delay that keeps its moment */
function refollow(project: TProject, piece: TPiece, leaving: Set<string>): TPiece | null {
	const link = tieOf(piece);
	const hits = project.marbles.find((marble) => marble.id === link?.marbleId)?.hits ?? [];
	const hit = hits.find((item) => item.id === link?.hitId);
	if (link == null || hit == null) return null;
	const moment = hit.time + (piece.params['entryDelay'] ?? 0);
	const anchor = anchorHit(
		hits.filter((item) => !leaving.has(item.id)),
		moment
	);
	if (anchor == null) return null;
	const entryDelay = Math.round((moment - anchor.time) * 1e6) / 1e6;
	return { ...piece, params: { ...piece.params, entryDelay }, place: { ...link, hitId: anchor.id } };
}

/** The piece without its tie, standing where the current run shows it */
function asFreePiece(project: TProject, result: TSimulationResult | null, piece: TPiece): TPiece {
	const params = { ...piece.params };
	delete params['entryDelay'];
	const pose = currentPose(project, result, piece) ?? { position: fallbackPosition(project, piece), angle: piece.angle };
	return { ...piece, params, angle: pose.angle, place: { kind: 'free', position: pose.position } };
}

function currentPose(project: TProject, result: TSimulationResult | null, piece: TPiece): { position: TVec2; angle: number } | null {
	if (result == null || result.revision !== project.revision) return null;
	const resolved = result.pieces.find((item) => item.pieceId === piece.id);
	if (resolved == null || resolved.status === 'unreached') return null;
	const radius = result.marbles.find((marble) => marble.marbleId === tieOf(piece)?.marbleId)?.radius;
	return freePose(piece, resolved, radius);
}

// Without a pose from the run: beside its marble's release
function fallbackPosition(project: TProject, piece: TPiece): TVec2 {
	const link = tieOf(piece);
	const release = project.marbles.find((item) => item.id === link?.marbleId)?.start.position;
	return release != null ? { x: release.x, y: release.y - 0.2 } : { x: 0, y: 0 };
}
