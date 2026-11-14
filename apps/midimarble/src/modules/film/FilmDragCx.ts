import { createState } from 'feature-state';
import { packsOnThisMac } from '@/modules/library';
import type { TVec2 } from '@/modules/project';
import type { TDecorSource } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { libraryDecorSource, placeDecor } from './decor-actions';
import { dragGhost, filmDropAction, previewPoint, type TFilmDrag, type TLibraryAssetRef, type TPreviewPoint } from './film-drag';

/**
 * A tile dragged out of Film's Insert or a skin picker onto the preview. It follows the pointer rather than the
 * browser's drag and drop, since the Mac app's window takes those for files from Finder and never hands them to the page.
 */
export class FilmDragCx {
	/** Decor being dragged, whose ghost follows the pointer over the preview until the release */
	readonly $ghost = createState<TDecorSource | null>(null);
	/** The pointer is over a preview, which a release would drop on; the preview shows it with an accent outline */
	readonly $isOver = createState(false);

	private drag: TFilmDrag | null = null;
	private readonly targets = new Set<TFilmDropTarget>();

	constructor(private readonly studio: StudioCx) {}

	/** A preview the drag can drop on, while it is mounted; returns its removal */
	addTarget(target: TFilmDropTarget): () => void {
		this.targets.add(target);
		return () => this.targets.delete(target);
	}

	begin(drag: TFilmDrag): void {
		this.drag = drag;
		this.$ghost.set(dragGhost(drag));
	}

	move(client: TVec2): void {
		if (this.drag != null) this.$isOver.set(this.dropAt(client) != null);
	}

	/** Ends the drag: a release at `client` over a preview drops it there; null, or a release anywhere else, cancels */
	end(client: TVec2 | null): void {
		const drag = this.drag;
		this.drag = null;
		this.$ghost.set(null);
		this.$isOver.set(false);
		const drop = drag != null && client != null ? this.dropAt(client) : null;
		if (drag == null || drop == null) return;
		const { target, at } = drop;
		const action = filmDropAction(drag, (asset) => libraryDecorSource(this.studio, asset));
		if (action.kind === 'place') {
			placeDecor(this.studio, action.source, at.u, at.v);
			return;
		}
		void Promise.resolve(target.pieceAt(at)).then((pieceId) => {
			if (pieceId != null) this.applySkin(pieceId, action.asset);
		});
	}

	/** The preview under the pointer, whatever lies over it without taking the pointer, and the point on it */
	private dropAt(client: TVec2): { target: TFilmDropTarget; at: TPreviewPoint } | null {
		const hit = document.elementFromPoint(client.x, client.y);
		if (hit == null) return null;
		for (const target of this.targets) {
			const element = target.element();
			if (element == null || !element.contains(hit)) continue;
			const at = previewPoint(element.getBoundingClientRect(), client);
			return at != null ? { target, at } : null;
		}
		return null;
	}

	/** Selects the piece and gives it the skin, as the skin picker does, copying a Pack's skin into the project first */
	private applySkin(pieceId: string, asset: TLibraryAssetRef): void {
		const items = [...this.studio.library.$projectItems.get(), ...packsOnThisMac.get().flatMap((pack) => pack.items)];
		const item = items.find((candidate) => candidate.id === asset.id && candidate.scope === asset.scope && candidate.packId === (asset.packId ?? null));
		if (item == null) return;
		this.studio.$selection.set([pieceId]);
		void this.studio.library.applySkin(item, { kind: 'targets', targets: [{ kind: 'piece', id: pieceId }] });
	}
}

/** A Film preview as a drop target: its element and the piece at a point of it */
export interface TFilmDropTarget {
	element: () => Element | null;
	pieceAt: (at: TPreviewPoint) => string | null | Promise<string | null>;
}
