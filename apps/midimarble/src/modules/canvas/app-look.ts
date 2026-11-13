import { marblePositionAt, pieceAngleAt, trackPieceColors, trackWall } from '@/modules/scene';
import { WALL_KEY, type TProject } from '@/modules/project';
import type { TResolvedPiece, TSimulationResult } from '@/modules/simulation';
import type { TrackRenderer } from './TrackRenderer';

/**
 * The app's look in a `TrackRenderer`, like Blender's Solid shading beside its Rendered: Track's pale Pegboard board,
 * the pieces in their toy colors with rails, Tunnels and Bowls as meshes, the marbles in their color, under a light from
 * above. Track's 3D and Camera views and Film's preview in the app's look draw through it, so the app has one look and Blender the
 * other.
 */
export class AppLookScene {
	/** What the renderer was last given; only the pieces in `moving` change while all of it stays the same */
	private synced: { pieces: readonly TResolvedPiece[]; project: TProject; pathZ: number; moving: TResolvedPiece[] } | null = null;

	/** `element` reads the wall's colors from the app's tokens */
	constructor(
		private readonly renderer: TrackRenderer,
		element: Element
	) {
		renderer.setSolidLight();
		renderer.setWallLook(trackWall(element, undefined));
	}

	/** The scene at the playhead: `pieces` are the shown ones, and marbles and the Wall follow `hidden` */
	update(input: { project: TProject; result: TSimulationResult | null; pieces: readonly TResolvedPiece[]; hidden: readonly string[]; playhead: number; pathZ: number }): void {
		const { project, result, pieces, hidden, playhead, pathZ } = input;
		const renderer = this.renderer;
		if (this.synced?.pieces !== pieces || this.synced.project !== project || this.synced.pathZ !== pathZ) {
			renderer.setPieces(
				pieces.map((piece) => ({
					piece,
					angle: pieceAngleAt(piece, playhead),
					colors: trackPieceColors(project, piece.pieceId, piece.type),
					pathZ,
					hasSolidPaths: true
				}))
			);
			this.synced = { pieces, project, pathZ, moving: pieces.filter((piece) => piece.motion != null) };
		} else {
			for (const piece of this.synced.moving) renderer.setPieceAngle(piece.pieceId, pieceAngleAt(piece, playhead));
		}
		renderer.setWallHidden(hidden.includes(WALL_KEY));
		renderer.setMarbles(
			project.marbles.flatMap((marble) => {
				if (hidden.includes(marble.id)) return [];
				const motion = result?.marbles.find((item) => item.marbleId === marble.id);
				return [{ marbleId: marble.id, color: marble.labelColor, radius: marble.radius, position: marblePositionAt(motion, playhead, marble.start.position), z: pathZ }];
			})
		);
	}
}
