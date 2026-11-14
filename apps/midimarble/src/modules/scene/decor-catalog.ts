import { STARTER_PACK } from './pack-data';
import type { TDecor, TDecorText, TFilm } from '@/modules/project';
import catalog from '../../../blender/mm_worker/decor_catalog.json';

// The Decor items. The Starter Pack lists the ones every project is offered, another Pack brings the rest; `origin` names a Pack. The Blender worker builds the same items from the same file (`decor.py`), and `check_design.py` holds its meshes to these sizes.

export interface TDecorItem {
	/** `decor:bauble-red`: a project's `source` for this item */
	id: string;
	label: string;
	/** Quiet origin line: the Pack it comes from */
	origin?: string;
	/** Renders where a project has it, and is no longer offered */
	previewUrl: string;
	/** Half width and half height on the wall in meters at scale 1 */
	halfWidth: number;
	halfHeight: number;
	color: string;
	second?: string;
	opacity?: number;
	/** Scatter Decor uses the item */
	scatter: boolean;
	/** A ball on the wall, which a viewer can take for a marble */
	round?: boolean;
	/**
	 * Belongs to the film, not a place on the wall, so it has no place, size or path to overlap: Particles hang from the film
	 * camera, a Burst throws its sparks where the marbles hit, a Color Wash washes the whole picture
	 */
	effect?: 'snowfall' | 'burst' | 'wash';
}

export const DECOR_ITEMS: readonly TDecorItem[] = catalog.items.map(({ preview, ...item }) => ({ ...item, previewUrl: `/decor/${preview}` }) as TDecorItem);

/** The items Insert and the pickers offer: the Starter Pack's, an added Pack's, and the whole Pack of any item the project has */
export function listedDecorItems(added: readonly string[], inUse: ReadonlySet<string> = new Set()): TDecorItem[] {
	const packsInUse = new Set(DECOR_ITEMS.filter((item) => inUse.has(item.id)).map((item) => item.origin));
	return DECOR_ITEMS.filter((item) => STARTER_PACK.builtInDecor.includes(item.id) || added.includes(item.id) || packsInUse.has(item.origin));
}

/** The items a project has placed, which it keeps offering without their Pack */
export function usedDecorSources(film: Pick<TFilm, 'decor'> | undefined): ReadonlySet<string> {
	return new Set(film?.decor.map((decor) => decor.source));
}

export function decorItem(source: string): TDecorItem | null {
	return DECOR_ITEMS.find((item) => item.id === source) ?? null;
}

/** Items round on the wall that aren't balls, whose selection outline is a circle too */
const ROUND_SHAPES: ReadonlySet<string> = new Set(['decor:ring']);

/** Whether an item's shape on the wall is round, so its selection outline follows it as a circle, like Figma's ellipse */
export function isRoundDecor(source: string): boolean {
	return decorItem(source)?.round === true || ROUND_SHAPES.has(source);
}

/** Whether a source is an effect such as Particles or a Burst, which has no place of its own on the wall */
export function isFrameEffect(decor: Pick<TDecor, 'source'>): boolean {
	return decorItem(decor.source)?.effect != null;
}

/**
 * Whether a decoration stays at its own spot on the wall: one that follows a body or the camera moves with it, and a Text on
 * the screen has no place on the wall at all
 */
export function isOnWall(decor: Pick<TDecor, 'follows' | 'text'>): boolean {
	return decor.follows == null && decor.text?.screen == null;
}

/** Whether a decoration is a Text on the screen: flat over the film, where its Style puts it */
export function isScreenText(decor: Pick<TDecor, 'text'>): decor is Pick<TDecor, 'text'> & { text: TDecorText & { screen: NonNullable<TDecorText['screen']> } } {
	return decor.text?.screen != null;
}

/** Half extents of an asset whose manifest gives none */
const ASSET_FOOTPRINT = { x: 0.02, y: 0.02 };

/** Whether a decoration is a Text: letters on the wall or on the screen, from its `text` */
export function isTextDecor(decor: Pick<TDecor, 'text'>): decor is Pick<TDecor, 'text'> & { text: NonNullable<TDecor['text']> } {
	return decor.text != null;
}

/** A letter's width over its letter height, about, in the bold rounded font Blender draws a Text in */
const TEXT_LETTER_WIDTH = 0.62;

/** Half width and half height of a decoration at its scale; a Text's from its letters */
export function decorExtent(decor: Pick<TDecor, 'source' | 'scale' | 'footprint'> & { text?: TDecor['text'] }): { x: number; y: number } {
	if (decor.text != null) {
		const height = decor.text.size * decor.scale;
		return { x: (Math.max(1, decor.text.body.length) * height * TEXT_LETTER_WIDTH) / 2, y: height * 0.6 };
	}
	const item = decorItem(decor.source);
	if (item == null) {
		const footprint = decor.footprint ?? ASSET_FOOTPRINT;
		return { x: footprint.x * decor.scale, y: footprint.y * decor.scale };
	}
	return { x: item.halfWidth * decor.scale, y: item.halfHeight * decor.scale };
}
