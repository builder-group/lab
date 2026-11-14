import { DECOR_ITEMS, elementLabel, namedSkins, SKIN_ELEMENTS, type TPack } from '@/modules/scene';
import { libraryItemLabel } from './FilmLibraryCx';

/** One thing a Pack holds, as the Packs window shows it */
export interface TPackTile {
	key: string;
	label: string;
	/** What a skin dresses, such as Rail, as the same name can dress several things */
	detail?: string;
	/** Null for an item without a picture, which shows an icon */
	previewUrl: string | null;
}

/** What a Pack holds besides its themes, by kind: the skins and decor the app draws for it and the items in its folder */
export interface TPackTiles {
	skins: TPackTile[];
	decor: TPackTile[];
	text: TPackTile[];
}

/** The Skins, Decor and Text styles of a Pack, the ones the app draws first and then those in its folder, each in its own order */
export function packTiles(pack: TPack): TPackTiles {
	const builtInSkins = SKIN_ELEMENTS.flatMap((element) => namedSkins(element).filter((skin) => skin.previewUrl != null && skin.pack?.packId === pack.id));
	const builtInDecor = DECOR_ITEMS.filter((item) => pack.builtInDecor.includes(item.id));
	const items = (role: string): TPackTile[] => pack.items.filter((item) => item.manifest?.role === role).map((item) => ({ key: `item:${item.id}`, label: libraryItemLabel(item), previewUrl: item.previewUrl }));
	return {
		// A picker's None is the thing undressed, which a Pack holds as its plain skin
		skins: [...builtInSkins.map((skin) => ({ key: skin.id, label: skin.id.endsWith(':none') ? 'Plain' : skin.label, detail: elementLabel(skin.element), previewUrl: skin.previewUrl })), ...items('skin')],
		decor: [...builtInDecor.map((item) => ({ key: item.id, label: item.label, previewUrl: item.previewUrl })), ...items('decoration')],
		text: items('text')
	};
}
