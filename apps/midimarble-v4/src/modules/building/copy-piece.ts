import { Err, Ok, type TResult } from 'tuple-result';
import { createId, type TPiece, type TProject, tieOf } from '@/modules/project';
import { layoutOf, getPieceDefinition, hitPlace, wrapAngle, type TSimulationResult } from '@/modules/simulation';
import { nextOpenHit, type TAssistIdOptions, type TAssistPlacement } from './trials';

// A linked piece copied for another note, mirrored or not: how Build Entire Track and Continue carry a run on

/** Linked piece for the next open hit: the previous piece mirrored left to right, which alternates into a zigzag */
export function mirrorPiece(
	project: TProject,
	result: TSimulationResult | null,
	marbleId: string,
	options: TAssistIdOptions = {}
): TResult<TAssistPlacement, Error> {
	const open = nextOpenHit(project, result, marbleId);
	if (open == null) return Err(new Error('The marble has no open note after its last piece'));
	if (open.previous == null) return Err(new Error('There is no earlier piece to copy'));
	const piece = copyLinkedPiece(open.previous.piece, open.hit.id, true, {
		pieces: project.track.pieces,
		id: options.id
	});
	return Ok({ hitId: open.hit.id, piece, commands: [{ type: 'addPiece', piece }] });
}

/**
 * Copy of a linked piece for another hit. Mirroring reflects it across the vertical axis: platforms
 * negate their angle and flip their contact position, windmills keep the hub on the reflected side and
 * path pieces reflect their path.
 */
export function copyLinkedPiece(
	source: TPiece,
	hitId: string,
	isMirrored: boolean,
	options: { pieces?: TPiece[]; id?: string } = {}
): TPiece {
	const { pieces: pieces = [], id = createId('piece') } = options;
	const tie = tieOf(source);
	if (tie == null) throw new Error(`Piece ${source.id} plays no note and moves with no marble`);
	let { angle } = source;
	let contactAt = tie.contactAt ?? 0.5;
	let points = source.path?.points.map((point) => ({ ...point }));
	if (isMirrored) {
		const kind = layoutOf(source.type);
		if (kind === 'rotor') angle = wrapAngle(Math.PI - angle);
		else angle = -angle;
		if (kind === 'box') contactAt = 1 - contactAt;
		if (points != null) points = points.map((point) => ({ x: -point.x, y: point.y }));
	}
	const definition = getPieceDefinition(source.type);
	const count = pieces.filter((piece) => piece.type === source.type).length;
	const piece: TPiece = {
		id,
		name: `${definition?.label ?? source.type} ${count + 1}`,
		type: source.type,
		...(source.layout != null ? { layout: source.layout } : {}),
		params: { ...source.params },
		angle,
		place: hitPlace(source.type, tie.marbleId, hitId, contactAt)
	};
	if (points != null) piece.path = { points, ...(source.path?.paths != null ? { paths: isMirrored ? source.path.paths.map((line) => line.map((point) => ({ x: -point.x, y: point.y }))) : source.path.paths } : {}) };
	return piece;
}
