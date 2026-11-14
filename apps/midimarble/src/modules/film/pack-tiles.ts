import { DECOR_ITEMS, namedSkins, SKIN_ELEMENTS, type TPack } from '@/modules/scene';
import { libraryItemLabel } from './FilmLibraryCx';

/** One thing a Pack holds, as the Packs window shows it */
export interface TPackTile {
	key: string;
	label: string;
	/** Null for an item without a picture, which shows an icon */
	previewUrl: string | null;
	/** The item in the Pack's folder, which Remove from Pack takes out; none for what the app draws */
	itemId?: string;
}

/** What a Pack holds besides its themes, by kind: the skins and decor the app draws for it and the items in its folder */
export interface TPackTiles {
	skins: TPackTile[];
	decor: TPackTile[];
	text: TPackTile[];
}

/**
 * The Skins, Decor and Text styles of a Pack, the ones the app draws first and then those in its folder, each in its own
 * order. A plain skin, a picker's None, is the thing undressed rather than something the Pack brings, so it isn't shown.
 */
export function packTiles(pack: TPack): TPackTiles {
	const builtInSkins = SKIN_ELEMENTS.flatMap((element) => namedSkins(element).filter((skin) => skin.previewUrl != null && skin.pack?.packId === pack.id && !skin.id.endsWith(':none')));
	const builtInDecor = DECOR_ITEMS.filter((item) => pack.builtInDecor.includes(item.id));
	const items = (role: string): TPackTile[] => pack.items.filter((item) => item.manifest?.role === role).map((item) => ({ key: `item:${item.id}`, label: libraryItemLabel(item), previewUrl: item.previewUrl, itemId: item.id }));
	return {
		skins: [...builtInSkins.map((skin) => ({ key: skin.id, label: skin.label, previewUrl: skin.previewUrl })), ...items('skin')],
		decor: [...builtInDecor.map((item) => ({ key: item.id, label: item.label, previewUrl: item.previewUrl })), ...items('decoration')],
		text: items('text')
	};
}
