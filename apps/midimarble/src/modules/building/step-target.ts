import { parseHitKey, tieOf, type TPiece, type TProject } from '@/modules/project';
import type { THitResult, TSimulationResult } from '@/modules/simulation';
import { openHits } from './reachability';

export interface TLinkedPiece {
	piece: TPiece;
	marbleId: string;
	hitId: string;
	angle: number;
	time: number;
}

/** Hit-linked pieces with their hit time, in time order */
export function linkedPieces(project: TProject, marbleId?: string): TLinkedPiece[] {
	const times = new Map<string, number>();
	for (const marble of project.marbles) for (const hit of marble.hits) times.set(`${marble.id}/${hit.id}`, hit.time);
	const pieces: TLinkedPiece[] = [];
	for (const piece of project.track.pieces) {
		const link = tieOf(piece);
		if (link == null || (marbleId != null && link.marbleId !== marbleId)) continue;
		const time = times.get(`${link.marbleId}/${link.hitId}`);
		if (time == null) continue;
		pieces.push({ piece, marbleId: link.marbleId, hitId: link.hitId, angle: piece.angle, time });
	}
	return pieces.sort((a, b) => a.time - b.time);
}

/**
 * The open hit that comes next for a selection: the focused dot, otherwise the next open dot after the selected piece's
 * hit, otherwise the first open dot of the first marble that has one. The view keeps it in sight after a placement, and
 * Fix places it first when it comes before the waiting pieces.
 */
export function findStepTarget(project: TProject, result: TSimulationResult, selection: string[]): THitResult | null {
	const open = openHits(result);
	if (selection.length === 1) {
		const key = selection[0] ?? '';
		const hitKey = parseHitKey(key);
		if (hitKey != null) {
			const focused = open.find((hit) => hit.marbleId === hitKey.marbleId && hit.hitId === hitKey.hitId);
			if (focused != null) return focused;
			const time = result.hits.find((hit) => hit.marbleId === hitKey.marbleId && hit.hitId === hitKey.hitId)?.targetTime;
			// A Backing note belongs to no marble, so the next step is the first open dot of any marble
			if (time == null) return open[0] ?? null;
			// Past the last open note the next step is still that marble's earliest open note
			return open.find((hit) => hit.marbleId === hitKey.marbleId && hit.targetTime > time) ?? open.find((hit) => hit.marbleId === hitKey.marbleId) ?? null;
		}
		const piece = linkedPieces(project).find((item) => item.piece.id === key);
		if (piece != null) return open.find((hit) => hit.marbleId === piece.marbleId && hit.targetTime > piece.time) ?? open.find((hit) => hit.marbleId === piece.marbleId) ?? null;
	}
	return open[0] ?? null;
}
