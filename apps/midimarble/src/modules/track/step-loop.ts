import type { TPiece, TProject, TProjectCommand } from '@/modules/project';
import type { THitResult, TSimulationResult } from '@/modules/simulation';
import type { StudioCx } from '@/modules/studio';
import { openHits } from '@/modules/building';

// Placing in Track one note at a time: what the canvas marks as next, landing a placed piece, and piece angle edits.
// What goes at a note is the builder's (`building/place-piece.ts`).

/** The first open hit per marble, which the canvas emphasizes as the next step */
export function nextOpenHitPerMarble(result: TSimulationResult): Map<string, THitResult> {
	const next = new Map<string, THitResult>();
	for (const hit of openHits(result)) if (!next.has(hit.marbleId)) next.set(hit.marbleId, hit);
	return next;
}

/** Lands a piece made for an open hit and what it brings, selects it, moves the playhead there and plays the note */
export function commitAtHit(cx: StudioCx, hit: THitResult, piece: TPiece, commands: TProjectCommand[] = [{ type: 'addPiece', piece }]): boolean {
	const project = cx.project;
	if (project == null || !cx.execute(commands)) return false;
	cx.$selection.set([piece.id]);
	if (!cx.$playing.get()) cx.$playhead.set(hit.targetTime);
	const note = project.marbles.find((marble) => marble.id === hit.marbleId)?.hits.find((item) => item.id === hit.hitId);
	cx.audition(hit.marbleId, note?.pitch, note?.songId);
	return true;
}

// MARK: - Piece edits

/** Project with new angles for some pieces, for previews that should not enter history */
export function withPieceAngles(project: TProject, angles: Map<string, number>): TProject {
	return {
		...project,
		track: { ...project.track, pieces: project.track.pieces.map((piece) => {
			const angle = angles.get(piece.id);
			return angle == null ? piece : { ...piece, angle };
		}) }
	};
}

export function pieceAngleCommands(project: TProject, angles: Map<string, number>): TProjectCommand[] {
	const commands: TProjectCommand[] = [];
	for (const piece of project.track.pieces) {
		const angle = angles.get(piece.id);
		if (angle != null && piece.angle !== angle) commands.push({ type: 'updatePiece', pieceId: piece.id, patch: { angle } });
	}
	return commands;
}

/** Surface angle of a piece as edited */
export function pieceAngle(piece: TPiece): number {
	return piece.angle;
}

export function selectedPieceIds(project: TProject, selection: string[]): string[] {
	return selection.filter((id) => project.track.pieces.some((piece) => piece.id === id));
}
