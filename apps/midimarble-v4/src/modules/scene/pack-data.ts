import christmasManifest from '../../../packs/Christmas.marblepack/pack.json';
import neonManifest from '../../../packs/Neon.marblepack/pack.json';
import starterManifest from '../../../packs/Starter.marblepack/pack.json';
import studioManifest from '../../../packs/Studio.marblepack/pack.json';
import { SPackTheme, type TPackOrigin, type TPackTheme } from '@/modules/project';
import type { TAssetManifest } from './asset-manifest';

// What a Pack and a library item are, with nothing that talks to the host: the Starter Pack, its origin line and a theme as a Pack stores it.

export type TLibraryScope = 'project' | 'pack';

export interface TLibraryItem {
	id: string;
	scope: TLibraryScope;
	/** Absolute folder of the item */
	path: string;
	/** Null when `manifest.json` is missing or invalid; `manifestError` says why */
	manifest: TAssetManifest | null;
	manifestError: string | null;
	hasAsset: boolean;
	previewUrl: string | null;
	/** The imported Pack it lives in, null once in a project */
	packId: string | null;
}

/** An imported Pack: its themes and items as they stand in the library, copied into a project when used */
export interface TPack {
	id: string;
	/** Absolute folder */
	path: string;
	name: string;
	version: string;
	description: string | null;
	author: string | null;
	link: string | null;
	pictureUrl: string | null;
	themes: TPackTheme[];
	items: TLibraryItem[];
	/** Decor the app draws itself, by source such as `decor:bauble-red`, for a bundled Pack without assets yet */
	builtInDecor: string[];
	/** Themes and skins the app draws itself, for the Starter Pack */
	builtIn?: readonly TPackBuiltIn[];
}

export interface TPackBuiltIn {
	kind: 'theme' | 'skin';
	label: string;
	source: string;
}

export const STARTER_PACK_ID = 'starter';
/** The origin line of everything in the Starter Pack */
export const STARTER_ORIGIN = 'Starter';
/** The Packs a fresh Mac has besides the Starter Pack, `DEFAULT_PACKS` in pack.rs */
export const DEFAULT_PACK_IDS: readonly string[] = ['studio'];

interface TBundledManifest {
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	items: readonly { kind: string; id: string; label: string; source: string }[];
}

/** A Pack that ships inside the app, as its manifest describes it, before it is added */
function bundledPack(manifest: TBundledManifest): TPack {
	return {
		id: manifest.id,
		path: '',
		name: manifest.name,
		version: manifest.version,
		description: manifest.description,
		author: manifest.author,
		link: null,
		pictureUrl: null,
		themes: [],
		items: [],
		builtInDecor: manifest.items.filter((item) => item.kind === 'decor').map((item) => item.source),
		builtIn: manifest.items.flatMap((item) => (item.kind === 'decor' ? [] : [{ kind: item.kind as TPackBuiltIn['kind'], label: item.label, source: item.source }]))
	};
}

/** Always present and can't be removed: manifest entries for the items the app draws itself */
export const STARTER_PACK: TPack = bundledPack(starterManifest);

/**
 * The Packs that ship inside the app, Starter first. Their themes and skins are drawn by the app, so they always
 * render; a Pack being added only decides whether Insert and the pickers offer them.
 */
export const BUNDLED_PACKS: readonly TPack[] = [STARTER_PACK, ...[studioManifest, neonManifest, christmasManifest].map(bundledPack)];

/** What a fresh Mac has added: the Starter Pack and the default ones */
export const DEFAULT_ADDED_PACKS: readonly TPack[] = BUNDLED_PACKS.filter((pack) => pack.id === STARTER_PACK_ID || DEFAULT_PACK_IDS.includes(pack.id));

/** The themes and skins a bundled Pack holds that the app draws itself; none for any other Pack */
export function bundledBuiltIn(packId: string): readonly TPackBuiltIn[] {
	return BUNDLED_PACKS.find((pack) => pack.id === packId)?.builtIn ?? [];
}

const PACK_OF_SOURCE = new Map(BUNDLED_PACKS.flatMap((pack) => [...(pack.builtIn ?? []).map((item) => item.source), ...pack.builtInDecor].map((source) => [source, packOriginOf(pack)] as const)));

/** The bundled Pack a built-in theme (`theme:studio`), skin (`platform:gold`) or decor item comes from */
export function bundledPackOf(source: string): TPackOrigin | null {
	return PACK_OF_SOURCE.get(source) ?? null;
}

/** The Packs on this Mac with the Starter Pack first, whatever an older version left on disk */
export function withStarterPack(packs: readonly TPack[]): TPack[] {
	return [STARTER_PACK, ...packs.filter((pack) => pack.id !== STARTER_PACK_ID)];
}

/** What a copy of this Pack's items records */
export function packOriginOf(pack: Pick<TPack, 'id' | 'name' | 'version' | 'author' | 'link'>): TPackOrigin {
	return { packId: pack.id, packName: pack.name, version: pack.version, ...(pack.author != null ? { author: pack.author } : {}), ...(pack.link != null ? { link: pack.link } : {}) };
}

/** A Pack's name as an origin line: "Christmas Pack", and the Starter Pack's own "Starter" */
export function packOrigin(name: string): string {
	if (name === STARTER_PACK.name) return STARTER_ORIGIN;
	return /\bpack$/i.test(name) ? name : `${name} Pack`;
}

/** The origin line of what came from a Pack: "Christmas Pack", with "· Not Added" where this Mac doesn't have the Pack */
export function packOriginLine(origin: Pick<TPackOrigin, 'packId' | 'packName'>, isPackAdded: (packId: string) => boolean): string {
	return origin.packId === STARTER_PACK_ID || isPackAdded(origin.packId) ? packOrigin(origin.packName) : `${packOrigin(origin.packName)} · Not Added`;
}

export function parsePackTheme(json: string): TPackTheme | null {
	try {
		const parsed = SPackTheme.safeParse(JSON.parse(json));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}
