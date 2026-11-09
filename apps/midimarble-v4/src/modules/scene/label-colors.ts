import { type TPiece, type TProject, tieOf } from '@/modules/project';
import { draftPieceColors, toyColor, type TDraftColors } from './draft-look';
import { startRailOf } from './stage-band';

// One color per object: a piece draws in its marble's color, in Track and in Film on the skin None. A piece's own label
// color is only its Layers icon's, as Blender's color tags are.

const startRails = new WeakMap<TProject, Map<string, string>>();

/** The color of the marble a piece is tied to or starts; null for a piece no marble plays, moves with or starts on */
export function pieceMarbleColor(project: TProject, piece: TPiece): string | null {
	const marbleId = tieOf(piece)?.marbleId ?? startRailsOf(project).get(piece.id);
	return project.marbles.find((marble) => marble.id === marbleId)?.labelColor ?? null;
}

/** The marble's start rail per project state, since every piece asks on every frame */
function startRailsOf(project: TProject): Map<string, string> {
	let rails = startRails.get(project);
	if (rails == null) {
		rails = new Map();
		for (const marble of project.marbles) {
			const rail = startRailOf(project, marble.id);
			if (rail != null) rails.set(rail.id, marble.id);
		}
		startRails.set(project, rails);
	}
	return rails;
}

const pieceIndexes = new WeakMap<TProject, Map<string, TPiece>>();

/** Pieces by id per project state, since every piece asks on every draw. An edit makes a new project, and with it a new index */
function pieceOf(project: TProject, pieceId: string): TPiece | undefined {
	let index = pieceIndexes.get(project);
	if (index == null) {
		index = new Map();
		for (const piece of project.track.pieces) if (!index.has(piece.id)) index.set(piece.id, piece);
		pieceIndexes.set(project, index);
	}
	return index.get(pieceId);
}

const trackColors = new Map<string, TDraftColors>();

/**
 * A piece in Track, 2D and 3D, the way the Pegboard theme's Draft draws it whatever the project's theme: in its marble's
 * toy palette color, or plain wood without a marble. The same object for the same colors, so memoized shapes stay put.
 */
export function trackPieceColors(project: TProject | null | undefined, pieceId: string, type: string): TDraftColors {
	const piece = project != null ? pieceOf(project, pieceId) : undefined;
	const color = project != null && piece != null ? pieceMarbleColor(project, piece) : null;
	const toy = project != null && color != null ? toyColor(color, pieceId, project.marbles.length) : undefined;
	const key = `${type}:${color ?? ''}:${toy ?? ''}`;
	let colors = trackColors.get(key);
	if (colors == null) {
		colors = draftPieceColors('pegboard', { type, color: color ?? '#000000', ...(toy != null ? { toyColor: toy } : {}), skin: color != null ? null : { colorSource: 'skin' } });
		trackColors.set(key, colors);
	}
	return colors;
}
