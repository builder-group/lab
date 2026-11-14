import type { TVec2 } from '@/modules/project';
import type { TDecorSource } from '@/modules/scene';

/** How far a press on a tile moves, in pixels, before it's a drag rather than a click, as on Track's Insert */
const DRAG_THRESHOLD = 4;

/** Whether a press that went down at `origin` and is now at `point` has become a drag */
export function isPastDragThreshold(origin: TVec2, point: TVec2): boolean {
	return Math.hypot(point.x - origin.x, point.y - origin.y) >= DRAG_THRESHOLD;
}

/** Where a point in the window falls on a preview: in the preview's pixels and in 0..1 of it, or null outside it */
export function previewPoint(rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, client: TVec2): TPreviewPoint | null {
	if (rect.width <= 0 || rect.height <= 0) return null;
	const point = { x: client.x - rect.left, y: client.y - rect.top };
	const isInside = point.x >= 0 && point.y >= 0 && point.x <= rect.width && point.y <= rect.height;
	return isInside ? { point, u: point.x / rect.width, v: point.y / rect.height } : null;
}

export interface TPreviewPoint {
	point: TVec2;
	u: number;
	v: number;
}

/** What a release over the preview does: Decor lands at the point, any other Library item skins the piece there */
export function filmDropAction(drag: TFilmDrag, decorOf: (asset: TLibraryAssetRef) => TDecorSource | null): TFilmDropAction {
	if (drag.kind === 'builtIn') return { kind: 'place', source: drag.source };
	const source = decorOf(drag.asset);
	return source != null ? { kind: 'place', source } : { kind: 'skin', asset: drag.asset };
}

export type TFilmDropAction = { kind: 'place'; source: TDecorSource } | { kind: 'skin'; asset: TLibraryAssetRef };

/** The Decor whose ghost follows the pointer while the drag is over the preview; none for a skin */
export function dragGhost(drag: TFilmDrag): TDecorSource | null {
	return drag.kind === 'builtIn' ? drag.source : drag.ghost;
}

/**
 * What a tile drags onto Film's preview: a built-in Decor item, or a Library item, which lands as Decor when it is one and
 * otherwise skins the piece under the pointer
 */
export type TFilmDrag = { kind: 'builtIn'; source: TDecorSource } | { kind: 'library'; asset: TLibraryAssetRef; ghost: TDecorSource | null };

/** A Library item by where it is kept */
export interface TLibraryAssetRef {
	id: string;
	scope: string;
	packId?: string | null;
}
