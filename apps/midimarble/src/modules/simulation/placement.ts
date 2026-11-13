import { createId, type TPiece } from '@/modules/project';
import { nextPieceName } from './piece-names';
import { getPieceDefinition, hitPlace, type TRailLayout } from './pieces';

export interface TCreateLinkedPieceOptions {
	/** How a Rail gets its paths */
	layout?: TRailLayout;
	/** Existing pieces, used to number the name */
	pieces?: TPiece[];
	id?: string;
	/** Where along it the marble strikes, the middle by default */
	contactAt?: number;
}

/** A piece bound to a hit, with default parameters and its contact in the middle of the surface */
export function createLinkedPiece(
	type: string,
	marbleId: string,
	hitId: string,
	angle: number,
	options: TCreateLinkedPieceOptions = {}
): TPiece {
	const { pieces: pieces = [], id = createId('piece') } = options;
	const definition = getPieceDefinition(type);
	const params: Record<string, number> = {};
	for (const [name, spec] of Object.entries(definition?.params ?? {})) params[name] = spec.default;
	return {
		id,
		name: nextPieceName(type, pieces),
		type,
		...(options.layout != null ? { layout: options.layout } : {}),
		params,
		angle,
		place: hitPlace(type, marbleId, hitId, options.contactAt)
	};
}
