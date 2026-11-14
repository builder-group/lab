import { displayPiece, newlyBroken, addedProblems, withCommands, unanchorPiece, unlinkPiece } from '@/modules/building';
import { createId, type TPiece, type TProject, type TProjectCommand, type TSkin, type TVec2, freePosition, tieOf } from '@/modules/project';
import { layoutOf, nextPieceName, shapesBounds, shapesDistance, soundsHit, transformShape, type TPieceShape, type TSimulationResult, resolvedPieceShapes, shapesGap } from '@/modules/simulation';
import type { TBlenderObject } from '@/modules/scene';

/** How far a copy lands from its original, right and down on the wall in meters, like Finder's and Figma's Duplicate */
export const DUPLICATE_OFFSET = { x: 0.05, y: -0.05 };

// Clearance kept from every marble's path, beyond its radius, and from other pieces
const CLEAR_MARGIN = 0.004;
const PIECE_GAP = 0.002;
// The nearby search walks rings around the first spot, closest first
const RING_STEP = 0.02;
const RING_MAX = 0.4;
const RING_DIRECTIONS = 16;
// What-if runs a nearby spot may take; the next tries the marble-free side
const NEARBY_TRIES = 3;
// The marble-free side: past the paths at the copies' height, stepping outward when a piece is there
const SIDE_MARGIN = 0.03;
const SIDE_STEP = 0.05;
const SIDE_TRIES = 40;

/** The pieces as free pieces where they are now, which ⌘C keeps; a tied piece without a pose in this run is left out */
export function freePieces(project: TProject, result: TSimulationResult | null, pieceIds: string[]): TPiece[] {
	return pieceIds.flatMap((pieceId) => {
		const piece = project.track.pieces.find((item) => item.id === pieceId);
		const free = piece != null ? freePiece(project, result, piece) : null;
		return free != null ? [free] : [];
	});
}

/** The pieces' own skins by piece ID, which a copy wears too; a piece wearing its Group's or the theme's has none */
export function ownSkins(project: TProject, pieceIds: readonly string[]): Record<string, TSkin> {
	const ids = new Set(pieceIds);
	return Object.fromEntries(project.film.skins.filter((entry) => entry.target.kind === 'piece' && ids.has(entry.target.id)).map((entry) => [entry.target.id, entry.skin]));
}

/**
 * Each copy is a free piece with the next default name, `offset` from where the original is now, wearing its original's
 * own skin from `skins`. A note has one platform, so a copy never plays the note or follows the marble of its original.
 */
function copiesOf(project: TProject, resolvedPieces: readonly TPiece[], skins: Readonly<Record<string, TSkin>>, offset: TVec2): TDuplicate {
	const commands: TProjectCommand[] = [];
	const copies: TPiece[] = [];
	let pieces = project.track.pieces;
	for (const free of resolvedPieces) {
		const position = freePosition(free);
		if (position == null) continue;
		const copy: TPiece = {
			...free,
			id: createId('piece'),
			name: nextPieceName(free.type, pieces),
			place: { kind: 'free', position: { x: position.x + offset.x, y: position.y + offset.y } }
		};
		pieces = [...pieces, copy];
		copies.push(copy);
		commands.push({ type: 'addPiece', piece: copy });
		const skin = skins[free.id];
		if (skin != null) commands.push({ type: 'setSkin', target: { kind: 'piece', id: copy.id }, skin });
	}
	return { commands, copies };
}

export interface TDuplicate {
	commands: TProjectCommand[];
	copies: TPiece[];
}

/** Where the copies landed, or that every spot would break hits */
export type TClearDuplicate = (TDuplicate & { spot: 'near the original' | 'beside the run' }) | { spot: 'refused'; breaks: number };

/**
 * Duplicate that never changes the run: the copies keep together and go to the nearest spot clear of every marble's
 * path and every piece, checked with a what-if run, or to the marble-free side at their height, which the notice
 * then says. When even that would break hits, nothing is copied. Without `simulate` the clearance alone decides.
 */
export function duplicateClear(project: TProject, result: TSimulationResult | null, pieceIds: string[], simulate: ((project: TProject) => Promise<TSimulationResult>) | null, blenderObjects: readonly TBlenderObject[]): Promise<TClearDuplicate> {
	return pasteClear(project, result, freePieces(project, result, pieceIds), ownSkins(project, pieceIds), simulate, blenderObjects);
}

/** The same for free pieces kept by ⌘C with their own skins, which may come from another project */
export async function pasteClear(project: TProject, result: TSimulationResult | null, pieces: readonly TPiece[], skins: Readonly<Record<string, TSkin>>, simulate: ((project: TProject) => Promise<TSimulationResult>) | null, blenderObjects: readonly TBlenderObject[]): Promise<TClearDuplicate> {
	const atOriginals = copiesOf(project, pieces, skins, { x: 0, y: 0 });
	// Without a run nothing moves a marble's path yet that a spot could be checked against
	if (result == null || !atOriginals.copies.length) return { ...copiesOf(project, pieces, skins, DUPLICATE_OFFSET), spot: 'near the original' };
	const field = clearField(result, atOriginals.copies);
	const base = result.revision === project.revision || simulate == null ? result : await simulate(project);
	const fails = async (offset: TVec2): Promise<number | null> => {
		if (simulate == null) return null;
		const { commands } = copiesOf(project, pieces, skins, offset);
		const next = withCommands(project, commands);
		const run = await simulate(next);
		const broken = newlyBroken(base.hits, run.hits).length;
		return broken > 0 ? broken : addedProblems(project, base, next, run, blenderObjects).length > 0 ? 1 : null;
	};
	let breaks = 0;
	let tries = 0;
	for (const offset of nearbyOffsets()) {
		if (!field.isClear(offset)) continue;
		const failed = await fails(offset);
		if (failed == null) return { ...copiesOf(project, pieces, skins, offset), spot: 'near the original' };
		breaks = Math.max(breaks, failed);
		if (++tries >= NEARBY_TRIES) break;
	}
	const side = field.sideOffset();
	if (side != null) {
		const failed = await fails(side);
		if (failed == null) return { ...copiesOf(project, pieces, skins, side), spot: 'beside the run' };
		breaks = Math.max(breaks, failed);
	}
	return { spot: 'refused', breaks: Math.max(1, breaks) };
}

/** The usual spot first, then rings around it, closest first */
function* nearbyOffsets(): Generator<TVec2> {
	yield DUPLICATE_OFFSET;
	for (let radius = RING_STEP; radius <= RING_MAX + 1e-9; radius += RING_STEP) {
		for (let index = 0; index < RING_DIRECTIONS; index++) {
			const angle = (index / RING_DIRECTIONS) * 2 * Math.PI;
			yield { x: DUPLICATE_OFFSET.x + radius * Math.cos(angle), y: DUPLICATE_OFFSET.y + radius * Math.sin(angle) };
		}
	}
}

/** Tells for an offset of the copies whether they keep clear of every marble's path and every piece */
function clearField(result: TSimulationResult, copies: TPiece[]): { isClear: (offset: TVec2) => boolean; sideOffset: () => TVec2 | null } {
	const radius = result.marbles.reduce((most, track) => Math.max(most, track.radius), 0);
	const items = copies.map((copy) => {
		const type = copy.type;
		const position = freePosition(copy) ?? { x: 0, y: 0 };
		const shapes = resolvedPieceShapes(displayPiece(copy, { pose: { position, angle: copy.angle } }, radius || undefined));
		const bounds = shapesBounds(shapes);
		// A windmill sweeps its whole circle once a marble turns it
		const isRotor = layoutOf(type) === 'rotor';
		const reach = isRotor ? Math.max(Math.hypot(bounds.minX - position.x, bounds.minY - position.y), Math.hypot(bounds.maxX - position.x, bounds.maxY - position.y)) : 0;
		return { shapes, bounds, position, isRotor, reach };
	});
	const pieces = result.pieces.filter((piece) => piece.status !== 'blocked' && piece.status !== 'unreached').map(resolvedPieceShapes);
	const samples = result.marbles.flatMap((track) => track.samples.map((sample) => ({ x: sample.position.x, y: sample.position.y, clear: track.radius + CLEAR_MARGIN })));
	const copyBounds = {
		minX: Math.min(...items.map((item) => item.bounds.minX)),
		maxX: Math.max(...items.map((item) => item.bounds.maxX)),
		minY: Math.min(...items.map((item) => item.bounds.minY)),
		maxY: Math.max(...items.map((item) => item.bounds.maxY))
	};

	const clearOfPaths = (offset: TVec2): boolean => {
		for (const item of items) {
			for (const sample of samples) {
				const x = sample.x - offset.x;
				const y = sample.y - offset.y;
				// Far samples need no exact distance
				if (x < item.bounds.minX - sample.clear - item.reach || x > item.bounds.maxX + sample.clear + item.reach || y < item.bounds.minY - sample.clear - item.reach || y > item.bounds.maxY + sample.clear + item.reach) continue;
				const distance = item.isRotor ? Math.hypot(x - item.position.x, y - item.position.y) - item.reach : shapesDistance(item.shapes, x, y);
				if (distance < sample.clear) return false;
			}
		}
		return true;
	};
	const clearOfPieces = (offset: TVec2): boolean => {
		for (const item of items) {
			const moved: TPieceShape[] = item.shapes.map((shape) => transformShape(shape, offset, 0));
			if (pieces.some((other) => shapesGap(moved, other, 0.01) < PIECE_GAP)) return false;
		}
		return true;
	};
	const isClear = (offset: TVec2): boolean => clearOfPaths(offset) && clearOfPieces(offset);

	return {
		isClear,
		sideOffset() {
			// Past the paths at the copies' height, on the nearer side
			const height = samples.filter((sample) => sample.y >= copyBounds.minY - 0.1 && sample.y <= copyBounds.maxY + 0.1);
			const pathsMaxX = Math.max(copyBounds.maxX, ...height.map((sample) => sample.x + sample.clear));
			const pathsMinX = Math.min(copyBounds.minX, ...height.map((sample) => sample.x - sample.clear));
			const right = pathsMaxX + SIDE_MARGIN - copyBounds.minX;
			const left = pathsMinX - SIDE_MARGIN - copyBounds.maxX;
			const first = Math.abs(right) <= Math.abs(left) ? 1 : -1;
			for (let step = 0; step < SIDE_TRIES; step++) {
				for (const side of [first, -first]) {
					const offset = { x: (side > 0 ? right : left) + side * step * SIDE_STEP, y: 0 };
					if (isClear(offset)) return offset;
				}
			}
			return null;
		}
	};
}

/** The piece as a free piece where it is now, or null when it is tied and has no pose in this run */
function freePiece(project: TProject, result: TSimulationResult | null, piece: TPiece): TPiece | null {
	const link = tieOf(piece);
	if (link == null) return piece;
	if (result == null) return null;
	const [isOk, , value] = soundsHit(piece.type, link) ? unlinkPiece(project, result, piece.id) : unanchorPiece(project, result, piece.id);
	return isOk ? value.piece : null;
}
